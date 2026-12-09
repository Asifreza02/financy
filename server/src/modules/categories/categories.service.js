import { ApiError } from '../../utils/ApiError.js';
import { Budget } from '../budgets/budget.model.js';
import { Transaction } from '../transactions/transaction.model.js';
import { buildCategoryHistoryIndex, predictCategory } from './categoryPredictor.js';
import { Category } from './category.model.js';

export async function listCategories(userId, type) {
  const filter = { userId };
  if (type) filter.type = type;
  const categories = await Category.find(filter).sort({ type: 1, name: 1 });
  return categories.map((cat) => cat.toJSON());
}

export async function createCategory(userId, payload) {
  const category = await Category.create({
    userId,
    name: payload.name,
    type: payload.type,
    color: payload.color,
    isDefault: false,
  });
  return category.toJSON();
}

export async function deleteCategory(userId, categoryId) {
  const category = await Category.findOne({ _id: categoryId, userId });
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }

  const [usedInTxns, usedInBudgets] = await Promise.all([
    Transaction.exists({ userId, categoryId }),
    Budget.exists({ userId, categoryId }),
  ]);

  if (usedInTxns || usedInBudgets) {
    throw ApiError.conflict(
      'Cannot delete a category that is used by transactions or budgets',
      'CATEGORY_IN_USE'
    );
  }

  await Category.deleteOne({ _id: categoryId, userId });
  return { deletedId: categoryId };
}

export async function predictCategoryForUser(userId, { description, type }) {
  const [categories, recentHistory] = await Promise.all([
    Category.find({ userId, type }).sort({ name: 1 }).lean(),
    Transaction.find({ userId, type })
      .sort({ occurredAt: -1 })
      .limit(500)
      .select('description type categoryId')
      .lean(),
  ]);

  const formatted = categories.map((c) => ({
    id: c._id.toString(),
    name: c.name,
    type: c.type,
    color: c.color,
  }));

  const historyIndex = buildCategoryHistoryIndex(recentHistory);
  const prediction = predictCategory(description, type, formatted, { historyIndex });

  return {
    categoryId: prediction.category?.id || '',
    category: prediction.category,
    confidence: prediction.confidence,
    matchReason: prediction.matchReason,
  };
}

