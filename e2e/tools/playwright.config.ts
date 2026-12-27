import base from '../playwright.config';

/** Tools need `pnpm dev` and `pnpm seed`. They look at the app and do not test it. */
export default { ...base, testDir: '.', webServer: undefined, use: { ...base.use, baseURL: process.env.E2E_URL ?? 'http://localhost:5173' } };
