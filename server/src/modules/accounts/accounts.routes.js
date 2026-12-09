import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as accountsController from './accounts.controller.js';
import {
  accountIdParamSchema,
  createAccountSchema,
  listAccountsSchema,
  updateAccountSchema,
} from './accounts.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listAccountsSchema), accountsController.list);
router.post('/', validate(createAccountSchema), accountsController.create);
router.patch('/:id', validate(updateAccountSchema), accountsController.update);
router.delete('/:id', validate(accountIdParamSchema), accountsController.remove);

export default router;

