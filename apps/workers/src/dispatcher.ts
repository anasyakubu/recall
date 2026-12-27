import { dispatchReminders, sweepStuck } from '@recall/core';
import { services } from './runtime.js';

/** EventBridge Scheduler calls this every 15 minutes. */
export async function handler(): Promise<{ queued: number }> {
  const s = await services();
  const queued = await dispatchReminders(s);
  await sweepStuck();
  s.log.info({ queued }, 'reminders dispatched');
  return { queued };
}
