import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { computeBudgetMetrics } from '../../utils/money.js';
import { Category } from '../categories/category.model.js';
import { Transaction } from '../transactions/transaction.model.js';
import { Budget } from './budget.model.js';

export function getMonthUtcRange(monthStr) {
  const [yearStr, monStr] = monthStr.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monStr) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

export async function listBudgetsWithProgress(userId, month) {
  const { start, end } = getMonthUtcRange(month);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const [budgets, spendAgg] = await Promise.all([
    Budget.find({ userId, month }).populate('categoryId', 'name color type').sort({ createdAt: 1 }),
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
          spentCents: { $sum: '$amountCents' },
        },
      },
    ]),
  ]);

  const spentMap = new Map(spendAgg.map((row) => [row._id.toString(), row.spentCents]));

  return budgets.map((b) => {
    const categoryDoc = b.categoryId;
    const catId = categoryDoc?._id ? categoryDoc._id.toString() : b.categoryId.toString();
    const spentCents = spentMap.get(catId) || 0;
    const metrics = computeBudgetMetrics(b.limitCents, spentCents);

    return {
      id: b._id.toString(),
      month: b.month,
      categoryId: catId,
      category: categoryDoc?._id
        ? {
            id: catId,
            name: categoryDoc.name,
            color: categoryDoc.color,
            type: categoryDoc.type,
          }
        : null,
      ...metrics,
    };
  });
}

export async function upsertBudget(userId, { categoryId, month, limitCents }) {
  const category = await Category.findOne({ _id: categoryId, userId });
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }
  if (category.type !== 'expense') {
    throw ApiError.badRequest(
      'Budgets can only be set for expense categories',
      undefined,
      'INVALID_BUDGET_CATEGORY'
    );
  }

  await Budget.findOneAndUpdate(
    { userId, categoryId, month },
    { $set: { limitCents } },
    { upsert: true, new: true, runValidators: true }
  );

  const all = await listBudgetsWithProgress(userId, month);
  return all.find((item) => item.categoryId === categoryId);
}

export async function deleteBudget(userId, budgetId) {
  const deleted = await Budget.findOneAndDelete({ _id: budgetId, userId });
  if (!deleted) {
    throw ApiError.notFound('Budget not found', 'BUDGET_NOT_FOUND');
  }
  return { deletedId: budgetId };
}

