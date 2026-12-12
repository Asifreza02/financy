import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { getSignedAmountCents } from '../../utils/money.js';
import { Account } from '../accounts/account.model.js';
import { Category } from '../categories/category.model.js';
import { InAppNotification } from '../notifications/inAppNotification.model.js';
import { formatAmount } from '../notifications/formatters.js';
import { Transaction } from '../transactions/transaction.model.js';
import { User } from '../users/user.model.js';
import { Group } from './group.model.js';
import { GroupMember } from './groupMember.model.js';
import { GroupMessage } from './groupMessage.model.js';
import { Settlement } from './settlement.model.js';
import { SharedExpense } from './sharedExpense.model.js';
import { computeBalancesAndSimplifiedDebts, computeSplits } from './splitMath.js';
import { TripItem } from './tripItem.model.js';
import { TripJoinRequest } from './tripJoinRequest.model.js';
import { broadcastGroupEvent } from './groups.sse.js';
import { generateUniqueInviteCode } from './inviteCode.js';

export function makeUserMemberKey(userId) {
  return `u:${userId.toString()}`;
}

export function makePhoneMemberKey(phoneE164) {
  return `p:${phoneE164}`;
}

async function requireActiveMembership(userId, groupId) {
  const member = await GroupMember.findOne({
    groupId,
    userId,
    status: 'active',
  }).lean();
  if (!member) {
    throw ApiError.notFound('Group or trip not found', 'GROUP_NOT_FOUND');
  }
  return member;
}

export async function notifyUsersInApp({
  userIds,
  excludeUserId,
  title,
  message,
  severity = 'info',
  groupId,
  actionUrl = undefined,
}) {
  const targets = [...new Set(userIds.map((id) => id?.toString()).filter(Boolean))].filter(
    (id) => id !== excludeUserId?.toString()
  );
  if (targets.length === 0) return;

  await InAppNotification.insertMany(
    targets.map((uid) => ({
      userId: uid,
      title: title.slice(0, 140),
      message: message.slice(0, 500),
      severity,
      actionUrl: actionUrl || `/groups/${groupId}`,
      isRead: false,
    }))
  );
}

async function resolveDefaultCategoryForLedger(userId, type, preferredName, session) {
  let cat = await Category.findOne({
    userId,
    type,
    name: new RegExp(`^${preferredName}$`, 'i'),
  }).session(session);
  if (!cat) {
    cat = await Category.findOne({ userId, type }).sort({ isDefault: -1, name: 1 }).session(session);
  }
  if (!cat) {
    throw ApiError.badRequest(
      `Create at least one ${type} category to sync personal ledger`,
      undefined,
      'CATEGORY_NOT_FOUND'
    );
  }
  return cat;
}

/**
 * Links any pending phone-number invites to a newly registered or phone-updated User.
 */
export async function linkPendingPhoneInvites(user, session = undefined) {
  if (!user?.phoneE164) return 0;
  const oldKey = makePhoneMemberKey(user.phoneE164);
  const newKey = makeUserMemberKey(user._id);

  const pendingMembers = await GroupMember.find({
    invitedPhoneE164: user.phoneE164,
    status: 'pending',
  }).session(session || null);

  let linked = 0;
  for (const pending of pendingMembers) {
    const alreadyActive = await GroupMember.exists({
      groupId: pending.groupId,
      memberKey: newKey,
    }).session(session || null);

    if (alreadyActive) {
      await GroupMember.deleteOne({ _id: pending._id }).session(session || null);
      continue;
    }

    pending.userId = user._id;
    pending.memberKey = newKey;
    pending.displayName = user.name;
    pending.status = 'active';
    await pending.save({ session: session || undefined });

    await Promise.all([
      SharedExpense.updateMany(
        { groupId: pending.groupId, paidByMemberKey: oldKey },
        { $set: { paidByMemberKey: newKey } },
        { session: session || undefined }
      ),
      SharedExpense.updateMany(
        { groupId: pending.groupId, 'splits.memberKey': oldKey },
        { $set: { 'splits.$[elem].memberKey': newKey } },
        { arrayFilters: [{ 'elem.memberKey': oldKey }], session: session || undefined }
      ),
      Settlement.updateMany(
        { groupId: pending.groupId, fromMemberKey: oldKey },
        { $set: { fromMemberKey: newKey, fromUserId: user._id } },
        { session: session || undefined }
      ),
      Settlement.updateMany(
        { groupId: pending.groupId, toMemberKey: oldKey },
        { $set: { toMemberKey: newKey, toUserId: user._id } },
        { session: session || undefined }
      ),
      TripItem.updateMany(
        { groupId: pending.groupId, assignedToMemberKey: oldKey },
        { $set: { assignedToMemberKey: newKey } },
        { session: session || undefined }
      ),
      Group.updateOne(
        { _id: pending.groupId },
        { $inc: { activeMemberCount: 1 } },
        { session: session || undefined }
      ),
    ]);

    linked += 1;
  }

  return linked;
}

export async function listUserGroups(userId, kind = undefined) {
  const memberships = await GroupMember.find({ userId, status: 'active' }).lean();
  if (memberships.length === 0) return [];

  const groupIds = memberships.map((m) => m.groupId);
  const groupFilter = { _id: { $in: groupIds } };
  if (kind) groupFilter.kind = kind;
  const [groups, allMembers, expenses, settlements] = await Promise.all([
    Group.find(groupFilter).sort({ updatedAt: -1 }),
    GroupMember.find({ groupId: { $in: groupIds }, status: { $in: ['active', 'pending'] } }).lean(),
    SharedExpense.find({ groupId: { $in: groupIds } }).lean(),
    Settlement.find({ groupId: { $in: groupIds } }).lean(),
  ]);

  const myKey = makeUserMemberKey(userId);

  return groups.map((g) => {
    const gid = g._id.toString();
    const gMembers = allMembers.filter((m) => m.groupId.toString() === gid);
    const gExpenses = expenses.filter((e) => e.groupId.toString() === gid);
    const gSettlements = settlements.filter((s) => s.groupId.toString() === gid);

    const { balances } = computeBalancesAndSimplifiedDebts({
      members: gMembers,
      expenses: gExpenses,
      settlements: gSettlements,
    });
    const myBalance = balances.find((b) => b.memberKey === myKey) || { netCents: 0 };
    const totalSpentCents = gExpenses.reduce((acc, e) => acc + e.totalAmountCents, 0);

    return {
      ...g.toJSON(),
      memberCount: gMembers.length,
      expenseCount: gExpenses.length,
      totalSpentCents,
      myNetCents: myBalance.netCents,
    };
  });
}

export async function createGroup(userId, payload) {
  const user = await User.findById(userId).lean();
  if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  const visibility = payload.visibility || 'private';
  const joinPolicy =
    payload.joinPolicy || (visibility === 'private' ? 'invite_only' : 'approval_required');
  const inviteCodeEnabled =
    payload.inviteCodeEnabled !== undefined
      ? payload.inviteCodeEnabled
      : visibility !== 'private';

  const session = await mongoose.startSession();
  let createdGroup;

  try {
    await session.withTransaction(async () => {
      const inviteCode = inviteCodeEnabled ? await generateUniqueInviteCode(session) : null;
      const [group] = await Group.create(
        [
          {
            ...payload,
            visibility,
            joinPolicy,
            inviteCode,
            inviteCodeEnabled,
            activeMemberCount: 1,
            currency: payload.currency || user.currency || 'USD',
            createdBy: userId,
          },
        ],
        { session }
      );
      createdGroup = group;

      await GroupMember.create(
        [
          {
            groupId: group._id,
            memberKey: makeUserMemberKey(userId),
            userId,
            displayName: user.name,
            role: 'owner',
            status: 'active',
            joinedVia: 'creator',
          },
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  return createdGroup.toJSON();
}

export async function getGroupDetails(userId, groupId) {
  const myMembership = await requireActiveMembership(userId, groupId);

  const [group, memberDocs, expenseDocs, settlementDocs, tripItems, commentCounts, pendingReqCount] =
    await Promise.all([
      Group.findById(groupId),
      GroupMember.find({ groupId, status: { $in: ['active', 'pending'] } })
        .populate('userId', 'name username')
        .sort({ role: -1, createdAt: 1 }),
      SharedExpense.find({ groupId }).sort({ occurredAt: -1, createdAt: -1 }),
      Settlement.find({ groupId }).sort({ createdAt: -1 }),
      TripItem.find({ groupId }).sort({ dayNumber: 1, createdAt: 1 }),
      GroupMessage.aggregate([
        {
          $match: {
            groupId: new mongoose.Types.ObjectId(groupId),
            targetType: 'expense',
          },
        },
        { $group: { _id: '$targetId', count: { $sum: 1 } } },
      ]),
      myMembership.role === 'owner'
        ? TripJoinRequest.countDocuments({ groupId, status: 'pending' })
        : Promise.resolve(0),
    ]);

  if (!group) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');

  const members = memberDocs.map((m) => {
    const json = m.toJSON();
    if (m.userId && typeof m.userId === 'object' && m.userId._id) {
      json.user = {
        id: m.userId._id.toString(),
        name: m.userId.name,
        username: m.userId.username || null,
      };
      json.userId = m.userId._id.toString();
      json.displayName = m.userId.name;
    } else if (json.invitedPhoneE164) {
      // Mask full phone slightly for group peers while keeping recognizable suffix
      json.maskedPhone = `***${json.invitedPhoneE164.slice(-4)}`;
    }
    return json;
  });

  const commentMap = new Map(commentCounts.map((c) => [c._id?.toString(), c.count]));
  const expenses = expenseDocs.map((e) => ({
    ...e.toJSON(),
    commentCount: commentMap.get(e._id.toString()) || 0,
  }));

  const { balances, simplifiedDebts } = computeBalancesAndSimplifiedDebts({
    members,
    expenses: expenseDocs,
    settlements: settlementDocs,
  });

  const totalSpentCents = expenses.reduce((acc, e) => acc + e.totalAmountCents, 0);

  return {
    group: group.toJSON(),
    myMemberKey: makeUserMemberKey(userId),
    myRole: myMembership.role,
    pendingJoinRequestCount: pendingReqCount,
    members,
    expenses,
    settlements: settlementDocs.map((s) => s.toJSON()),
    tripItems: tripItems.map((t) => t.toJSON()),
    balances,
    simplifiedDebts,
    totalSpentCents,
  };
}

export async function addGroupMember(userId, groupId, { identifier, displayName }) {
  await requireActiveMembership(userId, groupId);
  const group = await Group.findById(groupId).lean();
  if (!group) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');

  const q = identifier.trim();
  const isPhone = /^\+[1-9]\d{6,14}$/.test(q);
  const cleanUsername = q.replace(/^@/, '').toLowerCase();

  let targetUser = null;
  if (isPhone) {
    targetUser = await User.findOne({ phoneE164: q }).lean();
  } else if (/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
    targetUser = await User.findOne({ username: cleanUsername }).lean();
  } else {
    throw ApiError.badRequest(
      'Enter a valid @username or E.164 phone number (e.g. +919876543210)',
      undefined,
      'INVALID_MEMBER_IDENTIFIER'
    );
  }

  if (!targetUser && !isPhone) {
    throw ApiError.notFound(`User @${cleanUsername} not found`, 'USER_NOT_FOUND');
  }

  const memberKey = targetUser
    ? makeUserMemberKey(targetUser._id)
    : makePhoneMemberKey(q);

  const existing = await GroupMember.findOne({ groupId, memberKey });
  if (existing && (existing.status === 'active' || existing.status === 'pending')) {
    throw ApiError.conflict('This person is already in the group', 'MEMBER_ALREADY_EXISTS');
  }
  if (existing && existing.status === 'banned') {
    throw ApiError.forbidden('This user was removed/blocked from this trip', 'USER_BANNED');
  }

  if (
    targetUser &&
    group.maxMembers !== null &&
    group.maxMembers !== undefined &&
    (group.activeMemberCount ?? 1) >= group.maxMembers
  ) {
    throw ApiError.conflict('This trip has reached maximum capacity', 'TRIP_FULL');
  }

  const member = existing
    ? await GroupMember.findByIdAndUpdate(
        existing._id,
        {
          $set: {
            status: targetUser ? 'active' : 'pending',
            userId: targetUser?._id || null,
            invitedPhoneE164: targetUser ? '' : q,
            displayName: targetUser?.name || displayName || `Invited (${q.slice(-4)})`,
            joinedVia: 'direct_invite',
          },
        },
        { new: true }
      )
    : await GroupMember.create({
        groupId,
        memberKey,
        userId: targetUser?._id || null,
        invitedPhoneE164: targetUser ? '' : q,
        displayName: targetUser?.name || displayName || `Invited (${q.slice(-4)})`,
        role: 'member',
        status: targetUser ? 'active' : 'pending',
        joinedVia: 'direct_invite',
      });

  if (targetUser) {
    await Group.updateOne({ _id: groupId }, { $inc: { activeMemberCount: 1 } });
  }

  if (targetUser) {
    const actor = await User.findById(userId).select('name').lean();
    await notifyUsersInApp({
      userIds: [targetUser._id],
      excludeUserId: userId,
      title: `Added to ${group.name}`,
      message: `${actor?.name || 'Someone'} added you to "${group.name}".`,
      groupId,
    });
  }

  broadcastGroupEvent(groupId, 'member.added', { memberKey });
  return member.toJSON();
}

export async function createSharedExpense(userId, groupId, payload) {
  await requireActiveMembership(userId, groupId);
  const [group, activeMembers, actor] = await Promise.all([
    Group.findById(groupId).lean(),
    GroupMember.find({ groupId, status: { $in: ['active', 'pending'] } }).lean(),
    User.findById(userId).select('name').lean(),
  ]);
  if (!group) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');

  const validKeys = new Set(activeMembers.map((m) => m.memberKey));
  if (!validKeys.has(payload.paidByMemberKey)) {
    throw ApiError.badRequest('Payer is not a member of this group', undefined, 'INVALID_PAYER');
  }
  for (const p of payload.participants) {
    if (!validKeys.has(p.memberKey)) {
      throw ApiError.badRequest(
        `Participant ${p.memberKey} is not a member of this group`,
        undefined,
        'INVALID_PARTICIPANT'
      );
    }
  }

  const splits = computeSplits({
    totalAmountCents: payload.totalAmountCents,
    splitMethod: payload.splitMethod,
    participants: payload.participants,
  });

  const expense = await SharedExpense.create({
    groupId,
    createdByUserId: userId,
    paidByMemberKey: payload.paidByMemberKey,
    title: payload.title,
    totalAmountCents: payload.totalAmountCents,
    splitMethod: payload.splitMethod,
    splits,
    categoryName: payload.categoryName || 'General',
    notes: payload.notes || '',
    occurredAt: payload.occurredAt || new Date(),
  });

  await GroupMessage.create({
    groupId,
    authorUserId: userId,
    messageType: 'system',
    targetType: 'group',
    body: `${actor?.name || 'Member'} added "${payload.title}" (${formatAmount(
      payload.totalAmountCents,
      group.currency
    )}).`,
  });

  const notifyIds = activeMembers
    .filter((m) => m.userId && splits.some((s) => s.memberKey === m.memberKey))
    .map((m) => m.userId);

  await notifyUsersInApp({
    userIds: notifyIds,
    excludeUserId: userId,
    title: `New split in ${group.name}: ${payload.title}`,
    message: `${actor?.name || 'A member'} added ${formatAmount(
      payload.totalAmountCents,
      group.currency
    )}.`,
    groupId,
  });

  broadcastGroupEvent(groupId, 'expense.created', expense.toJSON());
  return expense.toJSON();
}

export async function deleteSharedExpense(userId, groupId, expenseId) {
  const member = await requireActiveMembership(userId, groupId);
  const expense = await SharedExpense.findOne({ _id: expenseId, groupId });
  if (!expense) {
    throw ApiError.notFound('Expense not found', 'EXPENSE_NOT_FOUND');
  }
  if (member.role !== 'owner' && expense.createdByUserId.toString() !== userId) {
    throw ApiError.forbidden('Only the group owner or expense creator can delete this expense');
  }

  await Promise.all([
    SharedExpense.deleteOne({ _id: expenseId, groupId }),
    GroupMessage.deleteMany({ groupId, targetType: 'expense', targetId: expenseId }),
  ]);

  broadcastGroupEvent(groupId, 'expense.deleted', { expenseId });
  return { deletedId: expenseId };
}

export async function createSettlement(userId, groupId, payload) {
  await requireActiveMembership(userId, groupId);
  const fromMemberKey = makeUserMemberKey(userId);
  if (fromMemberKey === payload.toMemberKey) {
    throw ApiError.badRequest('Cannot settle with yourself', undefined, 'INVALID_SETTLEMENT');
  }

  const [group, recipientMember, actor] = await Promise.all([
    Group.findById(groupId).lean(),
    GroupMember.findOne({ groupId, memberKey: payload.toMemberKey, status: { $ne: 'left' } }).lean(),
    User.findById(userId).select('name').lean(),
  ]);

  if (!group) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');
  if (!recipientMember) {
    throw ApiError.notFound('Recipient is not a member of this group', 'MEMBER_NOT_FOUND');
  }

  const session = await mongoose.startSession();
  let createdSettlement;

  try {
    await session.withTransaction(async () => {
      let payerTransactionId = null;

      if (payload.syncPersonalLedger) {
        if (!payload.accountId) {
          throw ApiError.badRequest(
            'Select a wallet account to sync settlement to your personal ledger',
            undefined,
            'ACCOUNT_REQUIRED'
          );
        }
        const account = await Account.findOne({ _id: payload.accountId, userId }).session(session);
        if (!account || account.isArchived) {
          throw ApiError.badRequest('Active account not found', undefined, 'INVALID_ACCOUNT');
        }
        const category = await resolveDefaultCategoryForLedger(
          userId,
          'expense',
          'Other',
          session
        );
        const delta = getSignedAmountCents('expense', payload.amountCents);
        const [txn] = await Transaction.create(
          [
            {
              userId,
              accountId: payload.accountId,
              categoryId: category._id,
              type: 'expense',
              amountCents: payload.amountCents,
              description: `Settle ${group.name} -> ${recipientMember.displayName || 'Member'}`,
              notes: payload.notes || '',
              occurredAt: new Date(),
            },
          ],
          { session }
        );
        payerTransactionId = txn._id;
        await Account.updateOne(
          { _id: payload.accountId, userId },
          { $inc: { balanceCents: delta } },
          { session }
        );
      }

      const [settlement] = await Settlement.create(
        [
          {
            groupId,
            fromMemberKey,
            toMemberKey: payload.toMemberKey,
            fromUserId: userId,
            toUserId: recipientMember.userId || null,
            amountCents: payload.amountCents,
            status: recipientMember.userId ? 'pending_confirmation' : 'confirmed',
            settledAt: recipientMember.userId ? null : new Date(),
            payerTransactionId,
            notes: payload.notes || '',
          },
        ],
        { session }
      );
      createdSettlement = settlement;
    });
  } finally {
    await session.endSession();
  }

  if (recipientMember.userId) {
    await notifyUsersInApp({
      userIds: [recipientMember.userId],
      excludeUserId: userId,
      title: `Settlement in ${group.name}`,
      message: `${actor?.name || 'Member'} recorded a payment of ${formatAmount(
        payload.amountCents,
        group.currency
      )} — please confirm receipt.`,
      severity: 'warning',
      groupId,
    });
  }

  broadcastGroupEvent(groupId, 'settlement.created', createdSettlement.toJSON());
  return createdSettlement.toJSON();
}

export async function confirmSettlement(userId, groupId, settlementId, payload) {
  await requireActiveMembership(userId, groupId);
  const settlement = await Settlement.findOne({ _id: settlementId, groupId });
  if (!settlement) {
    throw ApiError.notFound('Settlement not found', 'SETTLEMENT_NOT_FOUND');
  }
  if (settlement.toUserId?.toString() !== userId) {
    throw ApiError.forbidden('Only the receiving member can confirm or reject this settlement');
  }
  if (settlement.status !== 'pending_confirmation') {
    throw ApiError.badRequest(
      `Settlement is already ${settlement.status}`,
      undefined,
      'INVALID_SETTLEMENT_STATE'
    );
  }

  const group = await Group.findById(groupId).lean();
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      if (payload.action === 'reject') {
        settlement.status = 'rejected';
        await settlement.save({ session });
        return;
      }

      let payeeTransactionId = null;
      if (payload.syncPersonalLedger) {
        if (!payload.accountId) {
          throw ApiError.badRequest(
            'Select a wallet account to record received settlement',
            undefined,
            'ACCOUNT_REQUIRED'
          );
        }
        const account = await Account.findOne({ _id: payload.accountId, userId }).session(session);
        if (!account || account.isArchived) {
          throw ApiError.badRequest('Active account not found', undefined, 'INVALID_ACCOUNT');
        }
        const category = await resolveDefaultCategoryForLedger(
          userId,
          'income',
          'Other Income',
          session
        );
        const delta = getSignedAmountCents('income', settlement.amountCents);
        const [txn] = await Transaction.create(
          [
            {
              userId,
              accountId: payload.accountId,
              categoryId: category._id,
              type: 'income',
              amountCents: settlement.amountCents,
              description: `Settlement received (${group?.name || 'Group'})`,
              occurredAt: new Date(),
            },
          ],
          { session }
        );
        payeeTransactionId = txn._id;
        await Account.updateOne(
          { _id: payload.accountId, userId },
          { $inc: { balanceCents: delta } },
          { session }
        );
      }

      settlement.status = 'confirmed';
      settlement.settledAt = new Date();
      settlement.payeeTransactionId = payeeTransactionId;
      await settlement.save({ session });
    });
  } finally {
    await session.endSession();
  }

  if (settlement.fromUserId) {
    await notifyUsersInApp({
      userIds: [settlement.fromUserId],
      excludeUserId: userId,
      title: `Settlement ${settlement.status} in ${group?.name || 'Group'}`,
      message: `Your settlement of ${formatAmount(
        settlement.amountCents,
        group?.currency || 'USD'
      )} was ${settlement.status}.`,
      groupId,
    });
  }

  broadcastGroupEvent(groupId, 'settlement.updated', settlement.toJSON());
  return settlement.toJSON();
}

export async function listGroupMessages(userId, groupId, { targetType, targetId, limit = 50 }) {
  await requireActiveMembership(userId, groupId);
  const filter = { groupId };
  if (targetType) filter.targetType = targetType;
  if (targetId) filter.targetId = targetId;

  const docs = await GroupMessage.find(filter)
    .sort({ createdAt: targetType === 'expense' ? 1 : -1 })
    .limit(limit)
    .populate('authorUserId', 'name username');

  const serialized = docs.map((d) => {
    const json = d.toJSON();
    if (d.authorUserId && typeof d.authorUserId === 'object' && d.authorUserId._id) {
      json.author = {
        id: d.authorUserId._id.toString(),
        name: d.authorUserId.name,
        username: d.authorUserId.username || null,
      };
      json.authorUserId = d.authorUserId._id.toString();
    }
    return json;
  });

  return targetType === 'expense' ? serialized : serialized.reverse();
}

export async function postGroupMessage(userId, groupId, payload) {
  await requireActiveMembership(userId, groupId);
  const [group, activeMembers, author] = await Promise.all([
    Group.findById(groupId).lean(),
    GroupMember.find({ groupId, status: 'active' }).populate('userId', 'name username').lean(),
    User.findById(userId).select('name username').lean(),
  ]);

  const mentionMatches = [...payload.body.matchAll(/@([a-z0-9_]{3,30})/gi)].map((m) =>
    m[1].toLowerCase()
  );
  const mentionedUserIds = [];
  if (mentionMatches.length > 0) {
    const mentionSet = new Set(mentionMatches);
    for (const m of activeMembers) {
      const uname = m.userId?.username?.toLowerCase();
      if (uname && mentionSet.has(uname)) {
        mentionedUserIds.push(m.userId._id);
      }
    }
  }

  const created = await GroupMessage.create({
    groupId,
    authorUserId: userId,
    messageType: payload.messageType,
    targetType: payload.targetType,
    targetId: payload.targetId || null,
    parentMessageId: payload.parentMessageId || null,
    body: payload.body,
    mentionedUserIds,
  });

  const populated = await GroupMessage.findById(created._id).populate(
    'authorUserId',
    'name username'
  );
  const json = populated.toJSON();
  json.author = {
    id: userId,
    name: author?.name || 'Member',
    username: author?.username || null,
  };
  json.authorUserId = userId;

  if (mentionedUserIds.length > 0) {
    await notifyUsersInApp({
      userIds: mentionedUserIds,
      excludeUserId: userId,
      title: `${author?.name || 'Member'} mentioned you in ${group?.name || 'a group'}`,
      message: payload.body.slice(0, 180),
      severity: 'info',
      groupId,
    });
  } else if (payload.messageType === 'comment') {
    const memberUserIds = activeMembers.map((m) => m.userId?._id).filter(Boolean);
    await notifyUsersInApp({
      userIds: memberUserIds,
      excludeUserId: userId,
      title: `New comment in ${group?.name || 'Group'}`,
      message: `${author?.name || 'Member'}: ${payload.body.slice(0, 160)}`,
      severity: 'info',
      groupId,
    });
  }

  broadcastGroupEvent(groupId, 'message.created', json);
  return json;
}

export async function createTripItem(userId, groupId, payload) {
  await requireActiveMembership(userId, groupId);
  const item = await TripItem.create({
    ...payload,
    groupId,
    createdByUserId: userId,
  });
  broadcastGroupEvent(groupId, 'trip_item.created', item.toJSON());
  return item.toJSON();
}

export async function updateTripItem(userId, groupId, itemId, updates) {
  await requireActiveMembership(userId, groupId);
  const updated = await TripItem.findOneAndUpdate(
    { _id: itemId, groupId },
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!updated) {
    throw ApiError.notFound('Trip item not found', 'TRIP_ITEM_NOT_FOUND');
  }
  broadcastGroupEvent(groupId, 'trip_item.updated', updated.toJSON());
  return updated.toJSON();
}

export async function deleteTripItem(userId, groupId, itemId) {
  await requireActiveMembership(userId, groupId);
  const deleted = await TripItem.findOneAndDelete({ _id: itemId, groupId });
  if (!deleted) {
    throw ApiError.notFound('Trip item not found', 'TRIP_ITEM_NOT_FOUND');
  }
  broadcastGroupEvent(groupId, 'trip_item.deleted', { itemId });
  return { deletedId: itemId };
}
