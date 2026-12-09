import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const parseStatementSchema = {
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Valid target accountId is required'),
      password: z.string().max(128).optional(),
    })
    .strict(),
};

export const commitStatementSchema = {
  body: z
    .object({
      accountId: z.string().regex(objectIdRegex, 'Valid target accountId is required'),
      entries: z
        .array(
          z
            .object({
              occurredAt: z.coerce.date(),
              type: z.enum(['income', 'expense']),
              amountCents: z
                .number()
                .int('Amount must be an integer in cents')
                .min(1, 'Amount must be > 0'),
              description: z.string().trim().min(1, 'Description is required').max(140),
              categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId'),
              notes: z.string().trim().max(500).optional().default(''),
              importHash: z.string().trim().max(128).optional(),
            })
            .strict()
        )
        .min(1, 'Select at least one accepted entry to import')
        .max(500, 'Maximum 500 entries per import batch'),
    })
    .strict(),
};

