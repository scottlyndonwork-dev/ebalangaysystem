'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { Discount } from '@ebalangay/shared';
import { Input, Label, MoneyInput, Select } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { ProductPicker } from '@/components/product-picker';
import {
  type DiscountForm,
  type DiscountProblem,
  discountChanges,
  discountForm,
  newDiscountForm,
  toDiscountInput,
} from '@/lib/discounts';
import { useErrorText } from '@/lib/use-error-text';

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Creates a discount, or edits `editing`. */
export function DiscountEditor({
  storeId,
  editing,
  onClose,
  onSaved,
}: {
  storeId: string;
  editing: Discount | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [form, setForm] = useState<DiscountForm>(() =>
    editing ? discountForm(editing) : newDiscountForm(),
  );
  const [problem, setProblem] = useState<DiscountProblem | null>(null);
  const set = (patch: Partial<DiscountForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };
  const live = editing?.status === 'live';
  const k = 'promotions.discounts.form';

  const save = useMutation({
    mutationFn: async (): Promise<string> => {
      const out = toDiscountInput(form);
      if ('problem' in out) {
        setProblem(out.problem);
        throw new Error('invalid');
      }
      if (!editing) {
        await api.discounts.create(storeId, out.input);
        return t(`${k}.created`);
      }
      const changes = discountChanges(editing, out.input);
      if (!Object.keys(changes).length) return t(`${k}.nothing`);
      await api.discounts.update(storeId, editing.id, changes);
      return t(`${k}.saved`);
    },
    onSuccess: onSaved,
  });
  const error = problem
    ? t(`${k}.errors.${problem}`)
    : save.error && save.error.message !== 'invalid'
      ? errorText(save.error)
      : null;

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(editing ? `${k}.editTitle` : `${k}.newTitle`)}
      submitLabel={t(editing ? `${k}.save` : `${k}.create`)}
      busy={save.isPending}
      error={error}
      onSubmit={() => save.mutate()}
    >
      {live ? (
        <p role="note" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t(`${k}.liveNote`)}
        </p>
      ) : null}
      <Field id="discount-name" label={t(`${k}.name`)} hint={t(`${k}.nameHint`)}>
        <Input
          id="discount-name"
          value={form.name}
          maxLength={80}
          aria-describedby="discount-name-hint"
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="discount-kind" label={t(`${k}.kind`)}>
          <Select
            id="discount-kind"
            value={form.kind}
            disabled={live}
            onValueChange={(v) => set({ kind: v === 'amount' ? 'amount' : 'percent' })}
            options={[
              { value: 'percent', label: t(`${k}.percent`) },
              { value: 'amount', label: t(`${k}.amount`) },
            ]}
          />
        </Field>
        {form.kind === 'percent' ? (
          <Field id="discount-percent" label={t(`${k}.percentLabel`)}>
            <Input
              id="discount-percent"
              inputMode="decimal"
              value={form.percent}
              disabled={live}
              maxLength={5}
              onChange={(e) => set({ percent: e.target.value })}
            />
          </Field>
        ) : (
          <Field id="discount-amount" label={t(`${k}.amountLabel`)} hint={t(`${k}.amountHint`)}>
            <MoneyInput
              id="discount-amount"
              value={form.amount}
              disabled={live}
              aria-describedby="discount-amount-hint"
              onChange={(amount) => set({ amount })}
            />
          </Field>
        )}
      </div>
      <Field id="discount-scope" label={t(`${k}.scope`)}>
        <Select
          id="discount-scope"
          value={form.scope}
          disabled={live}
          onValueChange={(v) => set({ scope: v === 'products' ? 'products' : 'store' })}
          options={[
            { value: 'store', label: t(`${k}.store`) },
            { value: 'products', label: t(`${k}.products`) },
          ]}
        />
      </Field>
      {form.scope === 'products' && !live ? (
        <ProductPicker
          storeId={storeId}
          label={t(`${k}.productsLabel`)}
          value={form.products}
          onChange={(products) => set({ products })}
        />
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="discount-start-date" label={t(`${k}.startDate`)}>
          <Input
            id="discount-start-date"
            type="date"
            value={form.startDate}
            disabled={live}
            onChange={(e) => set({ startDate: e.target.value })}
          />
        </Field>
        <Field id="discount-start-time" label={t(`${k}.startTime`)}>
          <Input
            id="discount-start-time"
            type="time"
            value={form.startTime}
            disabled={live}
            onChange={(e) => set({ startTime: e.target.value })}
          />
        </Field>
        <Field id="discount-end-date" label={t(`${k}.endDate`)}>
          <Input
            id="discount-end-date"
            type="date"
            value={form.endDate}
            onChange={(e) => set({ endDate: e.target.value })}
          />
        </Field>
        <Field id="discount-end-time" label={t(`${k}.endTime`)}>
          <Input
            id="discount-end-time"
            type="time"
            value={form.endTime}
            onChange={(e) => set({ endTime: e.target.value })}
          />
        </Field>
      </div>
    </ActionDialog>
  );
}
