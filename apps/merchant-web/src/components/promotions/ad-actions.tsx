'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { AdCampaign } from '@ebalangay/shared';
import { Button } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { canLaunch, canPause, isOver } from '@/lib/ads';
import { adPath } from '@/lib/promotions';
import { useErrorText } from '@/lib/use-error-text';

type Action = 'activate' | 'pause' | 'end';

/** Launch or resume, pause, edit and end one ad. */
export function AdActions({
  storeId,
  ad,
  balanceCentavos,
  onChanged,
  onError,
  size = 'sm',
  showEdit = true,
}: {
  storeId: string;
  ad: AdCampaign;
  /** Null when the visitor may not see the balance. */
  balanceCentavos: number | null;
  onChanged: (ad: AdCampaign, message: string) => void;
  onError: (message: string) => void;
  size?: 'sm' | 'default';
  showEdit?: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [ending, setEnding] = useState(false);
  const k = 'promotions.ads';

  const run = useMutation({
    mutationFn: (action: Action) =>
      action === 'activate'
        ? api.adCampaigns.activate(storeId, ad.id)
        : action === 'pause'
          ? api.adCampaigns.pause(storeId, ad.id)
          : api.adCampaigns.end(storeId, ad.id),
    onSuccess: (next, action) => {
      setEnding(false);
      const done = { activate: 'launched', pause: 'pausedDone', end: 'endedDone' } as const;
      onChanged(next, t(`${k}.${done[action]}`, { name: next.name }));
    },
    onError: (err, action) => {
      if (action !== 'end') onError(errorText(err));
    },
  });

  // The API refuses these too; saying why here beats a generic conflict message.
  const launch = () => {
    if (ad.stats.spentCentavos + ad.bidCentavos > ad.budgetCentavos) {
      onError(t(`${k}.pausedReason.budget`));
    } else if (balanceCentavos !== null && balanceCentavos < ad.bidCentavos) {
      onError(t(`${k}.balanceLow`));
    } else run.mutate('activate');
  };

  if (isOver(ad.status)) return null;
  const named = { name: ad.name };
  return (
    <div className="flex flex-wrap gap-2">
      {canLaunch(ad.status) ? (
        <Button
          size={size}
          aria-label={t(ad.status === 'draft' ? `${k}.launchNamed` : `${k}.resumeNamed`, named)}
          disabled={run.isPending}
          onClick={launch}
        >
          {t(ad.status === 'draft' ? `${k}.launch` : `${k}.resume`)}
        </Button>
      ) : null}
      {canPause(ad.status) ? (
        <Button
          size={size}
          variant="outline"
          aria-label={t(`${k}.pauseNamed`, named)}
          disabled={run.isPending}
          onClick={() => run.mutate('pause')}
        >
          {t(`${k}.pause`)}
        </Button>
      ) : null}
      {showEdit ? (
        <Button size={size} variant="outline" asChild>
          <Link href={adPath(storeId, ad.id, true)} aria-label={t(`${k}.editNamed`, named)}>
            {t(`${k}.edit`)}
          </Link>
        </Button>
      ) : null}
      <Button
        size={size}
        variant="outline"
        aria-label={t(`${k}.endNamed`, named)}
        disabled={run.isPending}
        onClick={() => {
          run.reset();
          setEnding(true);
        }}
      >
        {t(`${k}.end`)}
      </Button>
      {ending ? (
        <ActionDialog
          open
          onOpenChange={setEnding}
          title={t(`${k}.endTitle`, named)}
          submitLabel={t(`${k}.end`)}
          destructive
          busy={run.isPending}
          error={run.error ? errorText(run.error) : null}
          onSubmit={() => run.mutate('end')}
        >
          <p className="text-sm">{t(`${k}.endBody`)}</p>
        </ActionDialog>
      ) : null}
    </div>
  );
}
