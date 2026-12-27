import type { SessionUser } from '@recall/shared';
import { create } from 'zustand';

/**
 * Who is signed in on this device. Only the ID and address are kept, so that a cold start without a network can open the right local database.
 * `ended` means the server closed the session while local data is still here.
 */
interface Session { user: SessionUser | null; ended: boolean }
const KEY = 'recall:user';
function load(): Session {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { user: SessionUser; ended: boolean } | null; if (v?.user?.id) return { user: v.user, ended: v.ended }; } catch { /* start signed out */ }
  return { user: null, ended: false };
}
export const useSession = create<Session>(load);
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('recall-session');

function save(s: Session) {
  try { if (s.user) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode: the session lives until the tab closes */ }
  useSession.setState(s);
}
export function rememberUser(user: SessionUser) {
  const before = useSession.getState();
  save({ user, ended: false });
  if (before.user?.id !== user.id) channel?.postMessage('changed');
}
export const endSession = () => { const { user } = useSession.getState(); if (user) save({ user, ended: true }); };
export function forgetUser() { save({ user: null, ended: false }); channel?.postMessage('changed'); }
/** Another tab signed in or out: start again as that person rather than show the wrong data. */
channel?.addEventListener('message', () => { const now = load(); if (now.user?.id !== useSession.getState().user?.id) location.assign(now.user ? '/today' : '/'); });
