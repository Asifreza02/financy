import { z } from 'zod';

export const lookupUserSchema = {
  query: z
    .object({
      q: z
        .string()
        .trim()
        .min(2, 'Enter an @username or +phone number')
        .max(64),
    })
    .strict(),
};
