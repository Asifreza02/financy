import mongoose from 'mongoose';

const splitShareSchema = new mongoose.Schema(
  {
    memberKey: { type: String, required: true },
    shareCents: { type: Number, required: true, min: 0 },
    weightOrBps: { type: Number, default: 1 },
  },
  { _id: false }
);

const sharedExpenseSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    paidByMemberKey: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 140,
    },
    totalAmountCents: {
      type: Number,
      required: true,
      min: 1,
    },
    splitMethod: {
      type: String,
      enum: ['equal', 'exact', 'percent', 'shares'],
      default: 'equal',
    },
    splits: {
      type: [splitShareSchema],
      required: true,
    },
    categoryName: {
      type: String,
      trim: true,
      maxlength: 40,
      default: 'General',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    occurredAt: {
      type: Date,
      default: Date.now,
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

sharedExpenseSchema.index({ groupId: 1, occurredAt: -1 });

export const SharedExpense = mongoose.model('SharedExpense', sharedExpenseSchema);
