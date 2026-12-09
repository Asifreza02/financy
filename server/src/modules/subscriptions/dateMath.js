const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function normalizeUtcNoon(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0, 0));
}

export function getCycleKey(dateInput) {
  return normalizeUtcNoon(dateInput).toISOString().slice(0, 10);
}

export function isValidTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getTimeZoneParts(utcDate, timeZone) {
  const safeTz = isValidTimezone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(utcDate);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  return map;
}

/**
 * Computes the exact UTC instant for a subscription's local due date & HH:mm time
 * in the user's IANA timezone (e.g. 2026-12-09 + 09:00 + Asia/Kolkata -> 03:30Z).
 */
export function computeNextDueAt(dueDateInput, dueTimeLocal = '09:00', timeZone = 'UTC') {
  const datePart = getCycleKey(dueDateInput);
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = String(dueTimeLocal || '09:00')
    .split(':')
    .map(Number);

  const safeHour = Number.isInteger(hour) ? hour : 9;
  const safeMinute = Number.isInteger(minute) ? minute : 0;
  const targetUtcAsLocal = Date.UTC(year, month - 1, day, safeHour, safeMinute, 0, 0);

  let guess = targetUtcAsLocal;
  for (let i = 0; i < 2; i += 1) {
    const zoned = getTimeZoneParts(new Date(guess), timeZone);
    const zonedAsUtc = Date.UTC(
      zoned.year,
      zoned.month - 1,
      zoned.day,
      zoned.hour,
      zoned.minute,
      zoned.second,
      0
    );
    const diff = zonedAsUtc - guess;
    guess = targetUtcAsLocal - diff;
  }

  return new Date(guess);
}

export function getLocalHourInTimezone(dateInput, timeZone = 'UTC') {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return getTimeZoneParts(d, timeZone).hour;
}

export function isInsideQuietHours(dateInput, quietHours, timeZone = 'UTC') {
  if (!quietHours?.enabled) return false;
  const start = quietHours.startHour ?? 22;
  const end = quietHours.endHour ?? 7;
  if (start === end) return false;
  const hour = getLocalHourInTimezone(dateInput, timeZone);
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

function getDaysInUtcMonth(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addMonthsAnchored(date, monthsToAdd, anchorDay) {
  const targetDay = anchorDay || date.getUTCDate();
  const totalMonths = date.getUTCFullYear() * 12 + date.getUTCMonth() + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const clampedDay = Math.min(targetDay, getDaysInUtcMonth(targetYear, targetMonth));
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay, 12, 0, 0, 0));
}

export function advanceCycleDate(currentDueDate, cadence, billingDay = undefined) {
  const base = normalizeUtcNoon(currentDueDate);
  switch (cadence) {
    case 'weekly':
      return new Date(base.getTime() + 7 * MS_PER_DAY);
    case 'biweekly':
      return new Date(base.getTime() + 14 * MS_PER_DAY);
    case 'quarterly':
      return addMonthsAnchored(base, 3, billingDay);
    case 'yearly':
      return addMonthsAnchored(base, 12, billingDay);
    case 'monthly':
    default:
      return addMonthsAnchored(base, 1, billingDay);
  }
}

export function getMonthlyEquivalentCents(amountCents, cadence) {
  switch (cadence) {
    case 'weekly':
      return Math.round((amountCents * 52) / 12);
    case 'biweekly':
      return Math.round((amountCents * 26) / 12);
    case 'quarterly':
      return Math.round(amountCents / 3);
    case 'yearly':
      return Math.round(amountCents / 12);
    case 'monthly':
    default:
      return amountCents;
  }
}

export function diffUtcCalendarDays(targetDate, referenceDate = new Date()) {
  const target = normalizeUtcNoon(targetDate);
  const ref = normalizeUtcNoon(referenceDate);
  return Math.round((target.getTime() - ref.getTime()) / MS_PER_DAY);
}

export function evaluateSubscriptionDueState(sub, reminder = null, now = new Date()) {
  const daysUntilDue = diffUtcCalendarDays(sub.nextDueDate, now);

  if (sub.status !== 'active') {
    return {
      daysUntilDue,
      dueStatus: sub.status === 'paused' ? 'PAUSED' : 'CANCELLED',
      isReminderActive: false,
    };
  }

  let dueStatus = 'UPCOMING';
  if (daysUntilDue < 0) {
    dueStatus = 'OVERDUE';
  } else if (daysUntilDue === 0) {
    dueStatus = 'DUE_TODAY';
  } else if (daysUntilDue <= (sub.remindDaysBefore ?? 3)) {
    dueStatus = 'DUE_SOON';
  }

  const inRemindWindow = daysUntilDue <= (sub.remindDaysBefore ?? 3);
  let isReminderActive = Boolean(sub.reminderEnabled) && inRemindWindow;

  if (reminder) {
    if (reminder.status === 'dismissed' || reminder.status === 'paid') {
      isReminderActive = false;
    } else if (reminder.status === 'snoozed' && reminder.snoozedUntil) {
      if (new Date(reminder.snoozedUntil) > now) {
        isReminderActive = false;
        if (daysUntilDue >= 0) {
          dueStatus = 'SNOOZED';
        }
      }
    }
  }

  return {
    daysUntilDue,
    dueStatus,
    isReminderActive,
  };
}
