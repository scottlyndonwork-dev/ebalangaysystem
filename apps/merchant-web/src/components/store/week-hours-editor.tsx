'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, Input, Switch } from '@ebalangay/ui-web';
import { Copy, Plus, X } from 'lucide-react';
import {
  DAY_KEYS,
  DAY_ORDER,
  DAYS,
  dayProblem,
  DEFAULT_SLOT,
  MAX_SLOTS_PER_DAY,
  type TimeSlot,
  type WeekHours,
} from '@/lib/hours';

export function TimeRange({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TimeSlot;
  onChange: (value: TimeSlot) => void;
}) {
  const { t } = useTranslation('merchant');
  return (
    <div className="flex items-center gap-2">
      {(['opensAt', 'closesAt'] as const).map((k) => (
        <Input
          key={k}
          type="time"
          aria-label={`${label}: ${t(`apply.hours.${k}`)}`}
          value={value[k]}
          onChange={(e) => onChange({ ...value, [k]: e.target.value })}
          className="w-32"
        />
      ))}
    </div>
  );
}

/** Opening hours per day, with split shifts. */
export function WeekHoursEditor({
  value,
  onChange,
}: {
  value: WeekHours;
  onChange: (value: WeekHours) => void;
}) {
  const { t } = useTranslation('merchant');
  const setDay = (day: number, slots: TimeSlot[]) =>
    onChange(value.map((s, d) => (d === day ? slots : s)));

  return (
    <ul className="divide-y">
      {DAY_ORDER.map((day) => {
        const slots = value[day] ?? [];
        const name = t(`days.${DAY_KEYS[day]}`);
        const problem = dayProblem(slots);
        return (
          <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
            <div className="flex h-10 w-40 items-center gap-3">
              <Switch
                aria-label={t('apply.hours.open', { day: name })}
                checked={slots.length > 0}
                onCheckedChange={(open) => setDay(day, open ? [DEFAULT_SLOT] : [])}
              />
              <span aria-hidden className="text-sm font-medium">
                {name}
              </span>
            </div>
            {slots.length ? (
              <div className="flex flex-1 flex-col gap-2">
                {slots.map((slot, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <TimeRange
                      label={name}
                      value={slot}
                      onChange={(next) =>
                        setDay(
                          day,
                          slots.map((s, j) => (j === i ? next : s)),
                        )
                      }
                    />
                    {slots.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('apply.hours.removeSlot')}
                        onClick={() =>
                          setDay(
                            day,
                            slots.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <X />
                      </Button>
                    ) : null}
                  </div>
                ))}
                {problem ? (
                  <p role="alert" className="text-sm text-danger">
                    {t(`apply.hours.${problem}`)}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1">
                  {slots.length < MAX_SLOTS_PER_DAY ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDay(day, [...slots, { opensAt: '', closesAt: '' }])}
                    >
                      <Plus /> {t('apply.hours.addSlot')}
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={() => onChange(DAYS.map(() => slots))}>
                    <Copy /> {t('apply.hours.copy')}
                  </Button>
                </div>
              </div>
            ) : (
              <span className="flex h-10 items-center text-sm text-muted-foreground">
                {t('apply.hours.closed')}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
