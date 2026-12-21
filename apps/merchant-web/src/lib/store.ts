import 'server-only';
import { idSchema } from '@ebalangay/shared';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { canOpen, type SectionSlug } from './sections';
import { load } from './server-api';

/** The store in the URL with the visitor's rights in it. One fetch per request. */
export const getStore = cache(async (storeId: string) => {
  if (!idSchema.safeParse(storeId).success) notFound();
  const [access, profile] = await load((api) =>
    Promise.all([api.merchants.access(storeId), api.merchants.get(storeId)]),
  );
  return { access, profile };
});

/** The store when the visitor may open this section, else null (show <NoAccess />). */
export async function getStoreFor(storeId: string, section: SectionSlug) {
  const store = await getStore(storeId);
  const allowed = canOpen(section, {
    permissions: store.access.permissions,
    businessType: store.profile.businessType,
    wholesaleEnabled: store.profile.wholesaleEnabled,
  });
  return allowed ? store : null;
}
