import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as usersService from './users.service.js';

export const lookup = asyncHandler(async (req, res) => {
  const result = await usersService.lookupUserByHandleOrPhone(req.query.q);
  return sendSuccess(res, { data: result });
});
