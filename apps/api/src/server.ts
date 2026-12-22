import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app';
import { parseEnv, readAppVersion } from './config/env';
import { createPrisma } from './db/prisma';
import { createAiClient } from './lib/ai';
import { createInboundMail } from './lib/inbound-mail';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { Cache } from './lib/cache';
import { EventBus } from './lib/event-bus';
import { createStorage } from './lib/storage';
import { startJobs } from './jobs/scheduler';
import type { AutomationService } from './modules/automation/automation.service';
import type { InboundService } from './modules/inbound/inbound.service';
import { runSlaCheck } from './modules/sla/sla.job';
import { runAutoClose } from './modules/tickets/auto-close.job';
import { createRealtime } from './realtime/socket';

/** One Node process: Express, Socket.IO and the background jobs share this http.Server. */
async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const logger = createLogger(env);
  const prisma = createPrisma(env.DATABASE_URL);
  const storage = createStorage(env);
  if (!storage) logger.warn('R2 is not configured: attachments are disabled');
  const mailer = createMailer(env, logger);
  if (mailer.kind !== 'resend') {
    logger.warn('RESEND_API_KEY is empty: emails are written to the log instead of being sent');
  }

  const ai = createAiClient(env);
  if (!ai) logger.warn('GEMINI_API_KEY is empty: the AI features are disabled');
  const inboundMail = createInboundMail(env);
  if (!inboundMail) logger.warn('Inbound email is not configured: no tickets by email');

  if (!env.REDIS_URL) logger.warn('REDIS_URL is empty: reads are not cached');
  const cache = new Cache(env.REDIS_URL, logger);

  const bus = new EventBus(logger);
  let automation: AutomationService | undefined;
  let inbound: InboundService | null = null;
  const app = createApp({
    bus,
    cache,
    onServices: (services) => {
      automation = services.automation;
      inbound = services.inbound;
    },
    env,
    logger,
    db: prisma,
    mailer,
    storage,
    ai,
    inboundMail,
    version: readAppVersion(),
    checkDb: async () => {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
  });

  const server = createServer(app);
  const realtime = createRealtime({
    httpServer: server,
    db: prisma,
    bus,
    logger,
    tokens: env,
    origins: env.WEB_ORIGIN,
  });
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));
  const jobs = startJobs(
    [
      { name: 'sla-check', schedule: '* * * * *', run: () => runSlaCheck(prisma, bus) },
      {
        name: 'assignment-queue',
        schedule: '* * * * *',
        run: async () => automation?.drainQueue(),
      },
      {
        name: 'inbound-email',
        schedule: '* * * * *',
        run: async () => inbound?.processPending(),
      },
      // RF-17: hourly is enough for a limit counted in days.
      { name: 'auto-close', schedule: '0 * * * *', run: () => runAutoClose(prisma, bus) },
    ],
    logger,
  );

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    // Closing Socket.IO also closes the http.Server.
    void jobs
      .stop()
      .then(() => realtime.close())
      .finally(() => {
        cache.close();
        void prisma.$disconnect().finally(() => process.exit(0));
      });
    // Do not hang forever on open keep-alive connections.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
