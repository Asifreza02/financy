import { Kafka, logLevel } from 'kafkajs';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export const TOPICS = Object.freeze({
  NOTIFICATIONS_REQUESTED: 'financy.notifications.requested',
  NOTIFICATIONS_RETRY_1M: 'financy.notifications.retry.1m',
  NOTIFICATIONS_RETRY_5M: 'financy.notifications.retry.5m',
  NOTIFICATIONS_RETRY_30M: 'financy.notifications.retry.30m',
  NOTIFICATIONS_DLQ: 'financy.notifications.dlq',
  BILLING_EVENTS: 'financy.billing.events',
});

let kafkaInstance = null;
let producerInstance = null;

export function getKafkaClient() {
  if (!env.KAFKA_ENABLED) return null;
  if (!kafkaInstance) {
    kafkaInstance = new Kafka({
      clientId: env.KAFKA_CLIENT_ID,
      brokers: env.KAFKA_BROKERS.split(',').map((b) => b.trim()),
      logLevel: logLevel.WARN,
    });
  }
  return kafkaInstance;
}

export async function getKafkaProducer() {
  if (!env.KAFKA_ENABLED) return null;
  if (!producerInstance) {
    const kafka = getKafkaClient();
    producerInstance = kafka.producer({ allowAutoTopicCreation: true });
    await producerInstance.connect();
    logger.info({ brokers: env.KAFKA_BROKERS }, 'Kafka producer connected');
  }
  return producerInstance;
}

export async function disconnectKafkaProducer() {
  if (producerInstance) {
    await producerInstance.disconnect();
    producerInstance = null;
    logger.info('Kafka producer disconnected');
  }
}

export async function ensureKafkaTopics() {
  const kafka = getKafkaClient();
  if (!kafka) return;
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true,
      topics: [
        { topic: TOPICS.NOTIFICATIONS_REQUESTED, numPartitions: 6, replicationFactor: 1 },
        { topic: TOPICS.NOTIFICATIONS_RETRY_1M, numPartitions: 3, replicationFactor: 1 },
        { topic: TOPICS.NOTIFICATIONS_RETRY_5M, numPartitions: 3, replicationFactor: 1 },
        { topic: TOPICS.NOTIFICATIONS_RETRY_30M, numPartitions: 3, replicationFactor: 1 },
        { topic: TOPICS.NOTIFICATIONS_DLQ, numPartitions: 3, replicationFactor: 1 },
        { topic: TOPICS.BILLING_EVENTS, numPartitions: 3, replicationFactor: 1 },
      ],
    });
  } finally {
    await admin.disconnect();
  }
}

async function produceEvent(topic, key, payload) {
  if (!env.KAFKA_ENABLED) return false;
  const producer = await getKafkaProducer();
  if (!producer) return false;
  await producer.send({
    topic,
    messages: [{ key: String(key), value: JSON.stringify(payload) }],
  });
  return true;
}

export function publishNotificationRequested(event) {
  return produceEvent(TOPICS.NOTIFICATIONS_REQUESTED, event.userId, event);
}

export function publishNotificationToTopic(topic, event) {
  return produceEvent(topic, event.userId, event);
}

export function publishBillingEvent(event) {
  if (!env.KAFKA_ENABLED) return Promise.resolve(false);
  return produceEvent(TOPICS.BILLING_EVENTS, event.userId, event).catch((err) => {
    logger.warn({ err, eventType: event.eventType }, 'Non-fatal Kafka billing event publish error');
    return false;
  });
}
