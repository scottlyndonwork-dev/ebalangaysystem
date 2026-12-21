import {
  type MenuSchedule,
  parseTimeOfDay,
  type ProductCategory,
  type SaveMenuWindowInput,
} from '@ebalangay/shared';
import { z } from 'zod';
import { type CategoryGroup, categoryTree } from './catalog';
import { DAY_KEYS, DAY_ORDER } from './hours';

const DAY_MINUTES = 24 * 60;

/** i18n key under merchant:days. */
export const dayKey = (day: number) => DAY_KEYS[day] ?? DAY_KEYS[0];

/** The API keeps one schedule per day; to the owner the same hours on more days are one window. */
export interface MenuWindow extends Omit<MenuSchedule, 'id' | 'dayOfWeek'> {
  /** The schedules it is made of. */
  ids: string[];
  /** Monday first. */
  days: number[];
}

const sameWindow = (s: MenuSchedule): string =>
  JSON.stringify([
    s.name,
    s.startTime,
    s.endTime,
    s.isActive,
    [...s.productIds].sort(),
    [...s.categoryIds].sort(),
  ]);

/** Earliest first. */
export function groupWindows(schedules: readonly MenuSchedule[]): MenuWindow[] {
  const groups = new Map<string, MenuSchedule[]>();
  for (const s of schedules) {
    const key = sameWindow(s);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()]
    .flatMap((group) => {
      const [first] = group;
      if (!first) return [];
      return [
        {
          name: first.name,
          startTime: first.startTime,
          endTime: first.endTime,
          productIds: first.productIds,
          categoryIds: first.categoryIds,
          products: first.products,
          isActive: first.isActive,
          ids: group.map((s) => s.id),
          days: DAY_ORDER.filter((d) => group.some((s) => s.dayOfWeek === d)),
        },
      ];
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name));
}

/** Holds everything the store sells. */
export const isWholeMenu = (w: Pick<MenuWindow, 'productIds' | 'categoryIds'>): boolean =>
  !w.productIds.length && !w.categoryIds.length;

/** One part of a window in a day's column. */
export interface Block {
  window: MenuWindow;
  /** The day the window starts on; the part after midnight is drawn in the next day. */
  startDay: number;
  /** Minutes since midnight. */
  from: number;
  to: number;
  /** Windows at the same time stand side by side. */
  lane: number;
}

export interface WeekLayout {
  firstHour: number;
  /** By day of week, 0 = Sunday. */
  days: { blocks: Block[]; lanes: number }[];
}

const FIRST_HOUR = 5;

export function weekLayout(windows: readonly MenuWindow[]): WeekLayout {
  const columns: Omit<Block, 'lane'>[][] = Array.from({ length: 7 }, () => []);
  for (const window of windows) {
    const from = parseTimeOfDay(window.startTime);
    const to = parseTimeOfDay(window.endTime);
    for (const startDay of window.days) {
      const overnight = to <= from;
      columns[startDay]?.push({ window, startDay, from, to: overnight ? DAY_MINUTES : to });
      if (overnight && to > 0) columns[(startDay + 1) % 7]?.push({ window, startDay, from: 0, to });
    }
  }
  const earliest = Math.min(...columns.flat().map((b) => b.from), FIRST_HOUR * 60);
  return {
    firstHour: Math.floor(earliest / 60),
    days: columns.map((column) => {
      const laneEnds: number[] = [];
      const blocks = [...column]
        .sort((a, b) => a.from - b.from || b.to - a.to)
        .map((block) => {
          const free = laneEnds.findIndex((end) => end <= block.from);
          const lane = free === -1 ? laneEnds.length : free;
          laneEnds[lane] = block.to;
          return { ...block, lane };
        });
      return { blocks, lanes: Math.max(1, laneEnds.length) };
    }),
  };
}

/** Minutes since midnight as "HH:mm"; the end of the day is "00:00", as time inputs show it. */
export const toTime = (minutes: number): string => {
  const m = minutes % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export const PRESETS = [
  { key: 'breakfast', startTime: '06:00', endTime: '10:00' },
  { key: 'lunch', startTime: '10:00', endTime: '15:00' },
  { key: 'dinner', startTime: '15:00', endTime: '22:00' },
] as const;

export type WindowProblem = 'name' | 'days' | 'time' | 'sameTime' | 'nothing';

/** Time inputs have no 24:00: ending at 00:00 is the end of the day. */
const endOf = (time: string) => (time === '00:00' ? '24:00' : time);

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/, { message: 'time' satisfies WindowProblem });

export const windowFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { message: 'name' satisfies WindowProblem })
      .max(80),
    days: z.array(z.number()).min(1, { message: 'days' satisfies WindowProblem }),
    startTime: timeSchema,
    endTime: timeSchema,
    covers: z.enum(['some', 'all']),
    categoryIds: z.array(z.string()),
    products: z.array(z.object({ id: z.string(), name: z.string() })),
    isActive: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const fail = (path: string, message: WindowProblem) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.startTime === endOf(v.endTime)) fail('endTime', 'sameTime');
    if (v.covers === 'some' && !v.categoryIds.length && !v.products.length)
      fail('covers', 'nothing');
  });
export type WindowForm = z.output<typeof windowFormSchema>;

export const newWindow = (at?: { day: number; hour: number }): WindowForm => ({
  name: '',
  days: at ? [at.day] : [...DAY_ORDER],
  startTime: at ? toTime(at.hour * 60) : '',
  endTime: at ? toTime(Math.min(at.hour + 3, 24) * 60) : '',
  covers: 'some',
  categoryIds: [],
  products: [],
  isActive: true,
});

export const toWindowForm = (w: MenuWindow): WindowForm => ({
  name: w.name,
  days: w.days,
  startTime: w.startTime,
  endTime: w.endTime === '24:00' ? '00:00' : w.endTime,
  // One that lost all it held is off, and must not quietly come back as the whole menu.
  covers: isWholeMenu(w) && w.isActive ? 'all' : 'some',
  categoryIds: w.categoryIds,
  products: w.products,
  isActive: w.isActive,
});

export function toWindowInput(form: WindowForm, replaces: string[]): SaveMenuWindowInput {
  const { covers, products, categoryIds, endTime, ...rest } = form;
  const some = covers === 'some';
  return {
    replaces,
    window: {
      ...rest,
      endTime: endOf(endTime),
      categoryIds: some ? categoryIds : [],
      productIds: some ? products.map((p) => p.id) : [],
    },
  };
}

/** A main category holds its subcategories, so those need no tick of their own. */
export function toggleCategory(
  tree: readonly CategoryGroup[],
  chosen: readonly string[],
  id: string,
  on: boolean,
): string[] {
  if (!on) return chosen.filter((x) => x !== id);
  const children = tree.find((g) => g.category.id === id)?.children.map((c) => c.id) ?? [];
  return [...chosen.filter((x) => x !== id && !children.includes(x)), id];
}

export interface MenuSection<P> {
  /** Null for products outside every category. */
  category: ProductCategory | null;
  products: P[];
}

/** Products under their categories in menu order; those without one come last. */
export function menuSections<P extends { categoryId: string | null }>(
  categories: readonly ProductCategory[],
  products: readonly P[],
): MenuSection<P>[] {
  const ordered = categoryTree(categories).flatMap((g) => [g.category, ...g.children]);
  const known = new Set(ordered.map((c) => c.id));
  return [
    ...ordered.map((category) => ({
      category,
      products: products.filter((p) => p.categoryId === category.id),
    })),
    {
      category: null,
      products: products.filter((p) => !p.categoryId || !known.has(p.categoryId)),
    },
  ].filter((s) => s.products.length);
}
