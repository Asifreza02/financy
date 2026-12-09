import { ApiError } from '../../utils/ApiError.js';
import { Transaction } from '../transactions/transaction.model.js';
import { Account } from './account.model.js';

export async function listAccounts(userId, includeArchived = false) {
  const filter = { userId };
  if (!includeArchived) {
    filter.isArchived = false;
  }
  const accounts = await Account.find(filter).sort({ createdAt: 1 });
  return accounts.map((acc) => acc.toJSON());
}

export async function createAccount(userId, payload) {
  const account = await Account.create({
    userId,
    name: payload.name,
    type: payload.type,
    balanceCents: payload.balanceCents,
  });
  return account.toJSON();
}

export async function updateAccount(userId, accountId, updates) {
  const account = await Account.findOneAndUpdate(
    { _id: accountId, userId },
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!account) {
    throw ApiError.notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  }
  return account.toJSON();
}

export async function deleteAccount(userId, accountId) {
  const account = await Account.findOne({ _id: accountId, userId });
  if (!account) {
    throw ApiError.notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  }

  const hasTransactions = await Transaction.exists({ userId, accountId });
  if (hasTransactions) {
    throw ApiError.conflict(
      'Cannot delete an account with existing transactions. Archive it instead.',
      'ACCOUNT_HAS_TRANSACTIONS'
    );
  }

  await Account.deleteOne({ _id: accountId, userId });
  return { deletedId: accountId };
}

