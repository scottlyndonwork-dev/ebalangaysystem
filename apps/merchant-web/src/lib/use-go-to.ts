'use client';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

/** Opens a page after saving, without showing answers cached before the save. */
export function useGoTo(): (path: string) => void {
  const router = useRouter();
  return useCallback(
    (path) => {
      router.push(path);
      router.refresh();
    },
    [router],
  );
}
