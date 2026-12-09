import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as analyticsService from './analytics.service.js';

export const overview = asyncHandler(async (req, res) => {
  const data = await analyticsService.getOverview(req.user.id, req.query.month);
  return sendSuccess(res, { data });
});

export const trends = asyncHandler(async (req, res) => {
  const data = await analyticsService.getTrends(req.user.id, req.query.months);
  return sendSuccess(res, { data: { trends: data } });
});

