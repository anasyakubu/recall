import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import type { Env } from '../env.js';
import { awsConfig } from './aws.js';

export interface Mail { to: string; subject: string; text: string; html: string; headers?: Record<string, string> }
export interface Mailer { send(mail: Mail): Promise<void> }

export class SesMailer implements Mailer {
  private ses: SESv2Client;
  constructor(private env: Env, client?: SESv2Client) { this.ses = client ?? new SESv2Client(awsConfig(env)); }
  async send(m: Mail) {
    const utf8 = (Data: string) => ({ Data, Charset: 'UTF-8' });
    await this.ses.send(new SendEmailCommand({
      FromEmailAddress: this.env.MAIL_FROM, Destination: { ToAddresses: [m.to] }, ConfigurationSetName: this.env.SES_CONFIGURATION_SET,
      Content: { Simple: { Subject: utf8(m.subject), Body: { Text: utf8(m.text), Html: utf8(m.html) }, Headers: Object.entries(m.headers ?? {}).map(([Name, Value]) => ({ Name, Value })) } },
    }));
  }
}

/** Development only. Each message becomes a JSON file, and its text is printed so links can be followed. */
export class LocalMailer implements Mailer {
  readonly dir: string;
  private n = 0;
  constructor(env: Env, private print = env.LOG_LEVEL !== 'silent') { this.dir = resolve(env.LOCAL_DIR, 'mail'); }
  async send(m: Mail) {
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${Date.now()}-${process.pid}-${String(this.n++).padStart(4, '0')}.json`), JSON.stringify(m, null, 2));
    if (this.print) process.stdout.write(`\n--- Email to ${m.to}: ${m.subject}\n${m.text}\n---\n\n`);
  }
}
