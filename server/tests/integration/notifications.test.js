import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function setupUserWithChannels() {
  const res = await request(app).post('/api/v1/auth/register').send({
    name: 'Notify User',
    email: 'notify@example.com',
    password: 'Password123!',
    currency: 'INR',
  });
  const token = res.body.data.accessToken;

  await request(app)
    .patch('/api/v1/auth/me')
    .set('Authorization', `Bearer ${token}`)
    .send({
      timezone: 'UTC',
      phoneE164: '+919876543210',
      telegramChatId: '123456789',
      notificationPrefs: {
        inAppEnabled: true,
        emailEnabled: true,
        telegramEnabled: true,
        whatsappEnabled: true,
      },
    });

  const [accRes, catRes] = await Promise.all([
    request(app).get('/api/v1/accounts').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/categories').set('Authorization', `Bearer ${token}`),
  ]);

  return {
    token,
    account: accRes.body.data.accounts[0],
    category: catRes.body.data.categories.find((c) => c.name === 'Utilities'),
  };
}

describe('Multi-Offset Notification Service API (1h / 6h / 12h / 24h)', () => {
  it('materializes and dispatches idempotent reminders across in-app, email, telegram, and whatsapp, and skips duplicates', async () => {
    const { token, account, category } = await setupUserWithChannels();

    // Schedule due time 30 minutes from now (UTC) so 24h, 12h, 6h, and 1h offsets are all due
    const dueSoon = new Date(Date.now() + 30 * 60 * 1000);
    const dueDateStr = dueSoon.toISOString().slice(0, 10);
    const dueTimeLocal = `${String(dueSoon.getUTCHours()).padStart(2, '0')}:${String(
      dueSoon.getUTCMinutes()
    ).padStart(2, '0')}`;

    const subRes = await request(app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: account.id,
        categoryId: category.id,
        kind: 'bill',
        name: 'Broadband Fiber',
        amountCents: 99900,
        cadence: 'monthly',
        nextDueDate: `${dueDateStr}T12:00:00.000Z`,
        dueTimeLocal,
        reminderOffsetsHours: [24, 12, 6, 1],
      });
    expect(subRes.status).toBe(201);

    // 1. Trigger reminder sweep -> 4 offsets x 4 channels = 16 deliveries
    const sweep1 = await request(app)
      .post('/api/v1/notifications/sweep')
      .set('Authorization', `Bearer ${token}`);
    expect(sweep1.status).toBe(200);
    expect(sweep1.body.data.queued).toBe(16);
    expect(sweep1.body.data.dispatched).toBe(16);

    // 2. Re-running sweep must be completely idempotent (0 new queued)
    const sweep2 = await request(app)
      .post('/api/v1/notifications/sweep')
      .set('Authorization', `Bearer ${token}`);
    expect(sweep2.status).toBe(200);
    expect(sweep2.body.data.queued).toBe(0);

    // 3. Verify 4 unread in-app notifications created (1h, 6h, 12h, 24h)
    const listRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.unreadCount).toBe(4);

    // 4. Verify 16 delivery audit logs marked "sent"
    const deliveriesRes = await request(app)
      .get('/api/v1/notifications/deliveries')
      .set('Authorization', `Bearer ${token}`);
    expect(deliveriesRes.status).toBe(200);
    expect(deliveriesRes.body.data.deliveries).toHaveLength(16);
    expect(deliveriesRes.body.data.deliveries.every((d) => d.status === 'sent')).toBe(true);

    // 5. Mark single notification read & mark all read
    const firstId = listRes.body.data.notifications[0].id;
    const readOne = await request(app)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${token}`);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.notification.isRead).toBe(true);

    const readAll = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${token}`);
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.modifiedCount).toBe(3);

    // 6. Test channel endpoint
    const testRes = await request(app)
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${token}`)
      .send({ channel: 'email' });
    expect(testRes.status).toBe(200);
    expect(testRes.body.data.status).toBe('sent');
  });

  it('rejects out-of-range query limits and unexpected body fields on notifications endpoints', async () => {
    const { token } = await setupUserWithChannels();

    const badLimit = await request(app)
      .get('/api/v1/notifications/deliveries?limit=999')
      .set('Authorization', `Bearer ${token}`);
    expect(badLimit.status).toBe(400);

    const badReadAllBody = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${token}`)
      .send({ unexpected: true });
    expect(badReadAllBody.status).toBe(400);
  });
});
