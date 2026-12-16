'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CreatePayoutAccountInput,
  createPayoutAccountInputSchema,
  normalizePhPhone,
  payoutMethodSchema,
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
  useZodForm,
} from '@ebalangay/ui-web';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { FormError } from '@/components/code-form';
import { BANKS } from '@/lib/banks';
import { useErrorText } from '@/lib/use-error-text';

const fields = z.object({
  method: payoutMethodSchema,
  bankCode: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
});

function toInput({
  method,
  bankCode,
  accountName,
  accountNumber,
}: z.infer<typeof fields>): CreatePayoutAccountInput {
  return method === 'bank'
    ? { method, bankCode, accountName, accountNumber }
    : { method, accountName, accountNumber: normalizePhPhone(accountNumber) };
}

/** One flat form for wallets and banks, checked with the same rules as the API. */
const formSchema = fields.superRefine((v, ctx) => {
  const result = createPayoutAccountInputSchema.safeParse(toInput(v));
  for (const issue of result.error?.issues ?? []) {
    ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  }
});

export function PayoutAccountForm({ storeId, onAdded }: { storeId: string; onAdded: () => void }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const form = useZodForm(formSchema, {
    defaultValues: { method: 'gcash', bankCode: '', accountName: '', accountNumber: '' },
  });
  const isBank = useWatch({ control: form.control, name: 'method' }) === 'bank';

  const submit = async (v: z.output<typeof formSchema>) => {
    setError(null);
    try {
      await api.merchants.addPayoutAccount(storeId, toInput(v));
      form.reset();
      onAdded();
    } catch (err) {
      const refused = isApiClientError(err) && err.code === 'CONFLICT';
      setError(refused ? t('apply.payout.refused') : errorText(err));
    }
  };

  return (
    <AppForm form={form} onSubmit={submit} className="flex max-w-sm flex-col gap-4">
      <FormField
        control={form.control}
        name="method"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('apply.payout.method')}</FormLabel>
            <FormControl>
              <Select
                value={field.value}
                onValueChange={(v) => {
                  field.onChange(v);
                  form.setValue('accountNumber', '');
                  form.clearErrors();
                }}
                options={payoutMethodSchema.options.map((value) => ({
                  value,
                  label: t(`apply.payout.methods.${value}`),
                }))}
              />
            </FormControl>
          </FormItem>
        )}
      />
      {isBank ? (
        <FormField
          control={form.control}
          name="bankCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('apply.payout.bank')}</FormLabel>
              <FormControl>
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={BANKS}
                  placeholder={t('apply.payout.chooseBank')}
                />
              </FormControl>
              <FormMessage translate={() => t('apply.payout.chooseBank')} />
            </FormItem>
          )}
        />
      ) : null}
      <FormField
        control={form.control}
        name="accountName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('apply.payout.name')}</FormLabel>
            <FormControl>
              <Input {...field} maxLength={100} autoComplete="off" />
            </FormControl>
            <FormMessage translate={() => t('apply.basics.required')} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="accountNumber"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{isBank ? t('apply.payout.number') : t('apply.payout.mobile')}</FormLabel>
            <FormControl>
              <Input {...field} inputMode="numeric" maxLength={40} autoComplete="off" />
            </FormControl>
            <FormMessage
              translate={() => (isBank ? t('apply.payout.numberInvalid') : t('login.phoneInvalid'))}
            />
          </FormItem>
        )}
      />
      <FormError>{error}</FormError>
      <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
        {t('apply.payout.add')}
      </Button>
    </AppForm>
  );
}
