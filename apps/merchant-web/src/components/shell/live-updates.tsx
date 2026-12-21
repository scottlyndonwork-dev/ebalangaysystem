'use client';
import {
  type ApiClient,
  type AppSocket,
  createSocket,
  SocketProvider,
  useApiClient,
  useSocketEvent,
  useSocketRoom,
} from '@ebalangay/api-client';
import { Rooms, SocketEvent } from '@ebalangay/shared';
import { useEffect, useState } from 'react';

const RETRY_MS = 30_000;

/** Refetches what this page shows as soon as it changes elsewhere. Without a connection, polling goes on. */
export function LiveUpdates({ url, storeId }: { url: string; storeId: string }) {
  const api = useApiClient();
  const [socket, setSocket] = useState<AppSocket | null>(null);

  useEffect(() => {
    const { live, close } = openSocket(url, api);
    setSocket(live);
    return () => {
      close();
      setSocket(null);
    };
  }, [url, api]);

  if (!socket) return null;
  return (
    <SocketProvider socket={socket}>
      <StoreEvents storeId={storeId} />
    </SocketProvider>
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

function StoreEvents({ storeId }: { storeId: string }) {
  useSocketRoom(Rooms.merchant(storeId));
  useSocketEvent(SocketEvent.STORE_UPDATED);
  useSocketEvent(SocketEvent.PRODUCT_UPDATED);
  useSocketEvent(SocketEvent.CATALOG_CHANGED);
  useSocketEvent(SocketEvent.MERCHANT_MENU_CHANGED);
  useSocketEvent(SocketEvent.MERCHANT_NEW_ORDER);
  useSocketEvent(SocketEvent.ORDER_UPDATED);
  useSocketEvent(SocketEvent.NOTIFICATION_CREATED);
  return null;
}
