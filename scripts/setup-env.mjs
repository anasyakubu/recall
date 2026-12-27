/** Creates apps/*\/.env for local work from .env.example, with fresh random secrets. Existing files are left alone. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
for (const app of ['api', 'web']) {
  const to = `apps/${app}/.env`;
  if (existsSync(to)) continue;
  writeFileSync(to, readFileSync(`apps/${app}/.env.example`, 'utf8').replace(/^(\w+_SECRET)=$/gm, (_, k) => `${k}=${randomBytes(32).toString('hex')}`), { mode: 0o600 });
  console.log(`Created ${to}`);
}
