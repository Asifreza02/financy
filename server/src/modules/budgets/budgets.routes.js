import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as budgetsController from './budgets.controller.js';
import {
  budgetIdParamSchema,
  listBudgetsSchema,
  upsertBudgetSchema,
} from './budgets.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listBudgetsSchema), budgetsController.list);
router.put('/', validate(upsertBudgetSchema), budgetsController.upsert);
router.delete('/:id', validate(budgetIdParamSchema), budgetsController.remove);

export default router;

