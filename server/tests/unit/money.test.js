import { describe, expect, it } from 'vitest';
import { computeBudgetMetrics, getSignedAmountCents } from '../../src/utils/money.js';

describe('money utilities', () => {
  it('computes signed amounts accurately in minor units', () => {
    expect(getSignedAmountCents('income', 2500)).toBe(2500);
    expect(getSignedAmountCents('expense', 2500)).toBe(-2500);
    expect(() => getSignedAmountCents('expense', 0)).toThrow();
    expect(() => getSignedAmountCents('expense', 12.5)).toThrow();
  });

  it('evaluates budget utilization tiers (HEALTHY, WARNING, EXCEEDED)', () => {
    expect(computeBudgetMetrics(10000, 7900)).toEqual({
      limitCents: 10000,
      spentCents: 7900,
      remainingCents: 2100,
      utilizationPct: 79,
      status: 'HEALTHY',
    });

    expect(computeBudgetMetrics(10000, 8000).status).toBe('WARNING');
    expect(computeBudgetMetrics(10000, 9999).status).toBe('WARNING');

    const exceeded = computeBudgetMetrics(10000, 12500);
    expect(exceeded.status).toBe('EXCEEDED');
    expect(exceeded.remainingCents).toBe(-2500);
    expect(exceeded.utilizationPct).toBe(125);
  });
});

