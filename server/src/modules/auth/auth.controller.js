import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as authService from './auth.service.js';

export const register = asyncHandler(async (req, res) => {
  const { user, accessToken, refreshToken, expiresAt } = await authService.registerUser(req.body);

  res.cookie(
    authService.REFRESH_COOKIE_NAME,
    refreshToken,
    authService.getRefreshCookieOptions(expiresAt)
  );

  return sendSuccess(res, {
    statusCode: 201,
    data: { user, accessToken },
  });
});

export const login = asyncHandler(async (req, res) => {
  const { user, accessToken, refreshToken, expiresAt } = await authService.loginUser(req.body);

  res.cookie(
    authService.REFRESH_COOKIE_NAME,
    refreshToken,
    authService.getRefreshCookieOptions(expiresAt)
  );

  return sendSuccess(res, {
    data: { user, accessToken },
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[authService.REFRESH_COOKIE_NAME];
  const { user, accessToken, refreshToken, expiresAt } = await authService.rotateRefreshToken(rawToken);

  res.cookie(
    authService.REFRESH_COOKIE_NAME,
    refreshToken,
    authService.getRefreshCookieOptions(expiresAt)
  );

  return sendSuccess(res, {
    data: { user, accessToken },
  });
});

export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[authService.REFRESH_COOKIE_NAME];
  await authService.logoutSession(rawToken);

  res.clearCookie(authService.REFRESH_COOKIE_NAME, {
    ...authService.getRefreshCookieOptions(new Date(0)),
  });

  return sendSuccess(res, { data: { loggedOut: true } });
});

export const me = asyncHandler(async (req, res) => {
  const user = await authService.getUserProfile(req.user.id);
  return sendSuccess(res, { data: { user } });
});

export const updateMe = asyncHandler(async (req, res) => {
  const user = await authService.updateUserProfile(req.user.id, req.body);
  return sendSuccess(res, { data: { user } });
});

