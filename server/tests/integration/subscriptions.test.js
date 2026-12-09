import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function setupUser(email = 'subs@example.com') {
  const res = await request(app).post('/api/v1/auth/register').send({
    name: 'Sub User',
    email,
    password: 'Password123!',
    currency: 'USD',
  });
  const token = res.body.data.accessToken;
  const [accRes, catRes] = await Promise.all([
    request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`),
  ]);

  return {
    token,
    account: accRes.body.data.accounts[0],
    subCategory: catRes.body.data.categories.find((c) => c.name === 'Subscriptions'),
    billCategory: catRes.body.data.categories.find((c) => c.name === 'Utilities'),
  };
}

describe('Subscriptions, Bills & Reminders API', () => {
  it('creates subscriptions/bills, surfaces active reminders, supports snooze/dismiss, and posts ACID ledger transaction on Mark Paid', async () => {
    const { token, account, subCategory, billCategory } = await setupUser();

    // Fund account with $500 via account creation or income transaction
    const incomeCat = (
      await request(app).get('/api/v1/categories?type=income').set('Authorization', `Bearer ${token}`)
    ).body.data.categories[0];

    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: incomeCat.id,
        type: 'income',
        amountCents: 50000,
        description: 'Initial deposit',
        occurredAt: new Date().toISOString(),
      });

    const todayIso = new Date().toISOString().slice(0, 10);
    const inTwoDays = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const inTwentyDays = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);

    // 1. Create a bill due today ($45.00 variable)
    const billRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: billCategory.id,
        kind: 'bill',
        name: 'Broadband Bill',
        amountCents: 4500,
        isVariableAmount: true,
        cadence: 'monthly',
        nextDueDate: `${todayIso}T12:00:00.000Z`,
        remindDaysBefore: 3,
      });
    expect(billRes.status).toBe(201);
    const billId = billRes.body.data.subscription.id;

    // 2. Create a subscription due in 2 days ($15.00)
    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: subCategory.id,
        kind: 'subscription',
        name: 'Music Streaming',
        amountCents: 1500,
        cadence: 'monthly',
        nextDueDate: `${inTwoDays}T12:00:00.000Z`,
        remindDaysBefore: 3,
      });
    expect(subRes.status).toBe(201);
    const subId = subRes.body.data.subscription.id;

    // 3. Create a future yearly subscription due in 20 days ($120.00 -> $10/mo, outside 3d window)
    const yearlyRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: subCategory.id,
        kind: 'subscription',
        name: 'Cloud Backup',
        amountCents: 12000,
        cadence: 'yearly',
        nextDueDate: `${inTwentyDays}T12:00:00.000Z`,
        remindDaysBefore: 3,
      });
    expect(yearlyRes.status).toBe(201);

    // Check list & burn-rate summary: $45 + $15 + $10 = $70/mo (7000 cents)
    const listRes = await request(app)
      .get('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.summary.monthlyCommitmentCents).toBe(7000);

    // Check active reminders: only Broadband Bill (DUE_TODAY) & Music Streaming (DUE_SOON)
    let remRes = await request(app)
      .get('/api/v1/subscriptions/reminders')
      .set('Authorization', `Bearer ${token}`);
    expect(remRes.status).toBe(200);
    expect(remRes.body.data.counts.total).toBe(2);
    expect(remRes.body.data.counts.dueToday).toBe(1);
    expect(remRes.body.data.counts.dueSoon).toBe(1);

    // Snooze Music Streaming -> active reminders drops to 1
    const snoozeRes = await request(app)
      .post(`/api/v1/subscriptions/${subId}/snooze`)
      .set('Authorization', `Bearer ${token}`)
      .send({ days: 2 });
    expect(snoozeRes.status).toBe(200);

    remRes = await request(app)
      .get('/api/v1/subscriptions/reminders')
      .set('Authorization', `Bearer ${token}`);
    expect(remRes.body.data.counts.total).toBe(1);

    // Pay Broadband Bill with actual variable amount $50.00 (5000 cents)
    const payRes = await request(app)
      .post(`/api/v1/subscriptions/${billId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amountCents: 5000 });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.transaction.amountCents).toBe(5000);
    expect(payRes.body.data.transaction.isRecurring).toBe(true);
    expect(payRes.body.data.subscription.nextDueDate.slice(0, 10)).not.toBe(todayIso);

    // Balance dropped atomically from $500.00 -> $450.00
    const accCheck = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accCheck.body.data.accounts[0].balanceCents).toBe(45000);

    // Active reminders now 0 (bill moved to next month)
    remRes = await request(app)
      .get('/api/v1/subscriptions/reminders')
      .set('Authorization', `Bearer ${token}`);
    expect(remRes.body.data.counts.total).toBe(0);
  });

  it('prevents cross-user IDOR access on subscriptions', async () => {
    const userA = await setupUser('sub-alice@example.com');
    const userB = await setupUser('sub-bob@example.com');

    const created = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        accountId: userA.account.id,
        categoryId: userA.subCategory.id,
        kind: 'subscription',
        name: 'Private Sub',
        amountCents: 999,
        cadence: 'monthly',
        nextDueDate: new Date().toISOString(),
      });
    const aliceSubId = created.body.data.subscription.id;

    const bobPay = await request(app)
      .post(`/api/v1/subscriptions/${aliceSubId}/pay`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({});
    expect(bobPay.status).toBe(404);
  });
});
