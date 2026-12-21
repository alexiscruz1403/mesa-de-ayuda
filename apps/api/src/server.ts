import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app';
import { parseEnv, readAppVersion } from './config/env';
import { createPrisma } from './db/prisma';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { EventBus } from './lib/event-bus';
import { createStorage } from './lib/storage';
import { startJobs } from './jobs/scheduler';
import type { AutomationService } from './modules/automation/automation.service';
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

  const bus = new EventBus(logger);
  let automation: AutomationService | undefined;
  const app = createApp({
    bus,
    onServices: (services) => {
      automation = services.automation;
    },
    env,
    logger,
    db: prisma,
    mailer,
    storage,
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
