import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const core = resolve(import.meta.dirname, 'packages/core/src');
/** Server tests load core from source, so that they and their helpers share one copy of it. */
const alias = [{ find: '@recall/core/jobs', replacement: `${core}/jobs.ts` }, { find: '@recall/core', replacement: `${core}/index.ts` }];
const project = (name: string, root: string, extra: object = {}) => ({ resolve: { alias }, test: { name, root, include: ['test/**/*.test.{ts,tsx}'], ...extra } });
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
