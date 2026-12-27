import { plural } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigate, useNavigation } from 'react-router';
import type { Icon } from '@phosphor-icons/react';
import { recoverReviews } from '../data/store';
import { db, openDb, pendingFor } from '../data/db';
import { useOnline } from '../data/hooks';
import { useActivity } from '../data/jobs';
import { startSync, syncNow, useSync } from '../data/sync';
import { leave } from '../lib/account';
import { cx } from '../lib/cx';
import { useSession } from '../lib/session';
import { setTheme } from '../lib/theme';
import { Books, Cards, Chart, Gear, Offline, Plus, Quiz, SignOut, Synced, Syncing, Today, User, Warning } from '../ui/icons';
import { arrived } from '../ui/toast';
import { ButtonLink, Confirm, Logo, Menu } from '../ui/kit';

const NAV: { to: string; label: string; icon: Icon }[] = [
  { to: '/today', label: 'Today', icon: Today }, { to: '/materials', label: 'Materials', icon: Books }, { to: '/decks', label: 'Decks', icon: Cards }, { to: '/quizzes', label: 'Quizzes', icon: Quiz }, { to: '/statistics', label: 'Statistics', icon: Chart },
];

// Every screen inside the shell reads this person's database, so it opens before any of them renders.
const current = useSession.getState().user;
if (current) { openDb(current.id); void recoverReviews().catch(() => undefined); }

/** One quiet line that says where your changes are. */
export function SyncStatus({ className, long }: { className?: string; long?: boolean }) {
  const { phase, error } = useSync(), online = useOnline(), pending = useLiveQuery(() => db().outbox.count(), []);
  const [slow, setSlow] = useState(false);
  // Most passes take a moment. Only mention the ones that do not.
  useEffect(() => { if (phase !== 'syncing') { setSlow(false); return; } const t = setTimeout(() => setSlow(true), 1500); return () => clearTimeout(t); }, [phase]);
  const s = !online || phase === 'offline' ? { icon: Offline, text: pending ? `Offline, ${pending} to sync` : 'Offline', tip: 'Your changes are saved on this device and sync when you reconnect.' }
    : phase === 'failed' ? { icon: Warning, text: 'Sync failed. Retry', tip: error }
      : slow ? { icon: Syncing, text: 'Syncing', tip: 'Sending and receiving changes' }
        : pending ? { icon: Syncing, text: `${pending} to sync`, tip: `${plural(pending, 'change')} waiting to be sent` } : { icon: Synced, text: 'Synced', tip: 'Everything is saved to your account' };
  return (
    <button type="button" data-testid="sync-status" data-pending={pending ?? ''} title={s.tip} onClick={() => { void syncNow(); }} className={cx('inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-2 hover:bg-sunken', pending === undefined && 'invisible', phase === 'failed' && online && 'text-danger', className)}>
      <s.icon size={18} aria-hidden /><span role="status" className={long ? '' : 'sr-only lg:not-sr-only'}>{s.text}</span>
    </button>
  );
}

function Leave({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useSession((s) => s.user), [pending, setPending] = useState(0), go = useNavigate();
  useEffect(() => { if (open && user) void pendingFor(user.id).then(setPending); }, [open, user]);
  return (
    <Confirm open={open} onClose={onClose} title={pending ? 'Sign out and lose changes?' : 'Sign out?'} action={pending ? 'Sign out anyway' : 'Sign out'} danger={pending > 0} onConfirm={async () => { await leave(); await go('/', { replace: true }); }}>
      {pending ? <p><strong className="text-ink">{plural(pending, 'change')} {pending === 1 ? 'has' : 'have'} not been synced yet.</strong> Signing out removes them for good. Connect to the internet and wait for “Synced” to keep them.</p> : <p>Your decks and reviews are removed from this device. They stay in your account.</p>}
    </Confirm>
  );
}
export function useLeave() { const [open, set] = useState(false); return { ask: () => set(true), dialog: <Leave open={open} onClose={() => set(false)} /> }; }

export function AppShell() {
  const user = useSession((s) => s.user), ended = useSession((s) => s.ended), matches = useMatches(), nav = useNavigation(), go = useNavigate();
  const bare = matches.some((m) => (m.handle as { bare?: boolean } | undefined)?.bare);
  const quit = useLeave();
  useEffect(() => (user && !ended ? startSync() : undefined), [user, ended]);
  useEffect(() => { if (ended) void go('/sign-in', { replace: true }); }, [ended, go]);
  const open = useCallback((to: string) => { void go(to); }, [go]);
  useActivity(open);
  const theme = useLiveQuery(async () => (await db().settings.toCollection().first())?.theme, []);
  useEffect(() => { if (theme) setTheme(theme); }, [theme]);
  const onboarded = useLiveQuery(async () => { const s = await db().settings.toCollection().first(); return s ? s.onboardedAt !== null : undefined; }, []);
  useEffect(() => { if (onboarded === false && !location.pathname.startsWith('/welcome')) void go('/welcome', { replace: true }); }, [onboarded, go]);
  const { pathname } = useLocation();
  // In a review or a quiz the buttons sit at the bottom, so messages move to the top.
  useEffect(() => { document.documentElement.toggleAttribute('data-focus', bare); return () => document.documentElement.removeAttribute('data-focus'); }, [bare]);
  useEffect(() => { arrived(pathname); }, [pathname]);
  if (!user) return null;
  if (bare) return <main className="min-h-dvh"><Outlet /></main>;
  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-full bg-ink px-5 py-3 font-semibold text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <header className="sticky top-0 z-20 border-b border-line bg-canvas">
        <div className="mx-auto flex h-16 max-w-[80rem] items-center gap-2 px-4 md:px-8">
          <Link to="/today" aria-label="Recall, go to Today" className="mr-auto rounded-md md:mr-6"><Logo /></Link>
          <nav aria-label="Main" className="mr-auto hidden md:flex">
            {NAV.map((n) => <NavLink key={n.to} to={n.to} className={({ isActive }) => cx('inline-flex h-10 items-center rounded-full px-3 text-[0.95rem] font-semibold transition-colors duration-100 lg:px-4', isActive ? 'bg-ink text-on-ink' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>{n.label}</NavLink>)}
          </nav>
          <SyncStatus />
          <ButtonLink to="/materials/add" size="sm" variant="line" icon={Plus} className="max-lg:size-10 max-lg:!p-0"><span className="max-lg:sr-only">Add material</span></ButtonLink>
          <Menu label="Account" items={[{ label: 'Settings', icon: Gear, run: () => open('/settings') }, { label: 'Sign out', icon: SignOut, run: quit.ask }]} trigger={(p) => <button {...p} type="button" aria-label="Account" title={user.email} className="grid size-10 place-items-center rounded-full bg-sunken hover:bg-line"><User size={20} aria-hidden /></button>} />
        </div>
        <div aria-hidden className={cx('absolute inset-x-0 -bottom-px h-0.5 origin-left bg-cobalt transition-transform duration-500 ease-out', nav.state === 'loading' ? 'scale-x-75' : 'scale-x-0 duration-100')} />
      </header>
      <main id="main" tabIndex={-1} className="pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-8"><Outlet /></main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => cx('-outline-offset-3 flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold', isActive ? 'text-ink' : 'text-ink-3')}>
            {({ isActive }) => <><span className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors duration-100', isActive && 'bg-ink text-on-ink')}><n.icon size={21} weight={isActive ? 'fill' : 'regular'} aria-hidden /></span>{n.label}</>}
          </NavLink>
        ))}
      </nav>
      {quit.dialog}
    </>
  );
}
