import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { Account } from '../accounts/account.model.js';
import { Category, DEFAULT_CATEGORIES } from '../categories/category.model.js';
import { linkPendingPhoneInvites } from '../groups/groups.service.js';
import { User } from '../users/user.model.js';
import { RefreshToken } from './refreshToken.model.js';

export const REFRESH_COOKIE_NAME = 'financy_refresh_token';

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign(
    { email: user.email },
    env.JWT_ACCESS_SECRET,
    {
      subject: user._id.toString(),
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    }
  );
}

async function issueTokenPair(user, familyId = crypto.randomUUID(), session = undefined) {
  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await RefreshToken.create(
    [
      {
        userId: user._id,
        tokenHash,
        familyId,
        expiresAt,
      },
    ],
    session ? { session } : undefined
  );

  return {
    accessToken: signAccessToken(user),
    refreshToken: rawRefreshToken,
    expiresAt,
  };
}

export function getRefreshCookieOptions(expiresAt) {
  const isProd = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/v1/auth',
    expires: expiresAt,
  };
}

export async function registerUser({ name, email, username, phoneE164, password, currency }) {
  const existing = await User.exists({ email });
  if (existing) {
    throw ApiError.conflict('An account with this email already exists', 'EMAIL_IN_USE');
  }
  if (username && (await User.exists({ username }))) {
    throw ApiError.conflict('This username is already taken', 'USERNAME_IN_USE');
  }
  if (phoneE164 && (await User.exists({ phoneE164 }))) {
    throw ApiError.conflict('This phone number is already registered', 'PHONE_IN_USE');
  }

  const saltRounds = env.NODE_ENV === 'test' ? 4 : 12;
  const passwordHash = await bcrypt.hash(password, saltRounds);

  const session = await mongoose.startSession();
  let createdUser;
  let tokens;

  try {
    await session.withTransaction(async () => {
      const userDoc = { name, email, passwordHash, currency };
      if (username) userDoc.username = username;
      if (phoneE164) userDoc.phoneE164 = phoneE164;

      const [user] = await User.create([userDoc], { session });
      createdUser = user;

      const categoryDocs = DEFAULT_CATEGORIES.map((cat) => ({
        ...cat,
        userId: user._id,
      }));
      await Category.insertMany(categoryDocs, { session });

      await Account.create(
        [
          {
            userId: user._id,
            name: 'Main Checking',
            type: 'checking',
            balanceCents: 0,
          },
        ],
        { session }
      );

      if (phoneE164) {
        await linkPendingPhoneInvites(user, session);
      }

      tokens = await issueTokenPair(user, crypto.randomUUID(), session);
    });
  } finally {
    await session.endSession();
  }

  return {
    user: createdUser.toJSON(),
    ...tokens,
  };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const tokens = await issueTokenPair(user);

  return {
    user: user.toJSON(),
    ...tokens,
  };
}

export async function rotateRefreshToken(rawRefreshToken) {
  if (!rawRefreshToken) {
    throw ApiError.unauthorized('Missing refresh token', 'MISSING_REFRESH_TOKEN');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const existing = await RefreshToken.findOne({ tokenHash });

  if (!existing) {
    throw ApiError.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  if (existing.isRevoked) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId },
      { $set: { isRevoked: true } }
    );
    throw ApiError.unauthorized(
      'Refresh token reuse detected. Please log in again.',
      'SESSION_COMPROMISED'
    );
  }

  if (existing.expiresAt <= new Date()) {
    throw ApiError.unauthorized('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const user = await User.findById(existing.userId);
  if (!user) {
    throw ApiError.unauthorized('User no longer exists', 'USER_NOT_FOUND');
  }

  existing.isRevoked = true;
  await existing.save();

  const tokens = await issueTokenPair(user, existing.familyId);

  return {
    user: user.toJSON(),
    ...tokens,
  };
}

export async function logoutSession(rawRefreshToken) {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await RefreshToken.updateOne({ tokenHash }, { $set: { isRevoked: true } });
}

export async function getUserProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  return user.toJSON();
}

export async function updateUserProfile(userId, updates) {
  const setPayload = { ...updates };
  const unsetPayload = {};
  if (setPayload.phoneE164 === '') {
    delete setPayload.phoneE164;
    unsetPayload.phoneE164 = 1;
  }
  if (updates.notificationPrefs) {
    delete setPayload.notificationPrefs;
    for (const [k, v] of Object.entries(updates.notificationPrefs)) {
      if (k === 'quietHours' && v && typeof v === 'object') {
        for (const [qk, qv] of Object.entries(v)) {
          setPayload[`notificationPrefs.quietHours.${qk}`] = qv;
        }
      } else if (v !== undefined) {
        setPayload[`notificationPrefs.${k}`] = v;
      }
    }
  }

  const updateDoc = { $set: setPayload };
  if (Object.keys(unsetPayload).length > 0) {
    updateDoc.$unset = unsetPayload;
  }

  const user = await User.findByIdAndUpdate(userId, updateDoc, {
    new: true,
    runValidators: true,
  });
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  if (updates.phoneE164) {
    await linkPendingPhoneInvites(user);
  }
  return user.toJSON();
}

