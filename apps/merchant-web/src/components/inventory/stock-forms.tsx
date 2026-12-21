'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { InventoryItem } from '@ebalangay/shared';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Select,
  useZodForm,
} from '@ebalangay/ui-web';
import { AppForm } from '@/components/app-form';
import { CountInput } from '@/components/count-input';
import { SaveRow } from '@/components/save-row';
import {
  alertFormSchema,
  STOCK_REASONS,
  stockAfter,
  stockFormSchema,
  type StockProblem,
  toAlertInput,
  toStockInput,
} from '@/lib/inventory';
import { useSave } from '@/lib/use-save';

interface Props {
  storeId: string;
  item: InventoryItem;
  onSaved: () => void;
}

function CountProblem() {
  const { t } = useTranslation('merchant');
  return <FormMessage translate={(p) => t(`inventory.update.errors.${p as StockProblem}`)} />;
}

export function StockForm({ storeId, item, onSaved }: Props) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  // Something may be sold between looking and saving.
  const saving = useSave((err) =>
    isApiClientError(err) && err.code === 'OUT_OF_STOCK'
      ? t('inventory.update.errors.moreThanStock')
      : null,
  );
  const form = useZodForm(stockFormSchema, {
    defaultValues: { reason: 'restock', count: null, note: '' },
  });
  const [reason, count] = form.watch(['reason', 'count']);
  const after = count === null ? null : stockAfter(reason, count, item.stock.quantity);

  return (
    <AppForm
      form={form}
      className="flex flex-col gap-4"
      onSubmit={(values) => {
        if (stockAfter(values.reason, values.count ?? 0, item.stock.quantity) < 0) {
          form.setError('count', { message: 'moreThanStock' satisfies StockProblem });
          return;
        }
        return saving.save(
          () => api.inventory.update(storeId, item.productId, toStockInput(values, item.variantId)),
          onSaved,
        );
      }}
    >
      <p className="text-sm">{t('inventory.update.now', { quantity: item.stock.quantity })}</p>
      <FormField
        control={form.control}
        name="reason"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('inventory.update.reason')}</FormLabel>
            <FormControl>
              <Select
                value={field.value}
                onValueChange={(v) => {
                  field.onChange(v);
                  form.clearErrors('count');
                }}
                options={STOCK_REASONS.map((value) => ({
                  value,
                  label: t(`inventory.reasons.${value}`),
                }))}
              />
            </FormControl>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="count"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              {t(reason === 'adjustment' ? 'inventory.update.counted' : 'inventory.update.count')}
            </FormLabel>
            <FormControl>
              <CountInput {...field} />
            </FormControl>
            {after !== null && after >= 0 ? (
              <FormDescription>{t('inventory.update.after', { quantity: after })}</FormDescription>
            ) : null}
            <CountProblem />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="note"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('inventory.update.note')}</FormLabel>
            <FormControl>
              <Input {...field} maxLength={200} autoComplete="off" />
            </FormControl>
          </FormItem>
        )}
      />
      <SaveRow state={saving} label={t('inventory.update.save')} />
    </AppForm>
  );
}

export function AlertForm({ storeId, item, onSaved }: Props) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  const form = useZodForm(alertFormSchema, {
    defaultValues: { level: item.stock.lowStockThreshold },
  });
  return (
    <AppForm
      form={form}
      onSubmit={({ level }) =>
        saving.save(
          () =>
            api.inventory.update(storeId, item.productId, toAlertInput(level ?? 0, item.variantId)),
          onSaved,
        )
      }
    >
      <FormField
        control={form.control}
        name="level"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('inventory.alert.level')}</FormLabel>
            <FormControl>
              <CountInput {...field} />
            </FormControl>
            <FormDescription>{t('inventory.alert.hint')}</FormDescription>
            <CountProblem />
          </FormItem>
        )}
      />
      <SaveRow state={saving} label={t('inventory.alert.save')} />
    </AppForm>
  );
}
