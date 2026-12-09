import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as subscriptionsService from './subscriptions.service.js';

export const list = asyncHandler(async (req, res) => {
  const result = await subscriptionsService.listSubscriptions(req.user.id, req.query);
  return sendSuccess(res, { data: result });
});

export const reminders = asyncHandler(async (req, res) => {
  const result = await subscriptionsService.listActiveReminders(req.user.id);
  return sendSuccess(res, { data: result });
});

export const create = asyncHandler(async (req, res) => {
  const subscription = await subscriptionsService.createSubscription(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { subscription } });
});

export const update = asyncHandler(async (req, res) => {
  const subscription = await subscriptionsService.updateSubscription(
    req.user.id,
    req.params.id,
    req.body
  );
  return sendSuccess(res, { data: { subscription } });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await subscriptionsService.deleteSubscription(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

export const pay = asyncHandler(async (req, res) => {
  const result = await subscriptionsService.paySubscription(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: result });
});

export const skip = asyncHandler(async (req, res) => {
  const subscription = await subscriptionsService.skipSubscriptionCycle(req.user.id, req.params.id);
  return sendSuccess(res, { data: { subscription } });
});

export const snooze = asyncHandler(async (req, res) => {
  const reminder = await subscriptionsService.snoozeSubscriptionReminder(
    req.user.id,
    req.params.id,
    req.body.days
  );
  return sendSuccess(res, { data: { reminder } });
});

export const dismiss = asyncHandler(async (req, res) => {
  const reminder = await subscriptionsService.dismissSubscriptionReminder(
    req.user.id,
    req.params.id
  );
  return sendSuccess(res, { data: { reminder } });
});
