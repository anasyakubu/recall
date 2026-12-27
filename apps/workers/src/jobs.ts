import { handleMessage } from '@recall/core/jobs';
import type { Context, SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { eachMessage, services } from './runtime.js';

/** Reading files, generating study items, deleting accounts, and sending reminders. */
export async function handler(event: SQSEvent, context: Pick<Context, 'getRemainingTimeInMillis'>): Promise<SQSBatchResponse> {
  const s = await services();
  return eachMessage(event, s, (m) => handleMessage(s, m, { remainingMs: () => context.getRemainingTimeInMillis() }));
}
