'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos, type MerchantOrder, type OrderTimelineEntry } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';
import { formatClock, formatDateTime } from '@/lib/format';

export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t pt-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function OrderItems({ order: o }: { order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  return (
    <PanelSection title={t('orders.panel.items')}>
      <ul className="flex flex-col gap-2 text-sm">
        {o.items.map((i) => (
          <li key={i.id} className={cn('flex justify-between gap-3', i.removedAt && 'opacity-60')}>
            <div className="flex flex-col">
              <span className={cn('font-medium', i.removedAt && 'line-through')}>
                {i.quantity} × {i.name}
                {i.variantName ? ` (${i.variantName})` : ''}
              </span>
              {i.modifiers.length ? (
                <span className="text-muted-foreground">
                  {i.modifiers.map((m) => m.name).join(', ')}
                </span>
              ) : null}
              {i.notes ? (
                <span className="text-muted-foreground">
                  {t('orders.panel.itemNote', { note: i.notes })}
                </span>
              ) : null}
              {i.removedAt ? (
                <span className="text-xs font-medium">{t('orders.panel.removed')}</span>
              ) : null}
            </div>
            <span className="whitespace-nowrap">{formatCentavos(i.lineTotalCentavos)}</span>
          </li>
        ))}
      </ul>
      {o.notes ? (
        <p className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          <span className="font-medium">{t('orders.panel.orderNote')}: </span>
          {o.notes}
        </p>
      ) : null}
    </PanelSection>
  );
}

export function OrderCustomer({ order: o }: { order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  return (
    <PanelSection title={t('orders.panel.customer')}>
      {o.customerId ? (
        <p className="text-sm">
          <span className="font-medium">{o.customerFirstName ?? '—'}</span>
          {' · '}
          {t('orders.panel.orderCount', { count: o.customerOrderCount })}
        </p>
      ) : (
        <p className="text-sm">{t('orders.panel.walkIn')}</p>
      )}
      {o.gift ? (
        <div className="text-sm">
          <p>{t('orders.panel.gift', { name: o.gift.recipientName })}</p>
          {o.gift.message ? (
            <p className="text-muted-foreground">
              {t('orders.panel.giftMessage', { message: o.gift.message })}
            </p>
          ) : null}
        </div>
      ) : null}
    </PanelSection>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'font-semibold')}>
      <dt>{label}</dt>
      <dd className="whitespace-nowrap">{value}</dd>
    </div>
  );
}

export function OrderPayment({ order: o }: { order: MerchantOrder }) {
  const { t } = useTranslation(['merchant', 'orders']);
  const p = o.pricing;
  return (
    <PanelSection title={t('orders.panel.payment')}>
      <p className="text-sm">
        {t(`orders:paymentMethod.${o.paymentMethod}`)} ·{' '}
        {t(`orders.panel.paymentStatus.${o.paymentStatus}`)}
      </p>
      <dl className="flex flex-col gap-1 text-sm">
        <Row label={t('orders.panel.subtotal')} value={formatCentavos(p.subtotalCentavos)} />
        {p.discountCentavos > 0 ? (
          <Row
            label={
              o.voucherCode
                ? t('orders.panel.voucher', { code: o.voucherCode })
                : t('orders.panel.discount')
            }
            value={`−${formatCentavos(p.discountCentavos)}`}
          />
        ) : null}
        {p.deliveryFeeCentavos > 0 ? (
          <Row
            label={t('orders.panel.deliveryFee')}
            value={formatCentavos(p.deliveryFeeCentavos)}
          />
        ) : null}
        <Row label={t('orders.panel.total')} value={formatCentavos(p.totalCentavos)} />
        <Row
          label={t('orders.panel.commission')}
          value={`−${formatCentavos(o.commissionCentavos)}`}
        />
        <Row label={t('orders.panel.net')} value={formatCentavos(o.merchantNetCentavos)} strong />
      </dl>
    </PanelSection>
  );
}

export function OrderReplacements({ order: o }: { order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  if (!o.replacements.length) return null;
  const nameOf = (itemId: string) => o.items.find((i) => i.id === itemId)?.name ?? '';
  return (
    <PanelSection title={t('orders.panel.replacements')}>
      <ul className="flex flex-col gap-1 text-sm">
        {o.replacements.map((r) => (
          <li key={r.id} className="flex justify-between gap-3">
            <span>
              {nameOf(r.orderItemId)} → {r.quantity} × {r.name}
            </span>
            <span className="text-muted-foreground">
              {t(`orders.panel.replacementStatus.${r.status}`)}
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

function entryText(e: OrderTimelineEntry, t: Translate): string {
  if (e.kind === 'ready') return t('merchant:orders.panel.markedReady');
  if (e.kind === 'prep') {
    const update = t(`orders:prep.${e.prepUpdate}`);
    return e.etaMinutes === null
      ? t('merchant:orders.panel.prepSent', { update })
      : t('merchant:orders.panel.prepSentEta', { update, minutes: e.etaMinutes });
  }
  const what = `${t(`orders:status.${e.to}`)}, ${t(`merchant:orders.panel.by.${e.actor}`)}`;
  return e.reason ? `${what}: ${e.reason}` : what;
}

export function OrderTimelineList({
  entries,
  locale,
}: {
  entries: readonly OrderTimelineEntry[];
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  // Keys are built from the entry, so they can't be checked one by one here.
  const tx = t as unknown as Translate;
  return (
    <PanelSection title={t('orders.panel.timeline')}>
      <ol className="flex flex-col gap-1 text-sm">
        {entries.map((e, i) => (
          <li key={`${e.at}-${i}`} className="flex gap-3">
            <time dateTime={e.at} className="w-20 shrink-0 text-muted-foreground">
              {formatClock(e.at, locale)}
            </time>
            <span>{entryText(e, tx)}</span>
          </li>
        ))}
      </ol>
    </PanelSection>
  );
}

export const placedText = (o: MerchantOrder, locale: Locale) =>
  formatDateTime(o.placedAt ?? o.createdAt, locale);
