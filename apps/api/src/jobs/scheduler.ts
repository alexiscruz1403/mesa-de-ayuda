import cron, { type ScheduledTask } from 'node-cron';
import type { Logger } from 'pino';

export interface Job {
  name: string;
  /** Cron expression, e.g. `* * * * *` (every minute). */
  schedule: string;
  run: () => Promise<unknown>;
}

/**
 * Background jobs of SPEC §5.5 and §5.6 (SLA check, assignment queue, auto-close). They live in the API process,
 * next to Express and Socket.IO. A run never overlaps the previous one, and a failure is logged and
 * waits for the next tick. Tests call the job functions directly instead.
 */
export function startJobs(jobs: Job[], logger: Logger): { stop: () => Promise<void> } {
  const tasks: ScheduledTask[] = jobs.map((job) =>
    cron.schedule(
      job.schedule,
      async () => {
        try {
          const result = await job.run();
          logger.debug({ job: job.name, result }, 'Job finished');
        } catch (error) {
          logger.error({ err: error, job: job.name }, 'Job failed');
        }
      },
      { name: job.name, noOverlap: true },
    ),
  );
  logger.info({ jobs: jobs.map((job) => job.name) }, 'Jobs scheduled');
  return {
    stop: async () => {
      await Promise.all(tasks.map((task) => task.stop()));
    },
  };
}
