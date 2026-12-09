import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as usersController from './users.controller.js';
import { lookupUserSchema } from './users.validation.js';

const lookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    success: false,
    error: {
      code: 'LOOKUP_RATE_LIMIT',
      message: 'Too many user lookups. Please wait a few minutes.',
    },
  },
});

const router = Router();

router.use(requireAuth);
router.get('/lookup', lookupLimiter, validate(lookupUserSchema), usersController.lookup);

export default router;
