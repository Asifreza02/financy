import { User } from './user.model.js';

/**
 * Exact-match lookup by @username or E.164 phone number without exposing
 * private email or raw phone fields to peers.
 */
export async function lookupUserByHandleOrPhone(rawQuery) {
  const q = String(rawQuery || '').trim();
  let filter = null;

  if (/^\+[1-9]\d{6,14}$/.test(q)) {
    filter = { phoneE164: q };
  } else {
    const cleanUsername = q.replace(/^@/, '').toLowerCase();
    if (/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      filter = { username: cleanUsername };
    }
  }

  if (!filter) {
    return { found: false, user: null };
  }

  const user = await User.findOne(filter).select('name username').lean();
  if (!user) {
    return { found: false, user: null };
  }

  return {
    found: true,
    user: {
      id: user._id.toString(),
      name: user.name,
      username: user.username || null,
    },
  };
}
