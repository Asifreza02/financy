import crypto from 'node:crypto';
import { Group } from './group.model.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function createInviteToken(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = 'TRP-';
  for (let i = 0; i < length; i += 1) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export async function generateUniqueInviteCode(session = undefined) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = createInviteToken(8);
    const exists = await Group.exists({ inviteCode: code }).session(session || null);
    if (!exists) return code;
  }
  return createInviteToken(10);
}
