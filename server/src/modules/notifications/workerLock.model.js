import mongoose from 'mongoose';

const workerLockSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

export const WorkerLock = mongoose.model('WorkerLock', workerLockSchema);
