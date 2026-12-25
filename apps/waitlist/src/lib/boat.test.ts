import { describe, expect, it } from 'vitest';
import { PLANK_COUNT, PLANKS, planksFor } from './boat';

describe('boat', () => {
  it('is ten separate planks, keel first and posts last', () => {
    expect(PLANK_COUNT).toBe(10);
    expect(PLANKS[0]?.id).toBe('keel');
    expect(PLANKS.slice(-2).map((p) => p.id)).toEqual(['stern', 'prow']);
    expect(new Set(PLANKS.map((p) => p.id)).size).toBe(10);
    for (const p of PLANKS) expect(p.d).not.toMatch(/NaN|undefined/);
  });

  it('maps progress to planks and finishes at 1', () => {
    expect(planksFor(0)).toBe(0);
    expect(planksFor(0.5)).toBe(5);
    expect(planksFor(1)).toBe(10);
    expect(planksFor(3)).toBe(10);
  });
});
