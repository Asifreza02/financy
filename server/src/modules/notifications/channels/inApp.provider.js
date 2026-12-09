import { InAppNotification } from '../inAppNotification.model.js';
import { buildReminderCopy } from '../formatters.js';

export async function sendInAppReminder(event) {
  const copy = buildReminderCopy(event);

  const doc = await InAppNotification.findOneAndUpdate(
    {
      userId: event.userId,
      subscriptionId: event.subscriptionId,
      cycleKey: event.cycleKey,
      offsetHours: event.offsetHours,
    },
    {
      $setOnInsert: {
        userId: event.userId,
        subscriptionId: event.subscriptionId,
        cycleKey: event.cycleKey,
        offsetHours: event.offsetHours,
        title: copy.title,
        message: copy.message,
        severity: copy.severity,
        actionUrl: '/subscriptions',
        isRead: false,
      },
    },
    { upsert: true, new: true }
  );

  return { providerMessageId: doc._id.toString() };
}
