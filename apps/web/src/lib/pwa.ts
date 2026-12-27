import { toast } from '../ui/toast';
/** Keeps the app available offline, and lets the user choose when to move to a new version. */
export async function registerPwa() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  const update = registerSW({ onNeedRefresh() { toast({ text: 'A new version of Recall is ready.', tone: 'plain', sticky: true, action: { label: 'Reload', run: () => { void update(true); } } }); } });
}
interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let install: InstallEvent | null = null;
const waiting = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e as InstallEvent; waiting.forEach((f) => f()); });
export const onInstallable = (f: () => void) => { waiting.add(f); return () => { waiting.delete(f); }; };
export const canInstall = () => install !== null;
export async function installApp() { const e = install; if (!e) return; install = null; await e.prompt(); waiting.forEach((f) => f()); }
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
