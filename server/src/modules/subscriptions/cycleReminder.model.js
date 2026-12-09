import mongoose from 'mongoose';

const cycleReminderSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
    },
    cycleKey: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    status: {
      type: String,
      enum: ['pending', 'snoozed', 'dismissed', 'paid'],
      default: 'pending',
    },
    snoozedUntil: {
      type: Date,
      default: null,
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

cycleReminderSchema.index({ userId: 1, subscriptionId: 1, cycleKey: 1 }, { unique: true });
cycleReminderSchema.index({ userId: 1, status: 1, snoozedUntil: 1 });

export const CycleReminder = mongoose.model('CycleReminder', cycleReminderSchema);
