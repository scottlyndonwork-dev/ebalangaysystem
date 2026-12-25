import { z } from 'zod';
import {
  notificationTypeSchema,
  reviewTargetSchema,
  storyMediaTypeSchema,
  ticketPrioritySchema,
  ticketStatusSchema,
  userRoleSchema,
} from '../enums.js';
import { cursorPageQuerySchema, idSchema, timestampSchema, urlSchema } from './common.js';

// Reviews (one per order and target)
const ratingSchema = z.number().int().min(1).max(5);
/** Keys returned by the photo upload endpoints. */
/** Photos on one review, ticket or reply. */
export const MAX_ATTACHED_PHOTOS = 5;
const photoKeysSchema = z.array(z.string().max(512)).max(MAX_ATTACHED_PHOTOS);
const uniqueKeys = (keys: string[]) => new Set(keys).size === keys.length;

export const uploadedPhotoSchema = z.object({ fileKey: z.string(), url: z.string() });
export type UploadedPhoto = z.infer<typeof uploadedPhotoSchema>;

/** What anyone may see. The author is first name + initial; the order isn't named. */
export const reviewSchema = z.object({
  id: idSchema,
  authorName: z.string(),
  target: reviewTargetSchema,
  targetId: idSchema,
  rating: ratingSchema,
  comment: z.string().nullable(),
  photoUrls: z.array(urlSchema),
  merchantReply: z.string().nullable(),
  merchantRepliedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type Review = z.infer<typeof reviewSchema>;

/** For the author, the store and admins. */
export const orderReviewSchema = reviewSchema.extend({
  orderId: idSchema,
  orderCode: z.string(),
  /** Taken down by an admin; doesn't count toward the rating. */
  isHidden: z.boolean(),
});
export type OrderReview = z.infer<typeof orderReviewSchema>;

/** What a rider sees: no name and no order, so a customer can't be confronted. */
export const riderReviewSchema = reviewSchema.pick({
  id: true,
  rating: true,
  comment: true,
  createdAt: true,
});
export type RiderReview = z.infer<typeof riderReviewSchema>;

export const createReviewInputSchema = z.object({
  orderId: idSchema,
  target: reviewTargetSchema,
  rating: ratingSchema,
  comment: z.string().trim().max(1000).optional(),
  photoFileKeys: photoKeysSchema.refine(uniqueKeys, 'Duplicate photo').default([]),
});
export type CreateReviewInput = z.input<typeof createReviewInputSchema>;

export const replyReviewInputSchema = z.object({ reply: z.string().trim().min(1).max(1000) });
export type ReplyReviewInput = z.infer<typeof replyReviewInputSchema>;

export const listReviewsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  withPhotos: z.stringbool().optional(),
});
export const myReviewsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  orderId: idSchema.optional(),
});
export const merchantReviewsQuerySchema = listReviewsQuerySchema.extend({
  /** true: only reviews still waiting for the store's reply. */
  unanswered: z.stringbool().optional(),
});

export type MerchantReviewsQuery = z.input<typeof merchantReviewsQuerySchema>;

export const ratingSummarySchema = z.object({
  average: z.number().min(0).max(5),
  count: z.number().int().nonnegative(),
  /** Reviews per star, 1 to 5. */
  stars: z.object({
    1: z.number().int(),
    2: z.number().int(),
    3: z.number().int(),
    4: z.number().int(),
    5: z.number().int(),
  }),
});
export type RatingSummary = z.infer<typeof ratingSummarySchema>;

/** The store's own view: adds whether its team already reported the review. */
export const merchantReviewSchema = orderReviewSchema.extend({ flagged: z.boolean() });
export type MerchantReview = z.infer<typeof merchantReviewSchema>;

export const ratingTrendQuerySchema = z.object({
  weeks: z.coerce.number().int().min(2).max(52).default(12),
});
/** Weekly ratings, oldest week first; weeks start Monday, Manila time. Hidden reviews left out. */
export const ratingTrendSchema = z.object({
  weeks: z.array(
    z.object({
      weekStart: z.iso.date(),
      count: z.number().int().nonnegative(),
      /** Null in a week without reviews. */
      average: z.number().min(1).max(5).nullable(),
    }),
  ),
});
export type RatingTrend = z.infer<typeof ratingTrendSchema>;

export const reviewFlagReasonSchema = z.enum([
  'spam',
  'abusive',
  'fake',
  'private_info',
  'off_topic',
  'other',
]);
export type ReviewFlagReason = z.infer<typeof reviewFlagReasonSchema>;
export const reviewFlagStatusSchema = z.enum(['open', 'dismissed', 'upheld']);
export type ReviewFlagStatus = z.infer<typeof reviewFlagStatusSchema>;

export const flagReviewInputSchema = z.object({
  reason: reviewFlagReasonSchema,
  note: z.string().trim().max(500).optional(),
});
export type FlagReviewInput = z.infer<typeof flagReviewInputSchema>;

export const reviewFlagSchema = z.object({
  id: idSchema,
  reporterId: idSchema,
  reason: reviewFlagReasonSchema,
  note: z.string().nullable(),
  status: reviewFlagStatusSchema,
  createdAt: timestampSchema,
  review: orderReviewSchema.extend({ authorId: idSchema }),
});
export type ReviewFlag = z.infer<typeof reviewFlagSchema>;
export const reviewFlagsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: reviewFlagStatusSchema.default('open'),
});

/** Hides or shows a review and settles every open report on it. */
export const moderateReviewInputSchema = z.object({
  hidden: z.boolean(),
  note: z.string().trim().min(3).max(500),
});
export type ModerateReviewInput = z.infer<typeof moderateReviewInputSchema>;

// Support tickets
export const ticketCategorySchema = z.enum([
  'order',
  'payment',
  'refund',
  'rider',
  'merchant',
  'account',
  'other',
]);
export type TicketCategory = z.infer<typeof ticketCategorySchema>;

export const ticketSchema = z.object({
  id: idSchema,
  code: z.string(),
  orderId: idSchema.nullable(),
  orderCode: z.string().nullable(),
  category: ticketCategorySchema,
  subject: z.string().max(160),
  status: ticketStatusSchema,
  priority: ticketPrioritySchema,
  /** When support should have answered first, and when it first did. */
  firstResponseDueAt: timestampSchema.nullable(),
  firstRespondedAt: timestampSchema.nullable(),
  /** Moves back by the time spent waiting on the requester. */
  resolutionDueAt: timestampSchema.nullable(),
  resolvedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Ticket = z.infer<typeof ticketSchema>;

export const adminTicketSchema = ticketSchema.extend({
  requesterId: idSchema,
  requesterRole: userRoleSchema,
  requesterName: z.string(),
  assigneeId: idSchema.nullable(),
  /** Missed the first response or the resolution target, or is past one right now. */
  slaBreached: z.boolean(),
});
export type AdminTicket = z.infer<typeof adminTicketSchema>;

export const ticketMessageSchema = z.object({
  id: idSchema,
  ticketId: idSchema,
  /** Null for support staff when the requester is reading. */
  authorId: idSchema.nullable(),
  authorRole: userRoleSchema,
  body: z.string().max(4000),
  /** Signed links that work for a few minutes; refetch for fresh ones. */
  attachmentUrls: z.array(z.string()),
  /** Internal notes are visible to admins only. */
  internal: z.boolean(),
  createdAt: timestampSchema,
});
export type TicketMessage = z.infer<typeof ticketMessageSchema>;

export const createTicketInputSchema = z.object({
  orderId: idSchema.optional(),
  category: ticketCategorySchema,
  subject: z.string().trim().min(3).max(160),
  body: z.string().trim().min(1).max(4000),
  attachmentFileKeys: photoKeysSchema.default([]),
});
export type CreateTicketInput = z.input<typeof createTicketInputSchema>;

export const replyTicketInputSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  attachmentFileKeys: photoKeysSchema.default([]),
});
export type ReplyTicketInput = z.input<typeof replyTicketInputSchema>;

export const adminReplyTicketInputSchema = replyTicketInputSchema.extend({
  /** A note for other admins; the requester never sees it. */
  internal: z.boolean().default(false),
  /** The answer needs something from the requester: stops the SLA clock until they reply. */
  awaitCustomer: z.boolean().default(false),
});
export type AdminReplyTicketInput = z.input<typeof adminReplyTicketInputSchema>;

export const updateTicketInputSchema = z
  .object({
    status: ticketStatusSchema,
    priority: ticketPrioritySchema,
    assigneeId: idSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateTicketInput = z.infer<typeof updateTicketInputSchema>;

export const listTicketsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: ticketStatusSchema.optional(),
});
export const adminTicketsQuerySchema = listTicketsQuerySchema.extend({
  priority: ticketPrioritySchema.optional(),
  category: ticketCategorySchema.optional(),
  orderId: idSchema.optional(),
  requesterId: idSchema.optional(),
  assigneeId: idSchema.optional(),
  unassigned: z.stringbool().optional(),
  /** Unfinished tickets past their first response or resolution target. */
  overdue: z.stringbool().optional(),
});
export const ticketMessagesQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
});

// Stories (merchant promos, 24h)
export const storySchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  mediaType: storyMediaTypeSchema,
  mediaUrl: urlSchema,
  caption: z.string().max(200).nullable(),
  productId: idSchema.nullable(),
  viewCount: z.number().int().nonnegative(),
  /** Viewers who follow the store now. */
  followerViewCount: z.number().int().nonnegative(),
  /** Followers got a push for this story (one every few hours per store). */
  notified: z.boolean(),
  expiresAt: timestampSchema,
  createdAt: timestampSchema,
});
export type Story = z.infer<typeof storySchema>;

export const createStoryInputSchema = z.object({
  mediaType: storyMediaTypeSchema,
  mediaFileKey: z.string().max(512),
  caption: z.string().trim().max(200).optional(),
  productId: idSchema.optional(),
});
export type CreateStoryInput = z.infer<typeof createStoryInputSchema>;

export const MAX_STORY_VIDEO_BYTES = 30 * 1024 * 1024;
/** Videos go straight to storage through a signed URL; photos use the photo endpoint. */
export const requestStoryVideoInputSchema = z.object({
  /** MP4 only: it plays on every phone. */
  contentType: z.literal('video/mp4'),
  sizeBytes: z.number().int().min(1).max(MAX_STORY_VIDEO_BYTES),
});
export type RequestStoryVideoInput = z.infer<typeof requestStoryVideoInputSchema>;

/** What customers see: the view count is for the store only. */
export const publicStorySchema = storySchema.omit({
  viewCount: true,
  followerViewCount: true,
  notified: true,
});
export type PublicStory = z.infer<typeof publicStorySchema>;

/** GET /v1/me/feed: a live story of a store the customer follows. */
export const feedStorySchema = publicStorySchema.extend({
  store: z.object({
    id: idSchema,
    slug: z.string(),
    name: z.string(),
    logoUrl: urlSchema.nullable(),
  }),
  seen: z.boolean(),
});
export type FeedStory = z.infer<typeof feedStorySchema>;

export const storyPageQuerySchema = cursorPageQuerySchema.extend({ cursor: idSchema.optional() });

// Messages a store sends to its followers (push), a few per day
export const FOLLOWER_PUSH_TITLE_MAX = 60;
export const FOLLOWER_PUSH_BODY_MAX = 200;

export const followerPushSchema = z.object({
  id: idSchema,
  title: z.string(),
  body: z.string(),
  /** Followers when it was sent. */
  recipientCount: z.number().int().nonnegative(),
  createdAt: timestampSchema,
});
export type FollowerPush = z.infer<typeof followerPushSchema>;

export const createFollowerPushInputSchema = z.object({
  title: z.string().trim().min(1).max(FOLLOWER_PUSH_TITLE_MAX),
  body: z.string().trim().min(1).max(FOLLOWER_PUSH_BODY_MAX),
});
export type CreateFollowerPushInput = z.infer<typeof createFollowerPushInputSchema>;

/** How many messages the store may still send today (Asia/Manila days). */
export const followerPushQuotaSchema = z.object({
  followerCount: z.number().int().nonnegative(),
  perDay: z.number().int().nonnegative(),
  sentToday: z.number().int().nonnegative(),
  /** When the next one may go out; null while some are left today. */
  nextAt: timestampSchema.nullable(),
});
export type FollowerPushQuota = z.infer<typeof followerPushQuotaSchema>;

export const followerPushPageQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
});
export type FollowerPushPageQuery = z.infer<typeof followerPushPageQuerySchema>;

// Notifications
export const notificationSchema = z.object({
  id: idSchema,
  userId: idSchema,
  type: notificationTypeSchema,
  title: z.string().max(120),
  body: z.string().max(500),
  /** Deep-link payload, e.g. { orderId }. */
  data: z.record(z.string(), z.string()),
  readAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type Notification = z.infer<typeof notificationSchema>;

export const listNotificationsQuerySchema = cursorPageQuerySchema.extend({
  unreadOnly: z.stringbool().optional(),
});

export const markNotificationsReadInputSchema = z.object({
  ids: z.array(idSchema).min(1).max(100).optional(),
  all: z.boolean().optional(),
});
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadInputSchema>;

export const markNotificationsReadResultSchema = z.object({ updated: z.number().int() });
export const unreadNotificationsSchema = z.object({ count: z.number().int().nonnegative() });

/** One row per category; categories without a stored row are reported with every channel on. */
export const notificationPreferenceSchema = z.object({
  category: notificationTypeSchema,
  push: z.boolean(),
  sms: z.boolean(),
  inApp: z.boolean(),
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;
export const notificationPreferencesSchema = z.object({
  preferences: z.array(notificationPreferenceSchema),
});

/** Omitted channels keep their current value. OTP SMS ignores preferences. */
export const updateNotificationPreferencesInputSchema = z.object({
  preferences: z
    .array(
      z.object({
        category: notificationTypeSchema,
        push: z.boolean().optional(),
        sms: z.boolean().optional(),
        inApp: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(10)
    .refine((p) => new Set(p.map((x) => x.category)).size === p.length, 'Duplicate category'),
});
export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesInputSchema
>;

export const registerPushTokenInputSchema = z.object({
  token: z.string().min(1).max(4096),
  platform: z.enum(['ios', 'android', 'web']),
  deviceId: z.string().min(1).max(128),
});
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenInputSchema>;
