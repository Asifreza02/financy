import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as statementsService from './statements.service.js';

export const parse = asyncHandler(async (req, res) => {
  const result = await statementsService.parseUploadedStatement(
    req.user.id,
    req.body.accountId,
    req.file,
    req.body.password
  );
  return sendSuccess(res, { data: result });
});

export const commit = asyncHandler(async (req, res) => {
  const result = await statementsService.commitParsedEntries(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: result });
});

