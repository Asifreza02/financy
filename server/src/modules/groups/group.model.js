import mongoose from 'mongoose';

const groupSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ['split_group', 'trip', 'household'],
      default: 'split_group',
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    currency: {
      type: String,
      enum: ['USD', 'EUR', 'GBP', 'INR'],
      default: 'USD',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    destination: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    startDate: {
      type: Date,
      default: null,
    },
    endDate: {
      type: Date,
      default: null,
    },
    budgetCents: {
      type: Number,
      min: 0,
      default: 0,
    },
    visibility: {
      type: String,
      enum: ['private', 'link_only', 'public'],
      default: 'private',
    },
    joinPolicy: {
      type: String,
      enum: ['invite_only', 'approval_required', 'auto_approve_link', 'closed'],
      default: 'invite_only',
    },
    inviteCode: {
      type: String,
      trim: true,
      default: null,
    },
    inviteCodeEnabled: {
      type: Boolean,
      default: false,
    },
    maxMembers: {
      type: Number,
      min: 2,
      max: 100,
      default: null,
    },
    activeMemberCount: {
      type: Number,
      min: 0,
      default: 1,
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

groupSchema.index({ kind: 1, visibility: 1, joinPolicy: 1, startDate: 1 });
groupSchema.index(
  { inviteCode: 1 },
  { unique: true, partialFilterExpression: { inviteCode: { $type: 'string' } } }
);

export const Group = mongoose.model('Group', groupSchema);
