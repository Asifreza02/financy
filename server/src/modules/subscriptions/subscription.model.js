import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    accountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    kind: {
      type: String,
      enum: ['subscription', 'bill'],
      default: 'subscription',
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    vendor: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    amountCents: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'amountCents must be a positive integer',
      },
    },
    isVariableAmount: {
      type: Boolean,
      default: false,
    },
    cadence: {
      type: String,
      enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'],
      default: 'monthly',
    },
    billingDay: {
      type: Number,
      min: 1,
      max: 31,
      default: undefined,
    },
    nextDueDate: {
      type: Date,
      required: true,
    },
    dueTimeLocal: {
      type: String,
      default: '09:00',
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    nextDueAt: {
      type: Date,
      default: undefined,
    },
    lastPaidAt: {
      type: Date,
      default: null,
    },
    remindDaysBefore: {
      type: Number,
      min: 0,
      max: 30,
      default: 3,
      validate: {
        validator: Number.isInteger,
        message: 'remindDaysBefore must be an integer',
      },
    },
    reminderOffsetsHours: {
      type: [Number],
      default: () => [24, 6, 1],
      validate: {
        validator: (arr) =>
          Array.isArray(arr) && arr.every((h) => [24, 12, 6, 1].includes(h)),
        message: 'reminderOffsetsHours may only contain 24, 12, 6, or 1',
      },
    },
    reminderEnabled: {
      type: Boolean,
      default: true,
    },
    autoPay: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['active', 'paused', 'cancelled'],
      default: 'active',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

subscriptionSchema.index({ userId: 1, status: 1, nextDueDate: 1 });
subscriptionSchema.index({ userId: 1, kind: 1, status: 1 });
subscriptionSchema.index({ status: 1, reminderEnabled: 1, nextDueAt: 1 });

export const Subscription = mongoose.model('Subscription', subscriptionSchema);
