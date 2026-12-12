import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import '../accounts/account.model.js';
import { CycleReminder } from '../subscriptions/cycleReminder.model.js';
import {
  computeNextDueAt,
  getCycleKey,
  isInsideQuietHours,
} from '../subscriptions/dateMath.js';
import { Subscription } from '../subscriptions/subscription.model.js';
import { User } from '../users/user.model.js';
import { processNotificationEvent } from './dispatcher.service.js';
import { publishNotificationRequested } from './kafka.js';
import { NotificationDelivery } from './notificationDelivery.model.js';
import { WorkerLock } from './workerLock.model.js';

const LOCK_ID = 'financy-reminder-sweep';

async function acquireSweepLock(owner, ttlMs = 50_000) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  try {
    await WorkerLock.findOneAndUpdate(
      { _id: LOCK_ID, $or: [{ expiresAt: { $lte: now } }, { owner }] },
      { $set: { owner, expiresAt } },
      { upsert: true, new: true }
    );
    return true;
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
}

function getEnabledChannelsForUser(user) {
  const prefs = user.notificationPrefs || {};
  const channels = [];
  if (prefs.inAppEnabled !== false) channels.push('in_app');
  if (prefs.emailEnabled !== false && user.email) channels.push('email');
  if (prefs.telegramEnabled && (user.telegramChatId || env.MESSAGING_PROVIDER === 'mock')) {
    channels.push('telegram');
  }
  if (prefs.whatsappEnabled && (user.phoneE164 || env.MESSAGING_PROVIDER === 'mock')) {
    channels.push('whatsapp');
  }
  return channels;
}

/**
 * Evaluates active subscriptions due within 25 hours, materializes idempotent
 * NotificationDelivery records for each due offset (24h, 12h, 6h, 1h), and
 * dispatches via Kafka (or directly in-process when KAFKA_ENABLED=false).
 */
export async function runReminderSweep({ now = new Date(), useLock = true, userId = undefined } = {}) {
  const owner = crypto.randomUUID();
  if (useLock) {
    const locked = await acquireSweepLock(owner);
    if (!locked) return { scanned: 0, queued: 0, dispatched: 0, skippedLock: true };
  }

  const horizon = new Date(now.getTime() + 25 * 3600_000);
  const subQuery = {
    status: 'active',
    reminderEnabled: true,
    $or: [{ nextDueAt: { $lte: horizon } }, { nextDueAt: { $exists: false }, nextDueDate: { $lte: horizon } }],
  };
  if (userId) subQuery.userId = userId;

  const subs = await Subscription.find(subQuery)
    .populate('accountId', 'name')
    .lean();

  if (subs.length === 0) {
    return { scanned: 0, queued: 0, dispatched: 0 };
  }

  const userIds = [...new Set(subs.map((s) => s.userId.toString()))];
  const subIds = subs.map((s) => s._id);

  const [users, cycleReminders] = await Promise.all([
    User.find({ _id: { $in: userIds } }).lean(),
    CycleReminder.find({ subscriptionId: { $in: subIds } }).lean(),
  ]);

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const reminderMap = new Map(
    cycleReminders.map((r) => [`${r.subscriptionId.toString()}|${r.cycleKey}`, r])
  );

  let queued = 0;
  let dispatched = 0;

  for (const sub of subs) {
    const user = userMap.get(sub.userId.toString());
    if (!user) continue;

    const cycleKey = getCycleKey(sub.nextDueDate);
    const cycleRem = reminderMap.get(`${sub._id.toString()}|${cycleKey}`);

    if (cycleRem?.status === 'paid' || cycleRem?.status === 'dismissed') continue;
    if (
      cycleRem?.status === 'snoozed' &&
      cycleRem.snoozedUntil &&
      new Date(cycleRem.snoozedUntil) > now
    ) {
      continue;
    }

    const dueAt =
      sub.nextDueAt ||
      computeNextDueAt(sub.nextDueDate, sub.dueTimeLocal || '09:00', user.timezone || 'UTC');

    // Avoid firing reminders for cycles more than 24h past due
    if (dueAt.getTime() < now.getTime() - 24 * 3600_000) continue;

    const offsets =
      Array.isArray(sub.reminderOffsetsHours) && sub.reminderOffsetsHours.length > 0
        ? sub.reminderOffsetsHours
        : [24, 6, 1];
    const channels = getEnabledChannelsForUser(user);

    for (const offsetHours of offsets) {
      const triggerAt = new Date(dueAt.getTime() - offsetHours * 3600_000);
      if (triggerAt > now) continue;

      // Quiet hours defer non-urgent (12h/24h) reminders; 1h and 6h fire promptly
      if (
        offsetHours >= 12 &&
        isInsideQuietHours(now, user.notificationPrefs?.quietHours, user.timezone || 'UTC')
      ) {
        continue;
      }

      for (const channel of channels) {
        let deliveryDoc;
        try {
          deliveryDoc = await NotificationDelivery.create({
            userId: user._id,
            subscriptionId: sub._id,
            cycleKey,
            offsetHours,
            channel,
            scheduledFor: triggerAt,
            status: 'queued',
          });
        } catch (err) {
          if (err?.code === 11000) {
            continue; // Already materialized for this (subscription, cycle, offset, channel)
          }
          throw err;
        }

        queued += 1;

        const event = {
          eventId: crypto.randomUUID(),
          eventType: 'bill.reminder.due',
          schemaVersion: 1,
          occurredAt: now.toISOString(),
          deliveryId: deliveryDoc._id.toString(),
          userId: user._id.toString(),
          subscriptionId: sub._id.toString(),
          cycleKey,
          offsetHours,
          channel,
          recipient: {
            name: user.name,
            email: user.email,
            phoneE164: user.phoneE164 || '',
            telegramChatId: user.telegramChatId || '',
            currency: user.currency || 'USD',
            timezone: user.timezone || 'UTC',
          },
          payment: {
            name: sub.name,
            kind: sub.kind,
            amountCents: sub.amountCents,
            accountName: sub.accountId?.name || 'Default Account',
            dueAt: dueAt.toISOString(),
          },
        };

        if (env.KAFKA_ENABLED) {
          await publishNotificationRequested(event);
          dispatched += 1;
        } else {
          await processNotificationEvent(event);
          dispatched += 1;
        }
      }
    }
  }

  logger.debug({ scanned: subs.length, queued, dispatched }, 'Completed reminder sweep');
  return { scanned: subs.length, queued, dispatched };
}
