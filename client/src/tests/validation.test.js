import { describe, expect, it } from 'vitest';
import {
  isValidIsoDate,
  memberIdentifierSchema,
  notificationPrefsSchema,
  optionalPhoneE164Schema,
  optionalUsernameSchema,
  positiveMoneySchema,
  signedMoneySchema,
  validateSplitParticipants,
} from '../utils/validation.js';

describe('shared frontend validation helpers', () => {
  it('validates real calendar ISO dates and rejects invalid ones', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('02-28-2026')).toBe(false);
  });

  it('validates positive and signed money inputs', () => {
    const pos = positiveMoneySchema('Amount');
    expect(pos.safeParse('12.50').success).toBe(true);
    expect(pos.safeParse('0').success).toBe(false);
    expect(pos.safeParse('12.345').success).toBe(false);
    expect(pos.safeParse('-5').success).toBe(false);

    const signed = signedMoneySchema('Opening balance');
    expect(signed.safeParse('-250.00').success).toBe(true);
    expect(signed.safeParse('').success).toBe(true);
    expect(signed.safeParse('10.999').success).toBe(false);
  });

  it('validates handles, E.164 phone numbers, and member identifiers', () => {
    expect(optionalUsernameSchema.safeParse('Asif_96').data).toBe('asif_96');
    expect(optionalUsernameSchema.safeParse('ab').success).toBe(false);

    expect(optionalPhoneE164Schema.safeParse('+919876543210').success).toBe(true);
    expect(optionalPhoneE164Schema.safeParse('9876543210').success).toBe(false);

    expect(memberIdentifierSchema.safeParse('@asif_96').success).toBe(true);
    expect(memberIdentifierSchema.safeParse('+919876543210').success).toBe(true);
    expect(memberIdentifierSchema.safeParse('x').success).toBe(false);
  });

  it('validates notification settings conditional channel requirements', () => {
    const missingChatId = notificationPrefsSchema.safeParse({
      emailEnabled: true,
      telegramEnabled: true,
      whatsappEnabled: false,
      inAppEnabled: true,
      telegramChatId: '',
      phoneE164: '',
      timezone: 'UTC',
      quietStartHour: 22,
      quietEndHour: 7,
    });
    expect(missingChatId.success).toBe(false);

    const missingWhatsappPhone = notificationPrefsSchema.safeParse({
      emailEnabled: true,
      telegramEnabled: false,
      whatsappEnabled: true,
      inAppEnabled: true,
      telegramChatId: '',
      phoneE164: '',
      timezone: 'UTC',
      quietStartHour: 22,
      quietEndHour: 7,
    });
    expect(missingWhatsappPhone.success).toBe(false);

    const valid = notificationPrefsSchema.safeParse({
      emailEnabled: true,
      telegramEnabled: true,
      whatsappEnabled: true,
      inAppEnabled: true,
      telegramChatId: '123456',
      phoneE164: '+919876543210',
      timezone: 'Asia/Kolkata',
      quietStartHour: 22,
      quietEndHour: 7,
    });
    expect(valid.success).toBe(true);
  });

  it('validates split participants sums and weights across modes', () => {
    expect(
      validateSplitParticipants({
        splitMode: 'exact',
        totalAmountCents: 1000,
        participants: [{ exactCents: 600 }, { exactCents: 400 }],
      })
    ).toBeNull();

    expect(
      validateSplitParticipants({
        splitMode: 'exact',
        totalAmountCents: 1000,
        participants: [{ exactCents: 500 }, { exactCents: 400 }],
      })
    ).toMatch(/sum/i);

    expect(
      validateSplitParticipants({
        splitMode: 'percent',
        totalAmountCents: 1000,
        participants: [{ percent: 50 }, { percent: 40 }],
      })
    ).toMatch(/100%/);

    expect(
      validateSplitParticipants({
        splitMode: 'shares',
        totalAmountCents: 1000,
        participants: [{ shareWeight: 0 }, { shareWeight: 2 }],
      })
    ).toMatch(/at least 1/i);
  });
});
