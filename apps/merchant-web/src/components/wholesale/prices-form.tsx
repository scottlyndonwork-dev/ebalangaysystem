'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos, type Product } from '@ebalangay/shared';
import {
  Button,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  MoneyInput,
  Select,
  Switch,
  useZodForm,
} from '@ebalangay/ui-web';
import { useMemo } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { AppForm } from '@/components/app-form';
import { CountInput } from '@/components/count-input';
import { SaveRow } from '@/components/save-row';
import { useSave } from '@/lib/use-save';
import {
  ALL_VARIANTS,
  emptyTier,
  MAX_TIERS,
  type TierProblem,
  toWholesaleForm,
  toWholesaleInput,
  wholesaleFormSchema,
} from '@/lib/wholesale';

/** One product's wholesale switch, buyers and prices by quantity. */
export function PricesForm({
  product,
  onSaved,
  onSettled,
}: {
  product: Product;
  onSaved: () => void;
  /** Also after a failure: someone else may have changed the product. */
  onSettled: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  const schema = useMemo(() => wholesaleFormSchema(product), [product]);
  const form = useZodForm(schema, { defaultValues: toWholesaleForm(product) });
  const { control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'tiers' });
  const enabled = useWatch({ control, name: 'enabled' });
  const problem = (message: string) => t(`wholesale.form.errors.${message as TierProblem}`);
  const { variants } = product;

  return (
    <AppForm
      form={form}
      className="flex flex-col gap-5"
      onSubmit={async (values) => {
        await saving.save(
          () =>
            api.products.update(product.merchantId, product.id, toWholesaleInput(values, product)),
          onSaved,
        );
        onSettled();
      }}
    >
      <FormField
        control={control}
        name="enabled"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-3">
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
              <FormLabel>{t('wholesale.form.enabled')}</FormLabel>
            </div>
            {!enabled && product.wholesaleTiers.length ? (
              <FormDescription>{t('wholesale.form.keepsPrices')}</FormDescription>
            ) : null}
          </FormItem>
        )}
      />
      {!enabled && product.isWholesaleOnly ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t('wholesale.form.nowForAll')}
        </p>
      ) : null}
      {enabled ? (
        <>
          <FormField
            control={control}
            name="only"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center gap-3">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel>{t('wholesale.form.only')}</FormLabel>
                </div>
                <FormDescription>{t('wholesale.form.onlyHint')}</FormDescription>
              </FormItem>
            )}
          />
          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium">{t('wholesale.form.tiers')}</legend>
            <div className="mt-1 text-xs text-muted-foreground">
              {variants.length ? null : (
                <p>
                  {t('wholesale.form.regular', {
                    price: formatCentavos(product.basePriceCentavos),
                  })}
                </p>
              )}
              <p>{t('wholesale.form.tiersHint')}</p>
              {variants.length ? <p>{t('wholesale.form.variantHint')}</p> : null}
            </div>
            {fields.map((row, i) => {
              const title = t('wholesale.form.row', { number: i + 1 });
              return (
                <div
                  key={row.id}
                  role="group"
                  aria-label={title}
                  className="grid gap-3 rounded-md border p-3 sm:grid-cols-2"
                >
                  {variants.length ? (
                    <FormField
                      control={control}
                      name={`tiers.${i}.variantId`}
                      render={({ field }) => (
                        <FormItem className="sm:col-span-full">
                          <FormLabel>{t('wholesale.form.variant')}</FormLabel>
                          <FormControl>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                              options={[
                                { value: ALL_VARIANTS, label: t('wholesale.form.allVariants') },
                                ...variants.map((v) => ({
                                  value: v.id,
                                  label: `${v.name} (${formatCentavos(v.priceCentavos)})`,
                                })),
                              ]}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  ) : null}
                  <FormField
                    control={control}
                    name={`tiers.${i}.minQuantity`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('wholesale.form.quantity')}</FormLabel>
                        <FormControl>
                          <CountInput {...field} />
                        </FormControl>
                        <FormMessage translate={problem} />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={control}
                    name={`tiers.${i}.priceCentavos`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('wholesale.form.price')}</FormLabel>
                        <FormControl>
                          <MoneyInput {...field} />
                        </FormControl>
                        <FormMessage translate={problem} />
                      </FormItem>
                    )}
                  />
                  {/* Without prices there is nothing to sell wholesale: the last row stays. */}
                  {fields.length > 1 ? (
                    <div className="flex justify-end sm:col-span-full">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('wholesale.form.removeNamed', { name: title })}
                        onClick={() => remove(i)}
                      >
                        {t('wholesale.form.remove')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={fields.length >= MAX_TIERS}
                onClick={() => append(emptyTier())}
              >
                {t('wholesale.form.add')}
              </Button>
            </div>
          </fieldset>
        </>
      ) : null}
      <SaveRow state={saving} label={t('wholesale.form.save')} />
    </AppForm>
  );
}
