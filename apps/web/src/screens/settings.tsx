import { inQuietHours, nextReminder, parseTime, plural, type Settings as Values } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import type { Icon } from '@phosphor-icons/react';
import { SyncStatus, useLeave } from '../app/shell';
import { useTitle } from '../app/root';
import { now } from '../data/clock';
import { db, getMeta, setMeta } from '../data/db';
import { useDecks, useOnline, useSettings } from '../data/hooks';
import { disablePush, enablePush, pushState } from '../data/push';
import { saveSettings } from '../data/store';
import { ApiError, authPost, call, messageOf, startSession } from '../lib/api';
import { leave } from '../lib/account';
import { cx } from '../lib/cx';
import { fileSize, saveFile } from '../lib/format';
import { canInstall, installApp, isIos, isStandalone, onInstallable } from '../lib/pwa';
import { useSession } from '../lib/session';
import { Cards, Download, Image, Next, Offline, SignOut, Today, Trash, User } from '../ui/icons';
import { Button, ButtonLink, Choices, Confirm, Dialog, Field, Loading, Note, PageHead, Select, Switch } from '../ui/kit';
import { toast } from '../ui/toast';
import { ZoneSelect } from './onboarding';
import type { SessionResponse } from '@recall/shared';

const SECTIONS: { id: string; label: string; note: string; icon: Icon; body: (p: { s: Values }) => ReactNode }[] = [
  { id: 'profile', label: 'Profile', note: 'Name, email, password', icon: User, body: Profile }, { id: 'study', label: 'Study', note: 'Goal, limits, time zone', icon: Cards, body: Study }, { id: 'reminders', label: 'Reminders', note: 'When and how', icon: Today, body: Reminders },
  { id: 'offline', label: 'Offline storage', note: 'What is kept on this device', icon: Offline, body: OfflineStorage }, { id: 'appearance', label: 'Appearance', note: 'Light or dark', icon: Image, body: Appearance }, { id: 'data', label: 'Your data', note: 'Export, sign out, delete', icon: Download, body: Data },
];

/** Desktop shows the list beside the open section. A phone shows one at a time. */
export default function Settings() {
  const { section } = useParams(), s = useSettings(), open = SECTIONS.find((x) => x.id === section);
  useTitle(open ? `${open.label}, Settings` : 'Settings');
  if (!s) return <Loading />;
  const shown = open ?? SECTIONS[0]!, Body = shown.body;
  return (
    <div className="page">
      <div className={cx(open && 'max-md:hidden')}><PageHead title="Settings" /></div>
      <div className="grid gap-x-16 md:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className={cx(open && 'max-md:hidden')}><ul className="max-md:divide-y max-md:divide-line max-md:border-y max-md:border-line md:space-y-1">{SECTIONS.map((x) => <li key={x.id}><NavLink to={`/settings/${x.id}`} className={cx('flex min-h-16 items-center gap-4 font-semibold md:min-h-11 md:rounded-full md:px-4', x.id === shown.id ? 'md:bg-ink md:text-on-ink' : 'md:text-ink-2 md:hover:bg-sunken')}><x.icon size={22} aria-hidden className="md:hidden" /><span className="min-w-0 flex-1">{x.label}<span className="block text-sm font-normal text-ink-2 md:hidden">{x.note}</span></span><Next size={18} aria-hidden className="text-ink-3 md:hidden" /></NavLink></li>)}</ul></nav>
        <div className={cx('min-w-0 max-w-xl', !open && 'max-md:hidden')}><div className="md:hidden"><PageHead title={shown.label} back={{ to: '/settings', label: 'Settings' }} /></div><h2 className="t-h2 mb-6 max-md:hidden">{shown.label}</h2><div className="space-y-8"><Body key={shown.id} s={s} /></div></div>
      </div>
    </div>
  );
}
/** Saves on its own, a moment after the last change. */
function useDraft<K extends keyof Values>(s: Values, key: K, ok: (v: Values[K]) => boolean = () => true) {
  const [v, set] = useState(s[key]), saved = JSON.stringify(s[key]);
  useEffect(() => { set(JSON.parse(saved) as Values[K]); }, [saved]);
  useEffect(() => { if (JSON.stringify(v) === saved || !ok(v)) return; const t = setTimeout(() => { void saveSettings({ [key]: v }); }, 500); return () => clearTimeout(t); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change by the user should save
  return [v, set] as const;
}
function NumberField({ s, k, label, hint, min, max }: { s: Values; k: 'dailyGoal' | 'newPerDay' | 'maxReviews'; label: string; hint: string; min: number; max: number }) {
  const [text, setText] = useState(String(s[k])), n = Number(text), ok = text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
  useEffect(() => { setText(String(s[k])); }, [s, k]);
  useEffect(() => { if (!ok || n === s[k]) return; const t = setTimeout(() => { void saveSettings({ [k]: n }); }, 500); return () => clearTimeout(t); }, [n, ok, s, k]);
  return <Field label={label} hint={hint} type="number" inputMode="numeric" min={min} max={max} value={text} error={ok ? undefined : `Use a whole number from ${min} to ${max}`} onChange={(e) => setText(e.target.value)} />;
}

function Profile({ s }: { s: Values }) {
  const user = useSession((x) => x.user)!, online = useOnline(), [name, setName] = useDraft(s, 'name'), [studying, setStudying] = useDraft(s, 'studying'), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<{ current?: string; password?: string; all?: string }>({});
  return <>
    {!user.emailDeliverable && <Note tone="error">Email to {user.email} bounced or was marked as unwanted, so Recall stopped sending to it.</Note>}
    <Field label="Name" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} hint="Used in reminder emails." />
    <Field label="Studying" value={studying} maxLength={120} onChange={(e) => setStudying(e.target.value)} />
    <Field label="Email" value={user.email} readOnly />
    <div><h3 className="t-h3 mb-3">Password</h3><Button variant="line" disabled={!online} onClick={() => { setError({}); setOpen(true); }}>Change password</Button></div>
    <Dialog open={open} onClose={() => setOpen(false)} title="Change password">
      <form className="space-y-5" onSubmit={async (e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError({});
        try { startSession(await authPost<SessionResponse>('password', { current: f.get('current'), password: f.get('password') }, true)); setOpen(false); toast({ text: 'Password changed. Other devices are signed out.' }); }
        catch (x) { setError(x instanceof ApiError && x.code === 'bad_password' ? { current: x.message } : x instanceof ApiError && Object.keys(x.fields).length ? x.fields : { all: messageOf(x) }); } finally { setBusy(false); }
      }}>{error.all && <Note tone="error">{error.all}</Note>}<input type="email" autoComplete="username" value={user.email} readOnly hidden />
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required error={error.current} /><Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="At least 10 characters" error={error.password} /><Button type="submit" full busy={busy}>Change password</Button></form>
    </Dialog>
  </>;
}
function Study({ s }: { s: Values }) {
  const [zone, setZone] = useDraft(s, 'timezone'), [r, setR] = useDraft(s, 'retention');
  return <>
    <NumberField s={s} k="dailyGoal" label="Reviews a day you aim for" hint="Your streak grows on every day you review at least one card." min={1} max={1000} />
    <NumberField s={s} k="newPerDay" label="New cards a day" hint="Each new card adds about ten reviews over the next months." min={0} max={500} />
    <NumberField s={s} k="maxReviews" label="Most reviews a day" hint="The rest wait until tomorrow." min={1} max={5000} />
    <div><label htmlFor="retention" className="flex justify-between text-sm font-semibold"><span>How much you want to remember</span><span className="tabular-nums">{Math.round(r * 100)}%</span></label><input id="retention" type="range" min={0.7} max={0.97} step={0.01} value={r} onChange={(e) => setR(Math.round(Number(e.target.value) * 100) / 100)} aria-describedby="retention-hint" className="mt-3 h-6 w-full accent-ink" /><p id="retention-hint" className="mt-1.5 text-sm text-ink-2">{r > 0.94 ? 'High. Expect many more reviews.' : r < 0.82 ? 'Low. Fewer reviews, and more cards forgotten.' : 'A good balance. 90% suits most people.'} It applies from your next rating on.</p></div>
    <ZoneSelect value={zone} onChange={setZone} />
    <Select label="A new day starts at" value={s.dayRollover} hint="Reviews after midnight still count for the day before." onChange={(e) => { void saveSettings({ dayRollover: Number(e.target.value) }); }}>{Array.from({ length: 13 }, (_, h) => <option key={h} value={h}>{h === 0 ? 'Midnight' : h === 12 ? '12:00 noon' : `${h}:00 AM`}</option>)}</Select>
  </>;
}
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const;
function Reminders({ s }: { s: Values }) {
  const [r, set] = useDraft(s, 'reminders'), online = useOnline(), user = useSession((x) => x.user)!, [state, setState] = useState<Awaited<ReturnType<typeof pushState>>>('off'), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { void pushState().then(setState); }, []);
  const push = r.channels.includes('push'), needsHome = isIos() && !isStandalone();
  const email = (on: boolean) => set({ ...r, channels: on ? [...r.channels, 'email'] : r.channels.filter((c) => c !== 'email') });
  const togglePush = async (on: boolean) => {
    setProblem(''); setBusy(true);
    try {
      if (on) { const why = await enablePush(); if (why) { setProblem(why); return; } set({ ...r, channels: [...new Set([...r.channels, 'push' as const])] }); }
      else { await disablePush(); set({ ...r, channels: r.channels.filter((c) => c !== 'push') }); }
    } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); void pushState().then(setState); }
  };
  const next = nextReminder(r, s.timezone, now()), quiet = inQuietHours(parseTime(r.time), r.quietStart, r.quietEnd);
  return <>
    <Switch label="Remind me to study" hint="Only on days when cards are due and your goal is not met." checked={r.enabled} onChange={(enabled) => set({ ...r, enabled })} />
    {r.enabled && <>
      <fieldset className="space-y-5 rounded-block bg-sunken p-5 md:p-6"><legend className="sr-only">How</legend>
        <Switch label="Email" hint={user.emailDeliverable ? user.email : 'Email to your address bounced, so it is paused'} checked={r.channels.includes('email')} onChange={email} />
        <Switch label="Notification" disabled={busy || !online || needsHome || state === 'unsupported'} checked={push && state === 'on'} onChange={(on) => { void togglePush(on); }} hint={needsHome ? 'On iPhone and iPad, first add Recall to your Home Screen: tap Share, then “Add to Home Screen”. Open it from there and turn this on.' : state === 'unsupported' ? 'This browser cannot show notifications.' : state === 'blocked' ? 'Blocked by your browser. Allow notifications for this site first.' : push && state === 'off' ? 'On for another device, not for this one.' : 'On this device.'} />
        {problem && <Note tone="error">{problem}</Note>}{!r.channels.length && <Note tone="error">Choose email or notification, or nothing will be sent.</Note>}</fieldset>
      <Choices multi label="Days" options={DAYS.map(([value, label]) => ({ value, label }))} value={r.days} onChange={(days) => set({ ...r, days })} hint={!r.days.length && 'Choose at least one day.'} />
      <Field label="Time" type="time" value={r.time} className="max-w-40" onChange={(e) => { if (e.target.value) set({ ...r, time: e.target.value }); }} />
      <fieldset><legend className="mb-1.5 text-sm font-semibold">Quiet hours</legend><div className="flex items-end gap-3"><Field label="From" type="time" value={r.quietStart} className="max-w-36 flex-1" onChange={(e) => { if (e.target.value) set({ ...r, quietStart: e.target.value }); }} /><Field label="To" type="time" value={r.quietEnd} className="max-w-36 flex-1" onChange={(e) => { if (e.target.value) set({ ...r, quietEnd: e.target.value }); }} /></div></fieldset>
      <p role="status" className="text-ink-2">{next ? `The next one can come on ${new Intl.DateTimeFormat('en', { timeZone: s.timezone, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(next.at)}${quiet ? ', after your quiet hours' : ''}.` : 'Nothing will be sent with these choices.'}</p>
    </>}
  </>;
}
function OfflineStorage() {
  const decks = useDecks(), [clearing, setClearing] = useState(false), [quota, setQuota] = useState<{ usage?: number; quota?: number }>({}), [, tick] = useState(0);
  const u = useLiveQuery(async () => { const d = db(), media = await d.media.toArray(); return { keep: await getMeta<string[]>('offlineDecks', []), pictures: media.length, size: media.reduce((n, m) => n + m.size, 0), waiting: media.filter((m) => !m.uploaded).length, cards: await d.card.filter((c) => c.deletedAt === null).count(), reviews: await d.log.count(), pages: await d.passage.count(), withImages: [...new Set((await d.card.filter((c) => c.deletedAt === null && (c.frontImageId !== null || c.backImageId !== null)).toArray()).map((c) => c.deckId))] }; }, []);
  useEffect(() => { void navigator.storage?.estimate?.().then(setQuota); }, [u]);
  useEffect(() => onInstallable(() => tick((n) => n + 1)), []);
  if (!u || !decks) return <Loading />;
  const list = decks.filter((d) => u.withImages.includes(d.id) || u.keep.includes(d.id));
  return <>
    <p className="text-ink-2">Your decks, cards, due dates, statistics, quizzes and saved summaries are always on this device. Pictures are kept only for the decks you choose.</p>
    <dl className="divide-y divide-line border-y border-line">{([['Cards', String(u.cards)], ['Reviews', String(u.reviews)], ['Pages of opened materials', String(u.pages)], ['Pictures', u.pictures ? `${u.pictures}, ${fileSize(u.size)}` : 'None'], ...(quota.usage ? [['In total, with the app itself', `${fileSize(quota.usage)}${quota.quota ? ` of ${fileSize(quota.quota)} allowed` : ''}`]] : [])] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt>{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>)}</dl>
    <div><h3 className="t-h3 mb-3">Decks with pictures</h3>{list.length ? <div className="space-y-4">{list.map((d) => <Switch key={d.id} label={d.title} checked={u.keep.includes(d.id)} onChange={(on) => { void setMeta('offlineDecks', on ? [...u.keep, d.id] : u.keep.filter((x) => x !== d.id)); }} />)}</div> : <p className="text-ink-2">None of your decks has pictures.</p>}</div>
    <div className="flex flex-wrap items-center gap-3"><Button variant="line" icon={Trash} disabled={!u.pictures && !u.pages} onClick={() => setClearing(true)}>Clear saved pictures and pages</Button><SyncStatus long /></div>
    {isStandalone() ? <p className="text-ink-2">Recall is installed on this device.</p> : canInstall() ? <div className="rounded-block bg-lilac p-5 text-block md:p-6"><h3 className="t-h3">Install Recall</h3><p className="mt-1">Opens from your home screen or dock, also without a connection.</p><Button variant="block" className="mt-4" icon={Download} onClick={() => { void installApp(); }}>Install</Button></div> : isIos() && <p className="text-ink-2">To install Recall, tap Share in Safari, then “Add to Home Screen”.</p>}
    <Confirm open={clearing} onClose={() => setClearing(false)} title="Clear saved pictures and pages?" action="Clear" onConfirm={async () => { await setMeta('offlineDecks', []); await db().media.where('uploaded').equals(1).delete(); await db().passage.clear(); setClearing(false); toast({ text: 'Cleared from this device' }); }}><p>They stay in your account and open again when you are online. Your cards and reviews are not touched.</p>{u.waiting > 0 && <p>{plural(u.waiting, 'picture')} not uploaded yet will be kept.</p>}</Confirm>
  </>;
}
function Appearance({ s }: { s: Values }) {
  return <Choices label="Theme" value={[s.theme]} onChange={([theme]) => { void saveSettings({ theme: theme! }); }} options={[{ value: 'system', label: 'Same as device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} hint="Motion follows your device. If it is set to reduce motion, cards fade instead of turning." />;
}
function Data() {
  const online = useOnline(), go = useNavigate(), quit = useLeave(), pending = useLiveQuery(() => db().outbox.count(), [], 0), [busy, setBusy] = useState(false), [open, setOpen] = useState(false), [error, setError] = useState('');
  return <>
    <section><h3 className="t-h3">Download everything</h3><p className="mt-1 mb-4 text-ink-2">One JSON file with your settings, materials and their text, decks, cards, every review, quizzes and answers.{pending > 0 && ` ${plural(pending, 'change')} not synced yet will be missing.`}</p><Button variant="line" icon={Download} busy={busy} disabled={!online} onClick={async () => { setBusy(true); try { const r = await call('/account/export'); saveFile(`recall-export-${new Date().toISOString().slice(0, 10)}.json`, await r.blob(), 'application/json'); } catch (e) { toast({ text: messageOf(e), tone: 'error' }); } finally { setBusy(false); } }}>Export as JSON</Button></section>
    <section><h3 className="t-h3">Privacy</h3><p className="mt-1 mb-4 text-ink-2">What is stored, who processes it, and what your choices are.</p><ButtonLink to="/privacy" variant="line">Read the privacy page</ButtonLink></section>
    <section><h3 className="t-h3">Sign out</h3><p className="mt-1 mb-4 text-ink-2">Removes your data from this device. It stays in your account.</p><Button variant="line" icon={SignOut} onClick={quit.ask}>Sign out</Button></section>
    <section><h3 className="t-h3">Delete account</h3><p className="mt-1 mb-4 text-ink-2">Removes your files, text, cards, reviews and email address. This cannot be undone.</p><Button variant="danger" icon={Trash} disabled={!online} onClick={() => { setError(''); setOpen(true); }}>Delete account</Button>{!online && <p className="mt-2 text-sm text-ink-2">Needs a connection.</p>}</section>
    {quit.dialog}
    <Dialog open={open} onClose={() => setOpen(false)} title="Delete your account?"><form className="space-y-5" onSubmit={async (e) => {
      e.preventDefault(); const password = new FormData(e.currentTarget).get('password'); setBusy(true); setError('');
      try { await authPost('delete-account', { password }, true); await leave({ remote: false }); await go('/', { replace: true }); toast({ text: 'Your account is being deleted' }); } catch (x) { setError(messageOf(x)); setBusy(false); }
    }}><p className="text-ink-2">Everything is removed for good, on every device. Export your data first if you want to keep a copy.</p><Field label="Your password" name="password" type="password" autoComplete="current-password" required error={error || undefined} /><Button type="submit" variant="danger" full busy={busy}>Delete account for good</Button></form></Dialog>
  </>;
}
