import type { Logger } from 'pino';
import type { DemoReset } from './demo-reset';
import type { DemoSimulator } from './demo-simulator';

const TICK_MS = 15_000;
/** After an error (the database restarting, for example) there is no rush. */
const RETRY_MS = 60_000;
/** A pause of the process does not turn into an avalanche of tickets. */
const MAX_ELAPSED_MS = 60_000;

/** Runs the demo: each cycle starts when the previous one is over, so they never overlap. */
export class DemoRunner {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> = Promise.resolve();
  private stopped = false;
  private previous: number | null = null;

  constructor(
    private readonly reset: Pick<DemoReset, 'check'>,
    private readonly simulator: Pick<DemoSimulator, 'tick'>,
    private readonly logger: Logger,
  ) {}

  start(delay = 0): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.cycle();
    }, delay);
  }

  /** Waits for the cycle in progress. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private async cycle(): Promise<void> {
    let wait = TICK_MS;
    try {
      const now = new Date();
      const elapsed = this.previous === null ? TICK_MS : now.getTime() - this.previous;
      this.previous = now.getTime();
      await this.reset.check(now);
      if (!this.stopped) await this.simulator.tick(new Date(), Math.min(elapsed, MAX_ELAPSED_MS));
    } catch (error) {
      this.logger.error({ err: error }, 'Demo cycle failed');
      wait = RETRY_MS;
    }
    this.start(wait);
  }
}
