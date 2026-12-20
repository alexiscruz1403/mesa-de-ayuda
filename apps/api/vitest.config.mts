import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    // Applies the migrations to helpdesk_test once before the run.
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/setup-env.ts'],
    // Integration tests share helpdesk_test and truncate it: run files one after another.
    fileParallelism: false,
  },
});
