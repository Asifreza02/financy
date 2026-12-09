import mongoose from 'mongoose';

const tripItemSchema = new mongoose.Schema(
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
    dayNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 365,
      default: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    itemType: {
      type: String,
      enum: ['stay', 'transport', 'activity', 'food', 'other'],
      default: 'activity',
    },
    location: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    estimatedCents: {
      type: Number,
      min: 0,
      default: 0,
    },
    status: {
      type: String,
      enum: ['planned', 'booked', 'done'],
      default: 'planned',
    },
    assignedToMemberKey: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 400,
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

tripItemSchema.index({ groupId: 1, dayNumber: 1, createdAt: 1 });

export const TripItem = mongoose.model('TripItem', tripItemSchema);
