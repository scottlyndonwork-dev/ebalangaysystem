'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  isWholesaleBusiness,
  type MerchantProfile,
  updateMerchantInputSchema,
} from '@ebalangay/shared';
import { Input, Label, MoneyInput, Select, Switch } from '@ebalangay/ui-web';
import { type ReactNode, useState } from 'react';
import { SaveRow } from '@/components/save-row';
import { advanceHourChoices } from '@/lib/settings';
import { useSave } from '@/lib/use-save';
import { useStoreSaved } from '@/lib/use-store-saved';

const prepTimeSchema = updateMerchantInputSchema.shape.prepTimeMinutes.unwrap();

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

function Toggle({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-describedby={`${id}-hint`}
      />
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
    </div>
  );
}

export function OrderRules({ store }: { store: MerchantProfile }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const onSaved = useStoreSaved(store.id);
  const saving = useSave();
  const [prep, setPrep] = useState(String(store.prepTimeMinutes));
  const [minOrder, setMinOrder] = useState<number | null>(store.minOrderCentavos);
  const [advance, setAdvance] = useState(store.advanceOrderHours);
  const [autoAccept, setAutoAccept] = useState(store.autoAccept);
  const [freeDelivery, setFreeDelivery] = useState(store.freeDelivery);

  const [wholesale, setWholesale] = useState(store.wholesaleEnabled);
  // Suppliers and wholesalers always sell wholesale; they have nothing to switch.
  const canSwitch = !isWholesaleBusiness(store.businessType);

  const save = () => {
    const prepTime = prepTimeSchema.safeParse(prep.trim() ? Number(prep) : NaN);
    if (!prepTime.success) return saving.fail(t('settings.rules.prepInvalid'));
    if (minOrder === null) return saving.fail(t('settings.rules.minOrderInvalid'));
    void saving.save(
      () =>
        api.merchants.update(store.id, {
          prepTimeMinutes: prepTime.data,
          minOrderCentavos: minOrder,
          advanceOrderHours: advance,
          autoAccept,
          freeDelivery,
          ...(canSwitch ? { wholesaleEnabled: wholesale } : {}),
        }),
      onSaved,
    );
  };

  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="prep" label={t('settings.rules.prep')} hint={t('settings.rules.prepHint')}>
          <Input
            id="prep"
            type="number"
            inputMode="numeric"
            min={0}
            max={240}
            value={prep}
            aria-describedby="prep-hint"
            onChange={(e) => setPrep(e.target.value)}
          />
        </Field>
        <Field
          id="min-order"
          label={t('settings.rules.minOrder')}
          hint={t('settings.rules.minOrderHint')}
        >
          <MoneyInput
            id="min-order"
            value={minOrder}
            aria-describedby="min-order-hint"
            onChange={setMinOrder}
          />
        </Field>
        <Field
          id="advance"
          label={t('settings.rules.advance')}
          hint={t('settings.rules.advanceHint')}
        >
          <Select
            id="advance"
            value={String(advance)}
            aria-describedby="advance-hint"
            onValueChange={(v) => setAdvance(Number(v))}
            options={advanceHourChoices(store.advanceOrderHours).map((hours) => ({
              value: String(hours),
              label: hours
                ? t('settings.rules.advanceHours', { count: hours })
                : t('settings.rules.advanceNone'),
            }))}
          />
        </Field>
      </div>
      <div className="mt-6 flex flex-col gap-4">
        <Toggle
          id="auto-accept"
          label={t('settings.rules.autoAccept')}
          hint={t('settings.rules.autoAcceptHint')}
          checked={autoAccept}
          onChange={setAutoAccept}
        />
        <Toggle
          id="free-delivery"
          label={t('settings.rules.freeDelivery')}
          hint={t('settings.rules.freeDeliveryHint')}
          checked={freeDelivery}
          onChange={setFreeDelivery}
        />
        {canSwitch ? (
          <Toggle
            id="wholesale"
            label={t('settings.rules.wholesale')}
            hint={t('settings.rules.wholesaleHint')}
            checked={wholesale}
            onChange={setWholesale}
          />
        ) : null}
      </div>
      <SaveRow state={saving} label={t('settings.save')} onClick={save} />
    </>
  );
}
