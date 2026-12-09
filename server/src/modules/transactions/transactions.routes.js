import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as transactionsController from './transactions.controller.js';
import {
  createTransactionSchema,
  listTransactionsSchema,
  transactionIdParamSchema,
  updateTransactionSchema,
} from './transactions.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listTransactionsSchema), transactionsController.list);
router.get('/export.csv', validate(listTransactionsSchema), transactionsController.exportCsv);
router.post('/', validate(createTransactionSchema), transactionsController.create);
router.patch('/:id', validate(updateTransactionSchema), transactionsController.update);
router.delete('/:id', validate(transactionIdParamSchema), transactionsController.remove);

export default router;

