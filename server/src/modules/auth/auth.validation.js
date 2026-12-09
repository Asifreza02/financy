import { z } from 'zod';

export const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
      email: z.string().trim().email('Invalid email address').toLowerCase(),
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(100),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).default('USD'),
    })
    .strict(),
};

export const loginSchema = {
  body: z
    .object({
      email: z.string().trim().email('Invalid email address').toLowerCase(),
      password: z.string().min(1, 'Password is required'),
    })
    .strict(),
};

export const updateProfileSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(60).optional(),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

