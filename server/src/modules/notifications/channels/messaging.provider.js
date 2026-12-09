import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { buildReminderCopy } from '../formatters.js';

function makePermanentError(message) {
  const err = new Error(message);
  err.isPermanent = true;
  return err;
}

async function sendTelegramMessage(event, copy) {
  const chatId = event.recipient?.telegramChatId;
  if (!chatId) {
    throw makePermanentError('User has not configured a Telegram chat ID');
  }
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw makePermanentError('TELEGRAM_BOT_TOKEN is not configured');
  }

  const text = [
    `*${copy.title}*`,
    copy.message,
    `Manage: ${copy.appUrl}`,
  ].join('\n');

  const res = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const err = new Error(data.description || `Telegram API error (${res.status})`);
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      err.isPermanent = true;
    }
    throw err;
  }

  return { providerMessageId: String(data.result?.message_id || '') };
}

async function sendMetaWhatsAppMessage(event, copy) {
  const phone = event.recipient?.phoneE164;
  if (!phone) {
    throw makePermanentError('User has not configured an E.164 WhatsApp phone number');
  }
  if (!env.META_WA_TOKEN || !env.META_WA_PHONE_NUMBER_ID) {
    throw makePermanentError('Meta WhatsApp Cloud API credentials are not configured');
  }

  const res = await fetch(
    `https://graph.facebook.com/v21.0/${env.META_WA_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.META_WA_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: env.META_WA_TEMPLATE_NAME,
          language: { code: 'en_US' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: event.recipient.name || 'Customer' },
                { type: 'text', text: event.payment.name },
                { type: 'text', text: copy.amountText },
                { type: 'text', text: copy.offsetLabel },
              ],
            },
          ],
        },
      }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Meta WhatsApp API error (${res.status})`);
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      err.isPermanent = true;
    }
    throw err;
  }

  return { providerMessageId: data?.messages?.[0]?.id || '' };
}

/**
 * Dispatches free mobile messaging reminders via Telegram Bot API,
 * Meta WhatsApp Cloud API (free tier), or a zero-cost mock adapter in dev/test.
 */
export async function sendMessagingReminder(event) {
  const copy = buildReminderCopy(event);

  if (env.NODE_ENV === 'test' || env.MESSAGING_PROVIDER === 'mock') {
    logger.info(
      {
        channel: event.channel,
        provider: 'mock',
        userId: event.userId,
        title: copy.title,
      },
      'Simulated free messaging reminder'
    );
    return { providerMessageId: `mock-${event.channel}-${Date.now()}` };
  }

  if (event.channel === 'telegram' || env.MESSAGING_PROVIDER === 'telegram') {
    return sendTelegramMessage(event, copy);
  }

  if (event.channel === 'whatsapp' || env.MESSAGING_PROVIDER === 'meta_cloud') {
    return sendMetaWhatsAppMessage(event, copy);
  }

  throw makePermanentError(`Unsupported messaging provider: ${env.MESSAGING_PROVIDER}`);
}
