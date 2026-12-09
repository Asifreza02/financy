import { describe, expect, it } from 'vitest';
import {
  computeBalancesAndSimplifiedDebts,
  computeSplits,
} from '../../src/modules/groups/splitMath.js';

describe('splitMath', () => {
  it('splits odd cent totals equally with deterministic remainder distribution', () => {
    const splits = computeSplits({
      totalAmountCents: 1000, // $10.00 across 3 people -> 334, 333, 333
      splitMethod: 'equal',
      participants: [{ memberKey: 'u:a' }, { memberKey: 'u:b' }, { memberKey: 'u:c' }],
    });
    expect(splits.map((s) => s.shareCents)).toEqual([334, 333, 333]);
    expect(splits.reduce((sum, s) => sum + s.shareCents, 0)).toBe(1000);
  });

  it('validates exact and percentage splits strictly', () => {
    const percentSplits = computeSplits({
      totalAmountCents: 20000,
      splitMethod: 'percent',
      participants: [
        { memberKey: 'u:a', percentBps: 7500 },
        { memberKey: 'u:b', percentBps: 2500 },
      ],
    });
    expect(percentSplits.map((s) => s.shareCents)).toEqual([15000, 5000]);

    expect(() =>
      computeSplits({
        totalAmountCents: 1000,
        splitMethod: 'exact',
        participants: [
          { memberKey: 'u:a', amountCents: 400 },
          { memberKey: 'u:b', amountCents: 500 },
        ],
      })
    ).toThrow(/must equal totalAmountCents/i);
  });

  it('computes net balances and simplifies multi-party debts', () => {
    const members = [{ memberKey: 'u:a' }, { memberKey: 'u:b' }, { memberKey: 'u:c' }];
    const expenses = [
      {
        paidByMemberKey: 'u:a',
        totalAmountCents: 3000,
        splits: [
          { memberKey: 'u:a', shareCents: 1000 },
          { memberKey: 'u:b', shareCents: 1000 },
          { memberKey: 'u:c', shareCents: 1000 },
        ],
      },
      {
        paidByMemberKey: 'u:b',
        totalAmountCents: 1500,
        splits: [
          { memberKey: 'u:a', shareCents: 500 },
          { memberKey: 'u:b', shareCents: 500 },
          { memberKey: 'u:c', shareCents: 500 },
        ],
      },
    ];
    // Net: A = +1500, B = 0, C = -1500 -> single transfer C -> A: 1500
    const res = computeBalancesAndSimplifiedDebts({
      members,
      expenses,
      settlements: [],
    });

    expect(res.balances.find((b) => b.memberKey === 'u:a').netCents).toBe(1500);
    expect(res.balances.find((b) => b.memberKey === 'u:b').netCents).toBe(0);
    expect(res.balances.find((b) => b.memberKey === 'u:c').netCents).toBe(-1500);
    expect(res.simplifiedDebts).toEqual([
      { fromMemberKey: 'u:c', toMemberKey: 'u:a', amountCents: 1500 },
    ]);
  });
});
