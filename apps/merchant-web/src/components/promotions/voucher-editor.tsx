'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantVoucher } from '@ebalangay/shared';
import { Input, Label, MoneyInput, Select, Switch, Textarea } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { CountInput } from '@/components/count-input';
import { useErrorText } from '@/lib/use-error-text';
import {
  newVoucherForm,
  toVoucherInput,
  VOUCHER_SEGMENTS,
  voucherChanges,
  type VoucherForm,
  voucherForm,
  type VoucherProblem,
} from '@/lib/vouchers';
import { Field, ScheduleFields } from './fields';

/** Creates a voucher, or edits what may change on `editing`. */
export function VoucherEditor({
  storeId,
  editing,
  onClose,
  onSaved,
}: {
  storeId: string;
  editing: MerchantVoucher | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [form, setForm] = useState<VoucherForm>(() =>
    editing ? voucherForm(editing) : newVoucherForm(),
  );
  const [problem, setProblem] = useState<VoucherProblem | null>(null);
  const set = (patch: Partial<VoucherForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };
  const locked = editing !== null;
  const k = 'promotions.vouchers.form';

  const save = useMutation({
    mutationFn: async (): Promise<string> => {
      const fail = (p: VoucherProblem): never => {
        setProblem(p);
        throw new Error('invalid');
      };
      if (!editing) {
        const out = toVoucherInput(form);
        if ('problem' in out) return fail(out.problem);
        await api.vouchers.create(storeId, out.input);
        return t(`${k}.created`, { code: out.input.code });
      }
      const title = form.title.trim();
      if (title.length < 3 || title.length > 120) return fail('title');
      const changes = voucherChanges(editing, form);
      if (!changes) return fail('window');
      if (!Object.keys(changes).length) return t(`${k}.nothing`);
      await api.vouchers.update(storeId, editing.id, changes);
      return t(`${k}.saved`, { code: editing.code });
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
      {locked ? (
        <p role="note" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t(`${k}.lockedNote`)}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="voucher-code" label={t(`${k}.code`)} hint={t(`${k}.codeHint`)}>
          <Input
            id="voucher-code"
            value={form.code}
            disabled={locked}
            maxLength={32}
            autoComplete="off"
            className="uppercase"
            aria-describedby="voucher-code-hint"
            onChange={(e) => set({ code: e.target.value.toUpperCase() })}
          />
        </Field>
        <Field id="voucher-title" label={t(`${k}.title`)}>
          <Input
            id="voucher-title"
            value={form.title}
            maxLength={120}
            onChange={(e) => set({ title: e.target.value })}
          />
        </Field>
      </div>
      <Field id="voucher-description" label={t(`${k}.description`)}>
        <Textarea
          id="voucher-description"
          value={form.description}
          maxLength={500}
          rows={2}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="voucher-kind" label={t(`${k}.kind`)}>
          <Select
            id="voucher-kind"
            value={form.kind}
            disabled={locked}
            onValueChange={(v) =>
              set({ kind: v === 'percent' || v === 'free_delivery' ? v : 'fixed' })
            }
            options={[
              { value: 'fixed', label: t(`${k}.kinds.fixed`) },
              { value: 'percent', label: t(`${k}.kinds.percent`) },
              { value: 'free_delivery', label: t(`${k}.kinds.free_delivery`) },
            ]}
          />
        </Field>
        {form.kind === 'fixed' ? (
          <Field id="voucher-amount" label={t(`${k}.amount`)}>
            <MoneyInput
              id="voucher-amount"
              value={form.amount}
              disabled={locked}
              onChange={(amount) => set({ amount })}
            />
          </Field>
        ) : null}
        {form.kind === 'percent' ? (
          <Field id="voucher-percent" label={t(`${k}.percent`)}>
            <Input
              id="voucher-percent"
              inputMode="decimal"
              value={form.percent}
              disabled={locked}
              maxLength={6}
              onChange={(e) => set({ percent: e.target.value })}
            />
          </Field>
        ) : null}
        {form.kind !== 'fixed' ? (
          <Field id="voucher-max" label={t(`${k}.maxDiscount`)} hint={t(`${k}.optional`)}>
            <MoneyInput
              id="voucher-max"
              value={form.maxDiscount}
              disabled={locked}
              aria-describedby="voucher-max-hint"
              onChange={(maxDiscount) => set({ maxDiscount })}
            />
          </Field>
        ) : null}
        <Field id="voucher-min" label={t(`${k}.minSpend`)} hint={t(`${k}.optional`)}>
          <MoneyInput
            id="voucher-min"
            value={form.minSpend}
            disabled={locked}
            aria-describedby="voucher-min-hint"
            onChange={(minSpend) => set({ minSpend })}
          />
        </Field>
        <Field id="voucher-segment" label={t(`${k}.segment`)}>
          <Select
            id="voucher-segment"
            value={form.segment}
            disabled={locked}
            onValueChange={(v) =>
              set({ segment: VOUCHER_SEGMENTS.find((s) => s === v) ?? 'everyone' })
            }
            options={VOUCHER_SEGMENTS.map((s) => ({ value: s, label: t(`${k}.segments.${s}`) }))}
          />
        </Field>
        <Field id="voucher-limit" label={t(`${k}.usageLimit`)} hint={t(`${k}.usageLimitHint`)}>
          <CountInput
            id="voucher-limit"
            value={form.usageLimit}
            aria-describedby="voucher-limit-hint"
            onChange={(usageLimit) => set({ usageLimit })}
          />
        </Field>
        <Field id="voucher-per-user" label={t(`${k}.perUser`)}>
          <CountInput
            id="voucher-per-user"
            value={form.perUserLimit}
            disabled={locked}
            maxLength={3}
            onChange={(perUserLimit) => set({ perUserLimit })}
          />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Switch
          id="voucher-public"
          checked={form.isPublic}
          onCheckedChange={(isPublic) => set({ isPublic })}
          aria-describedby="voucher-public-hint"
        />
        <div>
          <Label htmlFor="voucher-public">{t(`${k}.isPublic`)}</Label>
          <p id="voucher-public-hint" className="text-xs text-muted-foreground">
            {t(`${k}.isPublicHint`)}
          </p>
        </div>
      </div>
      <ScheduleFields id="voucher" value={form} onChange={set} startLocked={locked} />
    </ActionDialog>
  );
}
