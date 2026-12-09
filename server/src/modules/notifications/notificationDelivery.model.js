import mongoose from 'mongoose';

const notificationDeliverySchema = new mongoose.Schema(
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
      required: true,
      index: true,
    },
    cycleKey: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    offsetHours: {
      type: Number,
      required: true,
      enum: [24, 12, 6, 1],
    },
    channel: {
      type: String,
      required: true,
      enum: ['in_app', 'email', 'telegram', 'whatsapp'],
    },
    scheduledFor: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['queued', 'sending', 'sent', 'retrying', 'skipped', 'failed'],
      default: 'queued',
    },
    attemptCount: {
      type: Number,
      default: 0,
    },
    providerMessageId: {
      type: String,
      default: '',
    },
    lastError: {
      type: String,
      default: '',
    },
    sentAt: {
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

notificationDeliverySchema.index(
  { subscriptionId: 1, cycleKey: 1, offsetHours: 1, channel: 1 },
  { unique: true }
);
notificationDeliverySchema.index({ userId: 1, createdAt: -1 });
notificationDeliverySchema.index({ status: 1, scheduledFor: 1 });

export const NotificationDelivery = mongoose.model(
  'NotificationDelivery',
  notificationDeliverySchema
);
