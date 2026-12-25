'use client';
import { isApiClientError, queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  createTicketInputSchema,
  ticketCategorySchema,
  type UploadedPhoto,
} from '@ebalangay/shared';
import {
  Button,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Label,
  Select,
  Textarea,
  useZodForm,
} from '@ebalangay/ui-web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useId, useState } from 'react';
import type { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { FormError } from '@/components/code-form';
import { supportPath } from '@/lib/support';
import { useErrorText } from '@/lib/use-error-text';
import { PhotoPicker } from './photo-picker';

const formSchema = createTicketInputSchema.pick({ category: true, subject: true, body: true });
const ORDER_CODE = /^[A-Z0-9-]{2,12}$/;
type PickedOrder = { id: string; code: string };

export function NewTicketForm({
  storeId,
  canAttachOrder,
  initialOrder,
}: {
  storeId: string;
  /** Owners and people who handle orders; the API refuses others. */
  canAttachOrder: boolean;
  /** From "Report a problem" on an order. */
  initialOrder: PickedOrder | null;
}) {
  const { t } = useTranslation('merchant');
  const k = 'support.form';
  const api = useApiClient();
  const qc = useQueryClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [order, setOrder] = useState<PickedOrder | null>(initialOrder);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const form = useZodForm(formSchema, {
    defaultValues: {
      category: initialOrder ? 'order' : 'merchant',
      subject: '',
      body: '',
    },
  });
  const busy = form.formState.isSubmitting;

  const submit = async (v: z.output<typeof formSchema>) => {
    setError(null);
    try {
      const ticket = await api.support.createTicket({
        ...v,
        ...(order ? { orderId: order.id } : {}),
        attachmentFileKeys: photos.map((p) => p.fileKey),
      });
      await qc.invalidateQueries({ queryKey: queryKeys.support.all() });
      router.push(supportPath(storeId, `tickets/${encodeURIComponent(ticket.id)}?sent=1`));
    } catch (err) {
      setError(
        isApiClientError(err) && err.code === 'CONFLICT' ? t(`${k}.tooMany`) : errorText(err),
      );
    }
  };

  return (
    <AppForm form={form} onSubmit={submit} className="flex max-w-xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
      <FormField
        control={form.control}
        name="category"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t(`${k}.category`)}</FormLabel>
            <FormControl>
              <Select
                value={field.value}
                onValueChange={field.onChange}
                options={ticketCategorySchema.options.map((value) => ({
                  value,
                  label: t(`support.categories.${value}`),
                }))}
              />
            </FormControl>
          </FormItem>
        )}
      />
      {canAttachOrder ? (
        <OrderField storeId={storeId} order={order} onChange={setOrder} disabled={busy} />
      ) : null}
      <FormField
        control={form.control}
        name="subject"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t(`${k}.subject`)}</FormLabel>
            <FormControl>
              <Input {...field} maxLength={160} />
            </FormControl>
            <FormMessage translate={() => t(`${k}.subjectInvalid`)} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="body"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t(`${k}.body`)}</FormLabel>
            <FormControl>
              <Textarea {...field} rows={6} maxLength={4000} />
            </FormControl>
            <FormDescription>{t(`${k}.bodyHint`)}</FormDescription>
            <FormMessage translate={() => t(`${k}.bodyInvalid`)} />
          </FormItem>
        )}
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t(`${k}.photos`)}</span>
        <PhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
      </div>
      <FormError>{error}</FormError>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? t(`${k}.sending`) : t(`${k}.submit`)}
        </Button>
        <Button asChild variant="ghost">
          <Link href={supportPath(storeId)}>{t(`${k}.cancel`)}</Link>
        </Button>
      </div>
    </AppForm>
  );
}

/** Finds one of the store's orders by the start of its code. */
function OrderField({
  storeId,
  order,
  onChange,
  disabled,
}: {
  storeId: string;
  order: PickedOrder | null;
  onChange: (order: PickedOrder | null) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation('merchant');
  const k = 'support.form';
  const api = useApiClient();
  const id = useId();
  const [text, setText] = useState('');
  const code = useDeferredValue(text.trim().toUpperCase());
  const searchable = ORDER_CODE.test(code);
  const filters = { code, limit: 5 };
  const found = useQuery({
    queryKey: queryKeys.orders.list({ merchantId: storeId, ticketSearch: true, ...filters }),
    queryFn: ({ signal }) => api.merchantOrders.list(storeId, filters, signal),
    enabled: !order && searchable,
    staleTime: 30_000,
  });

  if (order) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t(`${k}.order`)}</span>
        <span className="flex items-center gap-2 self-start rounded-full bg-muted py-1 pl-3 pr-1 text-sm font-medium">
          {order.code}
          <button
            type="button"
            className="rounded-full p-0.5 hover:bg-background"
            aria-label={t(`${k}.orderClear`)}
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </span>
      </div>
    );
  }
  const items = found.data?.items ?? [];
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t(`${k}.order`)}</Label>
      <Input
        id={id}
        value={text}
        maxLength={12}
        placeholder={t(`${k}.orderSearch`)}
        aria-label={t(`${k}.orderSearchLabel`)}
        autoComplete="off"
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
      />
      {searchable && found.isSuccess ? (
        items.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {items.map((o) => (
              <li key={o.id}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t(`${k}.orderPick`, { code: o.code })}
                  onClick={() => onChange({ id: o.id, code: o.code })}
                >
                  {o.code}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.orderNone`)}</p>
        )
      ) : null}
    </div>
  );
}
