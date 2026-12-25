import { describe, expect, it } from 'vitest';
import {
  BUTUAN_BARANGAYS,
  BUTUAN_BARANGAYS_SOURCE,
  BUTUAN_CITY_PSGC,
  findBarangay,
  isButuanBarangay,
} from './barangays.js';

describe('Butuan barangays', () => {
  it('are the 86 from PSA, with unique codes under City of Butuan', () => {
    expect(BUTUAN_BARANGAYS).toHaveLength(86);
    expect(BUTUAN_BARANGAYS_SOURCE).not.toBe('');
    expect(new Set(BUTUAN_BARANGAYS.map((b) => b.code)).size).toBe(86);
    expect(new Set(BUTUAN_BARANGAYS.map((b) => b.name)).size).toBe(86);
    for (const b of BUTUAN_BARANGAYS) {
      expect(b.code).toMatch(/^\d{10}$/);
      expect(b.code.slice(0, 7)).toBe(BUTUAN_CITY_PSGC.slice(0, 7));
      expect(b.code).not.toBe(BUTUAN_CITY_PSGC);
    }
  });

  it('looks up by code', () => {
    expect(findBarangay('1630400100')?.name).toBe('Santo Niño');
    expect(isButuanBarangay('1630400000')).toBe(false);
    expect(findBarangay(null)).toBeUndefined();
  });
});
