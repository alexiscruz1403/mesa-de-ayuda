import { API_PREFIX } from '@helpdesk/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Storage } from './lib/storage';
import { errorHandler, notFound } from './middlewares/error-handler';
import { requestLogger } from './middlewares/request-logger';
import { healthRoutes } from './modules/health/health.routes';

/** Everything the routes need, built once in server.ts (manual dependency injection). */
export interface AppDeps {
  env: Pick<Env, 'WEB_ORIGIN'>;
  logger: Logger;
  checkDb: () => Promise<boolean>;
  storage: Storage | null;
  version: string;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy in production: trust the first proxy for req.ip and secure cookies.
  app.set('trust proxy', 1);

  app.use(requestLogger(deps.logger));
  app.use(helmet());
  app.use(
    cors({
      origin: deps.env.WEB_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(healthRoutes({ checkDb: deps.checkDb, version: deps.version }));
  app.use(API_PREFIX, api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
