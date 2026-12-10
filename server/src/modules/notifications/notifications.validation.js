import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const notificationIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid notification ID'),
    })
    .strict(),
};

export const listNotificationsSchema = {
  query: z
    .object({
      unreadOnly: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional()
        .default('false'),
      limit: z.coerce.number().int().min(1).max(100).default(30),
    })
    .strict(),
};

export const listDeliveriesSchema = {
  query: z
    .object({
      limit: z.coerce.number().int().min(1).max(100).default(30),
    })
    .strict(),
};

export const emptyBodySchema = {
  body: z.object({}).strict().default({}),
};

export const testNotificationSchema = {
  body: z
    .object({
      channel: z.enum(['in_app', 'email', 'telegram', 'whatsapp']),
    })
    .strict(),
};
