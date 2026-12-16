'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { newPasswordSchema } from '@ebalangay/shared';
import {
  Button,
  Card,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  useZodForm,
} from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { useErrorText } from '@/lib/use-error-text';

const schemaFor = (hasPassword: boolean) =>
  z.object({
    currentPassword: hasPassword ? z.string().min(1).max(256) : z.string(),
    newPassword: newPasswordSchema,
  });

export function PasswordCard({ hasPassword }: { hasPassword: boolean }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const form = useZodForm(schemaFor(hasPassword), {
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  const submit = async (v: { currentPassword: string; newPassword: string }) => {
    setResult(null);
    try {
      await api.me.setPassword({
        newPassword: v.newPassword,
        ...(hasPassword ? { currentPassword: v.currentPassword } : {}),
      });
      form.reset();
      setResult({ ok: true, text: t('account.saved') });
      router.refresh();
    } catch (err) {
      const wrong = isApiClientError(err) && err.status === 403;
      setResult({ ok: false, text: wrong ? t('account.currentWrong') : errorText(err) });
    }
  };
  return (
    <Card className="p-5">
      <h2 className="font-semibold">{t('account.passwordTitle')}</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        {hasPassword ? t('account.passwordSet') : t('account.passwordNone')}
      </p>
      <AppForm form={form} onSubmit={submit} className="flex max-w-sm flex-col gap-4">
        {hasPassword ? (
          <FormField
            control={form.control}
            name="currentPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('account.currentPassword')}</FormLabel>
                <FormControl>
                  <Input {...field} type="password" autoComplete="current-password" />
                </FormControl>
                <FormMessage translate={() => t('login.passwordRequired')} />
              </FormItem>
            )}
          />
        ) : null}
        <FormField
          control={form.control}
          name="newPassword"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('account.newPassword')}</FormLabel>
              <FormControl>
                <Input {...field} type="password" autoComplete="new-password" />
              </FormControl>
              {fieldState.error ? null : (
                <FormDescription>{t('account.newPasswordHint')}</FormDescription>
              )}
              <FormMessage translate={() => t('account.newPasswordHint')} />
            </FormItem>
          )}
        />
        {result ? (
          <p
            role={result.ok ? 'status' : 'alert'}
            className={result.ok ? 'text-sm text-primary' : 'text-sm text-danger'}
          >
            {result.text}
          </p>
        ) : null}
        <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
          {t('account.savePassword')}
        </Button>
      </AppForm>
    </Card>
  );
}
