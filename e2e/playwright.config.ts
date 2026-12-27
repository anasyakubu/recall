import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

/** Tests start their own servers. Set E2E_URL to use ones that already run, as the screenshot script does. */
const url = process.env.E2E_URL, installed = '/opt/pw-browsers/chromium';
export default defineConfig({
  testDir: 'tests', reporter: 'list', workers: 3, fullyParallel: true, timeout: 45_000, expect: { timeout: 10_000 },
  use: { actionTimeout: 10_000, navigationTimeout: 15_000, baseURL: url ?? 'http://localhost:5273', viewport: { width: 1280, height: 800 }, ...(existsSync(installed) ? { launchOptions: { executablePath: installed } } : {}) },
  ...(url ? {} : { webServer: { command: 'node stack.mjs', url: 'http://localhost:5273/api/health', timeout: 60_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 } } }),
});
