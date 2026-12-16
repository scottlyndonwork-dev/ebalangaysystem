'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { MerchantProfile } from '@ebalangay/shared';
import { useQuery } from '@tanstack/react-query';

/** Starts from the server-rendered profile and keeps open/paused state current. */
export function useStoreProfile(initial: MerchantProfile): MerchantProfile {
  const api = useApiClient();
  const { data } = useQuery({
    queryKey: queryKeys.merchants.detail(initial.id),
    queryFn: ({ signal }) => api.merchants.get(initial.id, signal),
    initialData: initial,
    refetchInterval: 60_000,
  });
  return data;
}
