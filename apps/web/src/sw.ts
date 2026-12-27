/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Every address opens the app from this device first, so a cold start needs no network. API calls are never cached.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

self.addEventListener('message', (e) => { if ((e.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', (e) => {
  let d = { title: 'Recall', body: 'You have cards to review.', url: '/review' };
  try { d = { ...d, ...(e.data?.json() as Partial<typeof d>) }; } catch { /* show the general message */ }
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: '/icons/192.png', badge: '/icons/badge.png', tag: 'recall-reminder', data: { url: d.url } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Only ever opens a page of this app.
  const target = new URL(String((e.notification.data as { url?: string } | null)?.url ?? '/review'), self.location.origin);
  const url = target.origin === self.location.origin ? target.href : `${self.location.origin}/review`;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (all) => { const open = all[0]; if (open) { await open.focus(); await open.navigate(url); } else await self.clients.openWindow(url); }));
});
