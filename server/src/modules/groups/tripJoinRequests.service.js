import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { User } from '../users/user.model.js';
import { Group } from './group.model.js';
import { GroupMember } from './groupMember.model.js';
import { GroupMessage } from './groupMessage.model.js';
import { broadcastGroupEvent } from './groups.sse.js';
import { makeUserMemberKey, notifyUsersInApp } from './groups.service.js';
import { generateUniqueInviteCode } from './inviteCode.js';
import { Settlement } from './settlement.model.js';
import { SharedExpense } from './sharedExpense.model.js';
import { computeBalancesAndSimplifiedDebts } from './splitMath.js';
import { TripJoinRequest } from './tripJoinRequest.model.js';

const REJECT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

async function requireTripOwner(userId, groupId) {
  const member = await GroupMember.findOne({
    groupId,
    userId,
    status: 'active',
  }).lean();
  if (!member) {
    throw ApiError.notFound('Group or trip not found', 'GROUP_NOT_FOUND');
  }
  if (member.role !== 'owner') {
    throw ApiError.forbidden('Only the trip owner can perform this action', 'OWNER_REQUIRED');
  }
  return member;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatPublicTripSummary(group, ownerUser, myMembership, myPendingOrLatestReq) {
  const activeCount = group.activeMemberCount ?? 1;
  const maxMembers = group.maxMembers ?? null;
  const spotsLeft = maxMembers !== null ? Math.max(0, maxMembers - activeCount) : null;

  return {
    id: group._id.toString(),
    kind: group.kind,
    name: group.name,
    description: group.description || '',
    destination: group.destination || '',
    startDate: group.startDate || null,
    endDate: group.endDate || null,
    budgetCents: group.budgetCents || 0,
    currency: group.currency || 'USD',
    visibility: group.visibility,
    joinPolicy: group.joinPolicy,
    activeMemberCount: activeCount,
    maxMembers,
    spotsLeft,
    organizer: ownerUser
      ? {
          name: ownerUser.name,
          username: ownerUser.username || null,
        }
      : null,
    myMembershipStatus: myMembership?.status || null,
    myRequestStatus: myPendingOrLatestReq?.status || null,
    myRequestId: myPendingOrLatestReq?._id?.toString() || null,
    myCooldownUntil: myPendingOrLatestReq?.cooldownUntil || null,
  };
}

async function loadMembershipAndLatestRequest(userId, groupIds) {
  const [memberships, requests] = await Promise.all([
    GroupMember.find({ groupId: { $in: groupIds }, userId }).lean(),
    TripJoinRequest.find({ groupId: { $in: groupIds }, applicantUserId: userId })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const membershipMap = new Map(memberships.map((m) => [m.groupId.toString(), m]));
  const requestMap = new Map();
  for (const r of requests) {
    const gid = r.groupId.toString();
    if (!requestMap.has(gid)) {
      requestMap.set(gid, r);
    }
  }
  return { membershipMap, requestMap };
}

export async function discoverPublicTrips(userId, query) {
  const { q, destination, currency, startAfter, hasOpenSpots, page = 1, limit = 12 } = query;

  const filter = {
    kind: 'trip',
    visibility: 'public',
    joinPolicy: { $in: ['approval_required', 'auto_approve_link'] },
  };

  if (currency) filter.currency = currency;
  if (startAfter) filter.startDate = { $gte: startAfter };
  if (destination) {
    filter.destination = new RegExp(escapeRegex(destination), 'i');
  }
  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: regex }, { destination: regex }, { description: regex }];
  }
  if (hasOpenSpots === 'true') {
    filter.$expr = {
      $or: [
        { $eq: ['$maxMembers', null] },
        { $lt: ['$activeMemberCount', '$maxMembers'] },
      ],
    };
  }

  const skip = (page - 1) * limit;
  const [groups, total] = await Promise.all([
    Group.find(filter).sort({ startDate: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    Group.countDocuments(filter),
  ]);

  if (groups.length === 0) {
    return {
      trips: [],
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  const groupIds = groups.map((g) => g._id);
  const creatorIds = [...new Set(groups.map((g) => g.createdBy?.toString()).filter(Boolean))];

  const [owners, { membershipMap, requestMap }] = await Promise.all([
    User.find({ _id: { $in: creatorIds } }).select('name username').lean(),
    loadMembershipAndLatestRequest(userId, groupIds),
  ]);
  const ownerMap = new Map(owners.map((u) => [u._id.toString(), u]));

  const trips = groups.map((g) => {
    const gid = g._id.toString();
    return formatPublicTripSummary(
      g,
      ownerMap.get(g.createdBy?.toString()),
      membershipMap.get(gid),
      requestMap.get(gid)
    );
  });

  return {
    trips,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function previewTripByInviteCode(userId, code) {
  const normalizedCode = code.trim().toUpperCase();
  const group = await Group.findOne({
    inviteCode: normalizedCode,
    inviteCodeEnabled: true,
    visibility: { $in: ['link_only', 'public'] },
  }).lean();

  if (!group) {
    throw ApiError.notFound('Invite link is invalid or disabled', 'INVITE_NOT_FOUND');
  }

  const [ownerUser, { membershipMap, requestMap }] = await Promise.all([
    User.findById(group.createdBy).select('name username').lean(),
    loadMembershipAndLatestRequest(userId, [group._id]),
  ]);

  const gid = group._id.toString();
  const myMembership = membershipMap.get(gid);
  if (myMembership?.status === 'banned') {
    throw ApiError.forbidden('You do not have access to join this trip', 'USER_BANNED');
  }

  return formatPublicTripSummary(group, ownerUser, myMembership, requestMap.get(gid));
}

export async function listMyJoinRequests(userId, status = undefined) {
  const filter = { applicantUserId: userId };
  if (status) filter.status = status;

  const requests = await TripJoinRequest.find(filter).sort({ createdAt: -1 }).lean();
  if (requests.length === 0) return [];

  const groupIds = [...new Set(requests.map((r) => r.groupId))];
  const groups = await Group.find({ _id: { $in: groupIds } })
    .select('kind name destination startDate endDate budgetCents currency visibility joinPolicy')
    .lean();
  const groupMap = new Map(groups.map((g) => [g._id.toString(), g]));

  return requests.map((r) => {
    const g = groupMap.get(r.groupId.toString());
    return {
      id: r._id.toString(),
      groupId: r.groupId.toString(),
      status: r.status,
      source: r.source,
      note: r.note,
      decisionReason: r.decisionReason,
      cooldownUntil: r.cooldownUntil,
      reviewedAt: r.reviewedAt,
      createdAt: r.createdAt,
      trip: g
        ? {
            id: g._id.toString(),
            kind: g.kind,
            name: g.name,
            destination: g.destination || '',
            startDate: g.startDate || null,
            endDate: g.endDate || null,
            budgetCents: g.budgetCents || 0,
            currency: g.currency || 'USD',
          }
        : null,
    };
  });
}

async function activateMemberInTransaction({ groupId, user, joinedVia, session }) {
  const updatedGroup = await Group.findOneAndUpdate(
    {
      _id: groupId,
      joinPolicy: { $ne: 'closed' },
      $or: [
        { maxMembers: null },
        { $expr: { $lt: ['$activeMemberCount', '$maxMembers'] } },
      ],
    },
    { $inc: { activeMemberCount: 1 } },
    { session, new: true }
  );

  if (!updatedGroup) {
    throw ApiError.conflict('This trip has reached maximum capacity or is closed', 'TRIP_FULL');
  }

  const memberKey = makeUserMemberKey(user._id);
  const member = await GroupMember.findOneAndUpdate(
    { groupId, memberKey },
    {
      $set: {
        userId: user._id,
        displayName: user.name,
        role: 'member',
        status: 'active',
        joinedVia,
        invitedPhoneE164: '',
      },
    },
    { upsert: true, new: true, session }
  );

  await GroupMessage.create(
    [
      {
        groupId,
        authorUserId: user._id,
        messageType: 'system',
        targetType: 'group',
        body: `${user.name} joined the trip.`,
      },
    ],
    { session }
  );

  return { updatedGroup, member };
}

async function submitJoinRequestInternal({ userId, group, source, note }) {
  const [applicant, existingMember, latestRequest] = await Promise.all([
    User.findById(userId).select('name username').lean(),
    GroupMember.findOne({ groupId: group._id, userId }).lean(),
    TripJoinRequest.findOne({ groupId: group._id, applicantUserId: userId })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  if (!applicant) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  if (existingMember?.status === 'banned') {
    throw ApiError.forbidden('You cannot request to join this trip', 'USER_BANNED');
  }
  if (existingMember?.status === 'active') {
    throw ApiError.conflict('You are already an active member of this trip', 'ALREADY_MEMBER');
  }
  if (group.joinPolicy === 'closed') {
    throw ApiError.conflict('This trip is no longer accepting new members', 'TRIP_CLOSED');
  }
  if (group.joinPolicy === 'invite_only') {
    throw ApiError.forbidden('This trip only accepts direct invites from the owner', 'INVITE_ONLY');
  }
  if (
    group.maxMembers !== null &&
    group.maxMembers !== undefined &&
    (group.activeMemberCount ?? 1) >= group.maxMembers
  ) {
    throw ApiError.conflict('This trip is already full', 'TRIP_FULL');
  }
  if (latestRequest?.status === 'pending') {
    throw ApiError.conflict('You already have a pending join request for this trip', 'REQUEST_ALREADY_PENDING');
  }
  if (
    latestRequest?.status === 'rejected' &&
    latestRequest.cooldownUntil &&
    new Date(latestRequest.cooldownUntil) > new Date()
  ) {
    throw ApiError.badRequest(
      'You can re-request after the cooldown period expires',
      undefined,
      'REQUEST_COOLDOWN'
    );
  }

  // Auto-join via valid invite link ONLY when owner explicitly configured auto_approve_link
  if (source === 'invite_code' && group.joinPolicy === 'auto_approve_link') {
    const session = await mongoose.startSession();
    let createdReq;
    try {
      await session.withTransaction(async () => {
        await activateMemberInTransaction({
          groupId: group._id,
          user: applicant,
          joinedVia: 'invite_link',
          session,
        });
        const [reqDoc] = await TripJoinRequest.create(
          [
            {
              groupId: group._id,
              applicantUserId: userId,
              status: 'approved',
              source,
              note: note || '',
              reviewedByUserId: group.createdBy,
              reviewedAt: new Date(),
            },
          ],
          { session }
        );
        createdReq = reqDoc;
      });
    } finally {
      await session.endSession();
    }

    await notifyUsersInApp({
      userIds: [group.createdBy],
      excludeUserId: userId,
      title: `New member joined ${group.name}`,
      message: `${applicant.name}${applicant.username ? ` (@${applicant.username})` : ''} joined via invite link.`,
      groupId: group._id,
    });
    broadcastGroupEvent(group._id.toString(), 'member.joined', {
      userId: userId.toString(),
      name: applicant.name,
    });

    return {
      joined: true,
      request: createdReq.toJSON(),
    };
  }

  let joinRequest;
  try {
    joinRequest = await TripJoinRequest.create({
      groupId: group._id,
      applicantUserId: userId,
      status: 'pending',
      source,
      note: note || '',
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.conflict(
        'You already have a pending join request for this trip',
        'REQUEST_ALREADY_PENDING'
      );
    }
    throw err;
  }

  const owners = await GroupMember.find({
    groupId: group._id,
    role: 'owner',
    status: 'active',
  }).lean();

  await notifyUsersInApp({
    userIds: owners.map((o) => o.userId),
    excludeUserId: userId,
    title: `Join request for ${group.name}`,
    message: `${applicant.name}${applicant.username ? ` (@${applicant.username})` : ''} requested to join.${note ? ` "${note.slice(0, 100)}"` : ''}`,
    groupId: group._id,
    actionUrl: `/groups/${group._id.toString()}?tab=requests`,
  });

  broadcastGroupEvent(group._id.toString(), 'join_request.created', {
    requestId: joinRequest.id,
  });

  return {
    joined: false,
    request: joinRequest.toJSON(),
  };
}

export async function requestJoinPublicTrip(userId, groupId, { note }) {
  const group = await Group.findById(groupId).lean();
  if (!group || group.visibility !== 'public') {
    throw ApiError.notFound('Public trip not found', 'GROUP_NOT_FOUND');
  }
  return submitJoinRequestInternal({ userId, group, source: 'discover', note });
}

export async function requestJoinByInviteCode(userId, code, { note }) {
  const normalizedCode = code.trim().toUpperCase();
  const group = await Group.findOne({
    inviteCode: normalizedCode,
    inviteCodeEnabled: true,
    visibility: { $in: ['link_only', 'public'] },
  }).lean();
  if (!group) {
    throw ApiError.notFound('Invite link is invalid or disabled', 'INVITE_NOT_FOUND');
  }
  return submitJoinRequestInternal({ userId, group, source: 'invite_code', note });
}

export async function listGroupJoinRequests(userId, groupId, status = undefined) {
  await requireTripOwner(userId, groupId);

  const filter = { groupId };
  if (status) filter.status = status;

  const docs = await TripJoinRequest.find(filter)
    .populate('applicantUserId', 'name username')
    .sort({ createdAt: -1 });

  return docs.map((d) => {
    const json = d.toJSON();
    if (d.applicantUserId && typeof d.applicantUserId === 'object' && d.applicantUserId._id) {
      json.applicant = {
        id: d.applicantUserId._id.toString(),
        name: d.applicantUserId.name,
        username: d.applicantUserId.username || null,
      };
      json.applicantUserId = d.applicantUserId._id.toString();
    }
    return json;
  });
}

export async function reviewJoinRequest(userId, groupId, requestId, { decision, reason }) {
  await requireTripOwner(userId, groupId);

  const group = await Group.findById(groupId).lean();
  if (!group) throw ApiError.notFound('Trip not found', 'GROUP_NOT_FOUND');

  const session = await mongoose.startSession();
  let updatedReq;

  try {
    await session.withTransaction(async () => {
      const reqDoc = await TripJoinRequest.findOne({ _id: requestId, groupId }).session(session);
      if (!reqDoc) {
        throw ApiError.notFound('Join request not found', 'JOIN_REQUEST_NOT_FOUND');
      }
      if (reqDoc.status !== 'pending') {
        throw ApiError.conflict(`Join request is already ${reqDoc.status}`, 'REQUEST_ALREADY_REVIEWED');
      }

      const applicant = await User.findById(reqDoc.applicantUserId)
        .select('name username')
        .session(session)
        .lean();
      if (!applicant) {
        throw ApiError.notFound('Applicant user not found', 'USER_NOT_FOUND');
      }

      if (decision === 'approve') {
        await activateMemberInTransaction({
          groupId,
          user: applicant,
          joinedVia: 'join_request',
          session,
        });
        reqDoc.status = 'approved';
        reqDoc.cooldownUntil = null;
      } else if (decision === 'reject') {
        reqDoc.status = 'rejected';
        reqDoc.cooldownUntil = new Date(Date.now() + REJECT_COOLDOWN_MS);
      } else if (decision === 'block') {
        reqDoc.status = 'blocked';
        const memberKey = makeUserMemberKey(applicant._id);
        const existingMember = await GroupMember.findOne({ groupId, memberKey }).session(session);
        if (existingMember?.status === 'active') {
          throw ApiError.conflict('Cannot block an active member via request review', 'INVALID_STATE');
        }
        await GroupMember.findOneAndUpdate(
          { groupId, memberKey },
          {
            $set: {
              userId: applicant._id,
              displayName: applicant.name,
              role: 'member',
              status: 'banned',
            },
          },
          { upsert: true, session }
        );
      }

      reqDoc.reviewedByUserId = userId;
      reqDoc.reviewedAt = new Date();
      reqDoc.decisionReason = reason || '';
      await reqDoc.save({ session });
      updatedReq = reqDoc;
    });
  } finally {
    await session.endSession();
  }

  const applicantId = updatedReq.applicantUserId;
  if (decision === 'approve') {
    await notifyUsersInApp({
      userIds: [applicantId],
      excludeUserId: userId,
      title: `Approved to join ${group.name}`,
      message: `Your request to join "${group.name}" was approved!`,
      severity: 'info',
      groupId,
    });
    broadcastGroupEvent(groupId, 'member.joined', { requestId });
  } else if (decision === 'reject') {
    await notifyUsersInApp({
      userIds: [applicantId],
      excludeUserId: userId,
      title: `Update on ${group.name} request`,
      message: reason
        ? `Your join request was declined: ${reason}`
        : `Your join request for "${group.name}" was declined.`,
      severity: 'info',
      groupId,
      actionUrl: '/groups',
    });
  }

  broadcastGroupEvent(groupId, 'join_request.updated', {
    requestId,
    status: updatedReq.status,
  });

  return updatedReq.toJSON();
}

export async function withdrawJoinRequest(userId, groupId, requestId) {
  const updated = await TripJoinRequest.findOneAndUpdate(
    { _id: requestId, groupId, applicantUserId: userId, status: 'pending' },
    { $set: { status: 'withdrawn' } },
    { new: true }
  );
  if (!updated) {
    throw ApiError.notFound('Pending join request not found', 'JOIN_REQUEST_NOT_FOUND');
  }
  broadcastGroupEvent(groupId, 'join_request.updated', {
    requestId,
    status: 'withdrawn',
  });
  return updated.toJSON();
}

export async function updateGroupSettings(userId, groupId, updates) {
  await requireTripOwner(userId, groupId);
  const group = await Group.findById(groupId);
  if (!group) throw ApiError.notFound('Group or trip not found', 'GROUP_NOT_FOUND');

  const nextStart = updates.startDate !== undefined ? updates.startDate : group.startDate;
  const nextEnd = updates.endDate !== undefined ? updates.endDate : group.endDate;
  if (nextStart && nextEnd && nextStart > nextEnd) {
    throw ApiError.badRequest('startDate must be before or equal to endDate', undefined, 'INVALID_DATE_RANGE');
  }

  if (
    updates.maxMembers !== undefined &&
    updates.maxMembers !== null &&
    updates.maxMembers < (group.activeMemberCount ?? 1)
  ) {
    throw ApiError.badRequest(
      `maxMembers cannot be less than current active members (${group.activeMemberCount ?? 1})`,
      undefined,
      'CAPACITY_TOO_LOW'
    );
  }

  Object.assign(group, updates);

  if (group.visibility !== 'private') {
    if (group.joinPolicy === 'invite_only') {
      group.joinPolicy = 'approval_required';
    }
    if (updates.inviteCodeEnabled === undefined) {
      group.inviteCodeEnabled = true;
    }
    if (!group.inviteCode) {
      group.inviteCode = await generateUniqueInviteCode();
    }
  } else if (updates.visibility === 'private' && updates.joinPolicy === undefined) {
    group.joinPolicy = 'invite_only';
    if (updates.inviteCodeEnabled === undefined) {
      group.inviteCodeEnabled = false;
    }
  }

  if (group.inviteCodeEnabled && !group.inviteCode) {
    group.inviteCode = await generateUniqueInviteCode();
  }

  await group.save();
  broadcastGroupEvent(groupId, 'group.updated', { id: groupId });
  return group.toJSON();
}

export async function rotateInviteCode(userId, groupId) {
  await requireTripOwner(userId, groupId);
  const newCode = await generateUniqueInviteCode();

  const group = await Group.findByIdAndUpdate(
    groupId,
    {
      $set: {
        inviteCode: newCode,
        inviteCodeEnabled: true,
      },
    },
    { new: true }
  );
  if (!group) throw ApiError.notFound('Trip not found', 'GROUP_NOT_FOUND');

  if (group.visibility === 'private') {
    group.visibility = 'link_only';
    if (group.joinPolicy === 'invite_only') {
      group.joinPolicy = 'approval_required';
    }
    await group.save();
  }

  return group.toJSON();
}

async function ensureMemberHasZeroNetBalance(groupId, memberKey) {
  const [members, expenses, settlements] = await Promise.all([
    GroupMember.find({ groupId }).lean(),
    SharedExpense.find({ groupId }).lean(),
    Settlement.find({ groupId }).lean(),
  ]);
  const { balances } = computeBalancesAndSimplifiedDebts({ members, expenses, settlements });
  const target = balances.find((b) => b.memberKey === memberKey);
  if (target && target.netCents !== 0) {
    throw ApiError.conflict(
      'Cannot leave or remove member with an unsettled balance. Settle debts first.',
      'UNSETTLED_BALANCE'
    );
  }
}

export async function leaveGroup(userId, groupId) {
  const member = await GroupMember.findOne({ groupId, userId, status: 'active' }).lean();
  if (!member) {
    throw ApiError.notFound('Group or trip not found', 'GROUP_NOT_FOUND');
  }
  if (member.role === 'owner') {
    throw ApiError.badRequest(
      'Trip owners cannot leave their own trip',
      undefined,
      'OWNER_CANNOT_LEAVE'
    );
  }

  await ensureMemberHasZeroNetBalance(groupId, member.memberKey);

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await GroupMember.updateOne(
        { _id: member._id, status: 'active' },
        { $set: { status: 'left' } },
        { session }
      );
      await Group.updateOne(
        { _id: groupId, activeMemberCount: { $gt: 0 } },
        { $inc: { activeMemberCount: -1 } },
        { session }
      );
      await GroupMessage.create(
        [
          {
            groupId,
            authorUserId: userId,
            messageType: 'system',
            targetType: 'group',
            body: `${member.displayName || 'A member'} left the trip.`,
          },
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  broadcastGroupEvent(groupId, 'member.left', { memberKey: member.memberKey });
  return { left: true };
}

export async function removeGroupMember(userId, groupId, targetMemberKey, ban = false) {
  await requireTripOwner(userId, groupId);
  const ownerKey = makeUserMemberKey(userId);
  if (targetMemberKey === ownerKey) {
    throw ApiError.badRequest('Trip owner cannot remove themselves', undefined, 'OWNER_CANNOT_LEAVE');
  }

  const target = await GroupMember.findOne({ groupId, memberKey: targetMemberKey }).lean();
  if (!target || target.status === 'left' || target.status === 'removed') {
    throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
  }

  await ensureMemberHasZeroNetBalance(groupId, targetMemberKey);

  const wasActive = target.status === 'active';
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await GroupMember.updateOne(
        { _id: target._id },
        { $set: { status: ban ? 'banned' : 'removed' } },
        { session }
      );
      if (wasActive) {
        await Group.updateOne(
          { _id: groupId, activeMemberCount: { $gt: 0 } },
          { $inc: { activeMemberCount: -1 } },
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  broadcastGroupEvent(groupId, 'member.removed', { memberKey: targetMemberKey });
  return { removedMemberKey: targetMemberKey, status: ban ? 'banned' : 'removed' };
}
