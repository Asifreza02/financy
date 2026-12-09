import crypto from 'node:crypto';
import { parse as parseCsvSync } from 'csv-parse/sync';
import { getDocument, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ApiError } from '../../utils/ApiError.js';
import { normalizeMerchantKey, predictCategory } from '../categories/categoryPredictor.js';

export { normalizeMerchantKey };

const MONTHS = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function buildValidatedUtcIso(year, monthIndex, day) {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== monthIndex ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString();
}

export function parseFlexibleDate(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|T|\s|$)/);
  if (m) {
    const [, y, mo, d] = m.map(Number);
    return buildValidatedUtcIso(y, mo - 1, d);
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (or MM/DD/YYYY if middle > 12)
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;

    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    }
    return buildValidatedUtcIso(y, month - 1, day);
  }

  // DD MMM YYYY, DD-MMM-YYYY, or DD/MMM/YYYY (with optional trailing timestamp)
  m = text.match(/^(\d{1,2})[\s-/]([A-Za-z]{3})[\s-/](\d{2,4})(?:\s.*)?$/);
  if (m) {
    const day = Number(m[1]);
    const month = MONTHS[m[2].toLowerCase()];
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (month !== undefined) {
      return buildValidatedUtcIso(y, month, day);
    }
  }

  // MMM DD, YYYY or MMM DD YYYY
  m = text.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{2,4})(?:\s.*)?$/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (month !== undefined) {
      return buildValidatedUtcIso(y, month, day);
    }
  }

  return null;
}

export function parseMoneyToCents(raw, { allowZero = false } = {}) {
  if (raw === null || raw === undefined) return null;
  let str = String(raw).trim();
  if (!str || str === '-' || str === '--') return null;

  let isNegative = false;
  if (/^\(.*\)$/.test(str)) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  }

  str = str.replace(/(?:INR|USD|EUR|GBP|RS\.?|CR|DR)/gi, '').replace(/[₹$€£,\s]/g, '');

  if (str.startsWith('-')) {
    isNegative = true;
    str = str.slice(1);
  } else if (str.startsWith('+')) {
    str = str.slice(1);
  }

  if (!/^\d+(?:\.\d+)?$/.test(str)) return null;

  const num = Number(str);
  if (!Number.isFinite(num)) return null;
  if (num === 0 && !allowZero) return null;
  const cents = Math.round(num * 100);
  return isNegative ? -cents : cents;
}

function normalizeHeader(cell) {
  return String(cell || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function detectCsvColumns(rows) {
  const limit = Math.min(rows.length, 25);
  for (let i = 0; i < limit; i += 1) {
    const normalized = rows[i].map(normalizeHeader);

    const dateIdx = normalized.findIndex(
      (h) =>
        h === 'date' ||
        h.includes('txndate') ||
        h.includes('transactiondate') ||
        h.includes('transdate') ||
        h.includes('valuedate') ||
        h.includes('valuedt') ||
        h.includes('posteddate') ||
        h.includes('postingdate')
    );

    const descIdx = normalized.findIndex(
      (h) =>
        h.includes('narration') ||
        h.includes('description') ||
        h.includes('particulars') ||
        h.includes('remarks') ||
        h.includes('details') ||
        h.includes('memo') ||
        h.includes('merchant') ||
        h.includes('payee') ||
        h === 'desc'
    );

    const isCombinedDrCr = (h) =>
      (h.includes('debit') && h.includes('credit')) || h.includes('drcr') || h.includes('crdr');

    const debitIdx = normalized.findIndex(
      (h) =>
        !isCombinedDrCr(h) &&
        (h.includes('debit') ||
          h.includes('withdrawal') ||
          h.includes('paidout') ||
          h.includes('outflow') ||
          h === 'dr' ||
          h === 'dramt' ||
          h === 'dramount')
    );

    const creditIdx = normalized.findIndex(
      (h) =>
        !isCombinedDrCr(h) &&
        (h.includes('credit') ||
          h.includes('deposit') ||
          h.includes('paidin') ||
          h.includes('inflow') ||
          h === 'cr' ||
          h === 'cramt' ||
          h === 'cramount')
    );

    const amountIdx = normalized.findIndex(
      (h) => (h.includes('amount') || h.includes('amt')) && !h.includes('balance')
    );

    const balanceIdx = normalized.findIndex((h) => h.includes('balance') || h === 'bal');

    const typeIdx = normalized.findIndex(
      (h) =>
        h === 'type' ||
        h.includes('transactiontype') ||
        h.includes('txntype') ||
        h.includes('entrytype') ||
        h.includes('drcr') ||
        h.includes('crdr') ||
        h.includes('debitcredit') ||
        h.includes('indicator')
    );

    const categoryIdx = normalized.findIndex((h) => h.includes('category'));

    if (dateIdx !== -1 && (debitIdx !== -1 || creditIdx !== -1 || amountIdx !== -1)) {
      return {
        headerRowIdx: i,
        dateIdx,
        descIdx,
        debitIdx,
        creditIdx,
        amountIdx,
        balanceIdx,
        typeIdx,
        categoryIdx,
      };
    }
  }
  return null;
}

function inferTypeFromMarker(typeText, rawCell = '') {
  const upperType = String(typeText || '').trim().toUpperCase();
  const upperCell = String(rawCell || '').trim().toUpperCase();

  if (
    upperType === 'CR' ||
    upperType === 'C' ||
    /\b(CR|CREDIT|IN|DEPOSIT|INCOME|RECEIVED|ADDED|REFUND)\b/.test(upperType) ||
    /(?:\bCR\b|\d\s*CR$)/i.test(upperCell)
  ) {
    return 'income';
  }
  if (
    upperType === 'DR' ||
    upperType === 'D' ||
    /\b(DR|DEBIT|OUT|WITHDRAWAL|EXPENSE|PAID|SENT)\b/.test(upperType) ||
    /(?:\bDR\b|\d\s*DR$)/i.test(upperCell)
  ) {
    return 'expense';
  }
  return null;
}

function inferExplicitTypeFromText(description) {
  if (
    /\b(?:WDL\s+TFR|UPI\/DR\/|DR\/|DEBITED|WITHDRAWAL|TO\s+(?:TRANSFER|NEFT|IMPS|UPI|POS|ATM|CLG))\b/i.test(
      description
    )
  ) {
    return 'expense';
  }
  if (
    /\b(?:DEP\s+TFR|UPI\/CR\/|CR\/|CREDITED|BY\s+(?:TRANSFER|NEFT|IMPS|UPI|SALARY|CASH|CLG))\b/i.test(
      description
    )
  ) {
    return 'income';
  }
  return null;
}

function inferTypeFromNarration(description) {
  const explicit = inferExplicitTypeFromText(description);
  if (explicit) return explicit;
  return /(salary|payroll|stipend|wages|sal\s*cr|refund|cashback|reversal|dividend|interest|int\.?\s*pd|deposit|received\s*from|reimbursement|freelance|payout)/i.test(
    description
  )
    ? 'income'
    : 'expense';
}

/**
 * Resolves ambiguous transaction types using bidirectional running balance math
 * (automatically handles both oldest-first and newest-first bank statements).
 */
function resolveTypesWithRunningBalance(entries) {
  let ascScore = 0;
  let descScore = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const curr = entries[i];
    if (curr.rowBalanceCents === null) continue;

    if (i > 0 && entries[i - 1].rowBalanceCents !== null) {
      const diffAsc = Math.abs(curr.rowBalanceCents - entries[i - 1].rowBalanceCents);
      if (Math.abs(diffAsc - curr.amountCents) <= 2) {
        ascScore += 1;
      }
    }

    if (i + 1 < entries.length && entries[i + 1].rowBalanceCents !== null) {
      const diffDesc = Math.abs(curr.rowBalanceCents - entries[i + 1].rowBalanceCents);
      if (Math.abs(diffDesc - curr.amountCents) <= 2) {
        descScore += 1;
      }
    }
  }

  const direction = descScore > ascScore ? 'desc' : ascScore > descScore ? 'asc' : null;
  const strongBalanceConsensus = ascScore >= 2 || descScore >= 2;

  for (let i = 0; i < entries.length; i += 1) {
    const curr = entries[i];
    let balanceType = null;

    if (direction === 'desc' && curr.rowBalanceCents !== null && i + 1 < entries.length) {
      const nextBal = entries[i + 1].rowBalanceCents;
      if (nextBal !== null) {
        const diff = curr.rowBalanceCents - nextBal;
        if (diff !== 0 && Math.abs(Math.abs(diff) - curr.amountCents) <= 2) {
          balanceType = diff > 0 ? 'income' : 'expense';
        }
      }
    } else if (direction === 'asc' && curr.rowBalanceCents !== null && i > 0) {
      const prevBal = entries[i - 1].rowBalanceCents;
      if (prevBal !== null) {
        const diff = curr.rowBalanceCents - prevBal;
        if (diff !== 0 && Math.abs(Math.abs(diff) - curr.amountCents) <= 2) {
          balanceType = diff > 0 ? 'income' : 'expense';
        }
      }
    }

    if (balanceType && (!curr.type || strongBalanceConsensus)) {
      curr.type = balanceType;
    } else if (!curr.type) {
      curr.type = inferTypeFromNarration(curr.description);
    }
  }

  return entries.map(({ rowBalanceCents: _rb, ...rest }) => rest);
}

export function parseCsvStatement(buffer) {
  const content = buffer.toString('utf8');
  if (!content.trim()) {
    throw ApiError.badRequest('Uploaded CSV file is empty', undefined, 'EMPTY_STATEMENT');
  }

  let rows;
  try {
    rows = parseCsvSync(content, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    });
  } catch {
    throw ApiError.badRequest('Unable to parse CSV format', undefined, 'INVALID_CSV');
  }

  const cols = detectCsvColumns(rows);
  if (!cols) {
    throw ApiError.badRequest(
      'Could not detect Date and Amount/Debit/Credit columns in CSV header',
      undefined,
      'UNRECOGNIZED_CSV_COLUMNS'
    );
  }

  const hasSignedNegatives =
    cols.amountIdx !== -1 &&
    rows.slice(cols.headerRowIdx + 1).some((r) => {
      const val = parseMoneyToCents(r[cols.amountIdx]);
      return val !== null && val < 0;
    });

  const entries = [];
  for (let i = cols.headerRowIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const occurredAt = parseFlexibleDate(row[cols.dateIdx]);
    if (!occurredAt) continue;

    let type = null;
    let amountCents = null;

    if (cols.debitIdx !== -1 || cols.creditIdx !== -1) {
      const debit = cols.debitIdx !== -1 ? parseMoneyToCents(row[cols.debitIdx]) : null;
      const credit = cols.creditIdx !== -1 ? parseMoneyToCents(row[cols.creditIdx]) : null;
      if (debit && Math.abs(debit) > 0) {
        type = 'expense';
        amountCents = Math.abs(debit);
      } else if (credit && Math.abs(credit) > 0) {
        type = 'income';
        amountCents = Math.abs(credit);
      }
    }

    if (!amountCents && cols.amountIdx !== -1) {
      const rawCell = String(row[cols.amountIdx] || '');
      const parsed = parseMoneyToCents(rawCell);
      if (parsed && Math.abs(parsed) > 0) {
        amountCents = Math.abs(parsed);
        const typeCell = cols.typeIdx !== -1 ? row[cols.typeIdx] : '';
        const explicitMarker = inferTypeFromMarker(typeCell, rawCell);
        if (explicitMarker) {
          type = explicitMarker;
        } else if (parsed < 0) {
          type = 'expense';
        } else if (hasSignedNegatives) {
          type = 'income';
        } else if (cols.balanceIdx === -1) {
          type = inferTypeFromNarration(
            cols.descIdx !== -1 && row[cols.descIdx] ? String(row[cols.descIdx]) : ''
          );
        }
      }
    }

    if (!amountCents) continue;

    const rowBalanceCents =
      cols.balanceIdx !== -1 ? parseMoneyToCents(row[cols.balanceIdx], { allowZero: true }) : null;

    const rawDesc =
      cols.descIdx !== -1 && row[cols.descIdx] ? String(row[cols.descIdx]).trim() : 'Bank Entry';
    const description = rawDesc.replace(/\s+/g, ' ').slice(0, 140) || 'Bank Entry';
    const hintCategory =
      cols.categoryIdx !== -1 && row[cols.categoryIdx]
        ? String(row[cols.categoryIdx]).trim()
        : undefined;

    entries.push({
      occurredAt,
      type,
      amountCents,
      rowBalanceCents,
      description,
      hintCategory,
      rawLine: row.join(' | ').slice(0, 240),
    });
  }

  return resolveTypesWithRunningBalance(entries);
}

function groupPdfItemsIntoLines(items, page = 1) {
  const lines = [];
  for (const item of items) {
    const str = String(item.str || '').trim();
    if (!str) continue;
    const x = item.transform?.[4] ?? 0;
    const width = typeof item.width === 'number' ? item.width : 0;
    const centerX = x + width / 2;
    const y = item.transform?.[5] ?? 0;

    let bucket = lines.find((line) => Math.abs(line.y - y) <= 3.5);
    if (!bucket) {
      bucket = { y, page, parts: [] };
      lines.push(bucket);
    }
    bucket.parts.push({ x, centerX, width, str });
  }

  lines.sort((a, b) => b.y - a.y);
  return lines.map((line) => {
    line.parts.sort((a, b) => a.x - b.x);
    return {
      y: line.y,
      page: line.page,
      text: line.parts.map((p) => p.str).join('  '),
      parts: line.parts,
    };
  });
}

function isCombinedDrCrHeader(h) {
  return (h.includes('debit') && h.includes('credit')) || h.includes('drcr') || h.includes('crdr');
}

function isDebitHeader(h) {
  if (isCombinedDrCrHeader(h)) return false;
  return (
    h.includes('debit') ||
    h.includes('withdrawal') ||
    h.includes('paidout') ||
    h.includes('outflow') ||
    h === 'dr' ||
    h === 'dramt' ||
    h === 'dramount'
  );
}

function isCreditHeader(h) {
  if (isCombinedDrCrHeader(h)) return false;
  return (
    h.includes('credit') ||
    h.includes('deposit') ||
    h.includes('paidin') ||
    h.includes('inflow') ||
    h === 'cr' ||
    h === 'cramt' ||
    h === 'cramount'
  );
}

function detectPdfColumnLayoutAt(lines, startIdx) {
  const line = lines[startIdx];
  const joined = line.text.toLowerCase();
  if (!joined.includes('date')) return null;

  const headerParts = [...line.parts];
  let headerEndIdx = startIdx;
  for (let j = startIdx + 1; j < Math.min(lines.length, startIdx + 4); j += 1) {
    if (lines[j].page === line.page && Math.abs(line.y - lines[j].y) <= 22) {
      headerParts.push(...lines[j].parts);
      headerEndIdx = j;
    } else {
      break;
    }
  }

  let debitX = null;
  let creditX = null;
  let amountX = null;
  let balanceX = null;
  const moneyPartXs = [];

  for (const part of headerParts) {
    const h = normalizeHeader(part.str);
    if (!h) continue;
    if (isDebitHeader(h)) {
      debitX = part.centerX;
      moneyPartXs.push(part.x);
    } else if (isCreditHeader(h)) {
      creditX = part.centerX;
      moneyPartXs.push(part.x);
    } else if ((h.includes('amount') || h === 'amt') && !h.includes('balance')) {
      amountX = part.centerX;
      moneyPartXs.push(part.x);
    } else if (h.includes('balance') || h === 'bal') {
      balanceX = part.centerX;
      moneyPartXs.push(part.x);
    }
  }

  if (debitX !== null && creditX !== null) {
    return {
      debitX,
      creditX,
      amountX,
      balanceX,
      minMoneyX: Math.min(...moneyPartXs),
      headerEndIdx,
    };
  }
  return null;
}

function detectPdfColumnLayout(lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const layout = detectPdfColumnLayoutAt(lines, i);
    if (layout) return layout;
  }
  return null;
}

const DATE_PREFIX_RE =
  /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-/][A-Za-z]{3}[\s-/]\d{2,4})(?:\s+|$)/;
const STANDALONE_DATE_RE =
  /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-/][A-Za-z]{3}[\s-/]\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;
const MONEY_TOKEN_RE =
  /(?<![A-Za-z0-9])[-+(]?\s*[₹$€£]?\s*[-+]?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}\s*(?:CR|DR)?\)?/gi;
const ENTRY_START_RE =
  /^(?:DEP\s+TFR|WDL\s+TFR|BY\s+(?:TRANSFER|NEFT|IMPS|UPI|CASH|CLG|SALARY)|TO\s+(?:TRANSFER|NEFT|IMPS|UPI|POS|ATM|CLG)|UPI\/(?:CR|DR)\/|IMPS\/|NEFT\/|RTGS\/)/i;
const BOILERPLATE_LINE_RE =
  /^(?:page\b|statement\b|opening\b|closing\b|balance\b|date\b|total\b|value\s+date\b|post\s+date\b|txn\s+date\b|brought\s+forward|carried\s+forward)/i;

export async function parsePdfStatement(buffer, password = undefined) {
  let loadingTask;
  let pdfDoc;
  try {
    loadingTask = getDocument({
      data: new Uint8Array(buffer),
      password: password || undefined,
      useSystemFonts: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      if (err.code === PasswordResponses.INCORRECT_PASSWORD) {
        throw ApiError.badRequest(
          'Incorrect PDF password. Please check and try again.',
          undefined,
          'PDF_PASSWORD_INCORRECT'
        );
      }
      throw ApiError.badRequest(
        'This PDF is password-protected. Please enter the PDF password to unlock it.',
        undefined,
        'PDF_PASSWORD_REQUIRED'
      );
    }
    throw ApiError.badRequest('Unable to read PDF file', undefined, 'INVALID_PDF');
  }

  const allLines = [];
  try {
    for (let p = 1; p <= pdfDoc.numPages; p += 1) {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      allLines.push(...groupPdfItemsIntoLines(textContent.items, p));
    }
  } finally {
    if (typeof pdfDoc?.cleanup === 'function') {
      await pdfDoc.cleanup();
    }
    if (typeof loadingTask?.destroy === 'function') {
      await loadingTask.destroy();
    }
  }

  if (allLines.map((l) => l.text).join('').trim().length === 0) {
    throw ApiError.badRequest(
      'No selectable text found in PDF. Scanned image PDFs are not supported; please export a digital PDF or CSV statement.',
      undefined,
      'SCANNED_PDF_UNSUPPORTED'
    );
  }

  let colLayout = detectPdfColumnLayout(allLines);
  const entries = [];
  let pendingPreLines = [];

  for (let lineIdx = 0; lineIdx < allLines.length; lineIdx += 1) {
    const lineObj = allLines[lineIdx];
    const line = lineObj.text;

    const headerHere = detectPdfColumnLayoutAt(allLines, lineIdx);
    if (headerHere) {
      colLayout = headerHere;
      pendingPreLines = [];
      lineIdx = headerHere.headerEndIdx;
      continue;
    }

    const dateMatch = line.match(DATE_PREFIX_RE);
    if (!dateMatch) {
      const cleaned = line.replace(/\s+/g, ' ').trim();
      if (cleaned && !/\d+\.\d{2}/.test(cleaned) && !BOILERPLATE_LINE_RE.test(cleaned)) {
        const last = entries[entries.length - 1];
        const belongsToNext =
          !last ||
          last.page !== lineObj.page ||
          pendingPreLines.length > 0 ||
          ENTRY_START_RE.test(cleaned);

        if (belongsToNext) {
          if (pendingPreLines.join(' ').length < 110) {
            pendingPreLines.push(cleaned);
          }
        } else if (last.description.length < 110) {
          last.description = `${last.description} ${cleaned}`.trim().slice(0, 140);
          if (!last.explicitType) {
            const updatedType = inferExplicitTypeFromText(last.description);
            if (updatedType) {
              last.type = updatedType;
              last.explicitType = true;
            }
          }
        }
      }
      continue;
    }

    const occurredAt = parseFlexibleDate(dateMatch[1]);
    if (!occurredAt) continue;

    let type = null;
    let explicitType = false;
    let amountCents = null;
    let rowBalanceCents = null;
    let rawDesc = '';

    // Strategy A: X-coordinate table columns (when both Debit and Credit headers exist)
    if (colLayout) {
      const descParts = [];
      for (const part of lineObj.parts) {
        const isDecimalMoney = /\.\d{2}\b/.test(part.str);
        const cents = isDecimalMoney ? parseMoneyToCents(part.str) : null;
        if (part.centerX < colLayout.minMoneyX - 35 || cents === null) {
          const trimmed = part.str.trim();
          if (!STANDALONE_DATE_RE.test(trimmed) && !/^[-–—]+$/.test(trimmed)) {
            descParts.push(trimmed);
          }
          continue;
        }

        const candidates = [
          { col: 'debit', dist: Math.abs(part.centerX - colLayout.debitX) },
          { col: 'credit', dist: Math.abs(part.centerX - colLayout.creditX) },
        ];
        if (colLayout.balanceX !== null) {
          candidates.push({ col: 'balance', dist: Math.abs(part.centerX - colLayout.balanceX) });
        }
        candidates.sort((a, b) => a.dist - b.dist);
        const nearest = candidates[0]?.col;

        if (nearest === 'balance') {
          rowBalanceCents = parseMoneyToCents(part.str, { allowZero: true });
        } else if (nearest === 'debit') {
          type = 'expense';
          explicitType = true;
          amountCents = Math.abs(cents);
        } else if (nearest === 'credit') {
          type = 'income';
          explicitType = true;
          amountCents = Math.abs(cents);
        }
      }
      rawDesc = descParts.join(' ');
    }

    // Strategy B: Line-based trailing money extraction + explicit marker / balance delta
    if (!amountCents) {
      const rest = line
        .slice(dateMatch[0].length)
        .replace(DATE_PREFIX_RE, '')
        .trim();
      const moneyMatches = [...rest.matchAll(MONEY_TOKEN_RE)];
      if (moneyMatches.length === 0) {
        pendingPreLines = [];
        continue;
      }

      const parsedAmounts = moneyMatches
        .map((m) => ({
          raw: m[0],
          index: m.index,
          cents: parseMoneyToCents(m[0]),
        }))
        .filter((a) => a.cents !== null);

      if (parsedAmounts.length === 0) {
        pendingPreLines = [];
        continue;
      }

      let amountObj = parsedAmounts[parsedAmounts.length - 1];
      if (parsedAmounts.length >= 2) {
        rowBalanceCents = parseMoneyToCents(parsedAmounts[parsedAmounts.length - 1].raw, {
          allowZero: true,
        });
        amountObj = parsedAmounts[parsedAmounts.length - 2];
      }

      amountCents = Math.abs(amountObj.cents);
      if (!amountCents) {
        pendingPreLines = [];
        continue;
      }

      // Inspect only the portion around the transaction amount (exclude trailing balance Cr/Dr)
      const afterAmountToNextMoney =
        parsedAmounts.length >= 2
          ? rest.slice(amountObj.index, parsedAmounts[parsedAmounts.length - 1].index)
          : rest.slice(amountObj.index);

      rawDesc = rest
        .slice(0, amountObj.index)
        .replace(/\b(DR|CR)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      const combinedDesc = [...pendingPreLines, rawDesc].filter(Boolean).join(' ');
      const explicitFromDesc = inferExplicitTypeFromText(combinedDesc);

      if (amountObj.cents < 0) {
        type = 'expense';
        explicitType = true;
      } else if (
        /\bCR\b/i.test(amountObj.raw) ||
        /\b(CR|CREDIT)\b/i.test(afterAmountToNextMoney)
      ) {
        type = 'income';
        explicitType = true;
      } else if (
        /\bDR\b/i.test(amountObj.raw) ||
        /\b(DR|DEBIT)\b/i.test(afterAmountToNextMoney)
      ) {
        type = 'expense';
        explicitType = true;
      } else if (explicitFromDesc) {
        type = explicitFromDesc;
        explicitType = true;
      }
    }

    const fullDesc = [...pendingPreLines, rawDesc]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    pendingPreLines = [];

    if (!type) {
      const explicitFromFull = inferExplicitTypeFromText(fullDesc);
      if (explicitFromFull) {
        type = explicitFromFull;
        explicitType = true;
      }
    }

    entries.push({
      occurredAt,
      type,
      explicitType,
      page: lineObj.page,
      amountCents,
      rowBalanceCents,
      description: (fullDesc || 'Bank Statement Entry').slice(0, 140),
      rawLine: line.slice(0, 240),
    });
  }

  return resolveTypesWithRunningBalance(
    entries.map(({ explicitType: _et, page: _pg, ...rest }) => rest)
  );
}

export function suggestCategoryForEntry(description, type, userCategories, options = {}) {
  return predictCategory(description, type, userCategories, options);
}

export function buildImportHash({ userId, accountId, occurredAt, type, amountCents, description }) {
  const datePart = String(occurredAt).slice(0, 10);
  const normDesc = description.toLowerCase().replace(/\s+/g, ' ').trim();
  return crypto
    .createHash('sha256')
    .update(`${userId}|${accountId}|${datePart}|${type}|${amountCents}|${normDesc}`)
    .digest('hex');
}
