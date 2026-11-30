import { describe, expect, it } from 'vitest';
import { deliveryStatusFromLegs } from './legs.js';

const leg = (kind: 'pickup' | 'dropoff', status: string) => ({ kind, status });

describe('deliveryStatusFromLegs', () => {
  it('keeps the search status while no rider holds the job', () => {
    const legs = [leg('pickup', 'pending'), leg('dropoff', 'pending')];
    expect(deliveryStatusFromLegs(legs, 'offered', false, false)).toBe('offered');
  });

  it('follows the pickups while a rider works it', () => {
    const pending = [leg('pickup', 'pending'), leg('pickup', 'pending'), leg('dropoff', 'pending')];
    expect(deliveryStatusFromLegs(pending, 'assigned', true, false)).toBe('assigned');
    const arrived = [leg('pickup', 'arrived'), leg('pickup', 'pending'), leg('dropoff', 'pending')];
    expect(deliveryStatusFromLegs(arrived, 'assigned', true, false)).toBe('at_merchant');
    // One pickup done in a batch: the rider is carrying something.
    const one = [leg('pickup', 'completed'), leg('pickup', 'pending'), leg('dropoff', 'pending')];
    expect(deliveryStatusFromLegs(one, 'at_merchant', true, false)).toBe('picked_up');
  });

  it('ends delivered if any drop-off completed, even when another order was cancelled', () => {
    const legs = [
      leg('pickup', 'completed'),
      leg('pickup', 'skipped'),
      leg('dropoff', 'completed'),
      leg('dropoff', 'skipped'),
    ];
    expect(deliveryStatusFromLegs(legs, 'picked_up', true, false)).toBe('delivered');
  });

  it('ends failed or cancelled when every stop was skipped', () => {
    const legs = [leg('pickup', 'completed'), leg('dropoff', 'skipped')];
    expect(deliveryStatusFromLegs(legs, 'picked_up', true, true)).toBe('failed');
    const none = [leg('pickup', 'skipped'), leg('dropoff', 'skipped')];
    expect(deliveryStatusFromLegs(none, 'searching', false, false)).toBe('cancelled');
  });
});
