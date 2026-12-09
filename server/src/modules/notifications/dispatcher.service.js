import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { CycleReminder } from '../subscriptions/cycleReminder.model.js';
import { getCycleKey } from '../subscriptions/dateMath.js';
import { Subscription } from '../subscriptions/subscription.model.js';
import { sendEmailReminder } from './channels/email.provider.js';
import { sendInAppReminder } from './channels/inApp.provider.js';
import { sendMessagingReminder } from './channels/messaging.provider.js';
import { TOPICS, publishNotificationToTopic } from './kafka.js';
import { NotificationDelivery } from './notificationDelivery.model.js';

export const MAX_DELIVERY_ATTEMPTS = 3;

export function resolveRetryRoute(attemptCount, isPermanent = false) {
  if (isPermanent || attemptCount >= MAX_DELIVERY_ATTEMPTS) {
    return { nextTopic: TOPICS.NOTIFICATIONS_DLQ, delayMs: 0, isDeadLetter: true };
  }
  if (attemptCount === 1) {
    return { nextTopic: TOPICS.NOTIFICATIONS_RETRY_1M, delayMs: 60_000, isDeadLetter: false };
  }
  if (attemptCount === 2) {
    return { nextTopic: TOPICS.NOTIFICATIONS_RETRY_5M, delayMs: 300_000, isDeadLetter: false };
  }
  return { nextTopic: TOPICS.NOTIFICATIONS_RETRY_30M, delayMs: 1_800_000, isDeadLetter: false };
}

async function dispatchByChannel(event) {
  switch (event.channel) {
    case 'in_app':
      return sendInAppReminder(event);
    case 'email':
      return sendEmailReminder(event);
    case 'telegram':
    case 'whatsapp':
      return sendMessagingReminder(event);
    default: {
      const err = new Error(`Unknown channel: ${event.channel}`);
      err.isPermanent = true;
      throw err;
    }
  }
}

/**
 * Idempotent event processor invoked by Kafka consumers (or directly in-process when Kafka is disabled).
 */
export async function processNotificationEvent(event) {
  const [sub, cycleReminder] = await Promise.all([
    Subscription.findOne({ _id: event.subscriptionId, userId: event.userId }).lean(),
    CycleReminder.findOne({
      userId: event.userId,
      subscriptionId: event.subscriptionId,
      cycleKey: event.cycleKey,
    }).lean(),
  ]);

  const isCycleStillDue =
    sub &&
    sub.status === 'active' &&
    sub.reminderEnabled &&
    getCycleKey(sub.nextDueDate) === event.cycleKey &&
    cycleReminder?.status !== 'paid' &&
    cycleReminder?.status !== 'dismissed' &&
    !(
      cycleReminder?.status === 'snoozed' &&
      cycleReminder.snoozedUntil &&
      new Date(cycleReminder.snoozedUntil) > new Date()
    );

  if (!isCycleStillDue) {
    await NotificationDelivery.updateOne(
      { _id: event.deliveryId, status: { $in: ['queued', 'retrying'] } },
      { $set: { status: 'skipped', lastError: 'Cycle paid, snoozed, dismissed, or inactive' } }
    );
    return { status: 'skipped' };
  }

  const claimed = await NotificationDelivery.findOneAndUpdate(
    { _id: event.deliveryId, status: { $in: ['queued', 'retrying'] } },
    { $set: { status: 'sending' }, $inc: { attemptCount: 1 } },
    { new: true }
  );

  if (!claimed) {
    return { status: 'duplicate_or_already_processed' };
  }

  try {
    const result = await dispatchByChannel(event);
    await NotificationDelivery.updateOne(
      { _id: claimed._id },
      {
        $set: {
          status: 'sent',
          sentAt: new Date(),
          providerMessageId: result?.providerMessageId || '',
          lastError: '',
        },
      }
    );
    return { status: 'sent', providerMessageId: result?.providerMessageId || '' };
  } catch (err) {
    const route = resolveRetryRoute(claimed.attemptCount, Boolean(err.isPermanent));
    const truncatedError = String(err.message || 'Dispatch failed').slice(0, 300);

    await NotificationDelivery.updateOne(
      { _id: claimed._id },
      {
        $set: {
          status: route.isDeadLetter ? 'failed' : 'retrying',
          lastError: truncatedError,
        },
      }
    );

    if (env.KAFKA_ENABLED) {
      await publishNotificationToTopic(route.nextTopic, {
        ...event,
        attemptCount: claimed.attemptCount,
        retryAvailableAt: new Date(Date.now() + route.delayMs).toISOString(),
        lastError: truncatedError,
      });
    } else {
      logger.warn(
        { deliveryId: claimed._id, channel: event.channel, error: truncatedError },
        'Notification delivery failed'
      );
    }

    return { status: route.isDeadLetter ? 'failed' : 'retrying', error: truncatedError };
  }
}

export async function cancelQueuedDeliveriesForCycle(userId, subscriptionId, cycleKey) {
  await NotificationDelivery.updateMany(
    {
      userId,
      subscriptionId,
      cycleKey,
      status: { $in: ['queued', 'retrying'] },
    },
    { $set: { status: 'skipped', lastError: 'Cancelled by billing event' } }
  );
}
