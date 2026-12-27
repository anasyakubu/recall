import { sendNotification } from 'web-push';
import type { Env } from '../env.js';

export interface PushTarget { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PushSender { send(to: PushTarget, payload: { title: string; body: string; url: string }): Promise<'sent' | 'gone'> }

export class WebPushSender implements PushSender {
  constructor(private env: Env) {}
  async send(to: PushTarget, payload: object) {
    try {
      await sendNotification(to, JSON.stringify(payload), {
        TTL: 3 * 3600, urgency: 'normal', topic: 'review-reminder',
        vapidDetails: { subject: this.env.VAPID_SUBJECT!, publicKey: this.env.VAPID_PUBLIC_KEY!, privateKey: this.env.VAPID_PRIVATE_KEY! },
      });
      return 'sent' as const;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone' as const;
      throw e;
    }
  }
}
export class LocalPushSender implements PushSender {
  sent: { to: PushTarget; payload: object }[] = [];
  async send(to: PushTarget, payload: object) { this.sent.push({ to, payload }); return 'sent' as const; }
}
