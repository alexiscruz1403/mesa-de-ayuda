import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { Cache } from '../../lib/cache';
import type { EventBus } from '../../lib/event-bus';
import type { ObjectStorage } from '../../lib/storage';
import type { LiveSockets } from '../../realtime/socket';
import type { AutomationService } from '../automation/automation.service';
import type { MessagesService } from '../messages/messages.service';
import { TicketsService } from '../tickets/tickets.service';
import { PresenceService } from '../users/presence.service';
import { DemoPresence } from './demo-presence';
import { DemoReset } from './demo-reset';
import { DemoRunner } from './demo-runner';
import { DemoSimulator } from './demo-simulator';

export { DemoMailer } from './demo-mailer';

/** The live demo (`DEMO_MODE=true`): other people working and a fresh start every midnight. */
export function createDemo(deps: {
  db: Db;
  bus: EventBus;
  cache: Cache;
  storage: ObjectStorage | null;
  logger: Logger;
  live: LiveSockets;
  automation: AutomationService;
  messages: MessagesService;
}): DemoRunner {
  const { db, bus, live, logger, messages } = deps;
  return new DemoRunner(
    new DemoReset(deps),
    new DemoSimulator({
      db,
      // Without the AI: its quota is for the visitors.
      tickets: new TicketsService(db, bus, deps.automation),
      messages,
      presence: new DemoPresence(db, new PresenceService(db, bus), live),
      live,
      logger,
    }),
    logger,
  );
}
