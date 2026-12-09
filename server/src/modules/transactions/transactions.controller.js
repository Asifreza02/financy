import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as transactionsService from './transactions.service.js';

export const list = asyncHandler(async (req, res) => {
  const result = await transactionsService.listTransactions(req.user.id, req.query);
  return sendSuccess(res, { data: { transactions: result.items }, meta: result.meta });
});

export const create = asyncHandler(async (req, res) => {
  const transaction = await transactionsService.createTransaction(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { transaction } });
});

export const update = asyncHandler(async (req, res) => {
  const transaction = await transactionsService.updateTransaction(
    req.user.id,
    req.params.id,
    req.body
  );
  return sendSuccess(res, { data: { transaction } });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await transactionsService.deleteTransaction(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

export const exportCsv = asyncHandler(async (req, res) => {
  const csv = await transactionsService.exportTransactionsCsv(req.user.id, req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="financy-transactions.csv"');
  return res.status(200).send(csv);
});

