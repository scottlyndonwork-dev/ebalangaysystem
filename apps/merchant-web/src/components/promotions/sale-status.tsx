'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { FlashSaleStatus, MerchantFlashSale } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import { Countdown } from './countdown';

const STATUS_STYLE: Record<FlashSaleStatus, string> = {
  live: 'bg-accent-soft text-accent',
  scheduled: 'bg-muted',
  ended: 'bg-muted text-muted-foreground',
  cancelled: 'bg-danger-soft text-danger',
};

export function SaleStatus({ status }: { status: FlashSaleStatus }) {
  const { t } = useTranslation('merchant');
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_STYLE[status])}>
      {t(`promotions.discounts.status.${status}`)}
    </span>
  );
}

/** "Starts in" before, "Ends in" while live, nothing after. */
export function SaleCountdown({ sale }: { sale: MerchantFlashSale }) {
  const { t } = useTranslation('merchant');
  const k = 'promotions.time';
  if (sale.status === 'scheduled') {
    return (
      <Countdown
        until={sale.startsAt}
        label={(time) => t(`${k}.startsIn`, { time })}
        doneLabel={t(`${k}.starting`)}
      />
    );
  }
  if (sale.status === 'live') {
    return (
      <Countdown
        until={sale.endsAt}
        label={(time) => t(`${k}.endsIn`, { time })}
        doneLabel={t(`${k}.ending`)}
      />
    );
  }
  return null;
}
