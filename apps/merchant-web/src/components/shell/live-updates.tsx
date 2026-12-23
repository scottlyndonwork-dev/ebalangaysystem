'use client';
import {
  type ApiClient,
  type AppSocket,
  createSocket,
  queryKeys,
  SocketProvider,
  useApiClient,
  useSocketEvent,
  useSocketRoom,
} from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Rooms, SocketEvent } from '@ebalangay/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { armSoundUnlock, chime, notify } from '@/lib/order-alert';

const RETRY_MS = 30_000;

const LiveSocket = createContext<AppSocket | null>(null);

/** The live connection, or null while there is none (pages then poll). */
export const useLiveSocket = () => useContext(LiveSocket);

/** Renders `children` with socket hooks available, or nothing without a connection. */
export function WithSocket({ children }: { children: ReactNode }) {
  const socket = useLiveSocket();
  return socket ? <SocketProvider socket={socket}>{children}</SocketProvider> : null;
}

/**
 * Refetches what the page shows as soon as it changes elsewhere, and rings for new orders.
 * Without a connection, pages poll instead.
 */
export function LiveUpdates({
  url,
  storeId,
  orderAlerts,
  children,
}: {
  /** Null: no live updates in this deployment. */
  url: string | null;
  storeId: string;
  /** The person handles orders: play the sound and show notifications. */
  orderAlerts: boolean;
  children: ReactNode;
}) {
  const api = useApiClient();
  const [socket, setSocket] = useState<AppSocket | null>(null);

  useEffect(() => {
    if (!url) return;
    const { live, close } = openSocket(url, api);
    setSocket(live);
    return () => {
      close();
      setSocket(null);
    };
  }, [url, api]);

  useEffect(() => {
    if (orderAlerts) armSoundUnlock();
  }, [orderAlerts]);

  return (
    <LiveSocket.Provider value={socket}>
      {socket ? (
        <SocketProvider socket={socket}>
          <StoreEvents storeId={storeId} orderAlerts={orderAlerts} />
        </SocketProvider>
      ) : null}
      {children}
    </LiveSocket.Provider>
  );
}

function openSocket(url: string, api: ApiClient) {
  // Session cookies belong to this site, not to the API's address: use a one-minute token.
  const live = createSocket({
    url,
    getToken: () => api.auth.socketToken().then((r) => r.token),
  });
  let retry: ReturnType<typeof setTimeout> | undefined;
  live.on('connect_error', () => {
    // Network failures retry by themselves; a refused sign-in does not.
    if (live.active) return;
    clearTimeout(retry);
    retry = setTimeout(() => live.connect(), RETRY_MS);
  });
  return {
    live,
    close: () => {
      clearTimeout(retry);
      live.disconnect();
    },
  };
}

function StoreEvents({ storeId, orderAlerts }: { storeId: string; orderAlerts: boolean }) {
  const { t } = useTranslation('merchant');
  const qc = useQueryClient();
  const orderHref = (orderId: string) => `/s/${storeId}/orders?order=${orderId}`;
  useSocketRoom(Rooms.merchant(storeId), undefined, ({ first }) => {
    // An order placed while the page was loading sent its event before we were listening.
    if (first) void qc.invalidateQueries({ queryKey: queryKeys.orders.lists() });
    // Lets the browser tests wait until events can arrive.
    document.documentElement.dataset.liveRoom = 'joined';
  });
  useSocketEvent(SocketEvent.STORE_UPDATED);
  useSocketEvent(SocketEvent.PRODUCT_UPDATED);
  useSocketEvent(SocketEvent.CATALOG_CHANGED);
  useSocketEvent(SocketEvent.MERCHANT_MENU_CHANGED);
  useSocketEvent(SocketEvent.MERCHANT_NEW_ORDER, (e) => {
    if (!orderAlerts) return;
    chime();
    notify(
      t('orders.alerts.newOrder', { code: e.data.code }),
      t('orders.alerts.newOrderBody', { count: e.data.itemCount }),
      orderHref(e.data.orderId),
      `order-${e.data.orderId}`,
    );
  });
  useSocketEvent(SocketEvent.MERCHANT_ORDER_RELEASED, (e) => {
    if (!orderAlerts) return;
    chime();
    notify(
      t('orders.alerts.released', { code: e.data.code }),
      t('orders.alerts.releasedBody'),
      orderHref(e.data.orderId),
      `released-${e.data.orderId}`,
    );
  });
  useSocketEvent(SocketEvent.MERCHANT_ORDER_CANCELLED);
  useSocketEvent(SocketEvent.ORDER_UPDATED);
  useSocketEvent(SocketEvent.ORDER_PREP_UPDATED);
  useSocketEvent(SocketEvent.NOTIFICATION_CREATED);
  return null;
}
