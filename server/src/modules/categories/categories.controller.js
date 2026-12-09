import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as categoriesService from './categories.service.js';

export const list = asyncHandler(async (req, res) => {
  const categories = await categoriesService.listCategories(req.user.id, req.query.type);
  return sendSuccess(res, { data: { categories } });
});

export const create = asyncHandler(async (req, res) => {
  const category = await categoriesService.createCategory(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { category } });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await categoriesService.deleteCategory(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

export const predict = asyncHandler(async (req, res) => {
  const prediction = await categoriesService.predictCategoryForUser(req.user.id, req.query);
  return sendSuccess(res, { data: prediction });
});

