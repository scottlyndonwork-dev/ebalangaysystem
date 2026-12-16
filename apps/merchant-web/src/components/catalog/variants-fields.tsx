'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { Product } from '@ebalangay/shared';
import { Button } from '@ebalangay/ui-web';
import { useFieldArray, useWatch } from 'react-hook-form';
import { Optional } from '@/components/optional';
import { countsVariant, emptyVariant } from '@/lib/product-form';
import { CountField, PriceField, SwitchField, TextField, useProductForm } from './editor-fields';

/** Sizes, flavors or packs, each with its own price and stock. */
export function VariantsFields({ product }: { product: Product | null }) {
  const { t } = useTranslation('merchant');
  const { control } = useProductForm();
  const { fields, append, remove } = useFieldArray({ control, name: 'variants' });
  const tracked = useWatch({ control, name: 'trackInventory' });
  return (
    <div className="flex flex-col gap-4">
      {fields.map((row, i) => {
        const stock = product?.variants.find((v) => v.id === row.savedId)?.stock;
        const title = t('catalog.editor.variant', { number: i + 1 });
        return (
          <div
            key={row.id}
            role="group"
            aria-label={title}
            className="grid gap-4 rounded-md border p-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <TextField
              name={`variants.${i}.name`}
              label={t('catalog.editor.variantName')}
              maxLength={80}
            />
            <PriceField name={`variants.${i}.priceCentavos`} label={t('catalog.products.price')} />
            <TextField
              name={`variants.${i}.sku`}
              label={<Optional>{t('catalog.editor.sku')}</Optional>}
              maxLength={64}
            />
            {!tracked ? null : countsVariant(product, row.savedId) ? (
              <CurrentStock quantity={stock?.quantity ?? 0} />
            ) : (
              <CountField
                name={`variants.${i}.openingStock`}
                label={t('catalog.editor.openingStock')}
              />
            )}
            <div className="flex items-center justify-between gap-3 sm:col-span-full">
              <SwitchField
                name={`variants.${i}.isAvailable`}
                label={t('catalog.products.available')}
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('catalog.editor.removeNamed', { name: title })}
                onClick={() => remove(i)}
              >
                {t('catalog.editor.remove')}
              </Button>
            </div>
          </div>
        );
      })}
      <div>
        <Button
          variant="outline"
          disabled={fields.length >= 50}
          onClick={() => append(emptyVariant())}
        >
          {t('catalog.editor.addVariant')}
        </Button>
      </div>
    </div>
  );
}

/** Stock that is counted already; it changes on the inventory page. */
export function CurrentStock({ quantity }: { quantity: number }) {
  const { t } = useTranslation('merchant');
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium leading-none">{t('catalog.editor.currentStock')}</span>
      <span className="flex h-10 items-center tabular-nums">{quantity}</span>
    </div>
  );
}
