import nodemailer from 'nodemailer';
import { env } from '../../../config/env.js';
import { buildReminderCopy } from '../formatters.js';

let cachedTransporter = null;

export function getMailTransporter() {
  if (cachedTransporter) return cachedTransporter;

  if (env.NODE_ENV === 'test') {
    cachedTransporter = nodemailer.createTransport({ jsonTransport: true });
    return cachedTransporter;
  }

  const transportConfig = {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
  };

  if (env.SMTP_USER && env.SMTP_PASS) {
    transportConfig.auth = {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    };
  }

  cachedTransporter = nodemailer.createTransport(transportConfig);
  return cachedTransporter;
}

export async function sendEmailReminder(event) {
  if (!event.recipient?.email) {
    const err = new Error('Missing recipient email address');
    err.isPermanent = true;
    throw err;
  }

  const copy = buildReminderCopy(event);
  const transporter = getMailTransporter();

  const info = await transporter.sendMail({
    from: env.SMTP_FROM,
    to: event.recipient.email,
    subject: copy.subject,
    text: copy.textBody,
    html: copy.htmlBody,
  });

  return { providerMessageId: info.messageId || `mail-${Date.now()}` };
}
