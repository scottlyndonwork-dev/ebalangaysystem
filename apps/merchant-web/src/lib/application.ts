import 'server-only';
import { cache } from 'react';
import { finishedSteps } from './apply';
import { load } from './server-api';
import { getStore } from './store';

/** Everything the owner has filled in so far; null for anyone but the owner. */
export const getApplication = cache(async (storeId: string) => {
  const { access, profile } = await getStore(storeId);
  if (!access.isOwner) return null;
  const [documents, hours, payoutAccounts, plan] = await load((api) =>
    Promise.all([
      api.merchants.documents(storeId).then((r) => r.items),
      api.merchants.hours(storeId),
      api.merchants.payoutAccounts(storeId).then((r) => r.items),
      api.merchants.plan(storeId),
    ]),
  );
  const done = finishedSteps({
    businessType: profile.businessType,
    location: profile.location,
    documents,
    weekly: hours.weekly,
    payoutAccounts,
    plan: plan.current,
  });
  return { profile, documents, hours, payoutAccounts, plan, done };
});
export type Application = NonNullable<Awaited<ReturnType<typeof getApplication>>>;
