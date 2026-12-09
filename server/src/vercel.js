import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';

let dbConnectPromise = null;

function ensureDbConnected() {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve();
  }
  if (!dbConnectPromise) {
    dbConnectPromise = connectDB(env.MONGO_URI).catch((err) => {
      dbConnectPromise = null;
      throw err;
    });
  }
  return dbConnectPromise;
}

const app = createApp({
  beforeRoutes: async (req, _res, next) => {
    if (req.path === '/api/v1/health') return next();
    try {
      await ensureDbConnected();
      return next();
    } catch (err) {
      return next(err);
    }
  },
});

export default app;
