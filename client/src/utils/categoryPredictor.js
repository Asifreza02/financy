const KEYWORD_CATEGORY_RULES = [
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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function predictCategoryClient(description, type, categories) {
  const byType = (categories || []).filter((c) => c.type === type);
  if (byType.length === 0) {
    return { category: null, confidence: 'low', matchReason: 'none' };
  }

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

  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.type === type && rule.pattern.test(description || '')) {
      for (const name of rule.candidates) {
        const matched = byType.find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (matched) {
          return { category: matched, confidence: 'medium', matchReason: 'keyword' };
        }
      }
    }
  }

  const otherBucket = byType.find((c) =>
    /^(other|other income|misc|miscellaneous|general)$/i.test(c.name)
  );
  if (otherBucket) {
    return { category: otherBucket, confidence: 'low', matchReason: 'fallback_other' };
  }

  return { category: byType[0], confidence: 'low', matchReason: 'default' };
}
