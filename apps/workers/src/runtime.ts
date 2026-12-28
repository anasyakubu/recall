import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { connectDb, createServices, loadEnv, type QueueMessage, type Services } from '@recall/core';
import type { SQSBatchResponse, SQSEvent } from 'aws-lambda';

let ready: Promise<Services> | null = null;
/** Reads secrets once per container, straight into memory. They are never written to disk or logged. */
async function start(): Promise<Services> {
  if (process.env.SECRET_ARN) {
    const out = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: process.env.SECRET_ARN }));
    const values = JSON.parse(out.SecretString ?? '{}') as Record<string, string>;
    for (const [k, v] of Object.entries(values)) if (v && !process.env[k]) process.env[k] = v;
  }
  const s = createServices(loadEnv());
  await connectDb(s.env.MONGODB_URI, s.env.MONGODB_DB);
  return s;
}
export function services(): Promise<Services> {
  ready ??= start().catch((e: unknown) => { ready = null; throw e; });
  return ready;
}
/** For tests. */
export const useServices = (s: Services | null) => { ready = s && Promise.resolve(s); };

/** Reports each failed message on its own, so that one bad message does not repeat the whole batch. */
export async function eachMessage(event: SQSEvent, s: Services, run: (m: QueueMessage) => Promise<void>): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchResponse['batchItemFailures'] = [];
  await Promise.all(event.Records.map(async (r) => {
    try { await run(JSON.parse(r.body) as QueueMessage); }
    catch (err) { s.log.warn({ err, messageId: r.messageId, receives: r.attributes.ApproximateReceiveCount }, 'message will be tried again'); batchItemFailures.push({ itemIdentifier: r.messageId }); }
  }));
  return { batchItemFailures };
}
