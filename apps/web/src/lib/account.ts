import { deleteDb, deleteOtherDbs, openDb } from '../data/db';
import { queries } from '../data/queries';
import { dropUploads } from '../data/uploads';
import { authPost, forgetToken } from './api';
import { forgetUser, useSession } from './session';
import type { SessionResponse } from '@recall/shared';
import { startSession } from './api';

/** Opens this person's data and removes anything left by someone else on this device. */
export async function enter(s: SessionResponse) {
  startSession(s);
  queries.clear();
  openDb(s.user.id);
  await deleteOtherDbs(s.user.id);
}
/** Ends the session and removes everything of this person from the device, also when the server cannot be reached. */
export async function leave({ remote = true } = {}) {
  const id = useSession.getState().user?.id;
  if (remote) await Promise.race([authPost('signout').catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  if ('serviceWorker' in navigator) await navigator.serviceWorker.getRegistration().then(async (r) => (await r?.pushManager?.getSubscription())?.unsubscribe()).catch(() => undefined);
  dropUploads(); forgetToken(); queries.clear(); forgetUser();
  if (id) await deleteDb(id);
}
