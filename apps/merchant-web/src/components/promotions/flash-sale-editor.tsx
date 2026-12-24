'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Input, Textarea } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { ProductPicker } from '@/components/product-picker';
import {
  type FlashSaleForm,
  type FlashSaleProblem,
  newFlashSaleForm,
  toFlashSaleInput,
} from '@/lib/flash-sales';
import { useErrorText } from '@/lib/use-error-text';
import { Field, ScheduleFields } from './fields';

/** Creates one of the store's own flash sales. */
export function FlashSaleEditor({
  storeId,
  onClose,
  onSaved,
}: {
  storeId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [form, setForm] = useState<FlashSaleForm>(() => newFlashSaleForm());
  const [problem, setProblem] = useState<FlashSaleProblem | null>(null);
  const set = (patch: Partial<FlashSaleForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };
  const k = 'promotions.flashSales.form';

  const save = useMutation({
    mutationFn: async (): Promise<string> => {
      const out = toFlashSaleInput(form);
      if ('problem' in out) {
        setProblem(out.problem);
        throw new Error('invalid');
      }
      await api.flashSales.create(storeId, out.input);
      return t(`${k}.created`, { name: out.input.name });
    },
    onSuccess: onSaved,
  });
  const error = problem
    ? problem === 'name' || problem === 'window' || problem === 'past'
      ? t(`${k}.errors.${problem}`)
      : t(`promotions.flashSales.items.errors.${problem}`, { percent: 1 })
    : save.error && save.error.message !== 'invalid'
      ? errorText(save.error)
      : null;

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(`${k}.title`)}
      submitLabel={t(`${k}.create`)}
      busy={save.isPending}
      error={error}
      onSubmit={() => save.mutate()}
    >
      <Field id="sale-name" label={t(`${k}.name`)} hint={t(`${k}.nameHint`)}>
        <Input
          id="sale-name"
          value={form.name}
          maxLength={80}
          aria-describedby="sale-name-hint"
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <Field id="sale-description" label={t(`${k}.description`)}>
        <Textarea
          id="sale-description"
          value={form.description}
          maxLength={500}
          rows={2}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <Field id="sale-percent" label={t('promotions.flashSales.items.percent')}>
        <Input
          id="sale-percent"
          inputMode="decimal"
          value={form.percent}
          maxLength={5}
          onChange={(e) => set({ percent: e.target.value })}
        />
      </Field>
      <ProductPicker
        storeId={storeId}
        label={t('promotions.flashSales.items.products')}
        value={form.products}
        onChange={(products) => set({ products })}
      />
      <ScheduleFields id="sale" value={form} onChange={set} />
    </ActionDialog>
  );
}
