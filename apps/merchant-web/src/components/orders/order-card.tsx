'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos, type MerchantOrder } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import { Bike } from 'lucide-react';
import { formatClock, formatDateTime } from '@/lib/format';
import { isLate, minutesSincePlaced, readyBy } from '@/lib/orders';

/** Type, payment and prep badges of an order; shared by the card and the order panel. */
export function OrderBadges({ order: o, locale }: { order: MerchantOrder; locale: Locale }) {
  const { t } = useTranslation(['merchant', 'orders']);
  const badges: { key: string; label: string; strong?: boolean }[] = [];
  if (o.type === 'scheduled' && o.scheduledFor) {
    badges.push({
      key: 'scheduled',
      label: t('orders.badges.scheduled', { time: formatDateTime(o.scheduledFor, locale) }),
      strong: true,
    });
  }
  if (o.type !== 'regular' && o.type !== 'scheduled') {
    badges.push({ key: o.type, label: t(`orders.badges.${o.type}`), strong: true });
  }
  if (o.gift && o.type !== 'gift') badges.push({ key: 'gift', label: t('orders.badges.gift') });
  badges.push({ key: 'pay', label: t(`orders:paymentMethod.${o.paymentMethod}`) });
  if (o.prepUpdate) badges.push({ key: 'prep', label: t(`orders:prep.${o.prepUpdate}`) });
  return (
    <ul className="flex flex-wrap gap-1">
      {badges.map((b) => (
        <li
          key={b.key}
          className={cn(
            'rounded-full px-2 py-0.5 text-xs font-medium',
            b.strong ? 'bg-accent-soft' : 'bg-muted text-muted-foreground',
          )}
        >
          {b.label}
        </li>
      ))}
    </ul>
  );
}

export function OrderCard({
  order: o,
  now,
  locale,
  onOpen,
}: {
  order: MerchantOrder;
  now: number;
  locale: Locale;
  onOpen: (order: MerchantOrder) => void;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  const minutes = minutesSincePlaced(o, now);
  const by = readyBy(o);
  const late = isLate(o, now);
  const items = o.items.filter((i) => !i.removedAt).reduce((n, i) => n + i.quantity, 0);
  return (
    <button
      type="button"
      onClick={() => onOpen(o)}
      aria-label={t('orders.board.open', { code: o.code })}
      data-order-id={o.id}
      className={cn(
        'flex w-full flex-col gap-2 rounded-lg border bg-background p-3 text-left text-sm shadow-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary',
        o.status === 'placed' && 'border-primary',
        late && 'border-destructive',
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="font-semibold">{o.code}</span>
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {minutes === 0 ? t('orders.board.justNow') : t('orders.board.placedAgo', { minutes })}
        </span>
      </span>
      <span className="flex items-center justify-between gap-2">
        <span>
          {o.customerFirstName ?? '—'} · {t('orders:itemCount', { count: items })}
        </span>
        <span className="font-medium">{formatCentavos(o.pricing.totalCentavos)}</span>
      </span>
      <OrderBadges order={o} locale={locale} />
      {by && !o.readyAt && o.status !== 'placed' ? (
        <span
          className={cn(
            'text-xs',
            late ? 'font-semibold text-destructive' : 'text-muted-foreground',
          )}
        >
          {late ? `${t('orders.board.late')} · ` : ''}
          {t('orders.board.readyBy', { time: formatClock(by, locale) })}
        </span>
      ) : null}
      {o.rider ? (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Bike className="size-3.5" aria-hidden />
          {o.rider.firstName}
        </span>
      ) : null}
    </button>
  );
}
