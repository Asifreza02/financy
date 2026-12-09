import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as categoriesController from './categories.controller.js';
import {
  categoryIdParamSchema,
  createCategorySchema,
  listCategoriesSchema,
  predictCategorySchema,
} from './categories.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listCategoriesSchema), categoriesController.list);
router.get('/predict', validate(predictCategorySchema), categoriesController.predict);
router.post('/', validate(createCategorySchema), categoriesController.create);
router.delete('/:id', validate(categoryIdParamSchema), categoriesController.remove);

export default router;

