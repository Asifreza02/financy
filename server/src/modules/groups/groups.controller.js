import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/ApiResponse.js';
import { GroupMember } from './groupMember.model.js';
import * as groupsService from './groups.service.js';
import { subscribeGroupEvents } from './groups.sse.js';
import * as tripJoinRequestsService from './tripJoinRequests.service.js';

export const list = asyncHandler(async (req, res) => {
  const groups = await groupsService.listUserGroups(req.user.id, req.query.kind);
  return sendSuccess(res, { data: { groups } });
});

export const create = asyncHandler(async (req, res) => {
  const group = await groupsService.createGroup(req.user.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { group } });
});

export const details = asyncHandler(async (req, res) => {
  const result = await groupsService.getGroupDetails(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

export const addMember = asyncHandler(async (req, res) => {
  const member = await groupsService.addGroupMember(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { member } });
});

export const createExpense = asyncHandler(async (req, res) => {
  const expense = await groupsService.createSharedExpense(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { expense } });
});

export const removeExpense = asyncHandler(async (req, res) => {
  const result = await groupsService.deleteSharedExpense(
    req.user.id,
    req.params.id,
    req.params.expId
  );
  return sendSuccess(res, { data: result });
});

export const createSettlement = asyncHandler(async (req, res) => {
  const settlement = await groupsService.createSettlement(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { settlement } });
});

export const confirmSettlement = asyncHandler(async (req, res) => {
  const settlement = await groupsService.confirmSettlement(
    req.user.id,
    req.params.id,
    req.params.sid,
    req.body
  );
  return sendSuccess(res, { data: { settlement } });
});

export const listMessages = asyncHandler(async (req, res) => {
  const messages = await groupsService.listGroupMessages(req.user.id, req.params.id, req.query);
  return sendSuccess(res, { data: { messages } });
});

export const postMessage = asyncHandler(async (req, res) => {
  const message = await groupsService.postGroupMessage(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { message } });
});

export const createTripItem = asyncHandler(async (req, res) => {
  const item = await groupsService.createTripItem(req.user.id, req.params.id, req.body);
  return sendSuccess(res, { statusCode: 201, data: { item } });
});

export const updateTripItem = asyncHandler(async (req, res) => {
  const item = await groupsService.updateTripItem(
    req.user.id,
    req.params.id,
    req.params.itemId,
    req.body
  );
  return sendSuccess(res, { data: { item } });
});

export const removeTripItem = asyncHandler(async (req, res) => {
  const result = await groupsService.deleteTripItem(
    req.user.id,
    req.params.id,
    req.params.itemId
  );
  return sendSuccess(res, { data: result });
});

export const stream = asyncHandler(async (req, res) => {
  const member = await GroupMember.findOne({
    groupId: req.params.id,
    userId: req.user.id,
    status: 'active',
  }).lean();
  if (!member) {
    return res.status(404).json({
      success: false,
      error: { code: 'GROUP_NOT_FOUND', message: 'Group not found' },
    });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ groupId: req.params.id })}\n\n`);

  const unsubscribe = subscribeGroupEvents(req.params.id, (evt) => {
    res.write(`event: ${evt.eventType}\ndata: ${JSON.stringify(evt.payload)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25_000);
  heartbeat.unref();

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });

  return undefined;
});

export const discoverTrips = asyncHandler(async (req, res) => {
  const result = await tripJoinRequestsService.discoverPublicTrips(req.user.id, req.query);
  return sendSuccess(res, { data: result });
});

export const previewByCode = asyncHandler(async (req, res) => {
  const trip = await tripJoinRequestsService.previewTripByInviteCode(req.user.id, req.params.code);
  return sendSuccess(res, { data: { trip } });
});

export const myJoinRequests = asyncHandler(async (req, res) => {
  const requests = await tripJoinRequestsService.listMyJoinRequests(req.user.id, req.query.status);
  return sendSuccess(res, { data: { requests } });
});

export const requestJoinPublic = asyncHandler(async (req, res) => {
  const result = await tripJoinRequestsService.requestJoinPublicTrip(
    req.user.id,
    req.params.id,
    req.body
  );
  return sendSuccess(res, { statusCode: result.joined ? 200 : 201, data: result });
});

export const requestJoinByCode = asyncHandler(async (req, res) => {
  const result = await tripJoinRequestsService.requestJoinByInviteCode(
    req.user.id,
    req.params.code,
    req.body
  );
  return sendSuccess(res, { statusCode: result.joined ? 200 : 201, data: result });
});

export const listJoinRequests = asyncHandler(async (req, res) => {
  const requests = await tripJoinRequestsService.listGroupJoinRequests(
    req.user.id,
    req.params.id,
    req.query.status
  );
  return sendSuccess(res, { data: { requests } });
});

export const reviewJoinRequest = asyncHandler(async (req, res) => {
  const request = await tripJoinRequestsService.reviewJoinRequest(
    req.user.id,
    req.params.id,
    req.params.reqId,
    req.body
  );
  return sendSuccess(res, { data: { request } });
});

export const withdrawJoinRequest = asyncHandler(async (req, res) => {
  const request = await tripJoinRequestsService.withdrawJoinRequest(
    req.user.id,
    req.params.id,
    req.params.reqId
  );
  return sendSuccess(res, { data: { request } });
});

export const updateSettings = asyncHandler(async (req, res) => {
  const group = await tripJoinRequestsService.updateGroupSettings(
    req.user.id,
    req.params.id,
    req.body
  );
  return sendSuccess(res, { data: { group } });
});

export const rotateInvite = asyncHandler(async (req, res) => {
  const group = await tripJoinRequestsService.rotateInviteCode(req.user.id, req.params.id);
  return sendSuccess(res, { data: { group } });
});

export const leave = asyncHandler(async (req, res) => {
  const result = await tripJoinRequestsService.leaveGroup(req.user.id, req.params.id);
  return sendSuccess(res, { data: result });
});

export const removeMember = asyncHandler(async (req, res) => {
  const result = await tripJoinRequestsService.removeGroupMember(
    req.user.id,
    req.params.id,
    req.params.memberKey,
    req.query.ban === 'true'
  );
  return sendSuccess(res, { data: result });
});
