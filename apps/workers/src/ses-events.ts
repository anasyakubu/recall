import { handleSesEvent } from '@recall/core';
import type { SNSEvent } from 'aws-lambda';
import { services } from './runtime.js';

export async function handler(event: SNSEvent): Promise<void> {
  await services();
  for (const r of event.Records) await handleSesEvent(JSON.parse(r.Sns.Message) as Parameters<typeof handleSesEvent>[0]);
}
