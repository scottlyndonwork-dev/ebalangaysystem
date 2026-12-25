import { describe, expect, it } from 'vitest';
import { formatNational, maskPhone, nationalDigits, toE164 } from './phone';

describe('phone input', () => {
  it.each([
    ['09171234567', '+639171234567'],
    ['9171234567', '+639171234567'],
    ['+639171234567', '+639171234567'],
    ['639171234567', '+639171234567'],
    ['0917-123-4567', '+639171234567'],
    ['0917 123 4567', '+639171234567'],
  ])('reads %s as %s', (typed, e164) => {
    expect(toE164(typed)).toBe(e164);
  });

  it('is incomplete or refused until it is a full mobile number', () => {
    expect(toE164('0917123456')).toBeNull();
    expect(toE164('')).toBeNull();
    // Landlines don't start with 9 after the country code.
    expect(toE164('0821234567')).toBeNull();
  });

  it('keeps at most 10 national digits and formats them', () => {
    expect(nationalDigits('091712345678999')).toBe('9171234567');
    expect(formatNational('91712')).toBe('917 12');
    expect(formatNational('9171234567')).toBe('917 123 4567');
  });

  it('masks the middle digits', () => {
    expect(maskPhone('+639171234567')).toBe('+63 917 *** 4567');
  });
});
