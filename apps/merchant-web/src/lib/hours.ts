import { parseTimeOfDay, type StoreHoursSlotInput } from '@ebalangay/shared';

export interface TimeSlot {
  opensAt: string;
  closesAt: string;
}
/** Index = day of week, 0 = Sunday. No slots = closed. */
export type WeekHours = TimeSlot[][];

export const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
/** i18n keys under merchant:days, by day of week. */
export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
/** Shown Monday first. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const MAX_SLOTS_PER_DAY = 3;
export const DEFAULT_SLOT: TimeSlot = { opensAt: '08:00', closesAt: '20:00' };

/** Time inputs can't show 24:00; closing at 00:00 means the same. */
const forInput = (time: string) => (time === '24:00' ? '00:00' : time);

export function toWeek(slots: readonly StoreHoursSlotInput[]): WeekHours {
  return DAYS.map((day) =>
    slots
      .filter((s) => s.dayOfWeek === day)
      .map((s) => ({ opensAt: forInput(s.opensAt), closesAt: forInput(s.closesAt) })),
  );
}

export const fromWeek = (week: WeekHours): StoreHoursSlotInput[] =>
  week.flatMap((slots, dayOfWeek) => slots.map((s) => ({ dayOfWeek, ...s })));

export type DayProblem = 'missing' | 'overlap';

export function dayProblem(slots: readonly TimeSlot[]): DayProblem | null {
  if (slots.some((s) => !s.opensAt || !s.closesAt)) return 'missing';
  const ranges = slots
    .map((s) => {
      const from = parseTimeOfDay(s.opensAt);
      const to = parseTimeOfDay(s.closesAt);
      return { from, to: to > from ? to : to + 1440 };
    })
    .sort((a, b) => a.from - b.from);
  return ranges.some((r, i) => i > 0 && r.from < (ranges[i - 1]?.to ?? 0)) ? 'overlap' : null;
}
