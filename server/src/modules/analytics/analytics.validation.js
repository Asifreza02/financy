import { z } from 'zod';
import { getCurrentMonthString } from '../budgets/budgets.validation.js';

const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const overviewSchema = {
  query: z
    .object({
      month: z.string().regex(monthRegex, 'Month must be YYYY-MM').default(getCurrentMonthString),
    })
    .strict(),
};

export const trendsSchema = {
  query: z
    .object({
      months: z.coerce.number().int().min(1).max(24).default(6),
    })
    .strict(),
};

