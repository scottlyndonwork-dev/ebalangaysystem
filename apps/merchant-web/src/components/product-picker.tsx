'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, Input, Label } from '@ebalangay/ui-web';
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';

interface Item {
  id: string;
  name: string;
}

/** Single products, found by name. */
export function ProductPicker({
  storeId,
  value,
  onChange,
  label,
}: {
  storeId: string;
  value: readonly Item[];
  onChange: (value: Item[]) => void;
  /** Defaults to "Single products". */
  label?: string;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const id = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const query = { q, limit: 10 };
  const found = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, query),
    queryFn: ({ signal }) => api.products.list(storeId, query, signal),
    enabled: q !== '',
  });
  const results = q
    ? found.data?.items.filter((p) => !value.some((v) => v.id === p.id))
    : undefined;
  const find = () => setQ(text.trim());

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label ?? t('schedules.products.label')}</Label>
      {value.length ? (
        <ul aria-label={t('schedules.products.chosen')} className="flex flex-wrap gap-2">
          {value.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-1 rounded-full bg-muted py-1 pl-3 pr-1 text-sm"
            >
              <span className="min-w-0 break-words">{p.name}</span>
              <button
                type="button"
                aria-label={t('schedules.products.remove', { name: p.name })}
                className="rounded-full p-1 hover:bg-background"
                onClick={() => onChange(value.filter((v) => v.id !== p.id))}
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex max-w-md gap-2">
        <Input
          id={id}
          type="search"
          value={text}
          maxLength={100}
          placeholder={t('schedules.products.search')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Enter would submit the whole form.
            e.preventDefault();
            find();
          }}
        />
        <Button type="button" variant="outline" onClick={find}>
          {t('schedules.products.find')}
        </Button>
      </div>
      <FormError>{found.error ? errorText(found.error) : null}</FormError>
      {results?.length ? (
        <ul aria-label={t('schedules.products.results')} className="flex flex-wrap gap-2">
          {results.map((p) => (
            <li key={p.id}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t('schedules.products.add', { name: p.name })}
                onClick={() => onChange([...value, { id: p.id, name: p.name }])}
              >
                <Plus /> {p.name}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {results?.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('schedules.products.none')}
        </p>
      ) : null}
    </div>
  );
}
