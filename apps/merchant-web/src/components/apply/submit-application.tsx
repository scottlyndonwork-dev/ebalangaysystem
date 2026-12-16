'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';

export function SubmitApplication({
  storeId,
  ready,
  again,
}: {
  storeId: string;
  ready: boolean;
  again: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.merchants.submitApplication(storeId);
      router.refresh();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <FormError>{error}</FormError>
      <Button className="self-start" disabled={!ready || busy} onClick={() => void send()}>
        {t(`apply.status.${again ? 'resend' : 'send'}`)}
      </Button>
    </div>
  );
}
