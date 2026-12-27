import { api } from '../lib/api';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
export async function pushState(): Promise<'on' | 'off' | 'blocked' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ? 'on' : 'off';
}
/** Asks for permission, so only call it from a tap on the reminder switch. Returns why it did not work, or an empty string. */
export async function enablePush(): Promise<string> {
  if (!pushSupported()) return 'This browser cannot show notifications.';
  const { key } = await api<{ key: string | null }>('/push/key');
  if (!key) return 'Notifications are not set up on this copy of Recall. Use email instead.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Your browser is blocking notifications from Recall. Allow them in the site settings, then try again.';
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'Notifications work once the app is installed or opened from its published address.';
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
  const { endpoint, keys } = sub.toJSON();
  await api('/push/subscriptions', { body: { endpoint, keys } });
  return '';
}
export async function disablePush() {
  const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
  if (!sub) return;
  await api('/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe();
}
