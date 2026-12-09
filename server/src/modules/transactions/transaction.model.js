import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema(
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
    type: {
      type: String,
      enum: ['income', 'expense'],
      required: true,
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
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 140,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    occurredAt: {
      type: Date,
      required: true,
    },
    isRecurring: {
      type: Boolean,
      default: false,
    },
    recurringInterval: {
      type: String,
      enum: ['none', 'weekly', 'monthly', 'yearly'],
      default: 'none',
    },
    importHash: {
      type: String,
      default: undefined,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      default: undefined,
    },
    subscriptionCycleKey: {
      type: String,
      default: undefined,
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

transactionSchema.index({ userId: 1, occurredAt: -1 });
transactionSchema.index({ userId: 1, categoryId: 1, occurredAt: -1 });
transactionSchema.index({ userId: 1, accountId: 1, occurredAt: -1 });
transactionSchema.index({ userId: 1, type: 1, occurredAt: -1 });
transactionSchema.index({ userId: 1, importHash: 1 }, { sparse: true });
transactionSchema.index(
  { userId: 1, subscriptionId: 1, subscriptionCycleKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      subscriptionId: { $exists: true },
      subscriptionCycleKey: { $exists: true },
    },
  }
);

export const Transaction = mongoose.model('Transaction', transactionSchema);

