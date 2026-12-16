'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { TotpSetupResponse } from '@ebalangay/shared';
import { Button, Card } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useState } from 'react';
import { CodeForm } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';

type Step =
  { name: 'idle' } | { name: 'turnOff' } | (TotpSetupResponse & { name: 'turnOn'; qr: string });

export function TwoStepCard({ enabled, available }: { enabled: boolean; available: boolean }) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [step, setStep] = useState<Step>({ name: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = (next: Step) => {
    setError(null);
    setStep(next);
  };
  const start = async () => {
    setBusy(true);
    try {
      // Someone who just opened or joined a store needs a session that knows it.
      await api.auth.refreshCookie();
      const setup = await api.auth.totpSetup();
      go({ name: 'turnOn', ...setup, qr: await QRCode.toDataURL(setup.otpauthUrl) });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const submit = async (change: Promise<unknown>) => {
    await change;
    go({ name: 'idle' });
    router.refresh();
  };
  const cancel = (
    <Button variant="link" className="self-start px-0" onClick={() => go({ name: 'idle' })}>
      {t('common:actions.cancel')}
    </Button>
  );
  const status = enabled
    ? t('account.totpOn')
    : available
      ? t('account.totpOff')
      : t('account.totpStoresOnly');

  return (
    <Card className="p-5">
      <h2 className="font-semibold">{t('account.totpTitle')}</h2>
      <p className="mb-4 text-sm text-muted-foreground">{status}</p>
      {step.name === 'idle' && error ? (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {step.name === 'idle' && enabled ? (
        <Button variant="outline" onClick={() => go({ name: 'turnOff' })}>
          {t('account.totpStop')}
        </Button>
      ) : null}
      {step.name === 'idle' && !enabled && available ? (
        <Button disabled={busy} onClick={start}>
          {t('account.totpStart')}
        </Button>
      ) : null}
      {step.name === 'turnOn' ? (
        <div className="flex max-w-sm flex-col gap-4">
          <img src={step.qr} alt={t('account.totpQrAlt')} className="size-44 rounded-md border" />
          <p className="text-sm">
            {t('account.totpManual')}{' '}
            <code className="break-all font-mono font-semibold">{step.secret}</code>
          </p>
          <CodeForm
            hint={t('account.totpScan')}
            submitLabel={t('account.totpConfirm')}
            onCode={(code) => submit(api.auth.totpEnable(code))}
            onFailed={(err) => setError(errorText(err))}
            error={error}
          >
            {cancel}
          </CodeForm>
        </div>
      ) : null}
      {step.name === 'turnOff' ? (
        <div className="max-w-sm">
          <CodeForm
            hint={t('account.totpStopHint')}
            submitLabel={t('account.totpStop')}
            onCode={(code) => submit(api.auth.totpDisable(code))}
            onFailed={(err) => setError(errorText(err))}
            error={error}
          >
            {cancel}
          </CodeForm>
        </div>
      ) : null}
    </Card>
  );
}
