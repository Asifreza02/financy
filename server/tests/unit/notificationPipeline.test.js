import { describe, expect, it } from 'vitest';
import { resolveRetryRoute } from '../../src/modules/notifications/dispatcher.service.js';
import { buildReminderCopy } from '../../src/modules/notifications/formatters.js';
import { TOPICS } from '../../src/modules/notifications/kafka.js';
import {
  computeNextDueAt,
  isInsideQuietHours,
} from '../../src/modules/subscriptions/dateMath.js';

describe('notification pipeline helpers', () => {
  it('computes exact UTC due timestamp from local due time and IANA timezone', () => {
    const istDue = computeNextDueAt('2026-12-09T12:00:00.000Z', '09:00', 'Asia/Kolkata');
    expect(istDue.toISOString()).toBe('2026-12-09T03:30:00.000Z');

    const utcDue = computeNextDueAt('2026-12-09T12:00:00.000Z', '09:00', 'UTC');
    expect(utcDue.toISOString()).toBe('2026-12-09T09:00:00.000Z');
  });

  it('detects overnight quiet hours in user timezone', () => {
    const prefs = { enabled: true, startHour: 22, endHour: 7 };
    // 18:00Z = 23:30 IST (inside 22:00-07:00)
    expect(isInsideQuietHours(new Date('2026-12-09T18:00:00.000Z'), prefs, 'Asia/Kolkata')).toBe(
      true
    );
    // 04:00Z = 09:30 IST (outside 22:00-07:00)
    expect(isInsideQuietHours(new Date('2026-12-09T04:00:00.000Z'), prefs, 'Asia/Kolkata')).toBe(
      false
    );
  });

  it('routes transient errors through retry topics and permanent/max attempts to DLQ', () => {
    expect(resolveRetryRoute(1, false).nextTopic).toBe(TOPICS.NOTIFICATIONS_RETRY_1M);
    expect(resolveRetryRoute(2, false).nextTopic).toBe(TOPICS.NOTIFICATIONS_RETRY_5M);
    expect(resolveRetryRoute(3, false)).toMatchObject({
      nextTopic: TOPICS.NOTIFICATIONS_DLQ,
      isDeadLetter: true,
    });
    expect(resolveRetryRoute(1, true)).toMatchObject({
      nextTopic: TOPICS.NOTIFICATIONS_DLQ,
      isDeadLetter: true,
    });
  });

  it('formats 1h, 6h, 12h, and 24h reminder copy and severities', () => {
    const baseEvent = {
      offsetHours: 1,
      recipient: { name: 'Asif', currency: 'INR', timezone: 'Asia/Kolkata' },
      payment: {
        name: 'JioFiber',
        kind: 'bill',
        amountCents: 99900,
        accountName: 'Main Checking',
        dueAt: '2026-12-09T03:30:00.000Z',
      },
    };
    expect(buildReminderCopy(baseEvent)).toMatchObject({
      title: 'JioFiber due in 1 hour',
      severity: 'urgent',
    });
    expect(buildReminderCopy({ ...baseEvent, offsetHours: 6 })).toMatchObject({
      title: 'JioFiber due in 6 hours',
      severity: 'warning',
    });
    expect(buildReminderCopy({ ...baseEvent, offsetHours: 12 }).title).toBe(
      'JioFiber due in 12 hours'
    );
    expect(buildReminderCopy({ ...baseEvent, offsetHours: 24 }).title).toBe(
      'JioFiber due in 1 day'
    );
  });
});
