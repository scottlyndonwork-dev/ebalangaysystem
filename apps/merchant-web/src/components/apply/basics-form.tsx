'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  businessTypeSchema,
  createMerchantInputSchema,
  type MerchantProfile,
  phPhoneTextSchema,
} from '@ebalangay/shared';
import {
  Button,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Select,
  Textarea,
  useZodForm,
} from '@ebalangay/ui-web';
import { useState } from 'react';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { FormError } from '@/components/code-form';
import { applyPath } from '@/lib/apply';
import { useErrorText } from '@/lib/use-error-text';
import { useGoTo } from '@/lib/use-go-to';
import { Optional, StepIntro } from './step-parts';

const basicsSchema = createMerchantInputSchema.omit({ location: true }).extend({
  phone: phPhoneTextSchema,
  email: z.union([z.literal(''), z.email().max(254)]),
  description: z.string().trim().max(1000),
  province: z.string().trim().min(1).max(100),
});

const TEXT_FIELDS = [
  { name: 'addressLine', key: 'address', max: 300, autoComplete: 'street-address' },
  { name: 'barangay', key: 'barangay', max: 100, autoComplete: 'off' },
  { name: 'city', key: 'city', max: 100, autoComplete: 'address-level2' },
  { name: 'province', key: 'province', max: 100, autoComplete: 'address-level1' },
] as const;

/** Saving without a store starts the application. */
export function BasicsForm({ store, phone }: { store: MerchantProfile | null; phone: string }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const goTo = useGoTo();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const form = useZodForm(basicsSchema, {
    defaultValues: {
      name: store?.name ?? '',
      businessType: store?.businessType,
      phone: phone.replace(/^\+63/, '0'),
      email: store?.email ?? '',
      description: store?.description ?? '',
      addressLine: store?.addressLine ?? '',
      barangay: store?.barangay ?? '',
      city: store?.city ?? 'Butuan City',
      province: store?.province ?? 'Agusan del Norte',
    },
  });

  const submit = async (v: z.output<typeof basicsSchema>) => {
    setError(null);
    try {
      const saved = store
        ? await api.merchants.update(store.id, { ...v, email: v.email || null })
        : await api.merchants.create({
            ...v,
            email: v.email || undefined,
            description: v.description || undefined,
          });
      goTo(applyPath(saved.id, 'documents'));
    } catch (err) {
      const tooMany = !store && isApiClientError(err) && err.code === 'CONFLICT';
      setError(tooMany ? t('apply.basics.tooMany') : errorText(err));
    }
  };

  const required = () => t('apply.basics.required');
  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col">
      <StepIntro title={t('apply.steps.basics')} hint={t('apply.basics.hint')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('apply.basics.name')}</FormLabel>
              <FormControl>
                <Input {...field} maxLength={120} autoComplete="organization" />
              </FormControl>
              <FormMessage translate={required} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="businessType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('apply.basics.type')}</FormLabel>
              <FormControl>
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={businessTypeSchema.options.map((value) => ({
                    value,
                    label: t(`businessType.${value}`),
                  }))}
                />
              </FormControl>
              <FormMessage translate={required} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('apply.basics.phone')}</FormLabel>
              <FormControl>
                <Input {...field} type="tel" autoComplete="tel" />
              </FormControl>
              <FormMessage translate={() => t('login.phoneInvalid')} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Optional>{t('apply.basics.email')}</Optional>
              </FormLabel>
              <FormControl>
                <Input {...field} type="email" autoComplete="email" />
              </FormControl>
              <FormMessage translate={() => t('apply.basics.emailInvalid')} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem className="sm:col-span-2">
              <FormLabel>
                <Optional>{t('apply.basics.description')}</Optional>
              </FormLabel>
              <FormControl>
                <Textarea {...field} maxLength={1000} />
              </FormControl>
            </FormItem>
          )}
        />
        {TEXT_FIELDS.map((f) => (
          <FormField
            key={f.name}
            control={form.control}
            name={f.name}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t(`apply.basics.${f.key}`)}</FormLabel>
                <FormControl>
                  <Input {...field} maxLength={f.max} autoComplete={f.autoComplete} />
                </FormControl>
                <FormMessage translate={required} />
              </FormItem>
            )}
          />
        ))}
      </div>
      <div className="mt-6 flex flex-col gap-4">
        <FormError>{error}</FormError>
        <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
          {t('apply.saveContinue')}
        </Button>
      </div>
    </AppForm>
  );
}
