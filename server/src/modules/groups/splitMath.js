import { ApiError } from '../../utils/ApiError.js';

/**
 * Computes exact minor-unit shares across participants with deterministic
 * remainder distribution so sum(shareCents) === totalAmountCents always holds.
 */
export function computeSplits({ totalAmountCents, splitMethod, participants }) {
  if (!Number.isInteger(totalAmountCents) || totalAmountCents <= 0) {
    throw ApiError.badRequest('totalAmountCents must be a positive integer', undefined, 'INVALID_SPLIT');
  }
  if (!Array.isArray(participants) || participants.length === 0) {
    throw ApiError.badRequest('At least one participant is required', undefined, 'INVALID_SPLIT');
  }

  const uniqueKeys = new Set(participants.map((p) => p.memberKey));
  if (uniqueKeys.size !== participants.length) {
    throw ApiError.badRequest('Duplicate participants in split', undefined, 'DUPLICATE_PARTICIPANT');
  }

  if (splitMethod === 'exact') {
    const splits = participants.map((p) => {
      if (!Number.isInteger(p.amountCents) || p.amountCents < 0) {
        throw ApiError.badRequest('Exact split amounts must be non-negative integers', undefined, 'INVALID_SPLIT');
      }
      return {
        memberKey: p.memberKey,
        shareCents: p.amountCents,
        weightOrBps: p.amountCents,
      };
    });
    const sum = splits.reduce((acc, s) => acc + s.shareCents, 0);
    if (sum !== totalAmountCents) {
      throw ApiError.badRequest(
        `Exact split sum (${sum}) must equal totalAmountCents (${totalAmountCents})`,
        undefined,
        'SPLIT_SUM_MISMATCH'
      );
    }
    return splits;
  }

  let weights;
  if (splitMethod === 'equal') {
    weights = participants.map(() => 1);
  } else if (splitMethod === 'percent') {
    weights = participants.map((p) => {
      if (!Number.isInteger(p.percentBps) || p.percentBps < 0) {
        throw ApiError.badRequest('percentBps must be a non-negative integer', undefined, 'INVALID_SPLIT');
      }
      return p.percentBps;
    });
    const totalBps = weights.reduce((a, b) => a + b, 0);
    if (totalBps !== 10000) {
      throw ApiError.badRequest(
        `Percentage split basis points must sum to 10000 (got ${totalBps})`,
        undefined,
        'SPLIT_PERCENT_MISMATCH'
      );
    }
  } else if (splitMethod === 'shares') {
    weights = participants.map((p) => {
      const w = Number(p.weight);
      if (!Number.isInteger(w) || w <= 0) {
        throw ApiError.badRequest('Share weights must be positive integers', undefined, 'INVALID_SPLIT');
      }
      return w;
    });
  } else {
    throw ApiError.badRequest(`Unsupported splitMethod: ${splitMethod}`, undefined, 'INVALID_SPLIT');
  }

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight <= 0) {
    throw ApiError.badRequest('Total split weight must be > 0', undefined, 'INVALID_SPLIT');
  }

  const floored = participants.map((p, idx) => ({
    memberKey: p.memberKey,
    shareCents: Math.floor((totalAmountCents * weights[idx]) / totalWeight),
    weightOrBps: weights[idx],
  }));

  let remainder = totalAmountCents - floored.reduce((acc, s) => acc + s.shareCents, 0);
  for (let i = 0; i < floored.length && remainder > 0; i += 1) {
    if (weights[i] > 0) {
      floored[i].shareCents += 1;
      remainder -= 1;
    }
  }

  return floored;
}

/**
 * Computes per-member net balances and a greedy minimum-transfers settlement plan.
 */
export function computeBalancesAndSimplifiedDebts({ members, expenses, settlements }) {
  const statsMap = new Map();
  for (const m of members) {
    statsMap.set(m.memberKey, {
      memberKey: m.memberKey,
      paidCents: 0,
      owedCents: 0,
      settledSentCents: 0,
      settledReceivedCents: 0,
      netCents: 0,
    });
  }

  const ensureEntry = (key) => {
    if (!statsMap.has(key)) {
      statsMap.set(key, {
        memberKey: key,
        paidCents: 0,
        owedCents: 0,
        settledSentCents: 0,
        settledReceivedCents: 0,
        netCents: 0,
      });
    }
    return statsMap.get(key);
  };

  for (const exp of expenses) {
    const payer = ensureEntry(exp.paidByMemberKey);
    payer.paidCents += exp.totalAmountCents;
    for (const split of exp.splits) {
      const participant = ensureEntry(split.memberKey);
      participant.owedCents += split.shareCents;
    }
  }

  for (const s of settlements) {
    if (s.status !== 'confirmed') continue;
    const from = ensureEntry(s.fromMemberKey);
    const to = ensureEntry(s.toMemberKey);
    from.settledSentCents += s.amountCents;
    to.settledReceivedCents += s.amountCents;
  }

  const balances = [];
  const creditors = [];
  const debtors = [];

  for (const entry of statsMap.values()) {
    entry.netCents =
      entry.paidCents - entry.owedCents + entry.settledSentCents - entry.settledReceivedCents;
    balances.push(entry);
    if (entry.netCents > 0) {
      creditors.push({ memberKey: entry.memberKey, remaining: entry.netCents });
    } else if (entry.netCents < 0) {
      debtors.push({ memberKey: entry.memberKey, remaining: -entry.netCents });
    }
  }

  creditors.sort((a, b) => b.remaining - a.remaining || a.memberKey.localeCompare(b.memberKey));
  debtors.sort((a, b) => b.remaining - a.remaining || a.memberKey.localeCompare(b.memberKey));

  const simplifiedDebts = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const transfer = Math.min(debtor.remaining, creditor.remaining);

    if (transfer > 0) {
      simplifiedDebts.push({
        fromMemberKey: debtor.memberKey,
        toMemberKey: creditor.memberKey,
        amountCents: transfer,
      });
    }

    debtor.remaining -= transfer;
    creditor.remaining -= transfer;
    if (debtor.remaining === 0) i += 1;
    if (creditor.remaining === 0) j += 1;
  }

  return { balances, simplifiedDebts };
}
