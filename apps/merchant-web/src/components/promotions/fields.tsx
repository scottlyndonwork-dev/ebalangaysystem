'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Input, Label } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';

export function Field({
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

export interface ScheduleValue {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

/** Manila start and end, as date + time inputs. */
export function ScheduleFields({
  id,
  value,
  onChange,
  startLocked = false,
}: {
  id: string;
  value: ScheduleValue;
  onChange: (patch: Partial<ScheduleValue>) => void;
  startLocked?: boolean;
}) {
  const { t } = useTranslation('merchant');
  const k = 'promotions.when';
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${id}-start-date`} label={t(`${k}.startDate`)}>
        <Input
          id={`${id}-start-date`}
          type="date"
          value={value.startDate}
          disabled={startLocked}
          onChange={(e) => onChange({ startDate: e.target.value })}
        />
      </Field>
      <Field id={`${id}-start-time`} label={t(`${k}.startTime`)}>
        <Input
          id={`${id}-start-time`}
          type="time"
          value={value.startTime}
          disabled={startLocked}
          onChange={(e) => onChange({ startTime: e.target.value })}
        />
      </Field>
      <Field id={`${id}-end-date`} label={t(`${k}.endDate`)}>
        <Input
          id={`${id}-end-date`}
          type="date"
          value={value.endDate}
          onChange={(e) => onChange({ endDate: e.target.value })}
        />
      </Field>
      <Field id={`${id}-end-time`} label={t(`${k}.endTime`)}>
        <Input
          id={`${id}-end-time`}
          type="time"
          value={value.endTime}
          onChange={(e) => onChange({ endTime: e.target.value })}
        />
      </Field>
    </div>
  );
}
