'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  canMarkReady,
  canOfferReplacement,
  canSendPrepUpdate,
  canStoreCancel,
  formatCentavos,
  hasDeliveryReceipt,
  type MerchantOrder,
  PrepUpdate,
  type PrepUpdate as PrepUpdateValue,
} from '@ebalangay/shared';
import { Button, Dialog, downloadBlob, Input, Label, Select, Textarea } from '@ebalangay/ui-web';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';

const REASONS = ['busy', 'out_of_stock', 'closing', 'other'] as const;
type Reason = (typeof REASONS)[number];

type Done = (message: string) => void;

/** Keeps the open order and the board in step after any action. */
function useOrderSaved() {
  const qc = useQueryClient();
  return (o: MerchantOrder) => {
    qc.setQueryData(queryKeys.orders.detail(o.id), o);
    // The timeline sits under the detail key.
    void qc.invalidateQueries({ queryKey: queryKeys.orders.timeline(o.id) });
    void qc.invalidateQueries({ queryKey: queryKeys.orders.lists() });
  };
}

function ActionDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  destructive,
  busy,
  error,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  destructive?: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('merchant');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      closeLabel={t('orders.panel.close')}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {error ? <FormError>{error}</FormError> : null}
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy}>
          {submitLabel}
        </Button>
      </form>
    </Dialog>
  );
}

function ReasonFields({
  reason,
  setReason,
  other,
  setOther,
}: {
  reason: Reason;
  setReason: (r: Reason) => void;
  other: string;
  setOther: (s: string) => void;
}) {
  const { t } = useTranslation('merchant');
  const id = useId();
  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-r`}>{t('orders.actions.reason')}</Label>
        <Select
          id={`${id}-r`}
          value={reason}
          onValueChange={(v) => setReason(v as Reason)}
          options={REASONS.map((r) => ({ value: r, label: t(`orders.actions.reasons.${r}`) }))}
        />
      </div>
      {reason === 'other' ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-o`}>{t('orders.actions.otherReason')}</Label>
          <Textarea
            id={`${id}-o`}
            value={other}
            maxLength={300}
            rows={2}
            required
            onChange={(e) => setOther(e.target.value)}
          />
        </div>
      ) : null}
    </>
  );
}

function useReason() {
  const { t } = useTranslation('merchant');
  const [reason, setReason] = useState<Reason>('busy');
  const [other, setOther] = useState('');
  const text = reason === 'other' ? other.trim() : t(`orders.actions.reasons.${reason}`);
  return { fields: { reason, setReason, other, setOther }, text };
}

function AcceptAction({
  storeId,
  order: o,
  done,
}: {
  storeId: string;
  order: MerchantOrder;
  done: Done;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saved = useOrderSaved();
  const errorText = useErrorText();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState('');
  const suggestion = useQuery({
    queryKey: [...queryKeys.orders.detail(o.id), 'prep-suggestion'],
    queryFn: ({ signal }) => api.merchantOrders.prepSuggestion(storeId, o.id, signal),
    enabled: open,
  });
  const value = minutes || String(suggestion.data?.minutes ?? '');
  const accept = useMutation({
    mutationFn: () =>
      api.merchantOrders.accept(storeId, o.id, {
        version: o.version,
        ...(value ? { prepTimeMinutes: Number(value) } : {}),
      }),
    onSuccess: (next) => {
      saved(next);
      setOpen(false);
      done(t('orders.actions.done.accepted', { code: o.code }));
    },
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('orders.actions.accept')}</Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={t('orders.actions.acceptTitle', { code: o.code })}
        submitLabel={t('orders.actions.accept')}
        busy={accept.isPending}
        error={accept.error ? errorText(accept.error) : null}
        onSubmit={() => accept.mutate()}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={id}>{t('orders.actions.prepTime')}</Label>
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={1}
            max={240}
            required
            value={value}
            onChange={(e) => setMinutes(e.target.value)}
            className="w-32"
          />
          {suggestion.data ? (
            <p className="text-sm text-muted-foreground">
              {t(
                suggestion.data.basedOnHistory
                  ? 'orders.actions.suggested'
                  : 'orders.actions.suggestedDefault',
                { minutes: suggestion.data.minutes },
              )}
            </p>
          ) : null}
        </div>
      </ActionDialog>
    </>
  );
}

/** Reject (new orders) or cancel (later): both tell the customer why. */
function StopAction({
  storeId,
  order: o,
  kind,
  done,
}: {
  storeId: string;
  order: MerchantOrder;
  kind: 'reject' | 'cancel';
  done: Done;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saved = useOrderSaved();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const reason = useReason();
  const stop = useMutation({
    mutationFn: () =>
      kind === 'reject'
        ? api.merchantOrders.reject(storeId, o.id, { version: o.version, reason: reason.text })
        : api.merchantOrders.transition(storeId, o.id, {
            to: 'cancelled',
            version: o.version,
            reason: reason.text,
          }),
    onSuccess: (next) => {
      saved(next);
      setOpen(false);
      done(
        t(kind === 'reject' ? 'orders.actions.done.rejected' : 'orders.actions.done.cancelled', {
          code: o.code,
        }),
      );
    },
  });
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t(kind === 'reject' ? 'orders.actions.reject' : 'orders.actions.cancel')}
      </Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={t(kind === 'reject' ? 'orders.actions.rejectTitle' : 'orders.actions.cancelTitle', {
          code: o.code,
        })}
        submitLabel={t(kind === 'reject' ? 'orders.actions.reject' : 'orders.actions.cancel')}
        destructive
        busy={stop.isPending}
        error={stop.error ? errorText(stop.error) : null}
        onSubmit={() => {
          if (reason.text) stop.mutate();
        }}
      >
        {kind === 'cancel' ? (
          <p className="text-sm text-muted-foreground">{t('orders.actions.cancelWarning')}</p>
        ) : null}
        <ReasonFields {...reason.fields} />
      </ActionDialog>
    </>
  );
}

function PrepAction({
  storeId,
  order: o,
  done,
}: {
  storeId: string;
  order: MerchantOrder;
  done: Done;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  const api = useApiClient();
  const saved = useOrderSaved();
  const errorText = useErrorText();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [update, setUpdate] = useState<PrepUpdateValue>('being_packed');
  const [eta, setEta] = useState('');
  const send = useMutation({
    mutationFn: () =>
      api.merchantOrders.prepUpdate(storeId, o.id, {
        prepUpdate: update,
        ...(eta ? { etaMinutes: Number(eta) } : {}),
      }),
    onSuccess: (next) => {
      saved(next);
      setOpen(false);
      setEta('');
      done(t('orders.actions.done.prep'));
    },
  });
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t('orders.actions.prep')}
      </Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={t('orders.actions.prepTitle')}
        submitLabel={t('orders.actions.prep')}
        busy={send.isPending}
        error={send.error ? errorText(send.error) : null}
        onSubmit={() => send.mutate()}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-u`}>{t('orders.actions.prepUpdate')}</Label>
          <Select
            id={`${id}-u`}
            value={update}
            onValueChange={(v) => setUpdate(v as PrepUpdateValue)}
            options={Object.values(PrepUpdate).map((p) => ({
              value: p,
              label: t(`orders:prep.${p}`),
            }))}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-e`}>{t('orders.actions.readyIn')}</Label>
          <Input
            id={`${id}-e`}
            type="number"
            inputMode="numeric"
            min={0}
            max={240}
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            className="w-32"
          />
        </div>
      </ActionDialog>
    </>
  );
}

function ReplaceAction({
  storeId,
  order: o,
  done,
}: {
  storeId: string;
  order: MerchantOrder;
  done: Done;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saved = useOrderSaved();
  const errorText = useErrorText();
  const id = useId();
  const items = o.items.filter((i) => !i.removedAt);
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [q, setQ] = useState('');
  const [choice, setChoice] = useState<{ productId: string; variantId: string | null } | null>(
    null,
  );
  const products = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, { q, replace: true }),
    queryFn: ({ signal }) =>
      api.products.list(
        storeId,
        { ...(q.trim() ? { q: q.trim() } : {}), limit: 10, available: true },
        signal,
      ),
    enabled: open,
  });
  const options = (products.data?.items ?? []).flatMap((p) =>
    p.variants.length
      ? p.variants
          .filter((v) => v.isAvailable)
          .map((v) => ({
            key: v.id,
            productId: p.id,
            variantId: v.id as string | null,
            label: `${p.name} (${v.name}) · ${formatCentavos(v.priceCentavos)}`,
          }))
      : [
          {
            key: p.id,
            productId: p.id,
            variantId: null,
            label: `${p.name} · ${formatCentavos(p.basePriceCentavos)}`,
          },
        ],
  );
  const offer = useMutation({
    mutationFn: () =>
      api.merchantOrders.proposeReplacement(storeId, o.id, {
        orderItemId: itemId,
        productId: choice?.productId ?? '',
        variantId: choice?.variantId ?? null,
      }),
    onSuccess: (next) => {
      saved(next);
      setOpen(false);
      setChoice(null);
      done(t('orders.actions.done.replaced'));
    },
  });
  const item = items.find((i) => i.id === itemId);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t('orders.actions.replace')}
      </Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={t('orders.actions.replaceTitle', { item: item?.name ?? '' })}
        submitLabel={t('orders.actions.replaceSend')}
        busy={offer.isPending || !choice}
        error={offer.error ? errorText(offer.error) : null}
        onSubmit={() => offer.mutate()}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-i`}>{t('orders.actions.replaceItem')}</Label>
          <Select
            id={`${id}-i`}
            value={itemId}
            onValueChange={setItemId}
            options={items.map((i) => ({
              value: i.id,
              label: `${i.quantity} × ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`,
            }))}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-q`}>{t('orders.actions.replaceSearch')}</Label>
          <Input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          <fieldset className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            <legend className="sr-only">{t('orders.actions.replaceSearch')}</legend>
            {options.map((p) => (
              <label
                key={p.key}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
              >
                <input
                  type="radio"
                  name={`${id}-p`}
                  checked={choice?.productId === p.productId && choice.variantId === p.variantId}
                  onChange={() => setChoice({ productId: p.productId, variantId: p.variantId })}
                />
                {p.label}
              </label>
            ))}
            {products.isSuccess && !options.length ? (
              <p className="text-sm text-muted-foreground">{t('orders.actions.replaceNone')}</p>
            ) : null}
          </fieldset>
        </div>
      </ActionDialog>
    </>
  );
}

function ReadyAction({
  storeId,
  order: o,
  done,
}: {
  storeId: string;
  order: MerchantOrder;
  done: Done;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saved = useOrderSaved();
  const errorText = useErrorText();
  const ready = useMutation({
    mutationFn: () => api.merchantOrders.markReady(storeId, o.id, { version: o.version }),
    onSuccess: (next) => {
      saved(next);
      done(t('orders.actions.done.ready', { code: o.code }));
    },
  });
  return (
    <>
      <Button onClick={() => ready.mutate()} disabled={ready.isPending}>
        {t('orders.actions.ready')}
      </Button>
      {ready.error ? <FormError>{errorText(ready.error)}</FormError> : null}
    </>
  );
}

function ReceiptAction({ storeId, order: o }: { storeId: string; order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const get = useMutation({
    mutationFn: () => api.merchantOrders.deliveryReceipt(storeId, o.id),
    onSuccess: (pdf) => downloadBlob(`delivery-receipt-${o.code}.pdf`, pdf),
  });
  return (
    <Button variant="ghost" onClick={() => get.mutate()} disabled={get.isPending}>
      {t('orders.actions.receipt')}
    </Button>
  );
}

/** What the store can do with the order now. The API checks the same rules again. */
export function OrderActions({ storeId, order: o }: { storeId: string; order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  const [message, setMessage] = useState('');
  const props = { storeId, order: o, done: setMessage };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {o.status === 'placed' ? (
          <>
            <AcceptAction {...props} />
            <StopAction {...props} kind="reject" />
          </>
        ) : null}
        {canMarkReady(o) ? <ReadyAction {...props} /> : null}
        {canSendPrepUpdate(o) ? <PrepAction {...props} /> : null}
        {canOfferReplacement(o) && o.customerId ? <ReplaceAction {...props} /> : null}
        {canStoreCancel(o) ? <StopAction {...props} kind="cancel" /> : null}
        <Button variant="ghost" asChild>
          <a href={`/ticket/${storeId}/${o.id}`} target="_blank" rel="noopener">
            {t('orders.actions.print')}
          </a>
        </Button>
        {hasDeliveryReceipt(o) ? <ReceiptAction storeId={storeId} order={o} /> : null}
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {message}
      </p>
    </div>
  );
}
