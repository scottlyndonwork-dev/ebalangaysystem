import {
  type BusinessType,
  isStoreLocationSet,
  type LatLng,
  type MerchantStatus,
  missingMerchantDocuments,
} from '@ebalangay/shared';

/** The application form, in order. `status` is the last page: check, send, and see the result. */
export const APPLY_STEPS = ['basics', 'documents', 'location', 'hours', 'payout', 'plan'] as const;
export type ApplyStep = (typeof APPLY_STEPS)[number];
export type ApplyPage = ApplyStep | 'status';

export const isApplyStep = (s: string): s is ApplyStep =>
  (APPLY_STEPS as readonly string[]).includes(s);

/** Answers can be changed only before sending, or after we asked for changes. */
export const canEditApplication = (status: MerchantStatus): boolean =>
  status === 'draft' || status === 'rejected';

export const applyPath = (storeId: string, page: ApplyPage): string => `/apply/${storeId}/${page}`;

export function pageAfter(step: ApplyStep): ApplyPage {
  return APPLY_STEPS[APPLY_STEPS.indexOf(step) + 1] ?? 'status';
}

export interface ApplicationFacts {
  businessType: BusinessType;
  location: LatLng;
  documents: readonly { type: string; status: string }[];
  weekly: readonly unknown[];
  payoutAccounts: readonly unknown[];
  plan: unknown;
}

/** Worked out from what is saved, so people can leave and carry on later on any device. */
export function finishedSteps(a: ApplicationFacts): ApplyStep[] {
  const usable = a.documents
    .filter((d) => d.status === 'pending' || d.status === 'approved')
    .map((d) => d.type);
  const done: Record<ApplyStep, boolean> = {
    basics: true,
    documents: missingMerchantDocuments(usable, a.businessType).length === 0,
    location: isStoreLocationSet(a.location),
    hours: a.weekly.length > 0,
    payout: a.payoutAccounts.length > 0,
    plan: Boolean(a.plan),
  };
  return APPLY_STEPS.filter((s) => done[s]);
}
