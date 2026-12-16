import { expect, it } from 'vitest';
import { dayProblem, fromWeek, toWeek } from './hours';

const slot = (opensAt: string, closesAt: string) => ({ opensAt, closesAt });

it('round-trips the weekly hours and shows 24:00 as 00:00', () => {
  const week = toWeek([
    { dayOfWeek: 1, ...slot('08:00', '12:00') },
    { dayOfWeek: 1, ...slot('13:00', '24:00') },
  ]);
  expect(week[0]).toEqual([]);
  expect(fromWeek(week)).toEqual([
    { dayOfWeek: 1, ...slot('08:00', '12:00') },
    { dayOfWeek: 1, ...slot('13:00', '00:00') },
  ]);
});

it('finds missing times and overlaps, also past midnight', () => {
  expect(dayProblem([])).toBeNull();
  expect(dayProblem([slot('08:00', '')])).toBe('missing');
  expect(dayProblem([slot('13:00', '20:00'), slot('08:00', '13:00')])).toBeNull();
  expect(dayProblem([slot('08:00', '14:00'), slot('13:00', '20:00')])).toBe('overlap');
  expect(dayProblem([slot('18:00', '02:00'), slot('22:00', '23:00')])).toBe('overlap');
});
