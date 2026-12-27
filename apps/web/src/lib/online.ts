import { useSyncExternalStore } from 'react';

export function useOnline(): boolean {
  return useSyncExternalStore((f) => { window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); }; }, () => navigator.onLine);
}
