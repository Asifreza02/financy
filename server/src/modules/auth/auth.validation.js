import { z } from 'zod';

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,30}$/, 'Username must be 3-30 lowercase letters, numbers, or underscores');

const phoneSchema = z
  .string()
  .trim()
  .refine(
    (val) => val === '' || /^\+[1-9]\d{6,14}$/.test(val),
    'Phone must be in E.164 format (e.g. +919876543210)'
  );

export const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
      email: z.string().trim().email('Invalid email address').toLowerCase(),
      username: usernameSchema.optional(),
      phoneE164: phoneSchema.optional(),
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
      username: usernameSchema.optional(),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).optional(),
      timezone: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .refine((tz) => {
          try {
            Intl.DateTimeFormat(undefined, { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        }, 'Invalid IANA timezone')
        .optional(),
      phoneE164: phoneSchema.optional(),
      telegramChatId: z.string().trim().max(64).optional(),
      notificationPrefs: z
        .object({
          inAppEnabled: z.boolean().optional(),
          emailEnabled: z.boolean().optional(),
          telegramEnabled: z.boolean().optional(),
          whatsappEnabled: z.boolean().optional(),
          quietHours: z
            .object({
              enabled: z.boolean().optional(),
              startHour: z.number().int().min(0).max(23).optional(),
              endHour: z.number().int().min(0).max(23).optional(),
            })
            .strict()
            .optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

