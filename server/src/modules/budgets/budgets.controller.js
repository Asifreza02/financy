import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as budgetsService from './budgets.service.js';

export const list = asyncHandler(async (req, res) => {
  const budgets = await budgetsService.listBudgetsWithProgress(req.user.id, req.query.month);
  return sendSuccess(res, { data: { month: req.query.month, budgets } });
});

export const upsert = asyncHandler(async (req, res) => {
  const budget = await budgetsService.upsertBudget(req.user.id, req.body);
  return sendSuccess(res, { data: { budget } });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await budgetsService.deleteBudget(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

