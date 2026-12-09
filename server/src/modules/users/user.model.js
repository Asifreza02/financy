import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    username: {
      type: String,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9_]+$/,
      default: undefined,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    currency: {
      type: String,
      enum: ['USD', 'EUR', 'GBP', 'INR'],
      default: 'USD',
    },
    timezone: {
      type: String,
      trim: true,
      maxlength: 64,
      default: 'UTC',
    },
    phoneE164: {
      type: String,
      trim: true,
      maxlength: 20,
      default: undefined,
    },
    telegramChatId: {
      type: String,
      trim: true,
      maxlength: 64,
      default: '',
    },
    notificationPrefs: {
      inAppEnabled: { type: Boolean, default: true },
      emailEnabled: { type: Boolean, default: true },
      telegramEnabled: { type: Boolean, default: false },
      whatsappEnabled: { type: Boolean, default: false },
      quietHours: {
        enabled: { type: Boolean, default: false },
        startHour: { type: Number, min: 0, max: 23, default: 22 },
        endHour: { type: Number, min: 0, max: 23, default: 7 },
      },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

userSchema.index(
  { username: 1 },
  {
    unique: true,
    partialFilterExpression: { username: { $type: 'string', $gt: '' } },
  }
);
userSchema.index(
  { phoneE164: 1 },
  {
    unique: true,
    partialFilterExpression: { phoneE164: { $type: 'string', $gt: '' } },
  }
);

export const User = mongoose.model('User', userSchema);

