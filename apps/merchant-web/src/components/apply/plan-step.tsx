'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos, type MerchantPlanCode, type MerchantPlanState } from '@ebalangay/shared';
import { Button } from '@ebalangay/ui-web';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { applyPath } from '@/lib/apply';
import { useErrorText } from '@/lib/use-error-text';
import { useGoTo } from '@/lib/use-go-to';
import { ContinueLink, StepIntro } from './step-parts';

export function PlanStep({ storeId, plan }: { storeId: string; plan: MerchantPlanState }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const goTo = useGoTo();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (code: MerchantPlanCode) => {
    setBusy(true);
    setError(null);
    try {
      await api.merchants.choosePlan(storeId, { plan: code });
      goTo(applyPath(storeId, 'status'));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col">
      <StepIntro title={t('apply.steps.plan')} hint={t('apply.plan.hint')} />
      <ul className="grid gap-4 sm:grid-cols-2">
        {plan.plans.map((p) => (
          <li key={p.code} className="flex flex-col gap-2 rounded-lg border p-4">
            <h3 className="font-semibold">{t(`apply.plan.${p.code}`)}</h3>
            <p className="text-lg font-semibold tabular-nums">
              {t('apply.plan.perMonth', { price: formatCentavos(p.priceCentavos) })}
            </p>
            <p className="text-sm text-muted-foreground">{t(`apply.plan.${p.code}Body`)}</p>
            {plan.current?.code === p.code ? (
              <p className="text-sm font-medium text-primary">{t('apply.plan.current')}</p>
            ) : (
              <Button className="self-start" disabled={busy} onClick={() => void choose(p.code)}>
                {t('apply.plan.choose')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <FormError>{error}</FormError>
      {plan.current ? <ContinueLink storeId={storeId} step="plan" /> : null}
    </div>
  );
}
