import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import { awsConfig } from './aws.js';

export type QueueMessage = { type: 'job'; jobId: string } | { type: 'reminder'; userId: string; date: string; channel: 'email' | 'push' };
export interface Queue { send(message: QueueMessage, o?: { delaySeconds?: number }): Promise<void> }

export class SqsQueue implements Queue {
  private sqs: SQSClient;
  constructor(private env: Env, client?: SQSClient) { this.sqs = client ?? new SQSClient(awsConfig(env)); }
  async send(message: QueueMessage, { delaySeconds = 0 } = {}) {
    const url = message.type === 'reminder' ? this.env.REMINDERS_QUEUE_URL : this.env.JOBS_QUEUE_URL;
    if (!url) throw new Error(`No queue is configured for ${message.type} messages`);
    await this.sqs.send(new SendMessageCommand({ QueueUrl: url, MessageBody: JSON.stringify(message), DelaySeconds: delaySeconds }));
  }
}

/** Development only. Runs messages in this process, with the same retry behaviour as SQS. */
export class LocalQueue implements Queue {
  handler: ((m: QueueMessage) => Promise<void>) | null = null;
  private active = new Set<Promise<void>>();
  constructor(private log: Logger, private retryDelayMs = 1000) {}
  async send(message: QueueMessage, { delaySeconds = 0 } = {}) {
    const run = async (attempt: number): Promise<void> => {
      await new Promise((r) => setTimeout(r, attempt === 1 ? delaySeconds * 1000 : this.retryDelayMs * attempt));
      try { await this.handler?.(message); }
      catch (err) {
        this.log.warn({ err, attempt, type: message.type }, 'local queue: message failed');
        if (attempt < 5) await run(attempt + 1);
      }
    };
    const p = run(1).finally(() => this.active.delete(p));
    this.active.add(p);
  }
  /** Waits until every message has been handled. For tests and scripts. */
  async drain() { while (this.active.size) await Promise.all(this.active); }
}
