import { describe, expect, it } from 'vitest';
import { type BadgeMetrics, DEFAULT_BADGE_SETTINGS, failedBadgeChecks } from './verified-badge.js';

const good: BadgeMetrics = {
  status: 'active',
  delivered: 95,
  notCompleted: 5,
  activeDays: 20,
  reviews: 10,
  rating: 4.5,
};
const check = (m: Partial<BadgeMetrics>) =>
  failedBadgeChecks({ ...good, ...m }, DEFAULT_BADGE_SETTINGS);

describe('failedBadgeChecks', () => {
  it('passes exactly at every threshold', () => {
    expect(check({})).toEqual([]);
  });

  it('flags each rule just past its threshold', () => {
    expect(check({ status: 'suspended' })).toEqual(['active']);
    expect(check({ delivered: 30, notCompleted: 1 })).toEqual([]);
    expect(check({ delivered: 29, notCompleted: 1 })).toEqual(['min_delivered']);
    expect(check({ notCompleted: 6 })).toEqual(['min_completion']);
    expect(check({ activeDays: 19 })).toEqual(['min_active_days']);
    expect(check({ reviews: 9 })).toEqual(['min_reviews']);
    expect(check({ rating: 4.49 })).toEqual(['min_rating']);
    expect(check({ rating: null, reviews: 0 })).toEqual(['min_reviews', 'min_rating']);
  });

  it('treats no orders as failing delivered but not the completion rate', () => {
    expect(check({ delivered: 0, notCompleted: 0 })).toEqual(['min_delivered']);
  });
});
