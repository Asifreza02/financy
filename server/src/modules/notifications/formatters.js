import { env } from '../../config/env.js';
import { isValidTimezone } from '../subscriptions/dateMath.js';

export function formatOffsetLabel(offsetHours) {
  if (offsetHours === 24) return '1 day';
  if (offsetHours === 1) return '1 hour';
  return `${offsetHours} hours`;
}

export function formatAmount(amountCents, currency = 'USD') {
  const value = (Number(amountCents) || 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function formatLocalDateTime(dueAt, timeZone = 'UTC') {
  const safeTz = isValidTimezone(timeZone) ? timeZone : 'UTC';
  const date = dueAt instanceof Date ? dueAt : new Date(dueAt);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function buildReminderCopy(event) {
  const offsetLabel = formatOffsetLabel(event.offsetHours);
  const amountText = formatAmount(event.payment.amountCents, event.recipient.currency);
  const dueLocalText = formatLocalDateTime(event.payment.dueAt, event.recipient.timezone);
  const kindLabel = event.payment.kind === 'bill' ? 'Bill' : 'Subscription';
  const configuredOrigin = env.CLIENT_ORIGIN.split(',')[0].trim();
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const publicOrigin =
    vercelHost && configuredOrigin.includes('localhost')
      ? `https://${vercelHost}`
      : configuredOrigin;
  const appUrl = `${publicOrigin}/subscriptions`;

  const severity =
    event.offsetHours <= 1 ? 'urgent' : event.offsetHours <= 6 ? 'warning' : 'info';

  const title = `${event.payment.name} due in ${offsetLabel}`;
  const message = `${kindLabel} payment of ${amountText} from ${event.payment.accountName || 'your account'} is due on ${dueLocalText}.`;
  const subject = `[Financy] Reminder: ${event.payment.name} (${amountText}) due in ${offsetLabel}`;

  const textBody = [
    `Hi ${event.recipient.name || 'there'},`,
    '',
    `This is your ${offsetLabel} reminder for an upcoming ${kindLabel.toLowerCase()} payment:`,
    `- Item: ${event.payment.name}`,
    `- Amount: ${amountText}`,
    `- Account: ${event.payment.accountName || 'Default Account'}`,
    `- Due: ${dueLocalText} (${event.recipient.timezone || 'UTC'})`,
    '',
    `Review or mark paid in Financy: ${appUrl}`,
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 20px; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 8px; color: #4f46e5;">Financy Payment Reminder</h2>
      <p style="margin: 0 0 16px; color: #475569;">Hi ${event.recipient.name || 'there'}, your ${kindLabel.toLowerCase()} is due in <strong>${offsetLabel}</strong>.</p>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
        <p style="margin: 4px 0;"><strong>Item:</strong> ${event.payment.name}</p>
        <p style="margin: 4px 0;"><strong>Amount:</strong> <span style="color: #e11d48; font-weight: 700;">${amountText}</span></p>
        <p style="margin: 4px 0;"><strong>Account:</strong> ${event.payment.accountName || 'Default Account'}</p>
        <p style="margin: 4px 0;"><strong>Due:</strong> ${dueLocalText} (${event.recipient.timezone || 'UTC'})</p>
      </div>
      <a href="${appUrl}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 600;">Review &amp; Mark Paid</a>
    </div>
  `.trim();

  return {
    title,
    message,
    subject,
    textBody,
    htmlBody,
    severity,
    offsetLabel,
    amountText,
    dueLocalText,
    appUrl,
  };
}
