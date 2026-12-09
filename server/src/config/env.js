import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isTest = process.env.NODE_ENV === 'test';
if (!isTest) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: isTest
    ? z.string().default('mongodb://127.0.0.1:27017/financy_test')
    : z.string().min(1, 'MONGO_URI is required'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_ACCESS_SECRET: isTest
    ? z.string().min(16).default('test-access-secret-key-at-least-32-chars')
    : z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: isTest
    ? z.string().min(16).default('test-refresh-secret-key-at-least-32-chars')
    : z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default(
    isTest ? 'silent' : 'info'
  ),
  KAFKA_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  KAFKA_BROKERS: z.string().default('localhost:9092'),
  KAFKA_CLIENT_ID: z.string().default('financy-notifications'),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().default('Financy Reminders <reminders@financy.local>'),
  MESSAGING_PROVIDER: z.enum(['mock', 'telegram', 'meta_cloud']).default('mock'),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  META_WA_TOKEN: z.string().default(''),
  META_WA_PHONE_NUMBER_ID: z.string().default(''),
  META_WA_TEMPLATE_NAME: z.string().default('bill_payment_reminder'),
  REMINDER_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).default(60000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = Object.freeze(parsed.data);

