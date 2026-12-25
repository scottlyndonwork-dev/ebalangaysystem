'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CreatePayoutAccountInput,
  createPayoutAccountInputSchema,
  normalizePhPhone,
  otpCodeSchema,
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
import { useMemo, useState } from 'react';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { FormError } from '@/components/code-form';
import { BANKS } from '@/lib/banks';
import { stepUpReason } from '@/lib/finance';
import { useErrorText } from '@/lib/use-error-text';

const fields = z.object({
  method: payoutMethodSchema,
  bankCode: z.string(),
  accountName: z.string(),
  accountNumber: z.string(),
  totpCode: z.string(),
});

function toInput({
  method,
  bankCode,
  accountName,
  accountNumber,
}: Omit<z.infer<typeof fields>, 'totpCode'>): CreatePayoutAccountInput {
  return method === 'bank'
    ? { method, bankCode, accountName, accountNumber }
    : { method, accountName, accountNumber: normalizePhPhone(accountNumber) };
}

/** One flat form for wallets and banks, checked with the same rules as the API. */
const formSchemaFor = (needsCode: boolean) =>
  fields.superRefine((v, ctx) => {
    const result = createPayoutAccountInputSchema.safeParse(toInput(v));
    for (const issue of result.error?.issues ?? []) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
    if (needsCode && !otpCodeSchema.safeParse(v.totpCode).success) {
      ctx.addIssue({ code: 'custom', path: ['totpCode'], message: 'Enter the 6-digit code' });
    }
  });

export function PayoutAccountForm({
  storeId,
  onAdded,
  needsCode = false,
}: {
  storeId: string;
  onAdded: () => void;
  /** Ask for the authenticator code, as the API does once the store is approved. */
  needsCode?: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const formSchema = useMemo(() => formSchemaFor(needsCode), [needsCode]);
  const form = useZodForm(formSchema, {
    defaultValues: {
      method: 'gcash',
      bankCode: '',
      accountName: '',
      accountNumber: '',
      totpCode: '',
    },
  });
  const isBank = useWatch({ control: form.control, name: 'method' }) === 'bank';

  const submit = async ({ totpCode, ...v }: z.output<typeof formSchema>) => {
    setError(null);
    try {
      await api.merchants.addPayoutAccount(storeId, {
        ...toInput(v),
        ...(needsCode ? { totpCode } : {}),
      });
      form.reset();
      onAdded();
    } catch (err) {
      form.setValue('totpCode', '');
      const refused = isApiClientError(err) && err.code === 'CONFLICT';
      const stepUp = stepUpReason(err);
      setError(
        refused
          ? t('apply.payout.refused')
          : stepUp === 'two_factor_required'
            ? t('finance.payouts.needsTwoStep')
            : stepUp
              ? t('finance.payouts.codeHint')
              : errorText(err),
      );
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
      {needsCode ? (
        <FormField
          control={form.control}
          name="totpCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('finance.payouts.code')}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="max-w-40 tracking-[0.3em] tabular-nums"
                />
              </FormControl>
              <FormMessage translate={() => t('finance.payouts.codeInvalid')} />
            </FormItem>
          )}
        />
      ) : null}
      <FormError>{error}</FormError>
      <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
        {t('apply.payout.add')}
      </Button>
    </AppForm>
  );
}
