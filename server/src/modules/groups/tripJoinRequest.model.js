import mongoose from 'mongoose';

const tripJoinRequestSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    applicantUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'withdrawn', 'blocked'],
      default: 'pending',
    },
    source: {
      type: String,
      enum: ['discover', 'invite_code', 'direct'],
      default: 'discover',
    },
    note: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    reviewedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    decisionReason: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    cooldownUntil: {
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

tripJoinRequestSchema.index(
  { groupId: 1, applicantUserId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
tripJoinRequestSchema.index({ groupId: 1, status: 1, createdAt: -1 });
tripJoinRequestSchema.index({ applicantUserId: 1, status: 1, createdAt: -1 });

export const TripJoinRequest = mongoose.model('TripJoinRequest', tripJoinRequestSchema);
