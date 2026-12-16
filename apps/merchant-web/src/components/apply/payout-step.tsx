'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { PayoutAccount } from '@ebalangay/shared';
import { Button, ConfirmDialog } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { PayoutAccountForm } from '@/components/store/payout-account-form';
import { bankName } from '@/lib/banks';
import { useErrorText } from '@/lib/use-error-text';
import { ContinueLink, StepIntro } from './step-parts';

export function PayoutStep({
  storeId,
  accounts,
}: {
  storeId: string;
  accounts: readonly PayoutAccount[];
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async (id: string) => {
    setError(null);
    try {
      await api.merchants.removePayoutAccount(storeId, id);
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const labelOf = (a: PayoutAccount) => {
    const to = a.method === 'bank' ? bankName(a.bankCode) : t(`apply.payout.methods.${a.method}`);
    return `${to} •••• ${a.accountLast4}`;
  };

  return (
    <div className="flex flex-col">
      <StepIntro title={t('apply.steps.payout')} hint={t('apply.payout.hint')} />
      {accounts.length ? (
        <ul className="mb-4 flex flex-col gap-2">
          {accounts.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm"
            >
              <span className="font-medium">{labelOf(a)}</span>
              <span className="text-muted-foreground">{a.accountName}</span>
              {a.isDefault ? (
                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium">
                  {t('apply.payout.main')}
                </span>
              ) : null}
              <ConfirmDialog
                trigger={
                  <Button variant="ghost" size="sm" className="ml-auto">
                    {t('apply.payout.remove')}
                  </Button>
                }
                title={t('apply.payout.removeTitle')}
                description={labelOf(a)}
                confirmLabel={t('apply.payout.remove')}
                cancelLabel={t('common:actions.cancel')}
                destructive
                onConfirm={() => remove(a.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <FormError>{error}</FormError>
      {adding || !accounts.length ? (
        <PayoutAccountForm
          storeId={storeId}
          onAdded={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      ) : (
        <Button variant="outline" className="self-start" onClick={() => setAdding(true)}>
          {t('apply.payout.addAnother')}
        </Button>
      )}
      <ContinueLink storeId={storeId} step="payout" secondary={!accounts.length} />
    </div>
  );
}
