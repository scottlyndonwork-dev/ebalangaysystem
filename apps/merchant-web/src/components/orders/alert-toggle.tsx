'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import { BellRing, Volume2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { alertState, enableAlerts, serverAlertState, subscribeAlerts } from '@/lib/order-alert';

/** Turns on the new-order sound and browser notifications. */
export function AlertToggle() {
  const { t } = useTranslation('merchant');
  const s = useSyncExternalStore(subscribeAlerts, alertState, serverAlertState);
  const ready = s.sound && s.notifications !== 'default';
  return (
    <div className="flex flex-col items-end gap-1">
      {ready ? (
        <p
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground"
          role="status"
        >
          <Volume2 className="size-4" aria-hidden />
          {t('orders.alerts.on')}
        </p>
      ) : (
        <Button variant="outline" size="sm" onClick={() => void enableAlerts()}>
          <BellRing className="size-4" aria-hidden />
          {t('orders.alerts.turnOn')}
        </Button>
      )}
      {s.notifications === 'denied' ? (
        <p className="max-w-xs text-right text-xs text-muted-foreground">
          {t('orders.alerts.blocked')}
        </p>
      ) : null}
    </div>
  );
}
