import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const kindEnum = z.enum(['subscription', 'bill']);
const cadenceEnum = z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']);
const statusEnum = z.enum(['active', 'paused', 'cancelled']);
const dueTimeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const offsetsSchema = z
  .array(z.number().int().refine((h) => [24, 12, 6, 1].includes(h), 'Allowed offsets: 24, 12, 6, 1'))
  .max(4)
  .transform((arr) => [...new Set(arr)].sort((a, b) => b - a));

export const listSubscriptionsSchema = {
  query: z
    .object({
      kind: kindEnum.optional(),
      status: statusEnum.optional(),
    })
    .strict(),
};

export const createSubscriptionSchema = {
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId'),
      categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId'),
      kind: kindEnum.default('subscription'),
      name: z.string().trim().min(1, 'Name is required').max(80),
      vendor: z.string().trim().max(80).optional().default(''),
      amountCents: z.number().int('Amount must be an integer in cents').min(1, 'Amount must be > 0'),
      isVariableAmount: z.boolean().optional().default(false),
      cadence: cadenceEnum.default('monthly'),
      billingDay: z.number().int().min(1).max(31).optional(),
      nextDueDate: z.coerce.date(),
      dueTimeLocal: z.string().regex(dueTimeRegex, 'dueTimeLocal must be HH:mm').optional().default('09:00'),
      remindDaysBefore: z.number().int().min(0).max(30).optional().default(3),
      reminderOffsetsHours: offsetsSchema.optional().default([24, 6, 1]),
      reminderEnabled: z.boolean().optional().default(true),
      autoPay: z.boolean().optional().default(false),
      notes: z.string().trim().max(500).optional().default(''),
    })
    .strict(),
};

export const updateSubscriptionSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid subscription ID'),
    })
    .strict(),
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
      categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
      kind: kindEnum.optional(),
      name: z.string().trim().min(1).max(80).optional(),
      vendor: z.string().trim().max(80).optional(),
      amountCents: z.number().int().min(1).optional(),
      isVariableAmount: z.boolean().optional(),
      cadence: cadenceEnum.optional(),
      billingDay: z.number().int().min(1).max(31).optional(),
      nextDueDate: z.coerce.date().optional(),
      dueTimeLocal: z.string().regex(dueTimeRegex, 'dueTimeLocal must be HH:mm').optional(),
      remindDaysBefore: z.number().int().min(0).max(30).optional(),
      reminderOffsetsHours: offsetsSchema.optional(),
      reminderEnabled: z.boolean().optional(),
      autoPay: z.boolean().optional(),
      status: statusEnum.optional(),
      notes: z.string().trim().max(500).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

export const subscriptionIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid subscription ID'),
    })
    .strict(),
};

export const paySubscriptionSchema = {
  params: subscriptionIdParamSchema.params,
  body: z
    .object({
      amountCents: z.number().int().min(1).optional(),
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
      occurredAt: z.coerce.date().optional(),
      notes: z.string().trim().max(500).optional(),
    })
    .strict()
    .default({}),
};

export const emptySubBodySchema = {
  params: subscriptionIdParamSchema.params,
  body: z.object({}).strict().default({}),
};

export const emptyQuerySchema = {
  query: z.object({}).strict(),
};

export const snoozeSubscriptionSchema = {
  params: subscriptionIdParamSchema.params,
  body: z
    .object({
      days: z.number().int().min(1).max(30).default(1),
    })
    .strict(),
};
