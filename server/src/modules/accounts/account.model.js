import mongoose from 'mongoose';

const accountSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 50,
    },
    type: {
      type: String,
      enum: ['checking', 'savings', 'cash', 'credit'],
      default: 'checking',
    },
    balanceCents: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: 'balanceCents must be an integer',
      },
    },
    isArchived: {
      type: Boolean,
      default: false,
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

accountSchema.index({ userId: 1, name: 1 }, { unique: true });
accountSchema.index({ userId: 1, isArchived: 1 });

export const Account = mongoose.model('Account', accountSchema);

