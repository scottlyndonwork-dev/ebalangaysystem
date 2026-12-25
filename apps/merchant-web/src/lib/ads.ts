import {
  type AdCampaign,
  type AdCampaignStatus,
  adCampaignIssues,
  type AdOptions,
  type AdPlacement,
  adPlacementSchema,
  type Centavos,
  type CreateAdCampaignInput,
  MAX_AD_BARANGAYS,
  MAX_AD_ZONES,
  manilaDateKey,
  type UpdateAdCampaignInput,
} from '@ebalangay/shared';
import { instant, manilaTime, nextQuarterHour } from './discounts';

export const ADS_PER_PAGE = 20;
export const AD_FILTERS = ['all', 'active', 'paused', 'draft', 'ended', 'stopped'] as const;
export type AdFilter = (typeof AD_FILTERS)[number];
export const AD_PLACEMENTS: readonly AdPlacement[] = adPlacementSchema.options;
export const AD_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';

export interface AdForm {
  name: string;
  headline: string;
  placement: AdPlacement;
  budget: Centavos | null;
  bid: Centavos | null;
  zoneIds: string[];
  barangays: string[];
  /** What the picture shows now; null = the store's cover photo. */
  creativeUrl: string | null;
  /** undefined = keep the stored picture; null = back to the cover photo; else a new upload. */
  creativeFileKey: string | null | undefined;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

export type AdProblem =
  | 'name'
  | 'budget'
  | 'bid'
  | 'minBid'
  | 'minBudget'
  | 'oneTap'
  | 'zones'
  | 'barangays'
  | 'window'
  | 'long'
  | 'past';

/** Starts at the next quarter hour and runs a week, at the lowest budget and price per tap. */
export function newAdForm(
  options: Pick<AdOptions, 'minBidCentavos' | 'minBudgetCentavos'>,
  now = new Date(),
): AdForm {
  const start = nextQuarterHour(now);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  return {
    name: '',
    headline: '',
    placement: 'home_banner',
    budget: options.minBudgetCentavos,
    bid: options.minBidCentavos,
    zoneIds: [],
    barangays: [],
    creativeUrl: null,
    creativeFileKey: undefined,
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(end),
    endTime: manilaTime(end),
  };
}

export function adForm(ad: AdCampaign): AdForm {
  const start = new Date(ad.startsAt);
  const end = new Date(ad.endsAt);
  return {
    name: ad.name,
    headline: ad.headline ?? '',
    placement: ad.placement,
    budget: ad.budgetCentavos,
    bid: ad.bidCentavos,
    zoneIds: [...ad.zoneIds],
    barangays: [...ad.barangays],
    creativeUrl: ad.creativeUrl,
    creativeFileKey: undefined,
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(end),
    endTime: manilaTime(end),
  };
}

export type AdInput = Required<Omit<CreateAdCampaignInput, 'creativeFileKey'>> & {
  creativeFileKey?: string | null;
};

/** The whole ad as the API takes it, or the first thing wrong with the form. */
export function toAdInput(
  f: AdForm,
  options: Pick<AdOptions, 'minBidCentavos' | 'minBudgetCentavos'>,
  now = new Date(),
): { input: AdInput } | { problem: AdProblem } {
  const name = f.name.trim();
  if (name.length < 3 || name.length > 80) return { problem: 'name' };
  if (!f.bid || f.bid <= 0) return { problem: 'bid' };
  if (f.bid < options.minBidCentavos) return { problem: 'minBid' };
  if (!f.budget || f.budget <= 0) return { problem: 'budget' };
  if (f.budget < options.minBudgetCentavos) return { problem: 'minBudget' };
  if (f.zoneIds.length > MAX_AD_ZONES) return { problem: 'zones' };
  if (f.barangays.length > MAX_AD_BARANGAYS) return { problem: 'barangays' };
  const startsAt = instant(f.startDate, f.startTime);
  const endsAt = instant(f.endDate, f.endTime);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { problem: 'window' };
  }
  if (Date.parse(endsAt) <= now.getTime()) return { problem: 'past' };
  const headline = f.headline.trim();
  const input: AdInput = {
    name,
    headline: headline || null,
    placement: f.placement,
    budgetCentavos: f.budget,
    bidCentavos: f.bid,
    zoneIds: f.zoneIds,
    barangays: f.barangays,
    startsAt,
    endsAt,
    ...(f.creativeFileKey === undefined ? {} : { creativeFileKey: f.creativeFileKey }),
  };
  for (const issue of adCampaignIssues({ ...input, creativeFileKey: null })) {
    return { problem: issue.path === 'budgetCentavos' ? 'oneTap' : 'long' };
  }
  return { input };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Only what changed; once launched the placement stays, and so does a start that has passed. */
export function adChanges(ad: AdCampaign, input: AdInput, now = new Date()): UpdateAdCampaignInput {
  const out: UpdateAdCampaignInput = {};
  const launched = ad.status !== 'draft';
  if (input.name !== ad.name) out.name = input.name;
  if (input.headline !== ad.headline) out.headline = input.headline;
  if (input.creativeFileKey !== undefined) out.creativeFileKey = input.creativeFileKey;
  if (!launched && input.placement !== ad.placement) out.placement = input.placement;
  if (input.budgetCentavos !== ad.budgetCentavos) out.budgetCentavos = input.budgetCentavos;
  if (input.bidCentavos !== ad.bidCentavos) out.bidCentavos = input.bidCentavos;
  if (!sameList(input.zoneIds, ad.zoneIds)) out.zoneIds = input.zoneIds;
  if (!sameList(input.barangays, ad.barangays)) out.barangays = input.barangays;
  if (input.startsAt !== ad.startsAt && !startLocked(ad, now)) out.startsAt = input.startsAt;
  if (input.endsAt !== ad.endsAt) out.endsAt = input.endsAt;
  return out;
}

export const canLaunch = (s: AdCampaignStatus) => s === 'draft' || s === 'paused';
export const canPause = (s: AdCampaignStatus) => s === 'active';
export const isOver = (s: AdCampaignStatus) => s === 'ended' || s === 'stopped';
/** A launched ad keeps a start that has already passed. */
export const startLocked = (ad: AdCampaign, now = new Date()) =>
  ad.status !== 'draft' && Date.parse(ad.startsAt) <= now.getTime();
/** Launched, but its start is still ahead. */
export const waitingToStart = (ad: AdCampaign, now = Date.now()) =>
  ad.status === 'active' && Date.parse(ad.startsAt) > now;

/** Paid taps the budget still covers. */
export const tapsLeft = (budget: Centavos | null, spent: Centavos, bid: Centavos | null) =>
  budget && bid && bid > 0 ? Math.max(0, Math.floor((budget - spent) / bid)) : 0;

/** Share of the budget spent, 0–100. */
export const budgetUsed = (ad: Pick<AdCampaign, 'budgetCentavos' | 'stats'>) =>
  ad.budgetCentavos > 0
    ? Math.min(100, Math.round((ad.stats.spentCentavos / ad.budgetCentavos) * 100))
    : 0;

/** Taps per 100 views, one decimal; null before any view. */
export const tapRate = (s: { impressions: number; taps: number }) =>
  s.impressions > 0 ? Math.round((s.taps / s.impressions) * 1000) / 10 : null;

/** Barangays known in the chosen areas (the store's own area when none is chosen), A–Z. */
export function areaBarangays(options: AdOptions, zoneIds: readonly string[]): string[] {
  const ids = zoneIds.length
    ? new Set(zoneIds)
    : new Set(options.ownZoneId ? [options.ownZoneId] : []);
  const names = new Set<string>();
  for (const z of options.zones) if (ids.has(z.id)) for (const b of z.barangays) names.add(b);
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** Adds a typed barangay unless it is blank or already there (any case). */
export function addBarangay(list: readonly string[], name: string): string[] {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 80) return [...list];
  if (list.some((b) => b.toLowerCase() === clean.toLowerCase())) return [...list];
  return [...list, clean];
}

export const toggle = (list: readonly string[], value: string): string[] =>
  list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
