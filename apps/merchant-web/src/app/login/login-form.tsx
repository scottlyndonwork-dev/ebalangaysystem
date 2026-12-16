'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type LoginResponse,
  normalizePhPhone,
  otpCodeSchema,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useZodForm,
} from '@ebalangay/ui-web';
import { type ReactNode, useEffect, useState } from 'react';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { useErrorText } from '@/lib/use-error-text';

type Step =
  | { name: 'start' }
  | { name: 'code'; phone: string; resendAt: number }
  | { name: 'totp'; mfaToken: string };

const phoneForm = z.object({ phone: phPhoneTextSchema });
const codeForm = z.object({ code: otpCodeSchema });
const passwordForm = z.object({
  identifier: z
    .string()
    .transform(toIdentifier)
    .pipe(z.union([z.email(), phPhoneTextSchema])),
  password: z.string().min(1).max(256),
});

function toIdentifier(text: string): string {
  return text.includes('@') ? text.trim().toLowerCase() : normalizePhPhone(text);
}

export function LoginForm({ next }: { next: string }) {
  const { t } = useTranslation('merchant');
  const [step, setStep] = useState<Step>({ name: 'start' });

  const onResult = (res: LoginResponse) => {
    // A full load, so nothing cached from an earlier account survives.
    if (res.status === 'authenticated') window.location.assign(next);
    else setStep({ name: 'totp', mfaToken: res.mfaToken });
  };
  const restart = () => setStep({ name: 'start' });

  if (step.name === 'code') {
    return (
      <SmsCodeStep
        phone={step.phone}
        resendAt={step.resendAt}
        onResent={(resendAt) => setStep({ ...step, resendAt })}
        onResult={onResult}
        onBack={restart}
      />
    );
  }
  if (step.name === 'totp') {
    return <TotpStep mfaToken={step.mfaToken} onResult={onResult} onBack={restart} />;
  }
  return (
    <Tabs defaultValue="code">
      <TabsList>
        <TabsTrigger value="code">{t('login.byCode')}</TabsTrigger>
        <TabsTrigger value="password">{t('login.byPassword')}</TabsTrigger>
      </TabsList>
      <TabsContent value="code">
        <PhoneStep onSent={(phone, resendAt) => setStep({ name: 'code', phone, resendAt })} />
      </TabsContent>
      <TabsContent value="password">
        <PasswordStep onResult={onResult} />
      </TabsContent>
    </Tabs>
  );
}

function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

function PhoneStep({ onSent }: { onSent: (phone: string, resendAt: number) => void }) {
  const { t } = useTranslation(['merchant', 'auth']);
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const form = useZodForm(phoneForm, { defaultValues: { phone: '' } });

  const submit = async ({ phone }: z.output<typeof phoneForm>) => {
    setError(null);
    try {
      const res = await api.auth.requestOtp({ phone });
      onSent(phone, Date.now() + res.resendAfterSeconds * 1000);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-4">
      <FormField
        control={form.control}
        name="phone"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('auth:phoneLabel')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                type="tel"
                autoComplete="tel"
                placeholder={t('login.phonePlaceholder')}
              />
            </FormControl>
            <FormMessage translate={() => t('login.phoneInvalid')} />
          </FormItem>
        )}
      />
      <FormError>{error}</FormError>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        {t('auth:sendCode')}
      </Button>
    </AppForm>
  );
}

function PasswordStep({ onResult }: { onResult: (res: LoginResponse) => void }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const form = useZodForm(passwordForm, { defaultValues: { identifier: '', password: '' } });

  const submit = async (values: z.output<typeof passwordForm>) => {
    setError(null);
    try {
      onResult(await api.auth.login({ ...values, platform: 'merchant-web' }));
    } catch (err) {
      const wrong = isApiClientError(err) && err.status === 401;
      setError(wrong ? t('login.wrongPassword') : errorText(err));
    }
  };
  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-4">
      <FormField
        control={form.control}
        name="identifier"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('login.identifier')}</FormLabel>
            <FormControl>
              <Input {...field} autoComplete="username" autoCapitalize="none" />
            </FormControl>
            <FormMessage translate={() => t('login.identifierInvalid')} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="password"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('login.password')}</FormLabel>
            <FormControl>
              <Input {...field} type="password" autoComplete="current-password" />
            </FormControl>
            <FormMessage translate={() => t('login.passwordRequired')} />
          </FormItem>
        )}
      />
      <FormError>{error}</FormError>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        {t('login.signIn')}
      </Button>
      <p className="text-xs text-muted-foreground">{t('login.noPassword')}</p>
    </AppForm>
  );
}

function SmsCodeStep({
  phone,
  resendAt,
  onResent,
  onResult,
  onBack,
}: {
  phone: string;
  resendAt: number;
  onResent: (resendAt: number) => void;
  onResult: (res: LoginResponse) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation(['merchant', 'auth']);
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const seconds = useSecondsUntil(resendAt);

  const resend = async () => {
    setError(null);
    try {
      const res = await api.auth.requestOtp({ phone });
      onResent(Date.now() + res.resendAfterSeconds * 1000);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <CodeForm
      title={t('auth:otpTitle')}
      hint={t('auth:otpHint', { phone })}
      submitLabel={t('auth:verify')}
      onCode={async (code) => onResult(await api.auth.loginOtp({ phone, code }))}
      onFailed={(err) => setError(errorText(err))}
      error={error}
    >
      <div className="flex justify-between gap-2">
        <Button variant="link" className="px-0" onClick={onBack}>
          {t('login.changeNumber')}
        </Button>
        <Button variant="link" className="px-0" disabled={seconds > 0} onClick={resend}>
          {seconds > 0 ? t('auth:resendIn', { seconds }) : t('auth:resend')}
        </Button>
      </div>
    </CodeForm>
  );
}

function TotpStep({
  mfaToken,
  onResult,
  onBack,
}: {
  mfaToken: string;
  onResult: (res: LoginResponse) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation(['merchant', 'auth']);
  const api = useApiClient();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  return (
    <CodeForm
      title={t('login.totpTitle')}
      hint={t('login.totpHint')}
      submitLabel={t('login.signIn')}
      onCode={async (code) => onResult(await api.auth.loginTotp({ mfaToken, code }))}
      onFailed={(err) => setError(errorText(err))}
      error={error}
    >
      <Button variant="link" className="self-start px-0" onClick={onBack}>
        {t('login.startOver')}
      </Button>
    </CodeForm>
  );
}

function CodeForm({
  title,
  hint,
  submitLabel,
  onCode,
  onFailed,
  error,
  children,
}: {
  title: string;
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
        <h2 className="font-semibold">{title}</h2>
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

function useSecondsUntil(at: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((at - now) / 1000));
}
