import { resolve } from 'node:path';
import base from '../playwright.config';

/** Budgets are measured on the same clean production build as the tests, one page at a time. */
export default { ...base, testDir: '.', testMatch: 'metrics.spec.ts', workers: 1, webServer: { ...(base.webServer as object), command: `node ${resolve(import.meta.dirname, '../stack.mjs')}` } as typeof base.webServer };
