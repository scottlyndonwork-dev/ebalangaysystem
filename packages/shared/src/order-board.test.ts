import { describe, expect, it } from 'vitest';
import { boardColumnOf, canMarkReady, canStoreCancel } from './order-board.js';

describe('boardColumnOf', () => {
  it('places each live status', () => {
    expect(boardColumnOf({ status: 'placed', readyAt: null })).toBe('new');
    expect(boardColumnOf({ status: 'confirmed', readyAt: null })).toBe('preparing');
    expect(boardColumnOf({ status: 'ready', readyAt: 'x' })).toBe('ready');
    expect(boardColumnOf({ status: 'on_the_way', readyAt: 'x' })).toBe('out_for_delivery');
    expect(boardColumnOf({ status: 'delivered', readyAt: 'x' })).toBe('completed');
  });
  it('keeps an assigned order in Preparing until the food is ready', () => {
    expect(boardColumnOf({ status: 'rider_assigned', readyAt: null })).toBe('preparing');
    expect(boardColumnOf({ status: 'rider_at_merchant', readyAt: 'x' })).toBe('ready');
  });
  it('leaves unpaid, cancelled and failed orders off', () => {
    for (const status of ['pending_payment', 'cancelled', 'failed'] as const) {
      expect(boardColumnOf({ status, readyAt: null })).toBeNull();
    }
  });
});

describe('canMarkReady / canStoreCancel', () => {
  it('follows the kitchen, not the rider', () => {
    expect(canMarkReady({ status: 'confirmed', type: 'regular', readyAt: null })).toBe(true);
    expect(canMarkReady({ status: 'rider_assigned', type: 'regular', readyAt: null })).toBe(true);
    expect(canMarkReady({ status: 'rider_assigned', type: 'regular', readyAt: 'x' })).toBe(false);
    expect(canMarkReady({ status: 'ready', type: 'regular', readyAt: 'x' })).toBe(false);
  });
  it('lets the store cancel until pickup, but not a new order', () => {
    expect(canStoreCancel({ status: 'placed', type: 'regular' })).toBe(false);
    expect(canStoreCancel({ status: 'ready', type: 'regular' })).toBe(true);
    expect(canStoreCancel({ status: 'picked_up', type: 'regular' })).toBe(false);
  });
});
