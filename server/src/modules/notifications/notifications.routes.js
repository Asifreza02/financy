import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as notificationsController from './notifications.controller.js';
import {
  emptyBodySchema,
  listDeliveriesSchema,
  listNotificationsSchema,
  notificationIdParamSchema,
  testNotificationSchema,
} from './notifications.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listNotificationsSchema), notificationsController.list);
router.patch('/:id/read', validate(notificationIdParamSchema), notificationsController.markRead);
router.post('/read-all', validate(emptyBodySchema), notificationsController.markAllRead);
router.get('/deliveries', validate(listDeliveriesSchema), notificationsController.deliveries);
router.post('/test', validate(testNotificationSchema), notificationsController.sendTest);
router.post('/sweep', validate(emptyBodySchema), notificationsController.sweep);

export default router;
