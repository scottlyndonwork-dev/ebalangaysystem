'use client';
import { queryKeys } from '@ebalangay/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

/** After a store change: refreshes the page's data and the open/paused state in the top bar. */
export function useStoreSaved(storeId: string): () => void {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.merchants.detail(storeId) });
    router.refresh();
  }, [qc, router, storeId]);
}
