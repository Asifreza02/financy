/**
 * Signed balance impact of a transaction in minor units (cents).
 */
export function getSignedAmountCents(type, amountCents) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error('amountCents must be a positive integer');
  }
  return type === 'income' ? amountCents : -amountCents;
}

/**
 * Budget utilization metrics and alert tier from limit and spent cents.
 */
export function computeBudgetMetrics(limitCents, spentCents) {
  if (!Number.isInteger(limitCents) || limitCents <= 0) {
    throw new Error('limitCents must be a positive integer');
  }
  const safeSpent = Math.max(0, Math.trunc(spentCents || 0));
  const utilizationPct = Math.round((safeSpent / limitCents) * 1000) / 10;
  const remainingCents = limitCents - safeSpent;

  let status = 'HEALTHY';
  if (safeSpent >= limitCents) {
    status = 'EXCEEDED';
  } else if (safeSpent * 100 >= limitCents * 80) {
    status = 'WARNING';
  }

  return {
    limitCents,
    spentCents: safeSpent,
    remainingCents,
    utilizationPct,
    status,
  };
}

