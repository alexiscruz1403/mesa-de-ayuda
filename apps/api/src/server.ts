import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app';
import { parseEnv, readAppVersion } from './config/env';
import { createPrisma } from './db/prisma';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { EventBus } from './lib/event-bus';
import { createStorage } from './lib/storage';
import { createRealtime } from './realtime/socket';

/** One Node process: Express and Socket.IO (and the jobs of stage 4) share this http.Server. */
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
  const app = createApp({
    bus,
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

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    // Closing Socket.IO also closes the http.Server.
    void realtime.close().finally(() => {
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
