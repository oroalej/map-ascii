import { defineConfig } from 'vitest/config';

const ci = !!process.env.CI;

export default defineConfig({
  test: {
    projects: [
      'packages/*',
      'apps/web',
      { test: { name: 'scripts', environment: 'node', include: ['scripts/**/*.test.ts'] } },
    ],
    // Several agent sessions share one machine locally; CI runners don't.
    maxWorkers: ci ? undefined : 4,
    // The annotations of failed tests tell the weekly check which ones are flaky (ci-health.ts).
    reporters: ci ? ['default', 'github-actions', './scripts/test-budget.ts'] : ['default'],
  },
});
