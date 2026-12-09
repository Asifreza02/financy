import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { Account } from '../accounts/account.model.js';
import { Category } from '../categories/category.model.js';
import { cancelQueuedDeliveriesForCycle } from '../notifications/dispatcher.service.js';
import { publishBillingEvent } from '../notifications/kafka.js';
import { Transaction } from '../transactions/transaction.model.js';
import { User } from '../users/user.model.js';
import { CycleReminder } from './cycleReminder.model.js';
import {
  advanceCycleDate,
  computeNextDueAt,
  evaluateSubscriptionDueState,
  getCycleKey,
  getMonthlyEquivalentCents,
  normalizeUtcNoon,
} from './dateMath.js';
import { Subscription } from './subscription.model.js';

function mapCadenceToRecurringInterval(cadence) {
  if (cadence === 'weekly' || cadence === 'biweekly') return 'weekly';
  if (cadence === 'yearly') return 'yearly';
  return 'monthly';
}

function serializeSubscription(doc, reminder = null, now = new Date()) {
  const json = doc.toJSON();
  if (doc.accountId && typeof doc.accountId === 'object' && doc.accountId._id) {
    json.account = {
      id: doc.accountId._id.toString(),
      name: doc.accountId.name,
      type: doc.accountId.type,
    };
    json.accountId = doc.accountId._id.toString();
  }
  if (doc.categoryId && typeof doc.categoryId === 'object' && doc.categoryId._id) {
    json.category = {
      id: doc.categoryId._id.toString(),
      name: doc.categoryId.name,
      color: doc.categoryId.color,
      type: doc.categoryId.type,
    };
    json.categoryId = doc.categoryId._id.toString();
  }

  const cycleKey = getCycleKey(doc.nextDueDate);
  const dueState = evaluateSubscriptionDueState(doc, reminder, now);
  return {
    ...json,
    cycleKey,
    monthlyEquivalentCents: getMonthlyEquivalentCents(doc.amountCents, doc.cadence),
    ...dueState,
  };
}

async function verifyAccountAndExpenseCategory(userId, accountId, categoryId, session = undefined) {
  const [account, category] = await Promise.all([
    Account.findOne({ _id: accountId, userId }).session(session || null),
    Category.findOne({ _id: categoryId, userId }).session(session || null),
  ]);

  if (!account) {
    throw ApiError.notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  }
  if (account.isArchived) {
    throw ApiError.badRequest(
      'Cannot assign subscriptions or bills to an archived account',
      undefined,
      'ACCOUNT_ARCHIVED'
    );
  }
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }
  if (category.type !== 'expense') {
    throw ApiError.badRequest(
      `Category "${category.name}" is for ${category.type}; subscriptions and bills must use an expense category`,
      undefined,
      'CATEGORY_TYPE_MISMATCH'
    );
  }
}

async function loadCycleReminderMap(userId, docs) {
  if (docs.length === 0) return new Map();
  const subIds = docs.map((d) => d._id);
  const cycleKeys = [...new Set(docs.map((d) => getCycleKey(d.nextDueDate)))];
  const reminders = await CycleReminder.find({
    userId,
    subscriptionId: { $in: subIds },
    cycleKey: { $in: cycleKeys },
  }).lean();

  const map = new Map();
  for (const r of reminders) {
    map.set(`${r.subscriptionId.toString()}|${r.cycleKey}`, r);
  }
  return map;
}

export async function listSubscriptions(userId, query = {}) {
  const filter = { userId };
  if (query.kind) filter.kind = query.kind;
  if (query.status) filter.status = query.status;

  const [filteredDocs, allActiveDocs] = await Promise.all([
    Subscription.find(filter)
      .sort({ status: 1, nextDueDate: 1, name: 1 })
      .populate('accountId', 'name type')
      .populate('categoryId', 'name color type'),
    Subscription.find({ userId, status: 'active' }).lean(),
  ]);

  const now = new Date();
  const reminderMap = await loadCycleReminderMap(userId, filteredDocs);

  const subscriptions = filteredDocs.map((doc) => {
    const key = `${doc._id.toString()}|${getCycleKey(doc.nextDueDate)}`;
    return serializeSubscription(doc, reminderMap.get(key) || null, now);
  });

  const activeReminderMap = await loadCycleReminderMap(userId, allActiveDocs);
  let monthlyCommitmentCents = 0;
  let dueNext7DaysCents = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;

  for (const sub of allActiveDocs) {
    monthlyCommitmentCents += getMonthlyEquivalentCents(sub.amountCents, sub.cadence);
    const key = `${sub._id.toString()}|${getCycleKey(sub.nextDueDate)}`;
    const state = evaluateSubscriptionDueState(sub, activeReminderMap.get(key) || null, now);
    if (state.daysUntilDue <= 7) {
      dueNext7DaysCents += sub.amountCents;
    }
    if (state.dueStatus === 'OVERDUE') overdueCount += 1;
    if (state.dueStatus === 'DUE_TODAY' || state.dueStatus === 'DUE_SOON') dueSoonCount += 1;
  }

  return {
    subscriptions,
    summary: {
      activeCount: allActiveDocs.length,
      monthlyCommitmentCents,
      yearlyProjectedCents: monthlyCommitmentCents * 12,
      dueNext7DaysCents,
      overdueCount,
      dueSoonCount,
    },
  };
}

export async function listActiveReminders(userId) {
  const activeDocs = await Subscription.find({ userId, status: 'active', reminderEnabled: true })
    .sort({ nextDueDate: 1 })
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  const now = new Date();
  const reminderMap = await loadCycleReminderMap(userId, activeDocs);
  const reminders = [];

  for (const doc of activeDocs) {
    const key = `${doc._id.toString()}|${getCycleKey(doc.nextDueDate)}`;
    const serialized = serializeSubscription(doc, reminderMap.get(key) || null, now);
    if (serialized.isReminderActive) {
      reminders.push(serialized);
    }
  }

  const counts = {
    total: reminders.length,
    overdue: reminders.filter((r) => r.dueStatus === 'OVERDUE').length,
    dueToday: reminders.filter((r) => r.dueStatus === 'DUE_TODAY').length,
    dueSoon: reminders.filter((r) => r.dueStatus === 'DUE_SOON').length,
  };

  return { reminders, counts };
}

export async function createSubscription(userId, payload) {
  const [, user] = await Promise.all([
    verifyAccountAndExpenseCategory(userId, payload.accountId, payload.categoryId),
    User.findById(userId).select('timezone').lean(),
  ]);

  const normalizedDueDate = normalizeUtcNoon(payload.nextDueDate);
  const dueTimeLocal = payload.dueTimeLocal || '09:00';
  const nextDueAt = computeNextDueAt(normalizedDueDate, dueTimeLocal, user?.timezone || 'UTC');
  const billingDay =
    payload.billingDay ||
    (['monthly', 'quarterly', 'yearly'].includes(payload.cadence)
      ? normalizedDueDate.getUTCDate()
      : undefined);

  const created = await Subscription.create({
    ...payload,
    userId,
    nextDueDate: normalizedDueDate,
    dueTimeLocal,
    nextDueAt,
    billingDay,
  });

  const populated = await Subscription.findById(created._id)
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  await publishBillingEvent({
    eventType: 'SUBSCRIPTION_CREATED',
    userId,
    subscriptionId: created._id.toString(),
    cycleKey: getCycleKey(normalizedDueDate),
  });

  return serializeSubscription(populated);
}

export async function updateSubscription(userId, subscriptionId, updates) {
  const existing = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!existing) {
    throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
  }

  const nextAccountId = updates.accountId ?? existing.accountId.toString();
  const nextCategoryId = updates.categoryId ?? existing.categoryId.toString();
  if (updates.accountId || updates.categoryId) {
    await verifyAccountAndExpenseCategory(userId, nextAccountId, nextCategoryId);
  }

  const patch = { ...updates };
  if (updates.nextDueDate || updates.dueTimeLocal) {
    const user = await User.findById(userId).select('timezone').lean();
    const targetDueDate = updates.nextDueDate
      ? normalizeUtcNoon(updates.nextDueDate)
      : existing.nextDueDate;
    const targetTime = updates.dueTimeLocal ?? existing.dueTimeLocal ?? '09:00';
    patch.nextDueDate = targetDueDate;
    patch.dueTimeLocal = targetTime;
    patch.nextDueAt = computeNextDueAt(targetDueDate, targetTime, user?.timezone || 'UTC');

    if (updates.nextDueDate && updates.billingDay === undefined) {
      const nextCadence = updates.cadence ?? existing.cadence;
      if (['monthly', 'quarterly', 'yearly'].includes(nextCadence)) {
        patch.billingDay = targetDueDate.getUTCDate();
      }
    }
  }

  Object.assign(existing, patch);
  await existing.save();

  if (existing.status !== 'active' || !existing.reminderEnabled) {
    await cancelQueuedDeliveriesForCycle(
      userId,
      existing._id.toString(),
      getCycleKey(existing.nextDueDate)
    );
  }

  const populated = await Subscription.findById(existing._id)
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  const reminderMap = await loadCycleReminderMap(userId, [populated]);
  const key = `${populated._id.toString()}|${getCycleKey(populated.nextDueDate)}`;
  return serializeSubscription(populated, reminderMap.get(key) || null);
}

export async function deleteSubscription(userId, subscriptionId) {
  const deleted = await Subscription.findOneAndDelete({ _id: subscriptionId, userId });
  if (!deleted) {
    throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
  }
  await CycleReminder.deleteMany({ userId, subscriptionId });
  return { deletedId: subscriptionId };
}

export async function paySubscription(userId, subscriptionId, payload = {}) {
  const session = await mongoose.startSession();
  const user = await User.findById(userId).select('timezone').lean();
  let createdTxnId;
  let paidCycleKey;

  try {
    await session.withTransaction(async () => {
      const sub = await Subscription.findOne({ _id: subscriptionId, userId }).session(session);
      if (!sub) {
        throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
      }
      if (sub.status === 'cancelled') {
        throw ApiError.badRequest(
          'Cannot pay a cancelled subscription or bill',
          undefined,
          'SUBSCRIPTION_CANCELLED'
        );
      }

      const targetAccountId = payload.accountId ?? sub.accountId.toString();
      await verifyAccountAndExpenseCategory(
        userId,
        targetAccountId,
        sub.categoryId.toString(),
        session
      );

      const paidAmountCents = payload.amountCents ?? sub.amountCents;
      const occurredAt = normalizeUtcNoon(payload.occurredAt || new Date());
      paidCycleKey = getCycleKey(sub.nextDueDate);

      const [txn] = await Transaction.create(
        [
          {
            userId,
            accountId: targetAccountId,
            categoryId: sub.categoryId,
            type: 'expense',
            amountCents: paidAmountCents,
            description: sub.name,
            notes: payload.notes ?? `Paid ${sub.kind} (${paidCycleKey})`,
            occurredAt,
            isRecurring: true,
            recurringInterval: mapCadenceToRecurringInterval(sub.cadence),
            subscriptionId: sub._id,
            subscriptionCycleKey: paidCycleKey,
          },
        ],
        { session }
      );
      createdTxnId = txn._id;

      await Account.updateOne(
        { _id: targetAccountId, userId },
        { $inc: { balanceCents: -paidAmountCents } },
        { session }
      );

      sub.nextDueDate = advanceCycleDate(sub.nextDueDate, sub.cadence, sub.billingDay);
      sub.nextDueAt = computeNextDueAt(
        sub.nextDueDate,
        sub.dueTimeLocal || '09:00',
        user?.timezone || 'UTC'
      );
      sub.lastPaidAt = occurredAt;
      await sub.save({ session });

      await CycleReminder.findOneAndUpdate(
        { userId, subscriptionId: sub._id, cycleKey: paidCycleKey },
        { $set: { status: 'paid', snoozedUntil: null } },
        { upsert: true, new: true, session }
      );
    });
  } finally {
    await session.endSession();
  }

  await cancelQueuedDeliveriesForCycle(userId, subscriptionId, paidCycleKey);
  await publishBillingEvent({
    eventType: 'SUBSCRIPTION_PAID',
    userId,
    subscriptionId,
    cycleKey: paidCycleKey,
  });

  const [populatedSub, populatedTxn] = await Promise.all([
    Subscription.findById(subscriptionId)
      .populate('accountId', 'name type')
      .populate('categoryId', 'name color type'),
    Transaction.findById(createdTxnId)
      .populate('accountId', 'name type')
      .populate('categoryId', 'name color type'),
  ]);

  return {
    subscription: serializeSubscription(populatedSub),
    transaction: populatedTxn.toJSON(),
  };
}

export async function skipSubscriptionCycle(userId, subscriptionId) {
  const [sub, user] = await Promise.all([
    Subscription.findOne({ _id: subscriptionId, userId }),
    User.findById(userId).select('timezone').lean(),
  ]);
  if (!sub) {
    throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
  }
  if (sub.status === 'cancelled') {
    throw ApiError.badRequest(
      'Cannot skip a cancelled subscription or bill',
      undefined,
      'SUBSCRIPTION_CANCELLED'
    );
  }

  const skippedCycleKey = getCycleKey(sub.nextDueDate);
  sub.nextDueDate = advanceCycleDate(sub.nextDueDate, sub.cadence, sub.billingDay);
  sub.nextDueAt = computeNextDueAt(
    sub.nextDueDate,
    sub.dueTimeLocal || '09:00',
    user?.timezone || 'UTC'
  );
  await sub.save();

  await Promise.all([
    CycleReminder.findOneAndUpdate(
      { userId, subscriptionId: sub._id, cycleKey: skippedCycleKey },
      { $set: { status: 'dismissed', snoozedUntil: null } },
      { upsert: true }
    ),
    cancelQueuedDeliveriesForCycle(userId, subscriptionId, skippedCycleKey),
    publishBillingEvent({
      eventType: 'SUBSCRIPTION_SKIPPED',
      userId,
      subscriptionId,
      cycleKey: skippedCycleKey,
    }),
  ]);

  const populated = await Subscription.findById(sub._id)
    .populate('accountId', 'name type')
    .populate('categoryId', 'name color type');

  return serializeSubscription(populated);
}

export async function snoozeSubscriptionReminder(userId, subscriptionId, days = 1) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) {
    throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
  }

  const cycleKey = getCycleKey(sub.nextDueDate);
  const snoozedUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const reminder = await CycleReminder.findOneAndUpdate(
    { userId, subscriptionId: sub._id, cycleKey },
    { $set: { status: 'snoozed', snoozedUntil } },
    { upsert: true, new: true }
  );

  return reminder.toJSON();
}

export async function dismissSubscriptionReminder(userId, subscriptionId) {
  const sub = await Subscription.findOne({ _id: subscriptionId, userId });
  if (!sub) {
    throw ApiError.notFound('Subscription or bill not found', 'SUBSCRIPTION_NOT_FOUND');
  }

  const cycleKey = getCycleKey(sub.nextDueDate);
  const reminder = await CycleReminder.findOneAndUpdate(
    { userId, subscriptionId: sub._id, cycleKey },
    { $set: { status: 'dismissed', snoozedUntil: null } },
    { upsert: true, new: true }
  );

  return reminder.toJSON();
}
