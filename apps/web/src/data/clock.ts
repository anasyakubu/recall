/** Corrects for a device clock that is clearly wrong, so its edits and reviews sort sensibly against other devices. */
let offset = 0;
try { offset = Number(localStorage.getItem('recall:clock')) || 0; } catch { /* use the device clock */ }
export function noteServerTime(serverTime: number) {
  const diff = serverTime - Date.now();
  offset = Math.abs(diff) > 60_000 ? diff : 0;
  try { localStorage.setItem('recall:clock', String(offset)); } catch { /* only used until reload */ }
}
export const now = () => Date.now() + offset;
