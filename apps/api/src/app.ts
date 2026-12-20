import { API_PREFIX } from '@helpdesk/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Db } from './db/prisma';
import type { Mailer } from './lib/mailer';
import type { Storage } from './lib/storage';
import { authenticate } from './middlewares/authenticate';
import { errorHandler, notFound } from './middlewares/error-handler';
import { requestLogger } from './middlewares/request-logger';
import { authRoutes } from './modules/auth/auth.routes';
import { AuthService } from './modules/auth/auth.service';
import { catalogRoutes } from './modules/catalog/catalog.routes';
import { CatalogService } from './modules/catalog/catalog.service';
import { customersRoutes } from './modules/customers/customers.routes';
import { CustomersService } from './modules/customers/customers.service';
import { healthRoutes } from './modules/health/health.routes';
import { organizationRoutes } from './modules/organization/organization.routes';
import { OrganizationService } from './modules/organization/organization.service';
import { ticketsRoutes } from './modules/tickets/tickets.routes';
import { TicketsService } from './modules/tickets/tickets.service';
import { usersRoutes } from './modules/users/users.routes';
import { UsersService } from './modules/users/users.service';

/** Everything the routes need, built once in server.ts (manual dependency injection). */
export interface AppDeps {
  env: Pick<
    Env,
    | 'NODE_ENV'
    | 'WEB_ORIGIN'
    | 'APP_URL'
    | 'JWT_ACCESS_SECRET'
    | 'ACCESS_TOKEN_TTL'
    | 'REFRESH_TOKEN_TTL'
  >;
  logger: Logger;
  db: Db;
  mailer: Mailer;
  checkDb: () => Promise<boolean>;
  storage: Storage | null;
  version: string;
}

export function createApp(deps: AppDeps): Express {
  const { env } = deps;
  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy in production: trust the first proxy for req.ip and secure cookies.
  app.set('trust proxy', 1);

  app.use(requestLogger(deps.logger));
  app.use(helmet());
  app.use(
    cors({
      origin: env.WEB_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Services (manual DI): each one gets only what it uses.
  const authService = new AuthService(deps.db, env, deps.mailer, deps.logger);
  const usersService = new UsersService(deps.db, authService);
  const organizationService = new OrganizationService(deps.db);
  const customersService = new CustomersService(deps.db, authService);
  const catalogService = new CatalogService(deps.db);
  const ticketsService = new TicketsService(deps.db);
  const auth = authenticate(env);

  const api = express.Router();
  api.use(healthRoutes({ checkDb: deps.checkDb, version: deps.version }));
  api.use(
    authRoutes({
      service: authService,
      authenticate: auth,
      secureCookies: env.NODE_ENV === 'production',
      rateLimit: env.NODE_ENV !== 'test',
    }),
  );
  api.use(usersRoutes(usersService, auth));
  api.use(organizationRoutes(organizationService, auth));
  api.use(ticketsRoutes(ticketsService, auth));
  api.use(customersRoutes(customersService, auth));
  api.use(catalogRoutes(catalogService, auth));
  app.use(API_PREFIX, api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
