import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function setupUser() {
  const res = await request(app).post('/api/v1/auth/register').send({
    name: 'Statement User',
    email: 'stmt@example.com',
    password: 'Password123!',
    currency: 'INR',
  });
  const token = res.body.data.accessToken;
  const [accRes, catRes] = await Promise.all([
    request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`),
  ]);

  return {
    token,
    account: accRes.body.data.accounts[0],
    categories: catRes.body.data.categories,
  };
}

describe('Statements Parse & Accept/Reject Commit API', () => {
  it('parses uploaded CSV, commits only user-accepted rows, updates balance, and detects duplicates on re-upload', async () => {
    const { token, account } = await setupUser();

    const csvContent = [
      'Date,Description,Debit,Credit',
      '05/12/2026,NEFT SALARY DEC,,5000.00',
      '06/12/2026,UPI/ZOMATO DINNER,500.00,',
      '07/12/2026,ATM CASH TEST,200.00,',
    ].join('\n');

    // 1. Parse CSV
    const parseRes = await request(app)
      .post('/api/v1/statements/parse')
      .set('Authorization', `Bearer ${token}`)
      .field('accountId', account.id)
      .attach('statement', Buffer.from(csvContent, 'utf8'), {
        filename: 'december.csv',
        contentType: 'text/csv',
      });

    expect(parseRes.status).toBe(200);
    expect(parseRes.body.data.summary.totalDetected).toBe(3);
    expect(parseRes.body.data.summary.duplicateCount).toBe(0);

    const parsed = parseRes.body.data.entries;
    expect(parsed[0].isDuplicate).toBe(false);
    expect(parsed[1].suggestedCategoryId).toBeTruthy();

    const diningCat = (await request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`))
      .body.data.categories.find((c) => c.name === 'Dining');
    const salaryCat = (await request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`))
      .body.data.categories.find((c) => c.name === 'Salary');
    expect(parsed[0].suggestedCategoryId).toBe(salaryCat.id);
    expect(parsed[1].suggestedCategoryId).toBe(diningCat.id);

    // 2. Accept first 2 entries, reject the 3rd entry
    const acceptedPayload = parsed.slice(0, 2).map((e) => ({
      occurredAt: e.occurredAt,
      type: e.type,
      amountCents: e.amountCents,
      description: e.description,
      categoryId: e.suggestedCategoryId,
      importHash: e.importHash,
    }));

    const commitRes = await request(app)
      .post('/api/v1/statements/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        entries: acceptedPayload,
      });

    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.insertedCount).toBe(2);
    expect(commitRes.body.data.netDeltaCents).toBe(450000); // +5000.00 - 500.00

    // Verify account balance updated atomically
    const accCheck = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accCheck.body.data.accounts[0].balanceCents).toBe(450000);

    // 3. Re-upload same CSV -> first 2 flagged as duplicates, rejected 3rd is NOT duplicate
    const reparseRes = await request(app)
      .post('/api/v1/statements/parse')
      .set('Authorization', `Bearer ${token}`)
      .field('accountId', account.id)
      .attach('statement', Buffer.from(csvContent, 'utf8'), {
        filename: 'december.csv',
        contentType: 'text/csv',
      });

    expect(reparseRes.status).toBe(200);
    expect(reparseRes.body.data.summary.duplicateCount).toBe(2);
    expect(reparseRes.body.data.entries[0].isDuplicate).toBe(true);
    expect(reparseRes.body.data.entries[1].isDuplicate).toBe(true);
    expect(reparseRes.body.data.entries[2].isDuplicate).toBe(false);
  });

  it('commits batches exceeding 16kb JSON payload (e.g. 100 entries) without hitting global body limit', async () => {
    const { token, account, categories } = await setupUser();
    const expenseCat = categories.find((c) => c.type === 'expense');

    const entries = Array.from({ length: 100 }, (_, idx) => ({
      occurredAt: '2026-12-05T12:00:00.000Z',
      type: 'expense',
      amountCents: 1000,
      description: `Bulk Statement Row #${idx + 1} - Merchant Payment`,
      categoryId: expenseCat.id,
      notes: 'Imported from bank statement',
      importHash: `bulk_hash_${idx}_${'a'.repeat(40)}`,
    }));

    const commitRes = await request(app)
      .post('/api/v1/statements/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        entries,
      });

    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.insertedCount).toBe(100);
    expect(commitRes.body.data.netDeltaCents).toBe(-100000);
  });

  it('predicts categories via GET /api/v1/categories/predict using keywords and user history', async () => {
    const { token, account, categories } = await setupUser();
    const utilitiesCat = categories.find((c) => c.name === 'Utilities' && c.type === 'expense');

    // Keyword prediction before any history
    const keywordPred = await request(app)
      .get('/api/v1/categories/predict')
      .query({ description: 'Swiggy Dinner Order', type: 'expense' })
      .set('Authorization', `Bearer ${token}`);

    expect(keywordPred.status).toBe(200);
    expect(keywordPred.body.data.category.name).toBe('Dining');
    expect(keywordPred.body.data.matchReason).toBe('keyword');

    // Save a custom merchant transaction -> history should predict it on variant narration
    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: utilitiesCat.id,
        type: 'expense',
        amountCents: 1900,
        description: 'WDL TFR UPI/DR/22241597/BHIM/ICIC/bhimrechar',
        occurredAt: '2026-12-05T12:00:00.000Z',
      });

    const historyPred = await request(app)
      .get('/api/v1/categories/predict')
      .query({ description: 'WDL TFR UPI/DR/99887766/BHIM/SBIN/bhimrechar', type: 'expense' })
      .set('Authorization', `Bearer ${token}`);

    expect(historyPred.status).toBe(200);
    expect(historyPred.body.data.categoryId).toBe(utilitiesCat.id);
    expect(historyPred.body.data.matchReason).toBe('history');
  });
});

