import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const listTransactionsSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      type: z.enum(['income', 'expense']).optional(),
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
      categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      search: z.string().trim().max(100).optional(),
      isRecurring: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
    })
    .strict()
    .refine((q) => !(q.from && q.to && q.from > q.to), {
      message: '"from" date must be before or equal to "to" date',
    }),
};

export const createTransactionSchema = {
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Invalid account ID'),
      categoryId: z.string().regex(objectIdRegex, 'Invalid category ID'),
      type: z.enum(['income', 'expense']),
      amountCents: z.number().int('Amount must be an integer in cents').min(1, 'Amount must be > 0'),
      description: z.string().trim().min(1, 'Description is required').max(140),
      notes: z.string().trim().max(500).optional().default(''),
      occurredAt: z.coerce.date(),
      isRecurring: z.boolean().optional().default(false),
      recurringInterval: z.enum(['none', 'weekly', 'monthly', 'yearly']).optional().default('none'),
    })
    .strict()
    .transform((data) => ({
      ...data,
      recurringInterval: data.isRecurring
        ? data.recurringInterval === 'none'
          ? 'monthly'
          : data.recurringInterval
        : 'none',
    })),
};

export const updateTransactionSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid transaction ID'),
    })
    .strict(),
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Invalid account ID').optional(),
      categoryId: z.string().regex(objectIdRegex, 'Invalid category ID').optional(),
      type: z.enum(['income', 'expense']).optional(),
      amountCents: z.number().int().min(1).optional(),
      description: z.string().trim().min(1).max(140).optional(),
      notes: z.string().trim().max(500).optional(),
      occurredAt: z.coerce.date().optional(),
      isRecurring: z.boolean().optional(),
      recurringInterval: z.enum(['none', 'weekly', 'monthly', 'yearly']).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

export const transactionIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid transaction ID'),
    })
    .strict(),
};

