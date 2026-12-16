'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Product } from '@ebalangay/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { moveTo, withPhotosOf } from '@/lib/product-form';

export interface Photos {
  items: readonly { id: string; url: string }[];
  add: (photo: Blob) => void;
  move: (id: string, overId: string) => void;
  remove: (id: string) => Promise<void>;
  busy: boolean;
  error: unknown;
}

type Change =
  { kind: 'add'; photo: Blob } | { kind: 'move'; ids: string[] } | { kind: 'remove'; id: string };

/** Photos of a saved product: every change is saved at once. */
export function useSavedPhotos(
  product: Product | null,
  onChange: (update: (p: Product) => Product) => void,
): Photos {
  const api = useApiClient();
  const qc = useQueryClient();
  const [waiting, setWaiting] = useState(0);
  const change = useMutation({
    // One after the other: photos can be cropped faster than they upload.
    scope: { id: `photos-${product?.id ?? 'new'}` },
    mutationFn: (c: Change) => {
      if (!product) throw new Error('No product to add photos to');
      const { merchantId, id } = product;
      if (c.kind === 'add') return api.products.addImage(merchantId, id, c.photo);
      if (c.kind === 'remove') return api.products.removeImage(merchantId, id, c.id);
      return api.products.reorderImages(merchantId, id, { ids: c.ids });
    },
    onSuccess: (next) => onChange((p) => withPhotosOf(p, next)),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.products.all() }),
  });
  const run = async (c: Change) => {
    setWaiting((n) => n + 1);
    // What went wrong is in `error`.
    await change.mutateAsync(c).catch(() => undefined);
    setWaiting((n) => n - 1);
  };

  const saved = (product?.images ?? []).map((i) => ({ id: i.id, url: i.displayUrl }));
  // The new order shows at once.
  const order = change.isPending && change.variables.kind === 'move' ? change.variables.ids : null;
  const items = order ? order.flatMap((id) => saved.find((p) => p.id === id) ?? []) : saved;
  const ids = items.map((p) => p.id);
  return {
    items,
    add: (photo) => void run({ kind: 'add', photo }),
    move: (id, overId) => void run({ kind: 'move', ids: moveTo(ids, id, overId) }),
    remove: (id) => run({ kind: 'remove', id }),
    busy: waiting > 0,
    error: change.error,
  };
}

interface PendingPhoto {
  id: string;
  url: string;
  photo: Blob;
}

/** Photos of a product that isn't saved yet: kept in the browser until it is. */
export function usePendingPhotos(): Photos & { files: readonly Blob[] } {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  return {
    items: photos,
    files: photos.map((p) => p.photo),
    add: (photo) => {
      const url = URL.createObjectURL(photo);
      urls.current.add(url);
      setPhotos((all) => [...all, { id: url, url, photo }]);
    },
    move: (id, overId) =>
      setPhotos((all) => {
        const ids = all.map((p) => p.id);
        return moveTo(ids, id, overId).flatMap((x) => all.find((p) => p.id === x) ?? []);
      }),
    remove: async (id) => setPhotos((all) => all.filter((p) => p.id !== id)),
    busy: false,
    error: null,
  };
}
