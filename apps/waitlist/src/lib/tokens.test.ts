import { readFileSync } from 'node:fs';
import path from 'node:path';
import { waitlistColors } from '@ebalangay/shared/design';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(import.meta.dirname, '../app/globals.css'), 'utf8');
const cssName = (key: string) => `--color-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

describe('waitlist tokens', () => {
  it('globals.css uses the shared waitlist colors', () => {
    for (const [key, value] of Object.entries(waitlistColors)) {
      expect(css.toLowerCase(), key).toContain(`${cssName(key)}: ${value.toLowerCase()};`);
    }
  });
});
