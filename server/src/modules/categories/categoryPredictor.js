const BANK_NOISE_TOKENS = new Set([
  'upi',
  'imps',
  'neft',
  'rtgs',
  'pos',
  'atm',
  'bil',
  'ach',
  'nach',
  'ecs',
  'mb',
  'ib',
  'dep',
  'wdl',
  'tfr',
  'trf',
  'cr',
  'dr',
  'pay',
  'paid',
  'paym',
  'payment',
  'transfer',
  'sent',
  'received',
  'from',
  'to',
  'by',
  'no',
  'ref',
  'remar',
  'remark',
  'remarks',
  'at',
  'the',
  'and',
  'for',
  'with',
  'sbin',
  'hdfc',
  'icic',
  'utib',
  'yesb',
  'kkbk',
  'ioba',
  'ujvn',
  'karb',
  'ppiw',
  'cnrb',
  'idfb',
  'indb',
  'fdrl',
  'bkid',
  'punb',
  'ubin',
  'kvbl',
  'airp',
  'pytm',
]);

export const KEYWORD_CATEGORY_RULES = [
  {
    pattern:
      /(swiggy|zomato|ubereats|uber\s*eats|doordash|starbucks|cafe|coffee|restaurant|dining|pizza|dominos|mcdonald|kfc|burger|bakery|biryani|chai|tea|food|eatery|dhaba|canteen|tiffin|mess|sweet|ice\s*cream|bistro|diner)/i,
    candidates: ['Dining', 'Groceries'],
    type: 'expense',
  },
  {
    pattern:
      /(blinkit|zepto|bigbasket|instamart|dmart|ratnadeep|grocery|groceries|supermarket|whole\s*foods|trader\s*joe|spencer|more\s*megastore|reliance\s*fresh|nature.?s\s*basket|dunzo|milk|dairy|kirana|mart\b|vegetables|fruits|provision)/i,
    candidates: ['Groceries', 'Dining'],
    type: 'expense',
  },
  {
    pattern:
      /(uber|ola|rapido|namma\s*yatri|metro|fuel|petrol|diesel|hpcl|bpcl|iocl|indianoil|bharat\s*petroleum|shell|irctc|railway|airline|indigo|air\s*india|vistara|akasa|spicejet|flight|parking|fastag|toll|redbus|makemytrip|goibibo|yatra|\b(cab|bus|train|auto|flight)\b)/i,
    candidates: ['Transport', 'Travel'],
    type: 'expense',
  },
  {
    pattern:
      /(netflix|spotify|prime\s*video|amazon\s*prime|youtube|hotstar|disney|jiocinema|sonyliv|zee5|icloud|apple\.com|chatgpt|openai|claude|adobe|notion|canva|figma|github|microsoft\s*365|bookmyshow|pvr|inox|steam|playstation|xbox|subscription|membership)/i,
    candidates: ['Subscriptions', 'Entertainment'],
    type: 'expense',
  },
  {
    pattern:
      /(electricity|bescom|tata\s*power|adani\s*elec|mseb|tsspdcl|tgnpdcl|water\s*bill|broadband|wifi|jio|airtel|vodafone|\bvi\b|bsnl|act\s*fibernet|hathway|verizon|at&t|comcast|gas\s*bill|indane|bharatgas|hpgas|rechar|recharge|dth|tatasky|tataplay|dishtv|utility|utilities)/i,
    candidates: ['Utilities'],
    type: 'expense',
  },
  {
    pattern:
      /(pharmacy|apollo|hospital|clinic|doctor|medical|medplus|pharmeasy|1mg|netmeds|practo|diagnostic|lal\s*path|thyrocare|lab\b|dental|health|medicine|chemist)/i,
    candidates: ['Healthcare'],
    type: 'expense',
  },
  {
    pattern:
      /(rent|landlord|housing|maintenance|nobroker|mygate|society|mortgage|property\s*tax|brokerage|pg\s*rent|hostel)/i,
    candidates: ['Housing'],
    type: 'expense',
  },
  {
    pattern:
      /(amazon|flipkart|myntra|ajio|meesho|nykaa|tatacliq|decathlon|ikea|zudio|westside|pantaloons|croma|reliance\s*digital|vijay\s*sales|apple\s*store|lenskart|uniqlo|zara|h&m|mall|shopping|apparel|fashion|electronics|vyapar)/i,
    candidates: ['Shopping', 'Other'],
    type: 'expense',
  },
  {
    pattern: /(salary|payroll|stipend|wages|sal\s*cr|monthly\s*pay|paycheck|bonus)/i,
    candidates: ['Salary'],
    type: 'income',
  },
  {
    pattern:
      /(freelance|upwork|fiverr|toptal|consulting|invoice|client\s*pay|razorpay|stripe\s*payout|retainer|royalty)/i,
    candidates: ['Freelance', 'Salary'],
    type: 'income',
  },
  {
    pattern:
      /(dividend|interest|int\.?\s*pd|mutual\s*fund|zerodha|groww|upstox|kuvera|etf|stock|redemption|maturity|coupon)/i,
    candidates: ['Investments'],
    type: 'income',
  },
  {
    pattern: /(refund|cashback|reversal|reimbursement|reward)/i,
    candidates: ['Other Income', 'Salary'],
    type: 'income',
  },
];

/**
 * Normalizes a bank/UPI narration to a stable merchant key for exact history matching.
 */
export function normalizeMerchantKey(description) {
  return String(description || '')
    .toLowerCase()
    .replace(/\b(upi|imps|neft|rtgs|pos|atm|bil|ach|nach|ecs|mb|ib|dep|wdl|tfr|trf|cr|dr)\b/g, ' ')
    .replace(/@[a-z0-9._-]+/g, ' ')
    .replace(/\d{4,}/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts informative merchant/payee tokens from a narration for fuzzy history scoring.
 */
export function extractMerchantTokens(description) {
  const cleaned = String(description || '')
    .toLowerCase()
    .replace(/@[a-z0-9._-]+/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];
  const seen = new Set();
  const tokens = [];
  for (const token of cleaned.split(' ')) {
    if (token.length < 3) continue;
    if (BANK_NOISE_TOKENS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Builds an exact + token-level frequency index from a user's recent transactions
 * (assumed sorted newest-first).
 */
export function buildCategoryHistoryIndex(recentTransactions) {
  const exactVotes = new Map();
  const tokenVotes = new Map();

  for (let idx = 0; idx < recentTransactions.length; idx += 1) {
    const txn = recentTransactions[idx];
    const catId = txn?.categoryId?.toString?.() || txn?.categoryId;
    if (!catId || !txn?.type) continue;

    const merchantKey = normalizeMerchantKey(txn.description);
    if (merchantKey) {
      const composite = `${txn.type}|${merchantKey}`;
      if (!exactVotes.has(composite)) exactVotes.set(composite, new Map());
      const bucket = exactVotes.get(composite);
      const prev = bucket.get(catId) || { count: 0, bestRecency: idx };
      bucket.set(catId, { count: prev.count + 1, bestRecency: Math.min(prev.bestRecency, idx) });
    }

    const tokens = extractMerchantTokens(txn.description);
    for (const token of tokens) {
      const composite = `${txn.type}|${token}`;
      if (!tokenVotes.has(composite)) tokenVotes.set(composite, new Map());
      const bucket = tokenVotes.get(composite);
      const prev = bucket.get(catId) || { count: 0, bestRecency: idx };
      bucket.set(catId, { count: prev.count + 1, bestRecency: Math.min(prev.bestRecency, idx) });
    }
  }

  return { exactVotes, tokenVotes };
}

function pickTopVotedCategory(voteBucket, byTypeMap) {
  if (!voteBucket || voteBucket.size === 0) return null;
  let best = null;
  for (const [catId, stats] of voteBucket.entries()) {
    const cat = byTypeMap.get(catId);
    if (!cat) continue;
    if (
      !best ||
      stats.count > best.count ||
      (stats.count === best.count && stats.bestRecency < best.bestRecency)
    ) {
      best = { category: cat, count: stats.count, bestRecency: stats.bestRecency };
    }
  }
  return best?.category || null;
}

function findCategoryByNames(byType, candidateNames) {
  for (const name of candidateNames) {
    const match = byType.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (match) return match;
  }
  return null;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Predicts the best matching category for a transaction using CSV hints,
 * exact & token-level user history, direct category names, keyword rules,
 * and safe "Other" fallbacks.
 */
export function predictCategory(
  description,
  type,
  userCategories,
  { learnedMap = null, historyIndex = null, hintCategory = undefined } = {}
) {
  const byType = userCategories.filter((c) => c.type === type);
  if (byType.length === 0) {
    return { category: null, confidence: 'low', matchReason: 'none' };
  }

  const byTypeMap = new Map(byType.map((c) => [c.id, c]));

  // 1. Honor explicit CSV Category column if provided and valid
  if (hintCategory) {
    const hinted = byType.find((c) => c.name.toLowerCase() === hintCategory.toLowerCase());
    if (hinted) {
      return { category: hinted, confidence: 'high', matchReason: 'csv_column' };
    }
  }

  // 2. Exact normalized merchant match from user's transaction history
  const merchantKey = normalizeMerchantKey(description);
  if (merchantKey) {
    if (historyIndex?.exactVotes) {
      const exactCat = pickTopVotedCategory(
        historyIndex.exactVotes.get(`${type}|${merchantKey}`),
        byTypeMap
      );
      if (exactCat) {
        return { category: exactCat, confidence: 'high', matchReason: 'history' };
      }
    } else if (learnedMap?.has(`${type}|${merchantKey}`)) {
      const learnedCat = byTypeMap.get(learnedMap.get(`${type}|${merchantKey}`));
      if (learnedCat) {
        return { category: learnedCat, confidence: 'high', matchReason: 'history' };
      }
    }
  }

  // 3. Token-level similarity against user's transaction history
  if (historyIndex?.tokenVotes) {
    const tokens = extractMerchantTokens(description);
    if (tokens.length > 0) {
      const scores = new Map();
      for (const token of tokens) {
        const bucket = historyIndex.tokenVotes.get(`${type}|${token}`);
        if (!bucket) continue;
        for (const [catId, stats] of bucket.entries()) {
          if (!byTypeMap.has(catId)) continue;
          const prev = scores.get(catId) || { matchedTokens: 0, totalVotes: 0, bestRecency: Infinity };
          scores.set(catId, {
            matchedTokens: prev.matchedTokens + 1,
            totalVotes: prev.totalVotes + stats.count,
            bestRecency: Math.min(prev.bestRecency, stats.bestRecency),
          });
        }
      }

      const ranked = [...scores.entries()].sort((a, b) => {
        if (b[1].matchedTokens !== a[1].matchedTokens) return b[1].matchedTokens - a[1].matchedTokens;
        if (b[1].totalVotes !== a[1].totalVotes) return b[1].totalVotes - a[1].totalVotes;
        return a[1].bestRecency - b[1].bestRecency;
      });

      if (ranked.length > 0) {
        const [topCatId, topStats] = ranked[0];
        const secondStats = ranked[1]?.[1];
        const isClearWinner =
          !secondStats ||
          topStats.matchedTokens > secondStats.matchedTokens ||
          topStats.totalVotes > secondStats.totalVotes;

        if (isClearWinner) {
          return {
            category: byTypeMap.get(topCatId),
            confidence: 'high',
            matchReason: 'history',
          };
        }
      }
    }
  }

  // 4. Direct match on user's custom or default category names (skip generic "Other")
  const rawLower = String(description || '').toLowerCase();
  const alphaDesc = rawLower.replace(/[^a-z0-9]/g, '');
  const direct = byType.find((c) => {
    const cleanName = c.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanName.length < 3 || cleanName.startsWith('other')) return false;
    if (cleanName.length <= 4) {
      return new RegExp(`\\b${escapeRegex(c.name.trim().toLowerCase())}\\b`, 'i').test(rawLower);
    }
    return alphaDesc.includes(cleanName);
  });
  if (direct) {
    return { category: direct, confidence: 'high', matchReason: 'category_name' };
  }

  // 5. Keyword / merchant rule matching (works on concatenated UPI narrations too)
  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.type === type && rule.pattern.test(description)) {
      const matched = findCategoryByNames(byType, rule.candidates);
      if (matched) {
        return { category: matched, confidence: 'medium', matchReason: 'keyword' };
      }
    }
  }

  // 6. Safe fallback: only pick an explicit "Other" / "General" / "Misc" bucket if present
  const otherBucket = byType.find((c) =>
    /^(other|other income|misc|miscellaneous|general)$/i.test(c.name)
  );
  if (otherBucket) {
    return { category: otherBucket, confidence: 'low', matchReason: 'fallback_other' };
  }

  return { category: null, confidence: 'low', matchReason: 'unmatched' };
}
