import pino from 'pino';
import { createApp, type AppDeps } from '../src/app';

/** App with silent logs and a healthy database unless overridden. */
export function testApp(overrides: Partial<AppDeps> = {}) {
  return createApp({
    env: { WEB_ORIGIN: 'http://localhost:3002' },
    logger: pino({ level: 'silent' }),
    checkDb: async () => true,
    storage: null,
    version: '0.0.0-test',
    ...overrides,
  });
}
