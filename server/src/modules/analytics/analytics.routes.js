import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as analyticsController from './analytics.controller.js';
import { overviewSchema, trendsSchema } from './analytics.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/overview', validate(overviewSchema), analyticsController.overview);
router.get('/trends', validate(trendsSchema), analyticsController.trends);

export default router;

