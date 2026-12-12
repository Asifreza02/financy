import { z } from 'zod';
import { parseMajorToCents } from './format.js';

export const USERNAME_REGEX = /^[a-z0-9_]{3,30}$/;
export const PHONE_E164_REGEX = /^\+[1-9]\d{6,14}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const HHMM_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
export const INVITE_CODE_REGEX = /^[A-Za-z0-9_-]{6,24}$/;
export const MONEY_DECIMAL_REGEX = /^\d+(\.\d{1,2})?$/;
export const SIGNED_MONEY_DECIMAL_REGEX = /^-?\d+(\.\d{1,2})?$/;

export const inviteCodeSchema = z
  .string()
  .trim()
  .regex(INVITE_CODE_REGEX, 'Invite code must be 6-24 letters, numbers, - or _');

export const joinNoteSchema = z
  .string()
  .trim()
  .max(300, 'Introduction note must be 300 characters or fewer')
  .optional()
  .default('');

export const optionalMaxMembersSchema = z
  .string()
  .trim()
  .refine(
    (val) => val === '' || (/^\d+$/.test(val) && Number(val) >= 2 && Number(val) <= 100),
    'Max members must be between 2 and 100'
  );

export function isValidIsoDate(val) {
  if (!ISO_DATE_REGEX.test(val || '')) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Enter a valid date (YYYY-MM-DD)');

export const hhmmTimeSchema = z
  .string()
  .trim()
  .regex(HHMM_TIME_REGEX, 'Enter a valid 24h time (HH:MM)');

export const hexColorSchema = z
  .string()
  .trim()
  .regex(HEX_COLOR_REGEX, 'Pick a valid hex color');

export function positiveMoneySchema(label = 'Amount') {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .regex(MONEY_DECIMAL_REGEX, `${label} must be a valid positive amount (max 2 decimals)`)
    .refine((val) => parseMajorToCents(val) >= 1, `${label} must be at least 0.01`);
}

export function nonNegativeMoneySchema(label = 'Amount') {
  return z
    .string()
    .trim()
    .refine(
      (val) => val === '' || MONEY_DECIMAL_REGEX.test(val),
      `${label} must be a valid non-negative number (max 2 decimals)`
    );
}

export function signedMoneySchema(label = 'Balance') {
  return z
    .string()
    .trim()
    .refine(
      (val) => val === '' || SIGNED_MONEY_DECIMAL_REGEX.test(val),
      `${label} must be a valid amount (max 2 decimals)`
    );
}

export const optionalUsernameSchema = z
  .string()
  .trim()
  .transform((val) => val.toLowerCase())
  .refine(
    (val) => val === '' || USERNAME_REGEX.test(val),
    'Username must be 3-30 characters using lowercase letters, numbers, or _'
  );

export const optionalPhoneE164Schema = z
  .string()
  .trim()
  .refine(
    (val) => val === '' || PHONE_E164_REGEX.test(val),
    'Phone must be E.164 format, e.g. +919876543210'
  );

export const memberIdentifierSchema = z
  .string()
  .trim()
  .min(1, 'Enter a @username or +phone number')
  .refine((val) => {
    if (val.startsWith('+')) {
      return PHONE_E164_REGEX.test(val);
    }
    const clean = (val.startsWith('@') ? val.slice(1) : val).toLowerCase();
    return USERNAME_REGEX.test(clean);
  }, 'Enter a valid @username (3-30 chars) or E.164 phone number (+...)');

export const notificationPrefsSchema = z
  .object({
    emailEnabled: z.boolean(),
    telegramEnabled: z.boolean(),
    whatsappEnabled: z.boolean().default(false),
    inAppEnabled: z.boolean(),
    telegramChatId: z.string().trim().max(64, 'Telegram Chat ID is too long'),
    phoneE164: optionalPhoneE164Schema,
    timezone: z.string().trim().min(1, 'Timezone is required').max(64, 'Timezone is too long'),
    quietStartHour: z.coerce
      .number({ invalid_type_error: 'Quiet start hour must be a number' })
      .int('Quiet start hour must be a whole number')
      .min(0, 'Quiet start hour must be 0-23')
      .max(23, 'Quiet start hour must be 0-23'),
    quietEndHour: z.coerce
      .number({ invalid_type_error: 'Quiet end hour must be a number' })
      .int('Quiet end hour must be a whole number')
      .min(0, 'Quiet end hour must be 0-23')
      .max(23, 'Quiet end hour must be 0-23'),
    defaultOffsetsHours: z.array(z.number().int()).default([24, 1]),
  })
  .superRefine((data, ctx) => {
    if (data.telegramEnabled && !data.telegramChatId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['telegramChatId'],
        message: 'Telegram Chat ID is required when Telegram alerts are enabled',
      });
    }
    if (data.whatsappEnabled && !data.phoneE164) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phoneE164'],
        message: 'Phone number (E.164) is required when WhatsApp alerts are enabled',
      });
    }
  });

export function validateSplitParticipants({ splitMode, totalAmountCents, participants }) {
  if (!Array.isArray(participants) || participants.length === 0) {
    return 'Select at least one participant for the split';
  }
  if (totalAmountCents <= 0) {
    return 'Total amount must be greater than 0';
  }
  if (splitMode === 'exact') {
    let sum = 0;
    for (const p of participants) {
      if (!Number.isInteger(p.exactCents) || p.exactCents < 0) {
        return 'Each exact split amount must be a valid non-negative number';
      }
      sum += p.exactCents;
    }
    if (sum !== totalAmountCents) {
      return 'Exact split amounts must sum to the total amount';
    }
  } else if (splitMode === 'percent') {
    let bpsSum = 0;
    for (const p of participants) {
      if (!Number.isFinite(p.percent) || p.percent < 0 || p.percent > 100) {
        return 'Percentages must be between 0 and 100';
      }
      bpsSum += Math.round(p.percent * 100);
    }
    if (bpsSum !== 10000) {
      return 'Percentages must add up to 100%';
    }
  } else if (splitMode === 'shares') {
    for (const p of participants) {
      if (!Number.isInteger(p.shareWeight) || p.shareWeight < 1) {
        return 'Each participant share must be a whole number of at least 1';
      }
    }
  }
  return null;
}

export function getFirstZodError(zodResult) {
  if (zodResult.success) return null;
  const first = zodResult.error.issues?.[0];
  return first?.message || 'Please check the highlighted fields';
}
