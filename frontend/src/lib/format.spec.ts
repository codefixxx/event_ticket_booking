import { describe, expect, it } from 'vitest';
import { formatPaiseToRupees, parseRupeesToPaise } from './format';

describe('format helpers', () => {
  it('converts valid Rupee strings (up to 2 decimals) to integer paise with Math.round', () => {
    expect(parseRupeesToPaise('0')).toBe(0);
    expect(parseRupeesToPaise('1500')).toBe(150_000);
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise(' 250.5 ')).toBe(25_050);
  });

  it('rejects negative, >2 decimal, and non-numeric Rupee inputs', () => {
    expect(parseRupeesToPaise('')).toBeNull();
    expect(parseRupeesToPaise('-10')).toBeNull();
    expect(parseRupeesToPaise('10.123')).toBeNull();
    expect(parseRupeesToPaise('abc')).toBeNull();
  });

  it('formats paise to Rupees or Free', () => {
    expect(formatPaiseToRupees(0)).toBe('Free');
    expect(formatPaiseToRupees(150_000)).toBe('₹1,500.00');
    expect(formatPaiseToRupees(9950)).toBe('₹99.50');
  });
});
