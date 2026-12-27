import { defineConfig } from 'vitest/config';
const project = (name: string, root: string, extra: object = {}) => ({ test: { name, root, include: ['test/**/*.test.{ts,tsx}'], ...extra } });
export default defineConfig({
  test: {
    globalSetup: ['packages/core/test/setup-db.ts'],
    projects: [
      project('shared', 'packages/shared'),
      project('core', 'packages/core', { testTimeout: 60_000, hookTimeout: 60_000 }),
      project('api', 'apps/api', { testTimeout: 60_000, hookTimeout: 60_000 }),
      project('workers', 'apps/workers', { testTimeout: 60_000, hookTimeout: 60_000 }),
      project('web', 'apps/web', { environment: 'jsdom', setupFiles: ['test/setup.ts'] }),
      project('infra', 'infra', { testTimeout: 120_000, hookTimeout: 120_000 }),
    ],
  },
});
