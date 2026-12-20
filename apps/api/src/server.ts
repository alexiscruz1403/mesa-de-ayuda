import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app';
import { parseEnv, readAppVersion } from './config/env';
import { createPrisma } from './db/prisma';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { createStorage } from './lib/storage';

/** One Node process: Express now; Socket.IO (stage 3) and jobs (stage 4) share this http.Server. */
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

  const app = createApp({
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
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    server.close(() => {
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
