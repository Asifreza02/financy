import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { getSignedAmountCents } from '../../utils/money.js';
import { Account } from '../accounts/account.model.js';
import { Category } from '../categories/category.model.js';
import { Transaction } from './transaction.model.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTransactionFilter(userId, query) {
  const filter = { userId };
  if (query.type) filter.type = query.type;
  if (query.accountId) filter.accountId = query.accountId;
  if (query.categoryId) filter.categoryId = query.categoryId;
  if (query.isRecurring !== undefined) filter.isRecurring = query.isRecurring;

  if (query.from || query.to) {
    filter.occurredAt = {};
    if (query.from) filter.occurredAt.$gte = query.from;
    if (query.to) filter.occurredAt.$lte = query.to;
  }

  if (query.search) {
    filter.description = { $regex: escapeRegex(query.search), $options: 'i' };
  }

  return filter;
}

function serializeTransaction(doc) {
  const json = doc.toJSON();
  if (doc.accountId && typeof doc.accountId === 'object' && doc.accountId._id) {
    json.account = {
      id: doc.accountId._id.toString(),
      name: doc.accountId.name,
      type: doc.accountId.type,
    };
    json.accountId = doc.accountId._id.toString();
  }
  if (doc.categoryId && typeof doc.categoryId === 'object' && doc.categoryId._id) {
    json.category = {
      id: doc.categoryId._id.toString(),
      name: doc.categoryId.name,
      color: doc.categoryId.color,
      type: doc.categoryId.type,
    };
    json.categoryId = doc.categoryId._id.toString();
  }
  return json;
}

async function verifyAccountAndCategory(userId, accountId, categoryId, type, session) {
  const [account, category] = await Promise.all([
    Account.findOne({ _id: accountId, userId }).session(session),
    Category.findOne({ _id: categoryId, userId }).session(session),
  ]);

  if (!account) {
    throw ApiError.notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  }
  if (account.isArchived) {
    throw ApiError.badRequest(
      'Cannot post transactions to an archived account',
      undefined,
      'ACCOUNT_ARCHIVED'
    );
  }
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }
  if (category.type !== type) {
    throw ApiError.badRequest(
      `Category "${category.name}" is for ${category.type}, not ${type}`,
      undefined,
      'CATEGORY_TYPE_MISMATCH'
    );
  }

  return { account, category };
}

export async function listTransactions(userId, query) {
  const filter = buildTransactionFilter(userId, query);
  const { page = 1, limit = 20 } = query;
  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    Transaction.find(filter)
      .sort({ occurredAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('accountId', 'name type')
      .populate('categoryId', 'name color type'),
    Transaction.countDocuments(filter),
  ]);

  return {
    items: docs.map(serializeTransaction),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function createTransaction(userId, payload) {
  const session = await mongoose.startSession();
  let createdId;

  try {
    await session.withTransaction(async () => {
      await verifyAccountAndCategory(
        userId,
        payload.accountId,
        payload.categoryId,
        payload.type,
        session
      );

      const deltaCents = getSignedAmountCents(payload.type, payload.amountCents);

      const [txn] = await Transaction.create(
        [
          {
            userId,
            ...payload,
          },
        ],
        { session }
      );
      createdId = txn._id;

      await Account.updateOne(
        { _id: payload.accountId, userId },
        { $inc: { balanceCents: deltaCents } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  const populated = await Transaction.findById(createdId)
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  return serializeTransaction(populated);
}

export async function updateTransaction(userId, transactionId, updates) {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const existing = await Transaction.findOne({ _id: transactionId, userId }).session(session);
      if (!existing) {
        throw ApiError.notFound('Transaction not found', 'TRANSACTION_NOT_FOUND');
      }

      const nextType = updates.type ?? existing.type;
      const nextAmount = updates.amountCents ?? existing.amountCents;
      const nextAccountId = updates.accountId ?? existing.accountId.toString();
      const nextCategoryId = updates.categoryId ?? existing.categoryId.toString();

      await verifyAccountAndCategory(userId, nextAccountId, nextCategoryId, nextType, session);

      const oldDelta = getSignedAmountCents(existing.type, existing.amountCents);
      const newDelta = getSignedAmountCents(nextType, nextAmount);

      if (existing.accountId.toString() === nextAccountId) {
        const netDelta = newDelta - oldDelta;
        if (netDelta !== 0) {
          await Account.updateOne(
            { _id: nextAccountId, userId },
            { $inc: { balanceCents: netDelta } },
            { session }
          );
        }
      } else {
        await Account.updateOne(
          { _id: existing.accountId, userId },
          { $inc: { balanceCents: -oldDelta } },
          { session }
        );
        await Account.updateOne(
          { _id: nextAccountId, userId },
          { $inc: { balanceCents: newDelta } },
          { session }
        );
      }

      const nextIsRecurring =
        updates.isRecurring !== undefined ? updates.isRecurring : existing.isRecurring;
      let nextInterval =
        updates.recurringInterval !== undefined
          ? updates.recurringInterval
          : existing.recurringInterval;

      if (!nextIsRecurring) {
        nextInterval = 'none';
      } else if (nextInterval === 'none') {
        nextInterval = 'monthly';
      }

      Object.assign(existing, {
        ...updates,
        isRecurring: nextIsRecurring,
        recurringInterval: nextInterval,
      });

      await existing.save({ session });
    });
  } finally {
    await session.endSession();
  }

  const populated = await Transaction.findById(transactionId)
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  return serializeTransaction(populated);
}

export async function deleteTransaction(userId, transactionId) {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const existing = await Transaction.findOneAndDelete({
        _id: transactionId,
        userId,
      }).session(session);

      if (!existing) {
        throw ApiError.notFound('Transaction not found', 'TRANSACTION_NOT_FOUND');
      }

      const oldDelta = getSignedAmountCents(existing.type, existing.amountCents);
      await Account.updateOne(
        { _id: existing.accountId, userId },
        { $inc: { balanceCents: -oldDelta } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  return { deletedId: transactionId };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportTransactionsCsv(userId, query) {
  const filter = buildTransactionFilter(userId, query);
  const docs = await Transaction.find(filter)
    .sort({ occurredAt: -1, createdAt: -1 })
    .limit(5000)
    .populate('accountId', 'name')
    .populate('categoryId', 'name');

  const header = ['Date', 'Type', 'Description', 'Category', 'Account', 'Amount', 'Recurring', 'Notes']
    .map(escapeCsvCell)
    .join(',');

  const rows = docs.map((doc) => {
    const amount = (doc.amountCents / 100).toFixed(2);
    return [
      doc.occurredAt.toISOString().slice(0, 10),
      doc.type,
      doc.description,
      doc.categoryId?.name || '',
      doc.accountId?.name || '',
      doc.type === 'expense' ? `-${amount}` : amount,
      doc.isRecurring ? doc.recurringInterval : 'no',
      doc.notes || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header, ...rows].join('\n');
}

