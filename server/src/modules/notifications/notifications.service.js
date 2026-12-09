import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { User } from '../users/user.model.js';
import { sendEmailReminder } from './channels/email.provider.js';
import { sendMessagingReminder } from './channels/messaging.provider.js';
import { InAppNotification } from './inAppNotification.model.js';
import { NotificationDelivery } from './notificationDelivery.model.js';
import { runReminderSweep } from './scheduler.service.js';

export async function listInAppNotifications(userId, { unreadOnly = false, limit = 30 } = {}) {
  const filter = { userId };
  if (unreadOnly) filter.isRead = false;

  const [items, unreadCount] = await Promise.all([
    InAppNotification.find(filter).sort({ createdAt: -1 }).limit(limit),
    InAppNotification.countDocuments({ userId, isRead: false }),
  ]);

  return {
    notifications: items.map((n) => n.toJSON()),
    unreadCount,
  };
}

export async function markNotificationRead(userId, notificationId) {
  const doc = await InAppNotification.findOneAndUpdate(
    { _id: notificationId, userId },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  if (!doc) {
    throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  }
  return doc.toJSON();
}

export async function markAllNotificationsRead(userId) {
  const res = await InAppNotification.updateMany(
    { userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  return { modifiedCount: res.modifiedCount || 0 };
}

export async function listDeliveryLogs(userId, limit = 30) {
  const docs = await NotificationDelivery.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('subscriptionId', 'name kind amountCents');

  return docs.map((d) => {
    const json = d.toJSON();
    if (d.subscriptionId && typeof d.subscriptionId === 'object' && d.subscriptionId._id) {
      json.subscription = {
        id: d.subscriptionId._id.toString(),
        name: d.subscriptionId.name,
        kind: d.subscriptionId.kind,
        amountCents: d.subscriptionId.amountCents,
      };
      json.subscriptionId = d.subscriptionId._id.toString();
    }
    return json;
  });
}

export async function sendTestNotification(userId, channel) {
  const user = await User.findById(userId).lean();
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  const event = {
    eventId: crypto.randomUUID(),
    eventType: 'bill.reminder.test',
    offsetHours: 1,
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
      name: 'Test Bill Reminder',
      kind: 'bill',
      amountCents: 1999,
      accountName: 'Main Checking',
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
    },
  };

  if (channel === 'in_app') {
    const doc = await InAppNotification.create({
      userId,
      title: 'Test Payment Reminder (1 hour)',
      message: 'Your test notification is working! Pre-payment reminders will appear here.',
      severity: 'info',
      actionUrl: '/subscriptions',
      isRead: false,
    });
    return { channel, status: 'sent', providerMessageId: doc._id.toString() };
  }

  if (channel === 'email') {
    const res = await sendEmailReminder(event);
    return { channel, status: 'sent', ...res };
  }

  const res = await sendMessagingReminder(event);
  return { channel, status: 'sent', ...res };
}

export async function triggerUserSweep(userId) {
  return runReminderSweep({ userId, useLock: false });
}
