import {
  MAX_IMAGE_BYTES,
  type MerchantAccess,
  MerchantPermission,
  type TicketStatus,
} from '@ebalangay/shared';

export const supportPath = (storeId: string, rest = ''): string =>
  `/s/${storeId}/support${rest ? `/${rest}` : ''}`;

export const TICKET_ROWS_PER_PAGE = 20;
export const MESSAGES_PER_PAGE = 30;

export const SUPPORT_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';

/** Why a picked photo cannot be sent, before uploading it. */
export function photoProblem(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!SUPPORT_PHOTO_ACCEPT.split(',').includes(file.type)) return 'type';
  if (file.size > MAX_IMAGE_BYTES) return 'size';
  return null;
}

/** The API attaches an order only for people who can handle the store's orders. */
export const canAttachOrder = (access: Pick<MerchantAccess, 'isOwner' | 'permissions'>): boolean =>
  access.isOwner || access.permissions.includes(MerchantPermission.ORDERS_MANAGE);

/** Same rule as the API: a closed ticket takes no replies (a resolved one may reopen). */
export const canReply = (status: TicketStatus): boolean => status !== 'closed';

export const TICKET_TONE: Record<TicketStatus, 'good' | 'waiting' | 'bad' | 'muted'> = {
  open: 'waiting',
  in_progress: 'waiting',
  awaiting_customer: 'bad',
  resolved: 'good',
  closed: 'muted',
};

/** Help center articles, in menu order; their text is in merchant:support.help.articles. */
export const HELP_ARTICLES = [
  'orders',
  'cancellations',
  'settlements',
  'fees',
  'payoutAccounts',
  'twoStep',
  'staff',
  'menu',
  'ads',
  'tickets',
] as const;
export type HelpArticle = (typeof HELP_ARTICLES)[number];

/** URL slug of an article, e.g. payoutAccounts → payout-accounts. */
export const helpSlug = (article: HelpArticle): string =>
  article.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export const articleOfSlug = (slug: string): HelpArticle | null =>
  HELP_ARTICLES.find((a) => helpSlug(a) === slug) ?? null;

/** Article bodies keep paragraphs apart with blank lines. */
export const paragraphs = (body: string): string[] =>
  body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** True when every word of the search is somewhere in the article. */
export function articleMatches(
  query: string,
  text: { title: string; summary: string; body: string },
): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const haystack = fold(`${text.title} ${text.summary} ${text.body}`);
  return words.every((w) => haystack.includes(w));
}
