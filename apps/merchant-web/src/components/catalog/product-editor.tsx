'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  dietaryTagSchema,
  MAX_PRODUCT_DESCRIPTION,
  type Product,
  type ProductCategory,
} from '@ebalangay/shared';
import {
  Checkbox,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  Label,
  Select,
  Textarea,
  useZodForm,
} from '@ebalangay/ui-web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useWatch } from 'react-hook-form';
import { AppForm } from '@/components/app-form';
import { FormError } from '@/components/code-form';
import { Optional } from '@/components/optional';
import { SaveRow } from '@/components/save-row';
import { SettingsCard } from '@/components/settings/settings-card';
import { categoryOptions, productPath } from '@/lib/catalog';
import {
  countsProduct,
  type ProductFormOutput,
  productFormSchema,
  productFormValues,
  productInput,
  productUpdate,
} from '@/lib/product-form';
import { useGoTo } from '@/lib/use-go-to';
import { useSave } from '@/lib/use-save';
import { ChoicesFields } from './choices-fields';
import { DescribeDialog } from './describe-dialog';
import { CountField, PriceField, SwitchField, TextField, useProductForm } from './editor-fields';
import { ProductPhotos } from './product-photos';
import { usePendingPhotos, useSavedPhotos } from './use-photos';
import { CurrentStock, VariantsFields } from './variants-fields';

const NONE = 'none';

/** Adds a product, or changes `initial`. */
export function ProductEditor({
  storeId,
  initial,
  categories,
  canDescribe,
  photosMissing = false,
}: {
  storeId: string;
  initial: Product | null;
  categories: readonly ProductCategory[];
  canDescribe: boolean;
  /** The product was just added, but not all of its photos. */
  photosMissing?: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const goTo = useGoTo();
  const saving = useSave();
  const [product, setProduct] = useState(initial);
  const savedPhotos = useSavedPhotos(product, (update) => setProduct((p) => (p ? update(p) : p)));
  const pendingPhotos = usePendingPhotos();
  const photos = product ? savedPhotos : pendingPhotos;
  const form = useZodForm(productFormSchema, { defaultValues: productFormValues(initial) });
  const { control } = form;
  const [name, tracked, variants] = useWatch({
    control,
    name: ['name', 'trackInventory', 'variants'],
  });
  // Only for the stock shown: orders change it while the page is open.
  const live = useQuery({
    queryKey: queryKeys.products.detail(product?.id ?? 'new'),
    queryFn: ({ signal }) => api.products.get(storeId, product?.id ?? '', signal),
    enabled: product !== null,
    ...(initial ? { initialData: initial } : {}),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.products.all() });

  const submit = (values: ProductFormOutput) =>
    saving.save(async () => {
      if (product) {
        const next = await api.products.update(storeId, product.id, productUpdate(values, product));
        setProduct(next);
        qc.setQueryData(queryKeys.products.detail(next.id), next);
        // New variants and choices have ids now.
        form.reset(productFormValues(next));
        void refresh();
        return;
      }
      const added = await api.products.create(storeId, productInput(values, null));
      let missing = false;
      for (const file of pendingPhotos.files) {
        await api.products.addImage(storeId, added.id, file).catch(() => {
          missing = true;
        });
      }
      void refresh();
      goTo(`${productPath(storeId, added.id)}${missing ? '?photos=missing' : ''}`);
    });

  return (
    <AppForm form={form} onSubmit={submit} className="flex max-w-4xl flex-col gap-4">
      {product?.isArchived ? (
        <p className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t('catalog.editor.archived')}
        </p>
      ) : null}
      <FormError>{photosMissing ? t('catalog.photos.missing') : null}</FormError>
      <SettingsCard title={t('catalog.photos.title')} hint={t('catalog.photos.hint')}>
        <ProductPhotos photos={photos} />
      </SettingsCard>

      <SettingsCard title={t('catalog.editor.details')}>
        <div className="flex flex-col gap-4">
          <TextField name="name" label={t('catalog.editor.name')} maxLength={120} />
          <FormField
            control={control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <FormLabel>
                    <Optional>{t('catalog.editor.description')}</Optional>
                  </FormLabel>
                  {canDescribe ? (
                    <DescribeDialog
                      storeId={storeId}
                      productId={product?.id ?? null}
                      name={name}
                      onUse={(text) => form.setValue('description', text, { shouldDirty: true })}
                    />
                  ) : null}
                </div>
                <FormControl>
                  <Textarea {...field} rows={4} maxLength={MAX_PRODUCT_DESCRIPTION} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="categoryId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('catalog.products.category')}</FormLabel>
                <FormControl>
                  <Select
                    value={field.value ?? NONE}
                    onValueChange={(v) => field.onChange(v === NONE ? null : v)}
                    options={[
                      { value: NONE, label: t('catalog.products.noCategory') },
                      ...categoryOptions(categories),
                    ]}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <DietaryTags />
        </div>
      </SettingsCard>

      <SettingsCard title={t('catalog.editor.priceAndStock')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {variants.length ? (
            <p className="text-sm text-muted-foreground">{t('catalog.editor.pricePerVariant')}</p>
          ) : (
            <PriceField name="basePriceCentavos" label={t('catalog.products.price')} />
          )}
          <PriceField
            name="compareAtPriceCentavos"
            label={<Optional>{t('catalog.editor.compareAt')}</Optional>}
            hint={t('catalog.editor.compareAtHint')}
          />
          <TextField
            name="sku"
            label={<Optional>{t('catalog.editor.sku')}</Optional>}
            hint={t('catalog.editor.skuHint')}
            maxLength={64}
          />
          <SwitchField
            name="trackInventory"
            label={t('catalog.editor.track')}
            hint={t('catalog.editor.trackHint')}
            className="sm:col-start-1"
          />
          {!tracked || variants.length ? null : countsProduct(product) ? (
            <CurrentStock quantity={live.data?.stock?.quantity ?? 0} />
          ) : (
            <CountField name="openingStock" label={t('catalog.editor.openingStock')} />
          )}
          {tracked && product?.trackInventory ? (
            <p className="text-xs text-muted-foreground sm:col-span-full">
              {t('catalog.editor.stockElsewhere')}
            </p>
          ) : null}
        </div>
      </SettingsCard>

      <SettingsCard title={t('catalog.editor.variants')} hint={t('catalog.editor.variantsHint')}>
        <VariantsFields product={product && (live.data ?? product)} />
      </SettingsCard>

      <SettingsCard title={t('catalog.editor.groups')} hint={t('catalog.editor.groupsHint')}>
        <ChoicesFields />
      </SettingsCard>

      <SettingsCard title={t('catalog.editor.selling')}>
        <div className="flex flex-col gap-4">
          <SwitchField
            name="isAvailable"
            label={t('catalog.products.available')}
            hint={t('catalog.editor.availableHint')}
            disabled={product?.isArchived}
          />
          <SwitchField
            name="isFeatured"
            label={t('catalog.products.featured')}
            hint={t('catalog.editor.featuredHint')}
          />
          <SwitchField
            name="isKey"
            label={t('catalog.products.key')}
            hint={t('catalog.editor.keyHint')}
          />
        </div>
      </SettingsCard>
      {form.formState.submitCount > 0 && Object.keys(form.formState.errors).length > 0 ? (
        <FormError>{t('catalog.editor.incomplete')}</FormError>
      ) : null}
      <SaveRow
        // A photo still on its way raises the version this save is checked against.
        state={photos.busy ? { ...saving, status: 'saving' } : saving}
        label={t(product ? 'catalog.editor.save' : 'catalog.editor.add')}
      />
    </AppForm>
  );
}

function DietaryTags() {
  const { t } = useTranslation('merchant');
  const id = useId();
  return (
    <FormField
      control={useProductForm().control}
      name="dietaryTags"
      render={({ field: { value, onChange } }) => (
        <fieldset>
          <legend className="mb-3 text-sm font-medium leading-none">
            <Optional>{t('catalog.editor.dietary')}</Optional>
          </legend>
          <div className="flex flex-wrap gap-x-5 gap-y-3">
            {dietaryTagSchema.options.map((tag) => (
              <div key={tag} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${tag}`}
                  checked={value.includes(tag)}
                  onCheckedChange={(on) =>
                    onChange(on === true ? [...value, tag] : value.filter((x) => x !== tag))
                  }
                />
                <Label htmlFor={`${id}-${tag}`} className="font-normal">
                  {t(`catalog.dietary.${tag}`)}
                </Label>
              </div>
            ))}
          </div>
        </fieldset>
      )}
    />
  );
}
