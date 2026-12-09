import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function registerAndBootstrap(email = 'user@example.com') {
  const res = await request(app).post('/api/v1/auth/register').send({
    name: 'Test User',
    email,
    password: 'Password123!',
    currency: 'USD',
  });
  const token = res.body.data.accessToken;

  const [accountsRes, catsRes] = await Promise.all([
    request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`),
  ]);

  const account = accountsRes.body.data.accounts[0];
  const expenseCategory = catsRes.body.data.categories.find(
    (c) => c.type === 'expense' && c.name === 'Groceries'
  );
  const incomeCategory = catsRes.body.data.categories.find(
    (c) => c.type === 'income' && c.name === 'Salary'
  );

  return { token, account, expenseCategory, incomeCategory };
}

describe('Transactions, ACID Balances, Budgets, Analytics & IDOR', () => {
  it('maintains atomic account balances across create, update, and delete', async () => {
    const { token, account, expenseCategory, incomeCategory } = await registerAndBootstrap();

    // 1. Add $1,000.00 income
    const incRes = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: incomeCategory.id,
        type: 'income',
        amountCents: 100000,
        description: 'Monthly paycheck',
        occurredAt: '2026-12-05T10:00:00.000Z',
      });
    expect(incRes.status).toBe(201);

    // 2. Add $250.00 grocery expense
    const expRes = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: expenseCategory.id,
        type: 'expense',
        amountCents: 25000,
        description: 'Weekly groceries',
        occurredAt: '2026-12-06T12:00:00.000Z',
      });
    expect(expRes.status).toBe(201);
    const expId = expRes.body.data.transaction.id;

    // Check balance = $750.00 (75000 cents)
    let accCheck = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accCheck.body.data.accounts[0].balanceCents).toBe(75000);

    // 3. Edit expense from $250.00 -> $400.00
    const editRes = await request(app)
      .patch(`/api/v1/transactions/${expId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amountCents: 40000 });
    expect(editRes.status).toBe(200);

    accCheck = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accCheck.body.data.accounts[0].balanceCents).toBe(60000);

    // 4. Delete expense -> balance restores to $1,000.00
    const delRes = await request(app)
      .delete(`/api/v1/transactions/${expId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delRes.status).toBe(200);

    accCheck = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accCheck.body.data.accounts[0].balanceCents).toBe(100000);
  });

  it('tracks monthly category budgets and analytics aggregations accurately', async () => {
    const { token, account, expenseCategory, incomeCategory } = await registerAndBootstrap();

    // Set Groceries budget for 2026-12 to $300.00
    const budgetRes = await request(app)
      .put('/api/v1/budgets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        categoryId: expenseCategory.id,
        month: '2026-12',
        limitCents: 30000,
      });
    expect(budgetRes.status).toBe(200);

    // Record $2,000 income + $270 groceries in 2026-12
    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: incomeCategory.id,
        type: 'income',
        amountCents: 200000,
        description: 'Paycheck',
        occurredAt: '2026-12-01T10:00:00.000Z',
      });

    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: expenseCategory.id,
        type: 'expense',
        amountCents: 27000,
        description: 'Whole Foods',
        occurredAt: '2026-12-09T10:00:00.000Z',
      });

    const budgetsCheck = await request(app)
      .get('/api/v1/budgets?month=2026-12')
      .set('Authorization', `Bearer ${token}`);
    expect(budgetsCheck.status).toBe(200);
    expect(budgetsCheck.body.data.budgets[0]).toMatchObject({
      limitCents: 30000,
      spentCents: 27000,
      remainingCents: 3000,
      utilizationPct: 90,
      status: 'WARNING',
    });

    const overviewRes = await request(app)
      .get('/api/v1/analytics/overview?month=2026-12')
      .set('Authorization', `Bearer ${token}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data).toMatchObject({
      incomeCents: 200000,
      expenseCents: 27000,
      netCents: 173000,
      savingsRatePct: 86.5,
      budgetAlerts: { total: 1, warningCount: 1, exceededCount: 0 },
    });
  });

  it('prevents cross-user IDOR access on accounts and transactions', async () => {
    const userA = await registerAndBootstrap('alice@example.com');
    const userB = await registerAndBootstrap('bob@example.com');

    const txnRes = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        accountId: userA.account.id,
        categoryId: userA.expenseCategory.id,
        type: 'expense',
        amountCents: 5000,
        description: 'Alice private purchase',
        occurredAt: '2026-12-08T10:00:00.000Z',
      });
    const aliceTxnId = txnRes.body.data.transaction.id;

    const bobPatch = await request(app)
      .patch(`/api/v1/transactions/${aliceTxnId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ amountCents: 100 });
    expect(bobPatch.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/v1/accounts/${userA.account.id}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(bobDelete.status).toBe(404);
  });
});

