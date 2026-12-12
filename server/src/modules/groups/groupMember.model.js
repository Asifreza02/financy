import mongoose from 'mongoose';

const groupMemberSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    memberKey: {
      type: String,
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    invitedPhoneE164: {
      type: String,
      trim: true,
      default: '',
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 60,
      default: '',
    },
    role: {
      type: String,
      enum: ['owner', 'member'],
      default: 'member',
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'left', 'removed', 'banned'],
      default: 'active',
    },
    joinedVia: {
      type: String,
      enum: ['creator', 'direct_invite', 'join_request', 'invite_link'],
      default: 'direct_invite',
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

groupMemberSchema.index({ groupId: 1, memberKey: 1 }, { unique: true });
groupMemberSchema.index({ userId: 1, status: 1 });
groupMemberSchema.index({ invitedPhoneE164: 1, status: 1 });

export const GroupMember = mongoose.model('GroupMember', groupMemberSchema);
