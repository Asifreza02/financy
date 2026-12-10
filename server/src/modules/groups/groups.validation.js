import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const groupIdParamSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid group ID'),
    })
    .strict(),
};

export const expenseParamsSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid group ID'),
      expId: z.string().regex(objectIdRegex, 'Invalid expense ID'),
    })
    .strict(),
};

export const settlementParamsSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid group ID'),
      sid: z.string().regex(objectIdRegex, 'Invalid settlement ID'),
    })
    .strict(),
};

export const tripItemParamsSchema = {
  params: z
    .object({
      id: z.string().regex(objectIdRegex, 'Invalid group ID'),
      itemId: z.string().regex(objectIdRegex, 'Invalid trip item ID'),
    })
    .strict(),
};

export const listGroupsSchema = {
  query: z
    .object({
      kind: z.enum(['split_group', 'trip', 'household']).optional(),
    })
    .strict(),
};

export const createGroupSchema = {
  body: z
    .object({
      kind: z.enum(['split_group', 'trip', 'household']).default('split_group'),
      name: z.string().trim().min(1, 'Group name is required').max(80),
      description: z.string().trim().max(400).optional().default(''),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).optional(),
      destination: z.string().trim().max(100).optional().default(''),
      startDate: z.coerce.date().optional(),
      endDate: z.coerce.date().optional(),
      budgetCents: z.number().int().min(0).optional().default(0),
    })
    .strict()
    .refine((d) => !(d.startDate && d.endDate && d.startDate > d.endDate), {
      message: 'startDate must be before or equal to endDate',
    }),
};

export const addMemberSchema = {
  params: groupIdParamSchema.params,
  body: z
    .object({
      identifier: z.string().trim().min(2, 'Enter an @username or +phone number').max(64),
      displayName: z.string().trim().max(60).optional().default(''),
    })
    .strict(),
};

export const createSharedExpenseSchema = {
  params: groupIdParamSchema.params,
  body: z
    .object({
      title: z.string().trim().min(1, 'Title is required').max(140),
      totalAmountCents: z.number().int().min(1, 'Amount must be > 0'),
      paidByMemberKey: z.string().trim().min(3),
      splitMethod: z.enum(['equal', 'exact', 'percent', 'shares']).default('equal'),
      participants: z
        .array(
          z
            .object({
              memberKey: z.string().trim().min(3),
              amountCents: z.number().int().min(0).optional(),
              percentBps: z.number().int().min(0).max(10000).optional(),
              weight: z.number().int().min(1).max(100).optional(),
            })
            .strict()
        )
        .min(1, 'Select at least one participant'),
      categoryName: z.string().trim().max(40).optional().default('General'),
      notes: z.string().trim().max(500).optional().default(''),
      occurredAt: z.coerce.date().optional(),
    })
    .strict(),
};

export const createSettlementSchema = {
  params: groupIdParamSchema.params,
  body: z
    .object({
      toMemberKey: z.string().trim().min(3),
      amountCents: z.number().int().min(1, 'Settlement amount must be > 0'),
      syncPersonalLedger: z.boolean().optional().default(false),
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .strict()
    .refine((d) => !(d.syncPersonalLedger && !d.accountId), {
      message: 'accountId is required when syncPersonalLedger is enabled',
      path: ['accountId'],
    }),
};

export const confirmSettlementSchema = {
  params: settlementParamsSchema.params,
  body: z
    .object({
      action: z.enum(['confirm', 'reject']).default('confirm'),
      syncPersonalLedger: z.boolean().optional().default(false),
      accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
    })
    .strict()
    .default({ action: 'confirm', syncPersonalLedger: false })
    .refine((d) => !(d.action === 'confirm' && d.syncPersonalLedger && !d.accountId), {
      message: 'accountId is required when syncPersonalLedger is enabled',
      path: ['accountId'],
    }),
};

export const listMessagesSchema = {
  params: groupIdParamSchema.params,
  query: z
    .object({
      targetType: z.enum(['group', 'expense', 'settlement', 'trip_item']).optional(),
      targetId: z.string().regex(objectIdRegex, 'Invalid targetId').optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .strict(),
};

export const createMessageSchema = {
  params: groupIdParamSchema.params,
  body: z
    .object({
      messageType: z.enum(['chat', 'comment']).default('chat'),
      targetType: z.enum(['group', 'expense', 'settlement', 'trip_item']).default('group'),
      targetId: z.string().regex(objectIdRegex, 'Invalid targetId').optional(),
      parentMessageId: z.string().regex(objectIdRegex, 'Invalid parentMessageId').optional(),
      body: z.string().trim().min(1, 'Message cannot be empty').max(1000),
    })
    .strict()
    .refine((d) => !(d.targetType !== 'group' && !d.targetId), {
      message: 'targetId is required for expense, settlement, or trip item comments',
      path: ['targetId'],
    }),
};

export const createTripItemSchema = {
  params: groupIdParamSchema.params,
  body: z
    .object({
      dayNumber: z.number().int().min(1).max(365).default(1),
      title: z.string().trim().min(1, 'Title is required').max(120),
      itemType: z.enum(['stay', 'transport', 'activity', 'food', 'other']).default('activity'),
      location: z.string().trim().max(120).optional().default(''),
      estimatedCents: z.number().int().min(0).optional().default(0),
      status: z.enum(['planned', 'booked', 'done']).default('planned'),
      assignedToMemberKey: z.string().trim().max(64).optional().default(''),
      notes: z.string().trim().max(400).optional().default(''),
    })
    .strict(),
};

export const updateTripItemSchema = {
  params: tripItemParamsSchema.params,
  body: z
    .object({
      dayNumber: z.number().int().min(1).max(365).optional(),
      title: z.string().trim().min(1).max(120).optional(),
      itemType: z.enum(['stay', 'transport', 'activity', 'food', 'other']).optional(),
      location: z.string().trim().max(120).optional(),
      estimatedCents: z.number().int().min(0).optional(),
      status: z.enum(['planned', 'booked', 'done']).optional(),
      assignedToMemberKey: z.string().trim().max(64).optional(),
      notes: z.string().trim().max(400).optional(),
    })
    .strict()
    .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided' }),
};
