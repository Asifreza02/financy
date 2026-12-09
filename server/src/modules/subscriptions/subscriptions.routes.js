import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as subscriptionsController from './subscriptions.controller.js';
import {
  createSubscriptionSchema,
  listSubscriptionsSchema,
  paySubscriptionSchema,
  snoozeSubscriptionSchema,
  subscriptionIdParamSchema,
  updateSubscriptionSchema,
} from './subscriptions.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listSubscriptionsSchema), subscriptionsController.list);
router.get('/reminders', subscriptionsController.reminders);
router.post('/', validate(createSubscriptionSchema), subscriptionsController.create);
router.patch('/:id', validate(updateSubscriptionSchema), subscriptionsController.update);
router.delete('/:id', validate(subscriptionIdParamSchema), subscriptionsController.remove);
router.post('/:id/pay', validate(paySubscriptionSchema), subscriptionsController.pay);
router.post('/:id/skip', validate(subscriptionIdParamSchema), subscriptionsController.skip);
router.post('/:id/snooze', validate(snoozeSubscriptionSchema), subscriptionsController.snooze);
router.post('/:id/dismiss', validate(subscriptionIdParamSchema), subscriptionsController.dismiss);

export default router;
