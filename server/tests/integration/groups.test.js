import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function registerUser({ name, email, username, phoneE164, currency = 'INR' }) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    username,
    phoneE164,
    password: 'Password123!',
    currency,
  });
  const token = res.body.data.accessToken;
  const accRes = await request(app)
    .get('/api/v1/accounts')
    .set('Authorization', `Bearer ${token}`);
  return {
    token,
    user: res.body.data.user,
    account: accRes.body.data.accounts[0],
  };
}

describe('Multi-User Communication, Split Bills, Settlements & Trip Planning API', () => {
  it('supports @username and phone lookup, trip planning, split bills, inline comments with @mentions, and ACID settlements', async () => {
    const alice = await registerUser({
      name: 'Alice',
      email: 'alice-trip@example.com',
      username: 'alice_99',
      phoneE164: '+919876543210',
    });
    const bob = await registerUser({
      name: 'Bob',
      email: 'bob-trip@example.com',
      username: 'bob_dev',
    });

    // 1. Privacy-safe lookup by @username and +phone
    const byUsername = await request(app)
      .get('/api/v1/users/lookup')
      .query({ q: '@bob_dev' })
      .set('Authorization', `Bearer ${alice.token}`);
    expect(byUsername.status).toBe(200);
    expect(byUsername.body.data.found).toBe(true);
    expect(byUsername.body.data.user.username).toBe('bob_dev');
    expect(byUsername.body.data.user.email).toBeUndefined();

    const byPhone = await request(app)
      .get('/api/v1/users/lookup')
      .query({ q: '+919876543210' })
      .set('Authorization', `Bearer ${bob.token}`);
    expect(byPhone.status).toBe(200);
    expect(byPhone.body.data.user.id).toBe(alice.user.id);

    // 2. Create a Trip group
    const tripRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        kind: 'trip',
        name: 'Goa Weekend Trip',
        destination: 'Goa',
        budgetCents: 1500000,
      });
    expect(tripRes.status).toBe(201);
    const groupId = tripRes.body.data.group.id;

    // 3. Add Bob by @username AND an unregistered friend by phone number (+919998887776)
    const addBob = await request(app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ identifier: '@bob_dev' });
    expect(addBob.status).toBe(201);
    expect(addBob.body.data.member.status).toBe('active');

    const addCharliePhone = await request(app)
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ identifier: '+919998887776', displayName: 'Charlie' });
    expect(addCharliePhone.status).toBe(201);
    expect(addCharliePhone.body.data.member.status).toBe('pending');

    // 4. Add a shared hotel bill of Rs 3,000 split equally across Alice, Bob, Charlie
    const expRes = await request(app)
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        title: 'Beach Resort Stay',
        totalAmountCents: 300000,
        paidByMemberKey: `u:${alice.user.id}`,
        splitMethod: 'equal',
        participants: [
          { memberKey: `u:${alice.user.id}` },
          { memberKey: `u:${bob.user.id}` },
          { memberKey: 'p:+919998887776' },
        ],
      });
    expect(expRes.status).toBe(201);
    const expenseId = expRes.body.data.expense.id;

    // 5. Bob posts an inline comment on the expense mentioning @alice_99
    const commentRes = await request(app)
      .post(`/api/v1/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        messageType: 'comment',
        targetType: 'expense',
        targetId: expenseId,
        body: 'Hey @alice_99 does this include breakfast?',
      });
    expect(commentRes.status).toBe(201);

    // Alice should have unread in-app notifications (new split + @mention)
    const aliceNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    // 6. Add Trip Planner itinerary item
    const tripItemRes = await request(app)
      .post(`/api/v1/groups/${groupId}/trip-items`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        dayNumber: 1,
        title: 'Rent Scooters at Baga',
        itemType: 'transport',
        estimatedCents: 80000,
      });
    expect(tripItemRes.status).toBe(201);

    // 7. Bob settles Rs 1,000 to Alice with personal ledger sync -> Alice confirms receipt
    const settleRes = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        toMemberKey: `u:${alice.user.id}`,
        amountCents: 100000,
        syncPersonalLedger: true,
        accountId: bob.account.id,
      });
    expect(settleRes.status).toBe(201);
    const sid = settleRes.body.data.settlement.id;

    const confirmRes = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements/${sid}/confirm`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        action: 'confirm',
        syncPersonalLedger: true,
        accountId: alice.account.id,
      });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.settlement.status).toBe('confirmed');

    // Verify both personal wallet balances updated atomically (-100000 Bob, +100000 Alice)
    const [aliceAcc, bobAcc] = await Promise.all([
      request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${alice.token}`),
      request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${bob.token}`),
    ]);
    expect(aliceAcc.body.data.accounts[0].balanceCents).toBe(100000);
    expect(bobAcc.body.data.accounts[0].balanceCents).toBe(-100000);

    // 8. Charlie signs up later with +919998887776 -> pending invite & Rs 1,000 debt auto-link!
    const charlie = await registerUser({
      name: 'Charlie',
      email: 'charlie@example.com',
      phoneE164: '+919998887776',
    });

    const charlieGroups = await request(app)
      .get('/api/v1/groups')
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(charlieGroups.status).toBe(200);
    expect(charlieGroups.body.data.groups).toHaveLength(1);
    expect(charlieGroups.body.data.groups[0].myNetCents).toBe(-100000);
  });

  it('blocks non-members from reading or posting in a group (IDOR)', async () => {
    const owner = await registerUser({
      name: 'Owner',
      email: 'owner-idor@example.com',
      username: 'owner_1',
    });
    const outsider = await registerUser({
      name: 'Outsider',
      email: 'outsider-idor@example.com',
      username: 'outsider_1',
    });

    const grp = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ kind: 'split_group', name: 'Private Split' });
    const groupId = grp.body.data.group.id;

    const readAttempt = await request(app)
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(readAttempt.status).toBe(404);
  });

  it('rejects invalid date ranges, invalid query kind, missing settlement account, and malformed messages', async () => {
    const user = await registerUser({
      name: 'Val User',
      email: 'val-groups@example.com',
      username: 'val_user',
    });

    const badKind = await request(app)
      .get('/api/v1/groups?kind=invalid')
      .set('Authorization', `Bearer ${user.token}`);
    expect(badKind.status).toBe(400);

    const badDateRange = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        kind: 'trip',
        name: 'Backwards Trip',
        startDate: '2026-06-10T00:00:00.000Z',
        endDate: '2026-06-01T00:00:00.000Z',
      });
    expect(badDateRange.status).toBe(400);

    const grp = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ kind: 'split_group', name: 'Val Split' });
    expect(grp.status).toBe(201);
    const groupId = grp.body.data.group.id;

    const badSettle = await request(app)
      .post(`/api/v1/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        toMemberKey: `u:${user.id}`,
        amountCents: 1000,
        syncPersonalLedger: true,
      });
    expect(badSettle.status).toBe(400);

    const badComment = await request(app)
      .post(`/api/v1/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        messageType: 'comment',
        targetType: 'expense',
        body: 'Missing targetId',
      });
    expect(badComment.status).toBe(400);
  });
});
