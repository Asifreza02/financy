import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const listAccountsSchema = {
  query: z
    .object({
      includeArchived: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
    })
    .strict(),
};

export const createAccountSchema = {
  body: z
    .object({
      name: z.string().trim().min(1, 'Account name is required').max(50),
      type: z.enum(['checking', 'savings', 'cash', 'credit']).default('checking'),
      balanceCents: z.number().int('Balance must be an integer in cents').default(0),
    })
    .strict(),
};

export const updateAccountSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid account ID'),
    })
    .strict(),
  body: z
    .object({
      name: z.string().trim().min(1).max(50).optional(),
      type: z.enum(['checking', 'savings', 'cash', 'credit']).optional(),
      isArchived: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

export const accountIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid account ID'),
    })
    .strict(),
};

