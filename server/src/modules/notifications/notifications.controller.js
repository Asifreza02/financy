import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import * as notificationsService from './notifications.service.js';

export const list = asyncHandler(async (req, res) => {
  const result = await notificationsService.listInAppNotifications(req.user.id, req.query);
  return sendSuccess(res, { data: result });
});

export const markRead = asyncHandler(async (req, res) => {
  const notification = await notificationsService.markNotificationRead(req.user.id, req.params.id);
  return sendSuccess(res, { data: { notification } });
});

export const markAllRead = asyncHandler(async (req, res) => {
  const result = await notificationsService.markAllNotificationsRead(req.user.id);
  return sendSuccess(res, { data: result });
});

export const deliveries = asyncHandler(async (req, res) => {
  const items = await notificationsService.listDeliveryLogs(req.user.id, req.query.limit);
  return sendSuccess(res, { data: { deliveries: items } });
});

export const sendTest = asyncHandler(async (req, res) => {
  const result = await notificationsService.sendTestNotification(req.user.id, req.body.channel);
  return sendSuccess(res, { data: result });
});

export const sweep = asyncHandler(async (req, res) => {
  const result = await notificationsService.triggerUserSweep(req.user.id);
  return sendSuccess(res, { data: result });
});
