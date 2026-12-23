'use client';
import { queryKeys, useApiClient, useSocketEvent, useSocketRoom } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  isTerminalStatus,
  type LatLng,
  type MerchantOrder,
  Rooms,
  SocketEvent,
} from '@ebalangay/shared';
import { LiveMap, type LiveMapPoint } from '@ebalangay/ui-web';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useLiveSocket, WithSocket } from '@/components/shell/live-updates';
import { formatClock } from '@/lib/format';
import { PanelSection } from './order-details';

const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
const POLL_MS = 15_000;

interface Seen extends LatLng {
  at: string;
}

/** Follows the order room for rider.location while the panel is open. */
function RiderFeed({ orderId, onMove }: { orderId: string; onMove: (s: Seen) => void }) {
  useSocketRoom(Rooms.order(orderId));
  useSocketEvent(SocketEvent.RIDER_LOCATION, (e) => {
    if (e.data.orderId === orderId) onMove({ lat: e.data.lat, lng: e.data.lng, at: e.occurredAt });
  });
  return null;
}

export function OrderRider({
  storeId,
  order: o,
  store,
  locale,
}: {
  storeId: string;
  order: MerchantOrder;
  /** Where the store is, for the map. */
  store: LatLng;
  locale: Locale;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const live = useLiveSocket();
  const [moved, setMoved] = useState<Seen | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const tracking = !!o.rider && !isTerminalStatus(o.status);
  const last = useQuery({
    queryKey: queryKeys.orders.riderLocation(o.id),
    queryFn: ({ signal }) => api.merchantOrders.riderLocation(storeId, o.id, signal),
    enabled: tracking,
    refetchInterval: live ? false : POLL_MS,
  });
  const fetched = last.data?.location;
  // Whichever is newer: the last fetch or the last live ping.
  const seen = useMemo<Seen | null>(
    () =>
      moved && (!fetched || moved.at > fetched.updatedAt)
        ? moved
        : fetched
          ? { lat: fetched.lat, lng: fetched.lng, at: fetched.updatedAt }
          : null,
    [moved, fetched],
  );

  const dropoff = o.deliveryAddress;
  const points = useMemo<LiveMapPoint[]>(() => {
    const out: LiveMapPoint[] = [
      { id: 'store', position: store, label: t('orders.panel.pins.store'), glyph: 'S' },
    ];
    if (dropoff) {
      out.push({
        id: 'customer',
        position: dropoff.location,
        label: t('orders.panel.pins.customer'),
        glyph: 'C',
      });
    }
    if (seen) {
      out.push({
        id: 'rider',
        position: { lat: seen.lat, lng: seen.lng },
        label: t('orders.panel.pins.rider'),
        glyph: 'R',
      });
    }
    return out;
  }, [store, dropoff, seen, t]);

  if (o.type === 'pos') return null;
  const eta = last.data?.etaAt ?? o.etaAt;
  return (
    <PanelSection title={t('orders.panel.rider')}>
      {o.rider ? (
        <p className="text-sm">
          <span className="font-medium">{o.rider.firstName}</span>
          {' · '}
          {t(`orders.panel.vehicle.${o.rider.vehicleType}`)}
          {o.rider.plateNumber ? ` · ${o.rider.plateNumber}` : ''}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('orders.panel.noRider')}</p>
      )}
      {tracking ? (
        <>
          {eta ? (
            <p className="text-sm">{t('orders.panel.eta', { time: formatClock(eta, locale) })}</p>
          ) : null}
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {seen
              ? t('orders.panel.lastSeen', { time: formatClock(seen.at, locale) })
              : t('orders.panel.noLocation')}
          </p>
          {MAPS_KEY && !mapFailed ? (
            <LiveMap
              apiKey={MAPS_KEY}
              points={points}
              label={t('orders.panel.map')}
              onFailed={() => setMapFailed(true)}
            />
          ) : null}
          <WithSocket>
            <RiderFeed orderId={o.id} onMove={setMoved} />
          </WithSocket>
        </>
      ) : null}
    </PanelSection>
  );
}
