'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantFlashSale } from '@ebalangay/shared';
import { Input } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { ProductPicker } from '@/components/product-picker';
import {
  type SaleItemsForm,
  saleItemsForm,
  type SaleItemsProblem,
  toSaleItemsInput,
} from '@/lib/flash-sales';
import { useErrorText } from '@/lib/use-error-text';
import { Field } from './fields';

/** Items and discount of a sale: changes the store's own sale, or joins a platform one. */
export function SaleItemsDialog({
  storeId,
  sale,
  onClose,
  onSaved,
}: {
  storeId: string;
  sale: MerchantFlashSale;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [form, setForm] = useState<SaleItemsForm>(() => saleItemsForm(sale));
  const [problem, setProblem] = useState<SaleItemsProblem | null>(null);
  const set = (patch: Partial<SaleItemsForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };
  const joining = sale.merchantId === null && sale.items === null;
  const k = 'promotions.flashSales.items';

  const save = useMutation({
    mutationFn: async (): Promise<string> => {
      const out = toSaleItemsInput(form, sale.minDiscountBps);
      if ('problem' in out) {
        setProblem(out.problem);
        throw new Error('invalid');
      }
      await api.flashSales.setItems(storeId, sale.id, out.input);
      return t(joining ? `${k}.joined` : `${k}.saved`, { name: sale.name });
    },
    onSuccess: onSaved,
  });
  const error = problem
    ? t(`${k}.errors.${problem}`, { percent: sale.minDiscountBps / 100 })
    : save.error && save.error.message !== 'invalid'
      ? errorText(save.error)
      : null;

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(joining ? `${k}.joinTitle` : `${k}.editTitle`, { name: sale.name })}
      submitLabel={t(joining ? `${k}.join` : `${k}.save`)}
      busy={save.isPending}
      error={error}
      onSubmit={() => save.mutate()}
    >
      {sale.merchantId === null ? (
        <p role="note" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t(`${k}.platformNote`, { percent: sale.minDiscountBps / 100 })}
        </p>
      ) : null}
      <Field id="sale-items-percent" label={t(`${k}.percent`)}>
        <Input
          id="sale-items-percent"
          inputMode="decimal"
          value={form.percent}
          maxLength={5}
          onChange={(e) => set({ percent: e.target.value })}
        />
      </Field>
      <ProductPicker
        storeId={storeId}
        label={t(`${k}.products`)}
        value={form.products}
        onChange={(products) => set({ products })}
      />
    </ActionDialog>
  );
}
