import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { globalRateLimiter } from './middlewares/rateLimit.middleware.js';
import { requestIdMiddleware } from './middlewares/requestId.middleware.js';
import { asyncHandler } from './utils/asyncHandler.js';
import accountsRoutes from './modules/accounts/accounts.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import budgetsRoutes from './modules/budgets/budgets.routes.js';
import categoriesRoutes from './modules/categories/categories.routes.js';
import groupsRoutes from './modules/groups/groups.routes.js';
import tripsRoutes from './modules/groups/trips.routes.js';
import notificationsRoutes from './modules/notifications/notifications.routes.js';
import statementsRoutes from './modules/statements/statements.routes.js';
import subscriptionsRoutes from './modules/subscriptions/subscriptions.routes.js';
import transactionsRoutes from './modules/transactions/transactions.routes.js';
import usersRoutes from './modules/users/users.routes.js';

export function createApp({ beforeRoutes } = {}) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.id,
      })
    );
  }

  const allowedOrigins = new Set(env.CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean));
  for (const host of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    if (host) allowedOrigins.add(`https://${host}`);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use('/api/v1/statements/commit', express.json({ limit: '512kb' }));
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser());
  app.use(globalRateLimiter);
  if (beforeRoutes) {
    app.use(beforeRoutes);
  }

  app.get('/api/v1/health', (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
      requestId: res.locals.requestId,
    });
  });

  app.get(
    '/api/v1/ready',
    asyncHandler(async (req, res) => {
      const isConnected = mongoose.connection.readyState === 1;
      if (!isConnected) {
        return res.status(503).json({
          success: false,
          error: {
            code: 'DB_UNAVAILABLE',
            message: 'Database connection is not ready',
            requestId: res.locals.requestId,
          },
        });
      }

      await mongoose.connection.db.admin().ping();
      return res.status(200).json({
        success: true,
        data: { status: 'ready', db: 'connected' },
        requestId: res.locals.requestId,
      });
    })
  );

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/accounts', accountsRoutes);
  app.use('/api/v1/categories', categoriesRoutes);
  app.use('/api/v1/transactions', transactionsRoutes);
  app.use('/api/v1/budgets', budgetsRoutes);
  app.use('/api/v1/analytics', analyticsRoutes);
  app.use('/api/v1/statements', statementsRoutes);
  app.use('/api/v1/subscriptions', subscriptionsRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/groups', groupsRoutes);
  app.use('/api/v1/trips', tripsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

