import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export function getCurrentMonthString() {
  return new Date().toISOString().slice(0, 7);
}

export const listBudgetsSchema = {
  query: z
    .object({
      month: z.string().regex(monthRegex, 'Month must be YYYY-MM').default(getCurrentMonthString),
    })
    .strict(),
};

export const upsertBudgetSchema = {
  body: z
    .object({
      categoryId: z.string().regex(objectIdRegex, 'Invalid category ID'),
      month: z.string().regex(monthRegex, 'Month must be YYYY-MM'),
      limitCents: z.number().int('Limit must be an integer in cents').min(1, 'Limit must be > 0'),
    })
    .strict(),
};

export const budgetIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid budget ID'),
    })
    .strict(),
};

