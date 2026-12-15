import {
  type CreateStoryInput,
  type FeedStory,
  MAX_STORY_VIDEO_BYTES,
  type PublicStory,
  SocketEvent,
  type Story,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Db, type Tx, withMerchantContext } from '../../db.js';
import type { Prisma, Story as StoryRow } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { loadSettings } from '../../lib/settings.js';
import type { Storage } from '../../lib/storage.js';
import { assertOwnUploads } from '../../lib/upload.js';
import { publicKeyOf, STORY_TTL_MS } from './expiry.js';

/** platform_settings, snake_case keys. */
const storySettingsSchema = z.object({
  /** Followers hear about at most one story per store in this many hours. */
  storyPushHours: z.number().int().min(1).max(24),
  storyMaxLive: z.number().int().min(1).max(200),
});
export const DEFAULT_STORY_SETTINGS: z.infer<typeof storySettingsSchema> = {
  storyPushHours: 4,
  storyMaxLive: 20,
};

/** Recipients per outbox row, so one push job stays small. */
const PUSH_CHUNK = 500;

export const storyMediaPrefix = (merchantId: string) => `stories/${merchantId}`;

const toPublicStory = (s: StoryRow): PublicStory => ({
  id: s.id,
  merchantId: s.merchantId,
  mediaType: s.mediaType,
  mediaUrl: s.mediaUrl,
  caption: s.caption,
  productId: s.productId,
  expiresAt: s.expiresAt.toISOString(),
  createdAt: s.createdAt.toISOString(),
});
export const toStory = (s: StoryRow): Story => ({ ...toPublicStory(s), viewCount: s.viewCount });

/** The upload must be this store's, have arrived, and be what the story says it is. */
async function assertMedia(storage: Storage, merchantId: string, input: CreateStoryInput) {
  const { mediaType, mediaFileKey: key } = input;
  await assertOwnUploads(storage, 'public', storyMediaPrefix(merchantId), [key]);
  const file = await storage.head('public', key);
  const ok =
    mediaType === 'image'
      ? file?.contentType === 'image/webp'
      : file?.contentType === 'video/mp4' && file.size <= MAX_STORY_VIDEO_BYTES;
  if (!ok) {
    throw new AppError('VALIDATION_FAILED', 'This file does not match the story type', {
      field: 'mediaFileKey',
    });
  }
}

async function pushToFollowers(tx: Tx, story: StoryRow, storeName: string): Promise<void> {
  let after: string | undefined;
  for (;;) {
    const rows = await tx.follower.findMany({
      where: { merchantId: story.merchantId, ...(after ? { userId: { gt: after } } : {}) },
      select: { userId: true },
      orderBy: { userId: 'asc' },
      take: PUSH_CHUNK,
    });
    if (rows.length) {
      await writeEvent(tx, {
        event: SocketEvent.NOTIFICATION_CREATED,
        aggregateType: 'story',
        aggregateId: story.id,
        version: 0,
        data: {},
        rooms: [],
        push: {
          userIds: rows.map((r) => r.userId),
          titleKey: 'notifications:storyPosted.title',
          bodyKey: 'notifications:storyPosted.body',
          params: { store: storeName },
          category: 'promo',
          app: 'customer',
          dedupeKey: `story:${story.id}`,
        },
      });
    }
    after = rows.at(-1)?.userId;
    if (rows.length < PUSH_CHUNK) return;
  }
}

export async function createStory(
  deps: { db: Db; storage: Storage },
  req: FastifyRequest,
  merchantId: string,
  input: CreateStoryInput,
): Promise<Story> {
  await assertMedia(deps.storage, merchantId, input);
  const settings = await loadSettings(deps.db, storySettingsSchema, DEFAULT_STORY_SETTINGS);
  return withMerchantContext(deps.db, merchantId, async (tx) => {
    // One at a time per store, or two posts at once would both notify followers.
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId}::uuid FOR NO KEY UPDATE`;
    const now = new Date();
    const store = await tx.merchant.findUniqueOrThrow({
      where: { id: merchantId },
      select: { name: true, status: true },
    });
    if (store.status !== 'active') {
      throw new AppError('CONFLICT', 'Your store must be active to post stories');
    }
    const live = await tx.story.count({ where: { merchantId, expiresAt: { gt: now } } });
    if (live >= settings.storyMaxLive) {
      throw new AppError('CONFLICT', 'You have too many live stories. Remove one first');
    }
    if (input.productId) {
      const product = await tx.product.count({
        where: { id: input.productId, merchantId, deletedAt: null },
      });
      if (!product) {
        throw new AppError('VALIDATION_FAILED', 'Item not found', { field: 'productId' });
      }
    }
    const mediaUrl = deps.storage.publicUrl(input.mediaFileKey);
    // Taking down one story deletes its file, so two can't share it.
    if (await tx.story.count({ where: { merchantId, mediaUrl } })) {
      throw new AppError('CONFLICT', 'This file is already in a story');
    }
    const notify = !(await tx.story.count({
      where: {
        merchantId,
        pushedAt: { gt: new Date(now.getTime() - settings.storyPushHours * 3_600_000) },
      },
    }));
    const story = await tx.story.create({
      data: {
        merchantId,
        mediaType: input.mediaType,
        mediaUrl,
        caption: input.caption || null,
        productId: input.productId ?? null,
        createdById: req.auth?.userId ?? null,
        pushedAt: notify ? now : null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + STORY_TTL_MS),
      },
    });
    if (notify) await pushToFollowers(tx, story, store.name);
    await writeAudit(tx, req, {
      action: 'story.create',
      targetType: 'story',
      targetId: story.id,
      merchantId,
    });
    return toStory(story);
  });
}

/** Hidden at once; the expiry job removes the row (see there why not now). */
export async function removeStory(
  deps: { db: Db; storage: Storage },
  req: FastifyRequest,
  merchantId: string,
  id: string,
): Promise<void> {
  const mediaUrl = await withMerchantContext(deps.db, merchantId, async (tx) => {
    const now = new Date();
    const story = await tx.story.findFirst({
      where: { id, merchantId, expiresAt: { gt: now } },
      select: { mediaUrl: true },
    });
    if (!story) throw new AppError('NOT_FOUND', 'Story not found');
    await tx.story.update({ where: { id }, data: { expiresAt: now } });
    await writeAudit(tx, req, {
      action: 'story.delete',
      targetType: 'story',
      targetId: id,
      merchantId,
    });
    return story.mediaUrl;
  });
  const key = publicKeyOf(deps.storage, mediaUrl);
  if (!key) return;
  await deps.storage.remove('public', [key]).catch((err: unknown) => {
    // The expiry job tries again.
    req.log.warn({ err, storyId: id }, 'story media cleanup failed');
  });
}

interface PageQuery {
  cursor?: string;
  limit: number;
}
/** Live stories, newest first. */
const livePage = (where: Prisma.StoryWhereInput, q: PageQuery) => ({
  where: {
    ...where,
    expiresAt: { gt: new Date() },
    ...(q.cursor ? { id: { lt: q.cursor } } : {}),
  },
  orderBy: { id: 'desc' as const },
  take: q.limit + 1,
});
function toPage<R extends { id: string }, T>(rows: R[], limit: number, map: (r: R) => T) {
  const page = rows.slice(0, limit);
  return {
    items: page.map(map),
    nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export const merchantStories = async (db: Db, merchantId: string, q: PageQuery) =>
  toPage(
    await withMerchantContext(db, merchantId, (tx) =>
      tx.story.findMany(livePage({ merchantId }, q)),
    ),
    q.limit,
    toStory,
  );

export const storeStories = async (db: Db, merchantId: string, q: PageQuery) =>
  toPage(
    await db.story.findMany(livePage({ merchantId, merchant: { status: 'active' } }, q)),
    q.limit,
    toPublicStory,
  );

export async function followFeed(db: Db, userId: string, q: PageQuery) {
  const rows = await db.story.findMany({
    ...livePage({ merchant: { status: 'active', followers: { some: { userId } } } }, q),
    include: {
      merchant: { select: { id: true, slug: true, name: true, logoUrl: true } },
      views: { where: { userId }, select: { userId: true } },
    },
  });
  return toPage(rows, q.limit, (s): FeedStory => ({
    ...toPublicStory(s),
    store: s.merchant,
    seen: s.views.length > 0,
  }));
}

/** Counts each person once. */
export async function viewStory(db: Db, userId: string, storyId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const live = await tx.story.count({
      where: { id: storyId, expiresAt: { gt: new Date() }, merchant: { status: 'active' } },
    });
    if (!live) throw new AppError('NOT_FOUND', 'Story not found');
    const { count } = await tx.storyView.createMany({
      data: [{ storyId, userId }],
      skipDuplicates: true,
    });
    if (count) {
      await tx.story.update({ where: { id: storyId }, data: { viewCount: { increment: 1 } } });
    }
  });
}
