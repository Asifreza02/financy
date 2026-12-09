import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 40,
    },
    type: {
      type: String,
      enum: ['income', 'expense'],
      required: true,
    },
    color: {
      type: String,
      default: '#6366f1',
      match: /^#[0-9a-fA-F]{6}$/,
    },
    isDefault: {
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

categorySchema.index({ userId: 1, type: 1, name: 1 }, { unique: true });

export const DEFAULT_CATEGORIES = [
  { name: 'Housing', type: 'expense', color: '#6366f1', isDefault: true },
  { name: 'Groceries', type: 'expense', color: '#10b981', isDefault: true },
  { name: 'Dining', type: 'expense', color: '#f59e0b', isDefault: true },
  { name: 'Transport', type: 'expense', color: '#3b82f6', isDefault: true },
  { name: 'Utilities', type: 'expense', color: '#8b5cf6', isDefault: true },
  { name: 'Subscriptions', type: 'expense', color: '#ec4899', isDefault: true },
  { name: 'Healthcare', type: 'expense', color: '#ef4444', isDefault: true },
  { name: 'Shopping', type: 'expense', color: '#f97316', isDefault: true },
  { name: 'Other', type: 'expense', color: '#64748b', isDefault: true },
  { name: 'Salary', type: 'income', color: '#059669', isDefault: true },
  { name: 'Freelance', type: 'income', color: '#0ea5e9', isDefault: true },
  { name: 'Investments', type: 'income', color: '#14b8a6', isDefault: true },
  { name: 'Other Income', type: 'income', color: '#64748b', isDefault: true },
];

export const Category = mongoose.model('Category', categorySchema);

