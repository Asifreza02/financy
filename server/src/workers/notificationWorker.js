import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  cancelQueuedDeliveriesForCycle,
  processNotificationEvent,
} from '../modules/notifications/dispatcher.service.js';
import {
  TOPICS,
  disconnectKafkaProducer,
  ensureKafkaTopics,
  getKafkaClient,
  publishNotificationRequested,
} from '../modules/notifications/kafka.js';
import { runReminderSweep } from '../modules/notifications/scheduler.service.js';

async function startConsumer({ groupId, topic, filterChannel = null, handler }) {
  const kafka = getKafkaClient();
  const consumer = kafka.consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString('utf8'));
      if (filterChannel && !filterChannel(event.channel)) return;
      await handler(event);
    },
  });
  return consumer;
}

async function bootstrapWorker() {
  await connectDB(env.MONGO_URI);
  logger.info(
    { kafkaEnabled: env.KAFKA_ENABLED, pollMs: env.REMINDER_POLL_INTERVAL_MS },
    'Financy notification worker starting'
  );

  const consumers = [];

  if (env.KAFKA_ENABLED) {
    await ensureKafkaTopics();

    consumers.push(
      await startConsumer({
        groupId: 'cg-inapp-dispatcher',
        topic: TOPICS.NOTIFICATIONS_REQUESTED,
        filterChannel: (ch) => ch === 'in_app',
        handler: processNotificationEvent,
      }),
      await startConsumer({
        groupId: 'cg-email-dispatcher',
        topic: TOPICS.NOTIFICATIONS_REQUESTED,
        filterChannel: (ch) => ch === 'email',
        handler: processNotificationEvent,
      }),
      await startConsumer({
        groupId: 'cg-msg-dispatcher',
        topic: TOPICS.NOTIFICATIONS_REQUESTED,
        filterChannel: (ch) => ch === 'telegram' || ch === 'whatsapp',
        handler: processNotificationEvent,
      }),
      await startConsumer({
        groupId: 'cg-billing-sync',
        topic: TOPICS.BILLING_EVENTS,
        handler: async (event) => {
          if (
            ['SUBSCRIPTION_PAID', 'SUBSCRIPTION_SKIPPED', 'SUBSCRIPTION_CANCELLED'].includes(
              event.eventType
            )
          ) {
            await cancelQueuedDeliveriesForCycle(
              event.userId,
              event.subscriptionId,
              event.cycleKey
            );
          }
        },
      })
    );

    for (const retryTopic of [
      TOPICS.NOTIFICATIONS_RETRY_1M,
      TOPICS.NOTIFICATIONS_RETRY_5M,
      TOPICS.NOTIFICATIONS_RETRY_30M,
    ]) {
      consumers.push(
        await startConsumer({
          groupId: `cg-retry-${retryTopic.split('.').pop()}`,
          topic: retryTopic,
          handler: async (event) => {
            const waitMs = Math.max(0, new Date(event.retryAvailableAt).getTime() - Date.now());
            if (waitMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 30_000)));
            }
            await publishNotificationRequested(event);
          },
        })
      );
    }
  }

  await runReminderSweep();
  const interval = setInterval(() => {
    runReminderSweep().catch((err) => {
      logger.error({ err }, 'Error in reminder sweep');
    });
  }, env.REMINDER_POLL_INTERVAL_MS);
  interval.unref();

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down notification worker');
    clearInterval(interval);
    await Promise.allSettled(consumers.map((c) => c.disconnect()));
    await disconnectKafkaProducer();
    await disconnectDB();
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrapWorker().catch((err) => {
  logger.fatal({ err }, 'Notification worker failed to start');
  process.exit(1);
});
