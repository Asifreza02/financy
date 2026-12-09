import { describe, expect, it } from 'vitest';
import { formatCents, parseMajorToCents } from '../utils/format.js';

describe('client format utilities', () => {
  it('converts major currency strings to integer cents accurately', () => {
    expect(parseMajorToCents('19.99')).toBe(1999);
    expect(parseMajorToCents('100')).toBe(10000);
    expect(parseMajorToCents('invalid')).toBe(0);
  });

  it('formats cents into localized currency strings', () => {
    expect(formatCents(12550, 'USD')).toBe('$125.50');
    expect(formatCents(-450, 'USD')).toBe('-$4.50');
  });
});

