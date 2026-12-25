'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { AdCampaign, AdCampaignStatus } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import { waitingToStart } from '@/lib/ads';
import { formatDateTime } from '@/lib/format';

const STATUS_STYLE: Record<AdCampaignStatus, string> = {
  active: 'bg-accent-soft text-accent',
  draft: 'bg-muted',
  paused: 'bg-muted',
  ended: 'bg-muted text-muted-foreground',
  stopped: 'bg-danger-soft text-danger',
};

export function AdStatus({ status }: { status: AdCampaignStatus }) {
  const { t } = useTranslation('merchant');
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_STYLE[status])}>
      {t(`promotions.ads.status.${status}`)}
    </span>
  );
}

/** One line on why the ad is in its state: paused why, stopped why, or when it starts. */
export function AdStatusNote({ ad, locale }: { ad: AdCampaign; locale: Locale }) {
  const { t } = useTranslation('merchant');
  const k = 'promotions.ads';
  let text: string | null = null;
  if (ad.status === 'paused' && ad.pausedReason) text = t(`${k}.pausedReason.${ad.pausedReason}`);
  else if (ad.status === 'stopped' && ad.adminNote) {
    text = t(`${k}.stoppedNote`, { note: ad.adminNote });
  } else if (waitingToStart(ad)) {
    text = t(`${k}.startsAt`, { time: formatDateTime(ad.startsAt, locale) });
  }
  return text ? <span className="text-xs text-muted-foreground">{text}</span> : null;
}
