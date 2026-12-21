import type { MenuSchedule, ProductCategory } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { categoryTree } from './catalog';
import {
  groupWindows,
  menuSections,
  newWindow,
  toggleCategory,
  toWindowForm,
  toWindowInput,
  weekLayout,
  windowFormSchema,
} from './menu-schedules';

const schedule = (id: string, dayOfWeek: number, over: Partial<MenuSchedule> = {}) => ({
  id,
  dayOfWeek,
  name: 'Lunch',
  startTime: '10:00',
  endTime: '15:00',
  productIds: [],
  categoryIds: ['meals'],
  products: [],
  isActive: true,
  ...over,
});
const category = (id: string, sortOrder: number, parentId: string | null = null) =>
  ({ id, name: id, sortOrder, parentId }) as ProductCategory;

describe('groupWindows', () => {
  it('joins the same hours on several days, Monday first', () => {
    const windows = groupWindows([
      schedule('a', 0),
      schedule('b', 1),
      schedule('c', 1, { name: 'Breakfast', startTime: '06:00', endTime: '10:00' }),
      schedule('d', 2, { categoryIds: ['drinks'] }),
    ]);
    expect(windows.map((w) => [w.name, w.ids, w.days])).toEqual([
      ['Breakfast', ['c'], [1]],
      ['Lunch', ['a', 'b'], [1, 0]],
      ['Lunch', ['d'], [2]],
    ]);
  });
});

describe('weekLayout', () => {
  const layout = (...s: MenuSchedule[]) => weekLayout(groupWindows(s));

  it('carries a late window into the next day', () => {
    const { days, firstHour } = layout(schedule('a', 6, { startTime: '22:00', endTime: '02:00' }));
    expect(firstHour).toBe(0);
    expect(days[6]?.blocks).toMatchObject([{ from: 1320, to: 1440, startDay: 6 }]);
    expect(days[0]?.blocks).toMatchObject([{ from: 0, to: 120, startDay: 6 }]);
  });

  it('ends at midnight without a rest on the next day', () => {
    const { days, firstHour } = layout(schedule('a', 1, { endTime: '24:00' }));
    expect(firstHour).toBe(5);
    expect(days[2]?.blocks).toEqual([]);
  });

  it('puts windows at the same time side by side', () => {
    const { days } = layout(
      schedule('a', 1),
      schedule('b', 1, { name: 'Merienda', startTime: '14:00', endTime: '17:00' }),
      schedule('c', 1, { name: 'Dinner', startTime: '17:00', endTime: '22:00' }),
    );
    expect(days[1]?.lanes).toBe(2);
    expect(days[1]?.blocks.map((b) => b.lane)).toEqual([0, 1, 0]);
  });
});

describe('window form', () => {
  const problems = (over: object) =>
    windowFormSchema
      .safeParse({ ...newWindow({ day: 1, hour: 10 }), name: 'Lunch', categoryIds: ['a'], ...over })
      .error?.issues.map((i) => i.message) ?? [];

  it('names what is missing', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ name: ' ', days: [] })).toEqual(['name', 'days']);
    expect(problems({ startTime: '' })).toEqual(['time']);
    expect(problems({ endTime: '10:00' })).toEqual(['sameTime']);
    expect(problems({ categoryIds: [] })).toEqual(['nothing']);
    expect(problems({ categoryIds: [], covers: 'all' })).toEqual([]);
    // The whole day.
    expect(problems({ startTime: '00:00', endTime: '00:00' })).toEqual([]);
  });

  it('starts from the place that was clicked', () => {
    expect(newWindow({ day: 3, hour: 22 })).toMatchObject({
      days: [3],
      startTime: '22:00',
      endTime: '00:00',
    });
  });

  it('comes back as it was saved', () => {
    const [w] = groupWindows([schedule('a', 1, { endTime: '24:00' })]);
    if (!w) throw new Error('no window');
    expect(toWindowForm(w)).toMatchObject({ endTime: '00:00', covers: 'some' });
    expect(toWindowInput(toWindowForm(w), w.ids)).toEqual({
      replaces: ['a'],
      window: {
        name: 'Lunch',
        days: [1],
        startTime: '10:00',
        endTime: '24:00',
        categoryIds: ['meals'],
        productIds: [],
        isActive: true,
      },
    });
  });

  it('does not turn an emptied window into the whole menu', () => {
    const [w] = groupWindows([schedule('a', 1, { categoryIds: [], isActive: false })]);
    expect(w && toWindowForm(w).covers).toBe('some');
  });
});

describe('categories', () => {
  const categories = [category('meals', 0), category('rice', 1, 'meals'), category('drinks', 2)];

  it('drops the ticks a main category makes needless', () => {
    const tree = categoryTree(categories);
    expect(toggleCategory(tree, ['rice', 'drinks'], 'meals', true)).toEqual(['drinks', 'meals']);
    expect(toggleCategory(tree, ['meals'], 'meals', false)).toEqual([]);
  });

  it('shows products in menu order, the rest last', () => {
    const products = [null, 'drinks', 'rice', 'gone'].map((categoryId) => ({ categoryId }));
    expect(
      menuSections(categories, products).map((s) => [s.category?.id ?? null, s.products.length]),
    ).toEqual([
      ['rice', 1],
      ['drinks', 1],
      [null, 2],
    ]);
  });
});
