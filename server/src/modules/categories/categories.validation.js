import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const listCategoriesSchema = {
  query: z
    .object({
      type: z.enum(['income', 'expense']).optional(),
    })
    .strict(),
};

export const createCategorySchema = {
  body: z
    .object({
      name: z.string().trim().min(1, 'Category name is required').max(40),
      type: z.enum(['income', 'expense']),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code')
        .default('#6366f1'),
    })
    .strict(),
};

export const categoryIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid category ID'),
    })
    .strict(),
};

export const predictCategorySchema = {
  query: z
    .object({
      description: z.string().trim().max(140).default(''),
      type: z.enum(['income', 'expense']).default('expense'),
    })
    .strict(),
};

