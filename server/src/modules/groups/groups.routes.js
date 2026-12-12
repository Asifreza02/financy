import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as groupsController from './groups.controller.js';
import {
  addMemberSchema,
  confirmSettlementSchema,
  createGroupSchema,
  createJoinRequestSchema,
  createMessageSchema,
  createSettlementSchema,
  createSharedExpenseSchema,
  createTripItemSchema,
  expenseParamsSchema,
  groupIdParamSchema,
  leaveGroupSchema,
  listGroupJoinRequestsSchema,
  listGroupsSchema,
  listMessagesSchema,
  removeMemberSchema,
  reviewJoinRequestSchema,
  rotateInviteCodeSchema,
  tripItemParamsSchema,
  updateGroupSettingsSchema,
  updateTripItemSchema,
  withdrawJoinRequestSchema,
} from './groups.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate(listGroupsSchema), groupsController.list);
router.post('/', validate(createGroupSchema), groupsController.create);
router.get('/:id', validate(groupIdParamSchema), groupsController.details);
router.get('/:id/stream', validate(groupIdParamSchema), groupsController.stream);
router.patch('/:id/settings', validate(updateGroupSettingsSchema), groupsController.updateSettings);
router.post('/:id/invite-code/rotate', validate(rotateInviteCodeSchema), groupsController.rotateInvite);

router.post('/:id/members', validate(addMemberSchema), groupsController.addMember);
router.post('/:id/leave', validate(leaveGroupSchema), groupsController.leave);
router.delete('/:id/members/:memberKey', validate(removeMemberSchema), groupsController.removeMember);

router.get('/:id/join-requests', validate(listGroupJoinRequestsSchema), groupsController.listJoinRequests);
router.post('/:id/join-requests', validate(createJoinRequestSchema), groupsController.requestJoinPublic);
router.post(
  '/:id/join-requests/:reqId/review',
  validate(reviewJoinRequestSchema),
  groupsController.reviewJoinRequest
);
router.post(
  '/:id/join-requests/:reqId/withdraw',
  validate(withdrawJoinRequestSchema),
  groupsController.withdrawJoinRequest
);

router.post('/:id/expenses', validate(createSharedExpenseSchema), groupsController.createExpense);
router.delete('/:id/expenses/:expId', validate(expenseParamsSchema), groupsController.removeExpense);

router.post('/:id/settlements', validate(createSettlementSchema), groupsController.createSettlement);
router.post(
  '/:id/settlements/:sid/confirm',
  validate(confirmSettlementSchema),
  groupsController.confirmSettlement
);

router.get('/:id/messages', validate(listMessagesSchema), groupsController.listMessages);
router.post('/:id/messages', validate(createMessageSchema), groupsController.postMessage);

router.post('/:id/trip-items', validate(createTripItemSchema), groupsController.createTripItem);
router.patch(
  '/:id/trip-items/:itemId',
  validate(updateTripItemSchema),
  groupsController.updateTripItem
);
router.delete(
  '/:id/trip-items/:itemId',
  validate(tripItemParamsSchema),
  groupsController.removeTripItem
);

export default router;
