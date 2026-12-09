import { ApiError } from '../../utils/ApiError.js';
import { Budget } from '../budgets/budget.model.js';
import { Transaction } from '../transactions/transaction.model.js';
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

