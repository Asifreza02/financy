import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { getSignedAmountCents } from '../../utils/money.js';
import { Account } from '../accounts/account.model.js';
import { buildCategoryHistoryIndex } from '../categories/categoryPredictor.js';
import { Category } from '../categories/category.model.js';
import { Transaction } from '../transactions/transaction.model.js';
import {
  buildImportHash,
  parseCsvStatement,
  parsePdfStatement,
  suggestCategoryForEntry,
} from './statementParser.js';

export async function parseUploadedStatement(userId, accountId, file, password = undefined) {
  if (!file) {
    throw ApiError.badRequest('Please upload a .csv or .pdf bank statement', undefined, 'MISSING_FILE');
  }

  const account = await Account.findOne({ _id: accountId, userId });
  if (!account) {
    throw ApiError.notFound('Target account not found', 'ACCOUNT_NOT_FOUND');
  }
  if (account.isArchived) {
    throw ApiError.badRequest(
      'Cannot import transactions into an archived account',
      undefined,
      'ACCOUNT_ARCHIVED'
    );
  }

  const ext = (file.originalname || '').toLowerCase();
  const isPdf = file.mimetype === 'application/pdf' || ext.endsWith('.pdf');
  const isCsv =
    file.mimetype === 'text/csv' ||
    file.mimetype === 'application/vnd.ms-excel' ||
    ext.endsWith('.csv');

  if (!isPdf && !isCsv) {
    throw ApiError.badRequest(
      'Only .csv and .pdf bank statements are supported',
      undefined,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  const rawEntries = isPdf
    ? await parsePdfStatement(file.buffer, password)
    : parseCsvStatement(file.buffer);

  if (rawEntries.length === 0) {
    throw ApiError.badRequest(
      'No valid transaction rows were detected in this statement',
      undefined,
      'NO_ENTRIES_DETECTED'
    );
  }

  const [userCategories, recentHistory] = await Promise.all([
    Category.find({ userId }).lean(),
    Transaction.find({ userId })
      .sort({ occurredAt: -1 })
      .limit(500)
      .select('description type categoryId')
      .lean(),
  ]);

  const formattedCategories = userCategories.map((c) => ({
    id: c._id.toString(),
    name: c.name,
    type: c.type,
    color: c.color,
  }));

  const historyIndex = buildCategoryHistoryIndex(recentHistory);

  const hashes = rawEntries.map((entry) =>
    buildImportHash({
      userId,
      accountId,
      occurredAt: entry.occurredAt,
      type: entry.type,
      amountCents: entry.amountCents,
      description: entry.description,
    })
  );

  const existingTxns = await Transaction.find({
    userId,
    importHash: { $in: hashes },
  })
    .select('importHash')
    .lean();

  const existingHashSet = new Set(existingTxns.map((t) => t.importHash));

  const entries = rawEntries.map((entry, idx) => {
    const importHash = hashes[idx];
    const suggestion = suggestCategoryForEntry(entry.description, entry.type, formattedCategories, {
      historyIndex,
      hintCategory: entry.hintCategory,
    });
    const isDuplicate = existingHashSet.has(importHash);

    return {
      tempId: crypto.randomUUID(),
      occurredAt: entry.occurredAt,
      type: entry.type,
      amountCents: entry.amountCents,
      description: entry.description,
      rawLine: entry.rawLine,
      suggestedCategoryId: suggestion.category?.id || '',
      confidence: suggestion.confidence,
      matchReason: suggestion.matchReason,
      importHash,
      isDuplicate,
    };
  });

  return {
    accountId,
    fileName: file.originalname,
    fileType: isPdf ? 'pdf' : 'csv',
    summary: {
      totalDetected: entries.length,
      duplicateCount: entries.filter((e) => e.isDuplicate).length,
    },
    entries,
  };
}

export async function commitParsedEntries(userId, { accountId, entries }) {
  const session = await mongoose.startSession();
  let insertedCount = 0;
  let netDeltaCents = 0;

  try {
    await session.withTransaction(async () => {
      insertedCount = 0;
      netDeltaCents = 0;

      const account = await Account.findOne({ _id: accountId, userId }).session(session);
      if (!account) {
        throw ApiError.notFound('Target account not found', 'ACCOUNT_NOT_FOUND');
      }
      if (account.isArchived) {
        throw ApiError.badRequest(
          'Cannot import transactions into an archived account',
          undefined,
          'ACCOUNT_ARCHIVED'
        );
      }

      const categoryIds = [...new Set(entries.map((e) => e.categoryId))];
      const categories = await Category.find({
        _id: { $in: categoryIds },
        userId,
      }).session(session);

      const categoryMap = new Map(categories.map((c) => [c._id.toString(), c]));

      const docs = entries.map((entry) => {
        const category = categoryMap.get(entry.categoryId);
        if (!category) {
          throw ApiError.notFound(`Category ${entry.categoryId} not found`, 'CATEGORY_NOT_FOUND');
        }
        if (category.type !== entry.type) {
          throw ApiError.badRequest(
            `Category "${category.name}" is for ${category.type}, not ${entry.type}`,
            undefined,
            'CATEGORY_TYPE_MISMATCH'
          );
        }

        const delta = getSignedAmountCents(entry.type, entry.amountCents);
        netDeltaCents += delta;

        return {
          userId,
          accountId,
          categoryId: entry.categoryId,
          type: entry.type,
          amountCents: entry.amountCents,
          description: entry.description,
          notes: entry.notes || '',
          occurredAt: entry.occurredAt,
          isRecurring: false,
          recurringInterval: 'none',
          importHash:
            entry.importHash ||
            buildImportHash({
              userId,
              accountId,
              occurredAt: entry.occurredAt.toISOString(),
              type: entry.type,
              amountCents: entry.amountCents,
              description: entry.description,
            }),
        };
      });

      const created = await Transaction.insertMany(docs, { session });
      insertedCount = created.length;

      if (netDeltaCents !== 0) {
        await Account.updateOne(
          { _id: accountId, userId },
          { $inc: { balanceCents: netDeltaCents } },
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  return {
    accountId,
    insertedCount,
    netDeltaCents,
  };
}

