import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { inviteLookupRateLimiter } from '../../middlewares/rateLimit.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as groupsController from './groups.controller.js';
import {
  discoverTripsSchema,
  inviteCodeParamSchema,
  joinByCodeSchema,
  myJoinRequestsSchema,
} from './groups.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/discover', validate(discoverTripsSchema), groupsController.discoverTrips);
router.get('/my-requests', validate(myJoinRequestsSchema), groupsController.myJoinRequests);
router.get(
  '/join/:code',
  inviteLookupRateLimiter,
  validate(inviteCodeParamSchema),
  groupsController.previewByCode
);
router.post(
  '/join/:code',
  inviteLookupRateLimiter,
  validate(joinByCodeSchema),
  groupsController.requestJoinByCode
);

export default router;
