'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { createCategoryInputSchema, type ProductCategory } from '@ebalangay/shared';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Select,
  Switch,
  useZodForm,
} from '@ebalangay/ui-web';
import type { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { SaveRow } from '@/components/save-row';
import { useSave } from '@/lib/use-save';

const formSchema = createCategoryInputSchema.pick({ name: true }).extend({
  parentId: createCategoryInputSchema.shape.parentId.unwrap(),
  isActive: createCategoryInputSchema.shape.isActive.unwrap(),
});
const MAIN = 'main';

/** Adds a category, or changes `category`. */
export function CategoryForm({
  storeId,
  category,
  parentId = null,
  mains,
  hasChildren,
  onSaved,
}: {
  storeId: string;
  category: ProductCategory | null;
  /** Where a new one starts out. */
  parentId?: string | null;
  mains: readonly ProductCategory[];
  /** Has subcategories of its own, so it can't become one. */
  hasChildren: boolean;
  onSaved: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  const form = useZodForm(formSchema, {
    defaultValues: {
      name: category?.name ?? '',
      parentId: category ? category.parentId : parentId,
      isActive: category?.isActive ?? true,
    },
  });
  const submit = (values: z.output<typeof formSchema>) =>
    saving.save(
      () =>
        category
          ? api.categories.update(storeId, category.id, values)
          : api.categories.create(storeId, values),
      onSaved,
    );

  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-4">
      <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('catalog.categories.name')}</FormLabel>
            <FormControl>
              <Input {...field} autoFocus maxLength={80} autoComplete="off" />
            </FormControl>
            <FormMessage translate={() => t('catalog.categories.nameRequired')} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="parentId"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('catalog.categories.parent')}</FormLabel>
            <FormControl>
              <Select
                value={field.value ?? MAIN}
                disabled={hasChildren}
                onValueChange={(v) => field.onChange(v === MAIN ? null : v)}
                options={[
                  { value: MAIN, label: t('catalog.categories.main') },
                  ...mains
                    .filter((c) => c.id !== category?.id)
                    .map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </FormControl>
            {hasChildren ? (
              <FormDescription>{t('catalog.categories.parentLocked')}</FormDescription>
            ) : null}
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-3">
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
              <FormLabel>{t('catalog.categories.shown')}</FormLabel>
            </div>
            <FormDescription>{t('catalog.categories.shownHint')}</FormDescription>
          </FormItem>
        )}
      />
      <SaveRow state={saving} label={t('catalog.categories.save')} />
    </AppForm>
  );
}
