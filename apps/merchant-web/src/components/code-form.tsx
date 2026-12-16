'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { otpCodeSchema } from '@ebalangay/shared';
import {
  Button,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  useZodForm,
} from '@ebalangay/ui-web';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { AppForm } from './app-form';

const codeForm = z.object({ code: otpCodeSchema });

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

/** One 6-digit code: SMS or authenticator app. */
export function CodeForm({
  title,
  hint,
  submitLabel,
  onCode,
  onFailed,
  error,
  children,
}: {
  title?: string;
  hint: string;
  submitLabel: string;
  onCode: (code: string) => Promise<void>;
  onFailed: (err: unknown) => void;
  error: string | null;
  children: ReactNode;
}) {
  const { t } = useTranslation(['merchant', 'auth']);
  const form = useZodForm(codeForm, { defaultValues: { code: '' } });
  const submit = async ({ code }: z.output<typeof codeForm>) => {
    try {
      await onCode(code);
    } catch (err) {
      form.reset();
      onFailed(err);
    }
  };
  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-4">
      <div>
        {title ? <h2 className="font-semibold">{title}</h2> : null}
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <FormField
        control={form.control}
        name="code"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('auth:otpLabel')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="text-center text-lg tracking-[0.5em] tabular-nums"
              />
            </FormControl>
            <FormMessage translate={() => t('login.codeInvalid')} />
          </FormItem>
        )}
      />
      <FormError>{error}</FormError>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        {submitLabel}
      </Button>
      {children}
    </AppForm>
  );
}
