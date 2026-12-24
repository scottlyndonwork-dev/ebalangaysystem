import {
  FOLLOWER_PUSH_BODY_MAX,
  FOLLOWER_PUSH_TITLE_MAX,
  type CreateFollowerPushInput,
  type FollowerPushQuota,
  MAX_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
} from '@ebalangay/shared';

export const STORIES_PER_PAGE = 20;
export const FOLLOWER_PUSHES_PER_PAGE = 20;

/** Photos are re-encoded by the API; videos must already be MP4. */
export const STORY_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const STORY_ACCEPT = [...STORY_PHOTO_TYPES, 'video/mp4'].join(',');

export type StoryFileProblem = 'type' | 'tooLarge';

/** What a picked file becomes, or why it can't be a story. */
export function storyFileKind(file: {
  type: string;
  size: number;
}): { kind: 'image' | 'video' } | { problem: StoryFileProblem; maxBytes?: number } {
  if ((STORY_PHOTO_TYPES as readonly string[]).includes(file.type)) {
    return file.size <= MAX_IMAGE_BYTES
      ? { kind: 'image' }
      : { problem: 'tooLarge', maxBytes: MAX_IMAGE_BYTES };
  }
  if (file.type === 'video/mp4') {
    return file.size <= MAX_STORY_VIDEO_BYTES
      ? { kind: 'video' }
      : { problem: 'tooLarge', maxBytes: MAX_STORY_VIDEO_BYTES };
  }
  return { problem: 'type' };
}

/** Share of viewers who follow the store, 0–100; null before anyone watched. */
export const followerShare = (story: { viewCount: number; followerViewCount: number }) =>
  story.viewCount ? Math.round((story.followerViewCount / story.viewCount) * 100) : null;

export const messagesLeft = (q: FollowerPushQuota): number => Math.max(0, q.perDay - q.sentToday);

export type MessageProblem = 'title' | 'body';

export function toFollowerPushInput(form: {
  title: string;
  body: string;
}): { input: CreateFollowerPushInput } | { problem: MessageProblem } {
  const title = form.title.trim();
  const body = form.body.trim();
  if (!title || title.length > FOLLOWER_PUSH_TITLE_MAX) return { problem: 'title' };
  if (!body || body.length > FOLLOWER_PUSH_BODY_MAX) return { problem: 'body' };
  return { input: { title, body } };
}
