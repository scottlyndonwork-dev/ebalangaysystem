'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { Product } from '@ebalangay/shared';
import { Button, Input, Label } from '@ebalangay/ui-web';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';
import { useStoreSaved } from '@/lib/use-store-saved';

/** The products that pause the store when they sell out. */
export function KeyItems({
  storeId,
  initial,
  canEdit,
}: {
  storeId: string;
  initial: readonly Product[];
  canEdit: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const onSaved = useStoreSaved(storeId);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');

  const keyItems = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, { key: true }),
    queryFn: ({ signal }) =>
      api.products.list(storeId, { key: true, limit: 100 }, signal).then((r) => r.items),
    initialData: [...initial],
  });
  const found = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, { key: false, q }),
    queryFn: ({ signal }) =>
      api.products.list(storeId, { key: false, q, limit: 10 }, signal).then((r) => r.items),
    enabled: q !== '',
  });
  const change = useMutation({
    mutationFn: (p: Product) =>
      api.products.update(storeId, p.id, { version: p.version, isKey: !p.isKey }),
    onSuccess: onSaved,
    // Also after a failure: someone else may have changed the product.
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.products.byMerchant(storeId) }),
  });
  const error = change.error ?? found.error ?? keyItems.error;

  return (
    <div className="flex flex-col gap-4">
      {keyItems.data.length ? (
        <ul aria-label={t('settings.autoPause.items')} className="flex flex-col gap-2">
          {keyItems.data.map((p) => (
            <Row key={p.id} product={p}>
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={change.isPending}
                  aria-label={t('settings.autoPause.removeItem', { name: p.name })}
                  onClick={() => change.mutate(p)}
                >
                  {t('settings.autoPause.remove')}
                </Button>
              ) : null}
            </Row>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('settings.autoPause.none')}</p>
      )}
      {canEdit ? (
        <form
          role="search"
          method="post"
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(text.trim());
          }}
        >
          <Label htmlFor="key-item-search">{t('settings.autoPause.search')}</Label>
          <div className="flex max-w-md gap-2">
            <Input
              id="key-item-search"
              value={text}
              maxLength={100}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" variant="outline">
              {t('settings.autoPause.find')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{t('settings.autoPause.readOnly')}</p>
      )}
      <FormError>{error ? errorText(error) : null}</FormError>
      {q && found.data?.length ? (
        <ul aria-label={t('settings.autoPause.results')} className="flex flex-col gap-2">
          {found.data.map((p) => (
            <Row key={p.id} product={p}>
              <Button
                variant="outline"
                size="sm"
                disabled={change.isPending}
                aria-label={t('settings.autoPause.addItem', { name: p.name })}
                onClick={() => change.mutate(p)}
              >
                {t('settings.autoPause.add')}
              </Button>
            </Row>
          ))}
        </ul>
      ) : null}
      {q && found.data?.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('settings.autoPause.notFound')}
        </p>
      ) : null}
    </div>
  );
}

function Row({ product: p, children }: { product: Product; children: ReactNode }) {
  const { t } = useTranslation('merchant');
  // Only tracked stock can run out, so an untracked item never pauses the store.
  const state = !p.trackInventory ? 'untracked' : p.isSoldOut ? 'soldOut' : null;
  return (
    <li className="flex items-center gap-3 rounded-md border px-3 py-1.5 text-sm">
      <span className="font-medium">{p.name}</span>
      {state ? (
        <span className={state === 'soldOut' ? 'text-danger' : 'text-muted-foreground'}>
          {t(`settings.autoPause.${state}`)}
        </span>
      ) : null}
      <span className="ml-auto">{children}</span>
    </li>
  );
}
