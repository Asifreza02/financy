import mongoose from 'mongoose';
import { Account } from '../accounts/account.model.js';
import { getMonthUtcRange, listBudgetsWithProgress } from '../budgets/budgets.service.js';
import { Transaction } from '../transactions/transaction.model.js';

export async function getOverview(userId, month) {
  const { start, end } = getMonthUtcRange(month);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const [accounts, cashflowAgg, categoryBreakdown, budgets, recurringCount] = await Promise.all([
    Account.find({ userId, isArchived: false }).select('balanceCents type'),
    Transaction.aggregate([
      {
        $match: {
          userId: userObjectId,
          occurredAt: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: '$type',
          totalCents: { $sum: '$amountCents' },
          count: { $sum: 1 },
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          userId: userObjectId,
          type: 'expense',
          occurredAt: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: '$categoryId',
          totalCents: { $sum: '$amountCents' },
          count: { $sum: 1 },
        },
      },
      { $sort: { totalCents: -1 } },
      {
        $lookup: {
          from: 'categories',
          localField: '_id',
          foreignField: '_id',
          as: 'category',
        },
      },
      { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          categoryId: { $toString: '$_id' },
          name: { $ifNull: ['$category.name', 'Uncategorized'] },
          color: { $ifNull: ['$category.color', '#64748b'] },
          totalCents: 1,
          count: 1,
        },
      },
    ]),
    listBudgetsWithProgress(userId, month),
    Transaction.countDocuments({ userId, isRecurring: true }),
  ]);

  let totalBalanceCents = 0;
  for (const acc of accounts) {
    totalBalanceCents += acc.balanceCents;
  }

  let incomeCents = 0;
  let expenseCents = 0;
  let transactionCount = 0;

  for (const row of cashflowAgg) {
    transactionCount += row.count;
    if (row._id === 'income') incomeCents = row.totalCents;
    if (row._id === 'expense') expenseCents = row.totalCents;
  }

  const netCents = incomeCents - expenseCents;
  const savingsRatePct =
    incomeCents > 0 ? Math.round((netCents / incomeCents) * 1000) / 10 : 0;

  const budgetAlerts = {
    total: budgets.length,
    warningCount: budgets.filter((b) => b.status === 'WARNING').length,
    exceededCount: budgets.filter((b) => b.status === 'EXCEEDED').length,
  };

  return {
    month,
    totalBalanceCents,
    incomeCents,
    expenseCents,
    netCents,
    savingsRatePct,
    transactionCount,
    recurringCount,
    categoryBreakdown,
    budgetAlerts,
  };
}

export async function getTrends(userId, months = 6) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonthIdx = now.getUTCMonth();

  const monthKeys = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(currentYear, currentMonthIdx - i, 1));
    monthKeys.push(d.toISOString().slice(0, 7));
  }

  const start = new Date(Date.UTC(currentYear, currentMonthIdx - (months - 1), 1));
  const end = new Date(Date.UTC(currentYear, currentMonthIdx + 1, 1));

  const rows = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        occurredAt: { $gte: start, $lt: end },
      },
    },
    {
      $group: {
        _id: {
          month: { $dateToString: { format: '%Y-%m', date: '$occurredAt', timezone: 'UTC' } },
          type: '$type',
        },
        totalCents: { $sum: '$amountCents' },
      },
    },
  ]);

  const bucketMap = new Map(
    monthKeys.map((m) => [m, { month: m, incomeCents: 0, expenseCents: 0, netCents: 0 }])
  );

  for (const row of rows) {
    const bucket = bucketMap.get(row._id.month);
    if (!bucket) continue;
    if (row._id.type === 'income') bucket.incomeCents = row.totalCents;
    if (row._id.type === 'expense') bucket.expenseCents = row.totalCents;
    bucket.netCents = bucket.incomeCents - bucket.expenseCents;
  }

  return Array.from(bucketMap.values());
}

