'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type DescribeProductInput,
  localeSchema,
  MAX_PRODUCT_DESCRIPTION,
} from '@ebalangay/shared';
import { Button, Dialog, Label, Select, Textarea } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';

type Language = DescribeProductInput['locale'];

/** Suggests a description. The person reads and can change it before it goes anywhere. */
export function DescribeDialog({
  storeId,
  productId,
  name,
  onUse,
}: {
  storeId: string;
  /** Null for a product that isn't saved yet; its photos can't be looked at. */
  productId: string | null;
  name: string;
  onUse: (description: string) => void;
}) {
  const { t, i18n } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const errorText = useErrorText();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [locale, setLocale] = useState<Language>(localeSchema.catch('en').parse(i18n.language));
  const [text, setText] = useState('');
  const write = useMutation({
    mutationFn: () => api.products.describe(storeId, { name, notes, locale, productId }),
    onSuccess: ({ description }) => setText(description),
  });
  const explain = (err: unknown) => {
    if (!isApiClientError(err)) return errorText(err);
    const limit = (err.details as { dailyLimit?: number } | null | undefined)?.dailyLimit;
    if (limit) return t('catalog.ai.limit', { max: limit });
    return err.code === 'SERVICE_UNAVAILABLE' ? t('catalog.ai.failed') : errorText(err);
  };
  const ready = name.trim().length > 0;
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant="outline"
          size="sm"
          disabled={!ready}
          title={ready ? undefined : t('catalog.ai.nameFirst')}
        >
          <Sparkles /> {t('catalog.ai.button')}
        </Button>
      }
      title={t('catalog.ai.title', { name: name.trim() })}
      description={t(productId ? 'catalog.ai.hintPhoto' : 'catalog.ai.hint')}
      closeLabel={t('common:actions.close')}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-notes`}>{t('catalog.ai.notes')}</Label>
        <Textarea
          id={`${id}-notes`}
          value={notes}
          maxLength={500}
          rows={2}
          placeholder={t('catalog.ai.notesExample')}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-language`}>{t('catalog.ai.language')}</Label>
        <Select
          id={`${id}-language`}
          value={locale}
          onValueChange={(v) => setLocale(localeSchema.parse(v))}
          options={localeSchema.options.map((value) => ({
            value,
            label: t(`catalog.ai.languages.${value}`),
          }))}
        />
      </div>
      <FormError>{write.error ? explain(write.error) : null}</FormError>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {write.isPending ? t('catalog.ai.writing') : null}
      </p>
      {text ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-text`}>{t('catalog.ai.suggestion')}</Label>
          <Textarea
            id={`${id}-text`}
            value={text}
            maxLength={MAX_PRODUCT_DESCRIPTION}
            rows={5}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t('catalog.ai.check')}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant={text ? 'outline' : 'default'}
          disabled={write.isPending}
          onClick={() => write.mutate()}
        >
          {t(text ? 'catalog.ai.again' : 'catalog.ai.write')}
        </Button>
        {text ? (
          <Button
            disabled={write.isPending}
            onClick={() => {
              onUse(text);
              setOpen(false);
            }}
          >
            {t('catalog.ai.use')}
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}
