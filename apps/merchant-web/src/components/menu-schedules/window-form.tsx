'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { ProductCategory } from '@ebalangay/shared';
import {
  Button,
  Checkbox,
  cn,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Label,
  Select,
  Switch,
  useZodForm,
} from '@ebalangay/ui-web';
import { useId } from 'react';
import { useWatch } from 'react-hook-form';
import { AppForm } from '@/components/app-form';
import { ProductPicker } from '@/components/product-picker';
import { SaveRow } from '@/components/save-row';
import { categoryTree } from '@/lib/catalog';
import { DAY_ORDER } from '@/lib/hours';
import {
  dayKey,
  PRESETS,
  toggleCategory,
  toWindowInput,
  type WindowForm as Values,
  windowFormSchema,
  type WindowProblem,
} from '@/lib/menu-schedules';
import { useSave } from '@/lib/use-save';

/** Adds a window, or changes the one made of `replaces`. */
export function WindowForm({
  storeId,
  replaces,
  values,
  categories,
  onSaved,
  onSettled,
}: {
  storeId: string;
  replaces: string[];
  values: Values;
  categories: readonly ProductCategory[];
  onSaved: () => void;
  /** Also after a failure: someone else may have changed the week. */
  onSettled: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  const form = useZodForm(windowFormSchema, { defaultValues: values });
  const [covers, startTime, endTime] = useWatch({
    control: form.control,
    name: ['covers', 'startTime', 'endTime'],
  });
  const problem = (message: string) => t(`schedules.errors.${message as WindowProblem}`);
  const submit = async (next: Values) => {
    await saving.save(
      () => api.menuSchedules.saveWindow(storeId, toWindowInput(next, replaces)),
      onSaved,
    );
    onSettled();
  };

  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-5">
      {replaces.length ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{t('schedules.presets.label')}</span>
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                form.setValue('name', t(`schedules.presets.${p.key}`));
                form.setValue('startTime', p.startTime);
                form.setValue('endTime', p.endTime);
              }}
            >
              {t(`schedules.presets.${p.key}`)}
            </Button>
          ))}
        </div>
      )}
      <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('schedules.name')}</FormLabel>
            <FormControl>
              <Input {...field} maxLength={80} autoComplete="off" />
            </FormControl>
            <FormMessage translate={problem} />
          </FormItem>
        )}
      />
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-4">
          {(['startTime', 'endTime'] as const).map((name) => (
            <FormField
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t(`schedules.${name}`)}</FormLabel>
                  <FormControl>
                    <Input {...field} type="time" className="w-36" />
                  </FormControl>
                  <FormMessage translate={problem} />
                </FormItem>
              )}
            />
          ))}
        </div>
        {startTime && endTime && endTime < startTime && endTime !== '00:00' ? (
          <p className="text-xs text-muted-foreground">{t('schedules.nextDay')}</p>
        ) : null}
      </div>
      <FormField
        control={form.control}
        name="days"
        render={({ field: { value, onChange } }) => (
          <FormItem>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t('schedules.days')}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-3">
                {DAY_ORDER.map((day) => (
                  <Tick
                    key={day}
                    label={t(`days.${dayKey(day)}`)}
                    checked={value.includes(day)}
                    onChange={(on) =>
                      onChange(DAY_ORDER.filter((d) => (d === day ? on : value.includes(d))))
                    }
                  />
                ))}
              </div>
            </fieldset>
            <FormMessage translate={problem} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="covers"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('schedules.covers.label')}</FormLabel>
            <FormControl>
              <Select
                value={field.value}
                onValueChange={field.onChange}
                options={(['some', 'all'] as const).map((value) => ({
                  value,
                  label: t(`schedules.covers.${value}`),
                }))}
              />
            </FormControl>
            <FormDescription>{t(`schedules.covers.${covers}Hint`)}</FormDescription>
            <FormMessage translate={problem} />
          </FormItem>
        )}
      />
      {covers === 'some' ? (
        <>
          <FormField
            control={form.control}
            name="categoryIds"
            render={({ field }) => (
              <CategoryTicks
                categories={categories}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
          <FormField
            control={form.control}
            name="products"
            render={({ field }) => (
              <ProductPicker storeId={storeId} value={field.value} onChange={field.onChange} />
            )}
          />
        </>
      ) : null}
      <FormField
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-3">
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
              <FormLabel>{t('schedules.isActive')}</FormLabel>
            </div>
            <FormDescription>{t('schedules.isActiveHint')}</FormDescription>
          </FormItem>
        )}
      />
      <SaveRow state={saving} label={t('schedules.save')} />
    </AppForm>
  );
}

function CategoryTicks({
  categories,
  value,
  onChange,
}: {
  categories: readonly ProductCategory[];
  value: readonly string[];
  onChange: (value: string[]) => void;
}) {
  const { t } = useTranslation('merchant');
  const tree = categoryTree(categories);
  if (!tree.length) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('schedules.categories')}</legend>
      <div className="flex max-h-56 flex-col gap-3 overflow-y-auto rounded-md border p-3">
        {tree.flatMap(({ category, children }) =>
          [category, ...children].map((c) => {
            const byParent = c.parentId !== null && value.includes(c.parentId);
            return (
              <Tick
                key={c.id}
                label={c.name}
                className={c.parentId ? 'ml-6' : ''}
                checked={byParent || value.includes(c.id)}
                disabled={byParent}
                onChange={(on) => onChange(toggleCategory(tree, value, c.id, on))}
              />
            );
          }),
        )}
      </div>
    </fieldset>
  );
}

function Tick({
  label,
  checked,
  disabled = false,
  className = '',
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  className?: string;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(on) => onChange(on === true)}
      />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}
