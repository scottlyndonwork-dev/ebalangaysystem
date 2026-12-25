import type { AdCampaign, AdOptions } from '@ebalangay/shared';
import type { AdForm } from './ads';
import { describe, expect, it } from 'vitest';
import {
  adChanges,
  addBarangay,
  adForm,
  areaBarangays,
  budgetUsed,
  newAdForm,
  tapRate,
  tapsLeft,
  toAdInput,
  waitingToStart,
} from './ads';

// 2026-12-25 09:07 in Manila.
const NOW = new Date('2026-12-25T01:07:00Z');
const LIMITS = { minBidCentavos: 500, minBudgetCentavos: 10_000 };
const Z1 = '0192f000-0000-7000-8000-000000000001';
const Z2 = '0192f000-0000-7000-8000-000000000002';

const ad = (over: Partial<AdCampaign> = {}): AdCampaign => ({
  id: '0192f000-0000-7000-8000-0000000000aa',
  merchantId: '0192f000-0000-7000-8000-0000000000bb',
  name: 'Christmas lechon',
  headline: null,
  creativeUrl: null,
  placement: 'home_banner',
  budgetCentavos: 20_000,
  bidCentavos: 1_000,
  zoneIds: [],
  barangays: [],
  status: 'draft',
  pausedReason: null,
  adminNote: null,
  startsAt: '2026-12-25T02:00:00.000Z',
  endsAt: '2026-12-30T02:00:00.000Z',
  createdAt: '2026-12-25T00:00:00.000Z',
  stats: {
    impressions: 0,
    taps: 0,
    paidTaps: 0,
    orders: 0,
    spentCentavos: 0,
    costPerOrderCentavos: null,
  },
  ...over,
});

describe('ad form', () => {
  it('runs a week from the next quarter hour at the lowest prices', () => {
    const f = { ...newAdForm(LIMITS, NOW), name: '  Lechon  ', headline: ' ' };
    expect(toAdInput(f, LIMITS, NOW)).toEqual({
      input: {
        name: 'Lechon',
        headline: null,
        placement: 'home_banner',
        budgetCentavos: 10_000,
        bidCentavos: 500,
        zoneIds: [],
        barangays: [],
        startsAt: '2026-12-25T01:15:00.000Z',
        endsAt: '2027-01-01T01:15:00.000Z',
      },
    });
    expect(toAdInput({ ...f, creativeFileKey: null }, LIMITS, NOW)).toMatchObject({
      input: { creativeFileKey: null },
    });
  });

  it('names the first problem', () => {
    const f = { ...newAdForm(LIMITS, NOW), name: 'Lechon' };
    const problem = (over: object) => toAdInput({ ...f, ...over }, LIMITS, NOW);
    expect(problem({ name: 'xy' })).toEqual({ problem: 'name' });
    expect(problem({ bid: null })).toEqual({ problem: 'bid' });
    expect(problem({ bid: 499 })).toEqual({ problem: 'minBid' });
    expect(problem({ budget: 9_999 })).toEqual({ problem: 'minBudget' });
    expect(problem({ bid: 20_000 })).toEqual({ problem: 'oneTap' });
    expect(problem({ endDate: f.startDate, endTime: f.startTime })).toEqual({ problem: 'window' });
    expect(problem({ startDate: '2026-12-20', endDate: '2026-12-24' })).toEqual({
      problem: 'past',
    });
    expect(problem({ endDate: '2027-04-30' })).toEqual({ problem: 'long' });
  });

  it('sends only changes, keeping the placement and a passed start once launched', () => {
    const draft = ad();
    const f = { ...adForm(draft), placement: 'search_top' as const, budget: 30_000 };
    const input = (form: AdForm = f) => {
      const out = toAdInput(form, LIMITS, NOW);
      if (!('input' in out)) throw new Error(out.problem);
      return out.input;
    };
    expect(adChanges(draft, input(), NOW)).toEqual({
      placement: 'search_top',
      budgetCentavos: 30_000,
    });
    const running = ad({ status: 'active', startsAt: '2026-12-25T00:00:00.000Z' });
    const moved = { ...adForm(running), placement: 'search_top' as const, startTime: '09:00' };
    expect(adChanges(running, input(moved), NOW)).toEqual({});
    expect(adChanges(running, input({ ...moved, zoneIds: [Z1] }), NOW)).toEqual({ zoneIds: [Z1] });
    expect(adChanges(draft, input({ ...adForm(draft), creativeFileKey: 'k' }), NOW)).toEqual({
      creativeFileKey: 'k',
    });
  });
});

describe('ad numbers', () => {
  it('counts taps left, budget used and tap rate', () => {
    expect(tapsLeft(10_000, 2_500, 500)).toBe(15);
    expect(tapsLeft(null, 0, 500)).toBe(0);
    const spent = ad({ stats: { ...ad().stats, spentCentavos: 5_000 } });
    expect(budgetUsed(spent)).toBe(25);
    expect(tapRate({ impressions: 0, taps: 0 })).toBeNull();
    expect(tapRate({ impressions: 300, taps: 7 })).toBe(2.3);
    expect(waitingToStart(ad({ status: 'active' }), NOW.getTime())).toBe(true);
    expect(waitingToStart(ad(), NOW.getTime())).toBe(false);
  });
});

describe('barangays', () => {
  const options: AdOptions = {
    ...LIMITS,
    balanceCentavos: null,
    ownZoneId: Z1,
    zones: [
      {
        id: Z1,
        name: 'Centro',
        city: 'Butuan',
        boundary: null,
        barangays: ['Libertad', 'Doongan'],
      },
      {
        id: Z2,
        name: 'Ampayon',
        city: 'Butuan',
        boundary: null,
        barangays: ['Ampayon', 'Doongan'],
      },
    ],
  };

  it('lists the chosen areas, else the own one', () => {
    expect(areaBarangays(options, [])).toEqual(['Doongan', 'Libertad']);
    expect(areaBarangays(options, [Z1, Z2])).toEqual(['Ampayon', 'Doongan', 'Libertad']);
    expect(areaBarangays({ ...options, ownZoneId: null }, [])).toEqual([]);
  });

  it('adds a typed name once', () => {
    expect(addBarangay(['Libertad'], '  bading  ')).toEqual(['Libertad', 'bading']);
    expect(addBarangay(['Libertad'], 'LIBERTAD')).toEqual(['Libertad']);
    expect(addBarangay(['Libertad'], '   ')).toEqual(['Libertad']);
  });
});
