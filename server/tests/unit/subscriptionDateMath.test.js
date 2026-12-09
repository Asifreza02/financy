import { describe, expect, it } from 'vitest';
import {
  advanceCycleDate,
  evaluateSubscriptionDueState,
  getMonthlyEquivalentCents,
} from '../../src/modules/subscriptions/dateMath.js';

describe('subscription dateMath', () => {
  it('advances monthly cycles with billingDay clamping across short months', () => {
    const jan31 = new Date('2026-01-31T12:00:00.000Z');
    const feb = advanceCycleDate(jan31, 'monthly', 31);
    expect(feb.toISOString().slice(0, 10)).toBe('2026-02-28');

    const mar = advanceCycleDate(feb, 'monthly', 31);
    expect(mar.toISOString().slice(0, 10)).toBe('2026-03-31');

    const leapFeb = advanceCycleDate(new Date('2024-01-31T12:00:00.000Z'), 'monthly', 31);
    expect(leapFeb.toISOString().slice(0, 10)).toBe('2024-02-29');
  });

  it('advances weekly, biweekly, quarterly, and yearly cadences accurately', () => {
    const base = new Date('2026-06-15T12:00:00.000Z');
    expect(advanceCycleDate(base, 'weekly').toISOString().slice(0, 10)).toBe('2026-06-22');
    expect(advanceCycleDate(base, 'biweekly').toISOString().slice(0, 10)).toBe('2026-06-29');
    expect(advanceCycleDate(base, 'quarterly', 15).toISOString().slice(0, 10)).toBe('2026-09-15');
    expect(advanceCycleDate(base, 'yearly', 15).toISOString().slice(0, 10)).toBe('2027-06-15');
  });

  it('normalizes amounts to monthly equivalents', () => {
    expect(getMonthlyEquivalentCents(1000, 'weekly')).toBe(4333);
    expect(getMonthlyEquivalentCents(1000, 'biweekly')).toBe(2167);
    expect(getMonthlyEquivalentCents(1500, 'monthly')).toBe(1500);
    expect(getMonthlyEquivalentCents(3000, 'quarterly')).toBe(1000);
    expect(getMonthlyEquivalentCents(12000, 'yearly')).toBe(1000);
  });

  it('evaluates due statuses and snooze/dismiss reminder suppression', () => {
    const now = new Date('2026-12-10T10:00:00.000Z');
    const baseSub = {
      status: 'active',
      reminderEnabled: true,
      remindDaysBefore: 3,
      nextDueDate: new Date('2026-12-12T12:00:00.000Z'),
    };

    expect(evaluateSubscriptionDueState(baseSub, null, now)).toEqual({
      daysUntilDue: 2,
      dueStatus: 'DUE_SOON',
      isReminderActive: true,
    });

    expect(
      evaluateSubscriptionDueState(
        baseSub,
        { status: 'snoozed', snoozedUntil: new Date('2026-12-11T10:00:00.000Z') },
        now
      )
    ).toEqual({
      daysUntilDue: 2,
      dueStatus: 'SNOOZED',
      isReminderActive: false,
    });

    expect(
      evaluateSubscriptionDueState(
        { ...baseSub, nextDueDate: new Date('2026-12-08T12:00:00.000Z') },
        null,
        now
      )
    ).toEqual({
      daysUntilDue: -2,
      dueStatus: 'OVERDUE',
      isReminderActive: true,
    });
  });
});
