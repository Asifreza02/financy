import { describe, expect, it } from 'vitest';
import {
  parseCsvStatement,
  parseFlexibleDate,
  parseMoneyToCents,
  parsePdfStatement,
  suggestCategoryForEntry,
} from '../../src/modules/statements/statementParser.js';

/**
 * Builds a minimal valid PDF 1.4 buffer containing lines of text for pdfjs-dist tests.
 */
function buildSimplePdfBuffer(lines) {
  const escaped = lines.map((line, idx) => {
    const safe = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const y = 750 - idx * 20;
    return `BT /F1 10 Tf 40 ${y} Td (${safe}) Tj ET`;
  });
  const streamBody = escaped.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function buildColumnarPdfBuffer() {
  // Simulates a bank PDF table with explicit X-positioned Debit and Credit columns (no DR/CR text)
  const ops = [
    'BT /F1 10 Tf 40 750 Td (Date) Tj ET',
    'BT /F1 10 Tf 120 750 Td (Narration) Tj ET',
    'BT /F1 10 Tf 320 750 Td (Withdrawal) Tj ET',
    'BT /F1 10 Tf 410 750 Td (Deposit) Tj ET',
    'BT /F1 10 Tf 500 750 Td (Balance) Tj ET',
    // Row 1: Debit only (at x=320) -> expense even on first row!
    'BT /F1 10 Tf 40 725 Td (05/12/2026) Tj ET',
    'BT /F1 10 Tf 120 725 Td (UPI_SWIGGY_INSTAMART RS.450.00) Tj ET',
    'BT /F1 10 Tf 320 725 Td (450.00) Tj ET',
    'BT /F1 10 Tf 500 725 Td (9,550.00) Tj ET',
    // Row 2: Credit only (at x=410) -> income
    'BT /F1 10 Tf 40 700 Td (06/12/2026) Tj ET',
    'BT /F1 10 Tf 120 700 Td (NEFT ACME PAYROLL) Tj ET',
    'BT /F1 10 Tf 410 700 Td (25,000.00) Tj ET',
    'BT /F1 10 Tf 500 700 Td (34,550.00) Tj ET',
  ];
  const streamBody = ops.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function buildEncryptedPdfStubBuffer() {
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n',
    '3 0 obj << /Filter /Standard /V 1 /R 2 /O (0123456789abcdef0123456789abcdef) /U (0123456789abcdef0123456789abcdef) /P -4 >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R /Encrypt 3 0 R /ID [(abc)(abc)] >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('statementParser', () => {
  it('parses flexible bank date and money formats', () => {
    expect(parseFlexibleDate('05/12/2026')).toBe('2026-12-05T12:00:00.000Z');
    expect(parseFlexibleDate('2026-12-09')).toBe('2026-12-09T12:00:00.000Z');
    expect(parseFlexibleDate('09-Dec-2026')).toBe('2026-12-09T12:00:00.000Z');

    expect(parseMoneyToCents('₹1,250.50')).toBe(125050);
    expect(parseMoneyToCents('(45.00)')).toBe(-4500);
    expect(parseMoneyToCents('-')).toBeNull();
  });

  it('parses bank CSV statements with metadata rows and Debit/Credit columns', () => {
    const csv = [
      'Account Number,XXXX1234',
      'Statement Period,Dec 2026',
      '',
      'Txn Date,Narration,Withdrawal Amt,Deposit Amt',
      '05/12/2026,UPI/SWIGGY ORDER,₹450.00,',
      '06/12/2026,NEFT SALARY ACME CORP,,"50,000.00"',
    ].join('\n');

    const entries = parseCsvStatement(Buffer.from(csv, 'utf8'));
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      occurredAt: '2026-12-05T12:00:00.000Z',
      type: 'expense',
      amountCents: 45000,
      description: 'UPI/SWIGGY ORDER',
    });
    expect(entries[1]).toMatchObject({
      occurredAt: '2026-12-06T12:00:00.000Z',
      type: 'income',
      amountCents: 5000000,
      description: 'NEFT SALARY ACME CORP',
    });
  });

  it('parses digital PDF statements and infers debit/credit via markers or running balance', async () => {
    const pdfBuffer = buildSimplePdfBuffer([
      'Date       Description                  Amount      Balance',
      '05/12/2026 UPI/ZOMATO FOOD ORDER        320.00 DR   9,680.00',
      '06/12/2026 FREELANCE CLIENT INVOICE     2,000.00    11,680.00',
      '07/12/2026 UBER TRIP AIRPORT            480.00      11,200.00',
    ]);

    const entries = await parsePdfStatement(pdfBuffer);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ type: 'expense', amountCents: 32000 });
    expect(entries[1]).toMatchObject({ type: 'income', amountCents: 200000 });
    expect(entries[2]).toMatchObject({ type: 'expense', amountCents: 48000 });
  });

  it('suggests matching category using merchant keywords, underscores, and safe fallbacks', () => {
    const cats = [
      { id: 'c1', name: 'Housing', type: 'expense' },
      { id: 'c2', name: 'Dining', type: 'expense' },
      { id: 'c3', name: 'Transport', type: 'expense' },
      { id: 'c4', name: 'Utilities', type: 'expense' },
      { id: 'c5', name: 'Other', type: 'expense' },
      { id: 'c6', name: 'Salary', type: 'income' },
    ];
    expect(suggestCategoryForEntry('UPI_SWIGGY_1234', 'expense', cats).category?.id).toBe('c2');
    expect(suggestCategoryForEntry('UBERINDIA TRIP', 'expense', cats).category?.id).toBe('c3');
    expect(suggestCategoryForEntry('JIOFIBER RECHARGE', 'expense', cats).category?.id).toBe('c4');
    expect(suggestCategoryForEntry('MONTHLY SALARY', 'income', cats).category?.id).toBe('c6');
    // Unknown P2P narration should fall back to Other (low confidence), NEVER Housing
    const unknown = suggestCategoryForEntry('UPI-RAHUL-TRANSFER', 'expense', cats);
    expect(unknown.category?.id).toBe('c5');
    expect(unknown.confidence).toBe('low');
  });

  it('parses ICICI/HDFC CSV header variants like Transaction Remarks and Withdrawal Amount (INR)', () => {
    const csv = [
      'S No.,Transaction Date,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
      '1,05/12/2026,UPI/ZOMATOLIMITED/1234,350.00,,10000.00',
      '2,06/12/2026,BIL/JIOFIBER/9988,999.00,,9001.00',
    ].join('\n');

    const entries = parseCsvStatement(Buffer.from(csv, 'utf8'));
    expect(entries).toHaveLength(2);
    expect(entries[0].description).toBe('UPI/ZOMATOLIMITED/1234');
    expect(entries[0].type).toBe('expense');
    expect(entries[0].amountCents).toBe(35000);
    expect(entries[1].description).toBe('BIL/JIOFIBER/9988');
  });

  it('uses PDF X-coordinate column positions to classify Debit vs Credit without DR/CR text', async () => {
    const pdfBuffer = buildColumnarPdfBuffer();
    const entries = await parsePdfStatement(pdfBuffer);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      type: 'expense',
      amountCents: 45000,
    });
    expect(entries[0].description).toContain('UPI_SWIGGY_INSTAMART');
    expect(entries[1]).toMatchObject({
      type: 'income',
      amountCents: 2500000,
    });
    expect(entries[1].description).toContain('NEFT ACME PAYROLL');
  });

  it('auto-detects income vs expense on descending (newest-first) PDFs even with trailing Cr on balance', async () => {
    const pdfBuffer = buildSimplePdfBuffer([
      '08/12/2026  UPI/RAHUL/TRANSFER         1,000.00   14,000.00 Cr',
      '07/12/2026  NEFT/CLIENT/PAYMENT        5,000.00   15,000.00 Cr',
      '06/12/2026  UPI/SWIGGY/FOOD              500.00   10,000.00 Cr',
    ]);

    const entries = await parsePdfStatement(pdfBuffer);
    expect(entries).toHaveLength(3);
    // 14,000 - 15,000 = -1,000 -> expense
    expect(entries[0]).toMatchObject({ type: 'expense', amountCents: 100000 });
    // 15,000 - 10,000 = +5,000 -> income
    expect(entries[1]).toMatchObject({ type: 'income', amountCents: 500000 });
  });

  it('auto-detects income vs expense for Transaction Type CSV and unsigned Amount+Balance CSV', () => {
    const phonePeStyleCsv = [
      'Date,Transaction Details,Transaction Type,Amount',
      '05/12/2026,Paid to Zomato,DEBIT,350.00',
      '06/12/2026,Received from Friend,CREDIT,1200.00',
    ].join('\n');
    const res1 = parseCsvStatement(Buffer.from(phonePeStyleCsv, 'utf8'));
    expect(res1[0].type).toBe('expense');
    expect(res1[1].type).toBe('income');

    const unsignedBalanceCsv = [
      'Date,Description,Amount,Balance',
      '08/12/2026,UPI/TRANSFER/FRIEND,500.00,14500.00',
      '07/12/2026,UPI/TRANSFER/JOHN,5000.00,15000.00',
      '06/12/2026,ATM WITHDRAWAL,1000.00,10000.00',
    ].join('\n');
    const res2 = parseCsvStatement(Buffer.from(unsignedBalanceCsv, 'utf8'));
    expect(res2[0].type).toBe('expense');
    expect(res2[1].type).toBe('income');
  });

  it('rejects password-protected PDFs with PDF_PASSWORD_REQUIRED and PDF_PASSWORD_INCORRECT', async () => {
    const encryptedPdf = buildEncryptedPdfStubBuffer();
    await expect(parsePdfStatement(encryptedPdf)).rejects.toMatchObject({
      statusCode: 400,
      code: 'PDF_PASSWORD_REQUIRED',
    });
    await expect(parsePdfStatement(encryptedPdf, 'wrong-pass')).rejects.toMatchObject({
      statusCode: 400,
      code: 'PDF_PASSWORD_INCORRECT',
    });
  });

  it('handles slash/month-name dates, rejects invalid calendar dates, parses currency-prefixed negatives, and handles combined Dr/Cr columns', () => {
    expect(parseFlexibleDate('09/Dec/2026')).toBe('2026-12-09T12:00:00.000Z');
    expect(parseFlexibleDate('Dec 09, 2026')).toBe('2026-12-09T12:00:00.000Z');
    expect(parseFlexibleDate('31/02/2026')).toBeNull();

    expect(parseMoneyToCents('₹-450.00')).toBe(-45000);
    expect(parseMoneyToCents('INR -1,250.50')).toBe(-125050);

    const combinedDrCrCsv = [
      'Date,Description,Debit/Credit,Amount',
      '05/12/2026,ZOMATO ORDER,DR,350.00',
      '06/12/2026,FREELANCE PAYOUT,CR,12000.00',
    ].join('\n');

    const entries = parseCsvStatement(Buffer.from(combinedDrCrCsv, 'utf8'));
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ type: 'expense', amountCents: 35000 });
    expect(entries[1]).toMatchObject({ type: 'income', amountCents: 1200000 });
  });

  it('parses SBI-style PDFs with vertically centered dates, wrapped DEP TFR/WDL TFR narrations, and Credit/Debit columns', async () => {
    const ops = [
      // Multi-line table header
      'BT /F1 9 Tf 300 758 Td (Ref No/) Tj ET',
      'BT /F1 9 Tf 30 748 Td (Value Date) Tj ET',
      'BT /F1 9 Tf 90 748 Td (Post Date) Tj ET',
      'BT /F1 9 Tf 150 748 Td (Details) Tj ET',
      'BT /F1 9 Tf 300 748 Td (Cheque) Tj ET',
      'BT /F1 9 Tf 360 748 Td (Debit) Tj ET',
      'BT /F1 9 Tf 430 748 Td (Credit) Tj ET',
      'BT /F1 9 Tf 500 748 Td (Balance) Tj ET',
      'BT /F1 9 Tf 300 738 Td (No) Tj ET',

      // Row 1 (Credit: 130.00, DEP TFR + UPI/CR above date Y!)
      'BT /F1 8 Tf 150 715 Td (DEP TFR) Tj ET',
      'BT /F1 8 Tf 150 705 Td (UPI/CR/959594993365/ZAMIL) Tj ET',
      'BT /F1 8 Tf 30 695 Td (06/11/2026) Tj ET',
      'BT /F1 8 Tf 90 695 Td (06/11/2026) Tj ET',
      'BT /F1 8 Tf 150 695 Td (A/SBIN/9334013198/Paym) Tj ET',
      'BT /F1 8 Tf 305 695 Td (-) Tj ET',
      'BT /F1 8 Tf 365 695 Td (-) Tj ET',
      'BT /F1 8 Tf 430 695 Td (130.00) Tj ET',
      'BT /F1 8 Tf 500 695 Td (9,495.92) Tj ET',
      'BT /F1 8 Tf 150 685 Td (0097736162097 AT 07713) Tj ET',
      'BT /F1 8 Tf 150 675 Td (LODHAN) Tj ET',

      // Row 2 (Credit: 1,150.00)
      'BT /F1 8 Tf 150 655 Td (DEP TFR) Tj ET',
      'BT /F1 8 Tf 150 645 Td (UPI/CR/234709813173/JAIMA) Tj ET',
      'BT /F1 8 Tf 30 635 Td (06/11/2026) Tj ET',
      'BT /F1 8 Tf 90 635 Td (06/11/2026) Tj ET',
      'BT /F1 8 Tf 150 635 Td (KH/PPIW/8001248288/Paid) Tj ET',
      'BT /F1 8 Tf 305 635 Td (-) Tj ET',
      'BT /F1 8 Tf 365 635 Td (-) Tj ET',
      'BT /F1 8 Tf 430 635 Td (1,150.00) Tj ET',
      'BT /F1 8 Tf 500 635 Td (10,645.92) Tj ET',
      'BT /F1 8 Tf 150 625 Td (LODHAN) Tj ET',

      // Row 3 (Debit: 7,000.00, WDL TFR + UPI/DR above date Y!)
      'BT /F1 8 Tf 150 605 Td (WDL TFR) Tj ET',
      'BT /F1 8 Tf 150 595 Td (UPI/DR/203602462971/DUDEKUL) Tj ET',
      'BT /F1 8 Tf 30 585 Td (07/11/2026) Tj ET',
      'BT /F1 8 Tf 90 585 Td (07/11/2026) Tj ET',
      'BT /F1 8 Tf 150 585 Td (A/UTIB/9353878316/NO R) Tj ET',
      'BT /F1 8 Tf 305 585 Td (-) Tj ET',
      'BT /F1 8 Tf 360 585 Td (7,000.00) Tj ET',
      'BT /F1 8 Tf 435 585 Td (-) Tj ET',
      'BT /F1 8 Tf 500 585 Td (3,645.92) Tj ET',
      'BT /F1 8 Tf 150 575 Td (LODHAN) Tj ET',
    ];
    const streamBody = ops.join('\n');
    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
      `4 0 obj << /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += obj;
    }
    const xrefOffset = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i += 1) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const entries = await parsePdfStatement(Buffer.from(pdf, 'utf8'));
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ type: 'income', amountCents: 13000 });
    expect(entries[0].description).toContain('DEP TFR');
    expect(entries[0].description).toContain('UPI/CR/959594993365');
    expect(entries[0].description).not.toContain('WDL TFR');

    expect(entries[1]).toMatchObject({ type: 'income', amountCents: 115000 });
    expect(entries[1].description).toContain('DEP TFR');

    expect(entries[2]).toMatchObject({ type: 'expense', amountCents: 700000 });
    expect(entries[2].description).toContain('WDL TFR');
    expect(entries[2].description).toContain('UPI/DR/203602462971');
  });
});
