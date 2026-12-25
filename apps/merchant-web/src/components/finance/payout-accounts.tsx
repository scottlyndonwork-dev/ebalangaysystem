'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { otpCodeSchema, type PayoutAccount } from '@ebalangay/shared';
import { Button, Input, Label } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { PayoutAccountForm } from '@/components/store/payout-account-form';
import { bankName } from '@/lib/banks';
import { stepUpReason } from '@/lib/finance';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Pill } from './parts';

type Change = { kind: 'default' | 'remove'; account: PayoutAccount };

/**
 * Where settlements go. Only the owner changes them, and once the store is approved each change
 * needs a fresh code from their authenticator app (the API checks it too).
 */
export function PayoutAccounts({
  storeId,
  locale,
  accounts,
  isOwner,
  needsCode,
  twoStepOn,
}: {
  storeId: string;
  locale: Locale;
  accounts: readonly PayoutAccount[];
  isOwner: boolean;
  needsCode: boolean;
  twoStepOn: boolean;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const k = 'finance.payouts';
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [adding, setAdding] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const canEdit = isOwner && (!needsCode || twoStepOn);

  const labelOf = (a: PayoutAccount) => {
    const to = a.method === 'bank' ? bankName(a.bankCode) : t(`apply.payout.methods.${a.method}`);
    return `${to} •••• ${a.accountLast4}`;
  };

  const apply = useMutation({
    mutationFn: async ({ kind, account }: Change): Promise<void> => {
      const input = needsCode ? { totpCode: code } : {};
      if (kind === 'default')
        await api.merchants.setDefaultPayoutAccount(storeId, account.id, input);
      else await api.merchants.removePayoutAccount(storeId, account.id, input);
    },
    onSuccess: (_, { kind }) => {
      setChange(null);
      setDone(t(kind === 'default' ? `${k}.madeMain` : `${k}.removed`));
      router.refresh();
    },
    onError: () => setCode(''),
  });

  const changeError = (err: unknown) => {
    const reason = stepUpReason(err);
    if (reason === 'two_factor_required') return t(`${k}.needsTwoStep`);
    if (reason) return t(`${k}.codeHint`);
    return errorText(err);
  };

  const submitChange = () => {
    if (!change) return;
    if (needsCode && !otpCodeSchema.safeParse(code).success) {
      setCodeError(true);
      return;
    }
    apply.mutate(change);
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
      {done ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {done}
        </p>
      ) : null}
      {!isOwner ? (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">{t(`${k}.ownerOnly`)}</p>
      ) : !canEdit ? (
        <div className="flex flex-col items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm">
          <span>{t(`${k}.needsTwoStep`)}</span>
          <Link href="/account" className="font-medium text-primary hover:underline">
            {t(`${k}.turnOn`)}
          </Link>
        </div>
      ) : null}

      {accounts.length ? (
        <ul className="flex flex-col gap-2">
          {accounts.map((a) => {
            const cooling = new Date(a.usableFrom).getTime() > now;
            return (
              <li
                key={a.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm"
              >
                <span className="font-medium">{labelOf(a)}</span>
                <span className="text-muted-foreground">{a.accountName}</span>
                {a.isDefault ? <Pill tone="good">{t('apply.payout.main')}</Pill> : null}
                {cooling ? (
                  <Pill tone="waiting">
                    {t(`${k}.coolingUntil`, { date: formatDate(a.usableFrom, locale) })}
                  </Pill>
                ) : null}
                {canEdit ? (
                  <div className="ml-auto flex gap-1">
                    {a.isDefault ? null : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          apply.reset();
                          setCode('');
                          setCodeError(false);
                          setChange({ kind: 'default', account: a });
                        }}
                      >
                        {t(`${k}.makeMain`)}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        apply.reset();
                        setCode('');
                        setCodeError(false);
                        setChange({ kind: 'remove', account: a });
                      }}
                    >
                      {t('apply.payout.remove')}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${k}.empty`)}</p>
      )}

      {canEdit ? (
        adding ? (
          <PayoutAccountForm
            storeId={storeId}
            needsCode={needsCode}
            onAdded={() => {
              setAdding(false);
              setDone(t(`${k}.added`));
              router.refresh();
            }}
          />
        ) : (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              setDone(null);
              setAdding(true);
            }}
          >
            {t(accounts.length ? 'apply.payout.addAnother' : 'apply.payout.add')}
          </Button>
        )
      ) : null}

      {change ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setChange(null);
          }}
          title={t(change.kind === 'default' ? `${k}.makeMainTitle` : 'apply.payout.removeTitle')}
          submitLabel={t(change.kind === 'default' ? `${k}.makeMain` : 'apply.payout.remove')}
          destructive={change.kind === 'remove'}
          busy={apply.isPending}
          error={apply.error ? changeError(apply.error) : null}
          onSubmit={submitChange}
        >
          <p className="text-sm">
            {t(change.kind === 'default' ? `${k}.makeMainBody` : `${k}.removeBody`, {
              account: labelOf(change.account),
            })}
          </p>
          {needsCode ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="payout-code">{t(`${k}.code`)}</Label>
              <Input
                id="payout-code"
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="max-w-40 tracking-[0.3em] tabular-nums"
                value={code}
                aria-invalid={codeError || undefined}
                aria-describedby="payout-code-hint"
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ''));
                  setCodeError(false);
                }}
              />
              <span
                id="payout-code-hint"
                className={codeError ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}
              >
                {t(codeError ? `${k}.codeInvalid` : `${k}.codeHint`)}
              </span>
            </div>
          ) : null}
        </ActionDialog>
      ) : null}
    </div>
  );
}
