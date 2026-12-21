import { API_PREFIX } from '@helpdesk/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Db } from './db/prisma';
import type { Mailer } from './lib/mailer';
import { EventBus } from './lib/event-bus';
import type { ObjectStorage } from './lib/storage';
import { docsRoutes } from './docs/docs.routes';
import { authRateLimit } from './middlewares/rate-limit';
import { authenticate } from './middlewares/authenticate';
import { errorHandler, notFound } from './middlewares/error-handler';
import { requestLogger } from './middlewares/request-logger';
import { attachmentsRoutes } from './modules/attachments/attachments.routes';
import { AttachmentsService } from './modules/attachments/attachments.service';
import { authRoutes } from './modules/auth/auth.routes';
import { automationRoutes } from './modules/automation/automation.routes';
import { AutomationService } from './modules/automation/automation.service';
import { AuthService } from './modules/auth/auth.service';
import { cannedRoutes } from './modules/canned/canned.routes';
import { CannedService } from './modules/canned/canned.service';
import { catalogRoutes } from './modules/catalog/catalog.routes';
import { CatalogService } from './modules/catalog/catalog.service';
import { customersRoutes } from './modules/customers/customers.routes';
import { CustomersService } from './modules/customers/customers.service';
import { healthRoutes } from './modules/health/health.routes';
import { messagesRoutes } from './modules/messages/messages.routes';
import { MessagesService } from './modules/messages/messages.service';
import { notificationsRoutes } from './modules/notifications/notifications.routes';
import { NotificationsService } from './modules/notifications/notifications.service';
import { reportsRoutes } from './modules/reports/reports.routes';
import { ReportsService } from './modules/reports/reports.service';
import { TicketEmails } from './modules/notifications/ticket-emails';
import { organizationRoutes } from './modules/organization/organization.routes';
import { OrganizationService } from './modules/organization/organization.service';
import { settingsRoutes } from './modules/settings/settings.routes';
import { slaRoutes } from './modules/sla/sla.routes';
import { SlaService } from './modules/sla/sla.service';
import { ticketsRoutes } from './modules/tickets/tickets.routes';
import { TicketsService } from './modules/tickets/tickets.service';
import { usersRoutes } from './modules/users/users.routes';
import { PresenceService } from './modules/users/presence.service';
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
  storage: ObjectStorage | null;
  version: string;
  /** Domain events, shared with Socket.IO (server.ts). Tests get a fresh one by default. */
  bus?: EventBus;
  /** Receives the services the background jobs need (server.ts). */
  onServices?: (services: { automation: AutomationService }) => void;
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
  const bus = deps.bus ?? new EventBus(deps.logger);
  const authService = new AuthService(deps.db, env, deps.mailer, deps.logger);
  const presenceService = new PresenceService(deps.db, bus);
  const usersService = new UsersService(deps.db, authService, presenceService);
  const organizationService = new OrganizationService(deps.db);
  const customersService = new CustomersService(deps.db, authService);
  const catalogService = new CatalogService(deps.db);
  const automationService = new AutomationService(deps.db, bus);
  automationService.register();
  const ticketsService = new TicketsService(deps.db, bus, automationService);
  const messagesService = new MessagesService(deps.db, bus);
  const attachmentsService = new AttachmentsService(deps.db, deps.storage);
  const slaService = new SlaService(deps.db);
  const reportsService = new ReportsService(deps.db);
  const notificationsService = new NotificationsService(deps.db, bus);
  notificationsService.register();
  new TicketEmails(deps.db, bus, deps.mailer, env.APP_URL, deps.logger).register();
  deps.onServices?.({ automation: automationService });
  const auth = authenticate(env);
  const rateLimit = env.NODE_ENV !== 'test';

  const api = express.Router();
  api.use(docsRoutes(deps.version));
  api.use(healthRoutes({ checkDb: deps.checkDb, version: deps.version }));
  api.use(
    authRoutes({
      service: authService,
      authenticate: auth,
      secureCookies: env.NODE_ENV === 'production',
      rateLimit,
    }),
  );
  api.use(
    settingsRoutes({
      db: deps.db,
      attachmentsEnabled: deps.storage !== null,
      authenticate: auth,
    }),
  );
  api.use(usersRoutes(usersService, auth));
  api.use(organizationRoutes(organizationService, auth));
  api.use(ticketsRoutes(ticketsService, auth));
  api.use(messagesRoutes(messagesService, auth));
  api.use(
    attachmentsRoutes(attachmentsService, auth, authRateLimit({ enabled: rateLimit }, 60, 10)),
  );
  api.use(notificationsRoutes(notificationsService, auth));
  api.use(customersRoutes(customersService, auth));
  api.use(catalogRoutes(catalogService, auth));
  api.use(cannedRoutes(new CannedService(deps.db), auth));
  api.use(slaRoutes(slaService, auth));
  api.use(automationRoutes(automationService, auth));
  api.use(reportsRoutes(reportsService, auth));
  app.use(API_PREFIX, api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
