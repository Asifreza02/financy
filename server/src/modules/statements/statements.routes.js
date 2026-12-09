import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as statementsController from './statements.controller.js';
import { commitStatementSchema, parseStatementSchema } from './statements.validation.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 1,
  },
});

const router = Router();

router.use(requireAuth);

router.post(
  '/parse',
  upload.single('statement'),
  validate(parseStatementSchema),
  statementsController.parse
);
router.post('/commit', validate(commitStatementSchema), statementsController.commit);

export default router;

