import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as accountsService from './accounts.service.js';

export const list = asyncHandler(async (req, res) => {
  const accounts = await accountsService.listAccounts(req.user.id, req.query.includeArchived);
  return sendSuccess(res, { data: { accounts } });
});

export const create = asyncHandler(async (req, res) => {
  const account = await accountsService.createAccount(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { account } });
});

export const update = asyncHandler(async (req, res) => {
  const account = await accountsService.updateAccount(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { data: { account } });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await accountsService.deleteAccount(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

