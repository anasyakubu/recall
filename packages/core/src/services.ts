import { createAI, type AIService } from './ai/service.js';
import { LocalMailer, SesMailer, type Mailer } from './drivers/mail.js';
import { LocalRecognizer, TextractRecognizer, type TextRecognizer } from './drivers/ocr.js';
import { LocalPushSender, WebPushSender, type PushSender } from './drivers/push.js';
import { LocalQueue, SqsQueue, type Queue } from './drivers/queue.js';
import { LocalStorage, S3Storage, type Storage } from './drivers/storage.js';
import type { Env } from './env.js';
import { createLogger, type Logger } from './logger.js';

export interface Services { env: Env; log: Logger; storage: Storage; mailer: Mailer; queue: Queue; ocr: TextRecognizer; push: PushSender | null; ai: AIService }

/** The only place that knows which drivers exist. */
export function createServices(env: Env, overrides: Partial<Services> = {}): Services {
  const log = overrides.log ?? createLogger(env.LOG_LEVEL);
  return {
    env, log,
    storage: overrides.storage ?? (env.STORAGE_DRIVER === 's3' ? new S3Storage(env) : new LocalStorage(env)),
    mailer: overrides.mailer ?? (env.MAIL_DRIVER === 'ses' ? new SesMailer(env) : new LocalMailer(env)),
    queue: overrides.queue ?? (env.QUEUE_DRIVER === 'sqs' ? new SqsQueue(env) : new LocalQueue(log)),
    ocr: overrides.ocr ?? (env.OCR_DRIVER === 'textract' ? new TextractRecognizer(env) : new LocalRecognizer(env)),
    push: overrides.push !== undefined ? overrides.push : env.PUSH_DRIVER === 'webpush' ? new WebPushSender(env) : env.PUSH_DRIVER === 'local' ? new LocalPushSender() : null,
    ai: overrides.ai ?? createAI(env, log),
  };
}
