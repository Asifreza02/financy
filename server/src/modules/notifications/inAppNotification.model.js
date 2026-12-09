import mongoose from 'mongoose';

const inAppNotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      default: undefined,
    },
    cycleKey: {
      type: String,
      default: undefined,
    },
    offsetHours: {
      type: Number,
      default: undefined,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    severity: {
      type: String,
      enum: ['info', 'warning', 'urgent'],
      default: 'info',
    },
    actionUrl: {
      type: String,
      default: '/subscriptions',
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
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

inAppNotificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
inAppNotificationSchema.index(
  { userId: 1, subscriptionId: 1, cycleKey: 1, offsetHours: 1 },
  {
    unique: true,
    partialFilterExpression: {
      subscriptionId: { $exists: true },
      cycleKey: { $exists: true },
      offsetHours: { $exists: true },
    },
  }
);

export const InAppNotification = mongoose.model('InAppNotification', inAppNotificationSchema);
