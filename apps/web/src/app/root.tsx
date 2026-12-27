import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation, useRouteError } from 'react-router';
import { useOnline } from '../lib/online';
import { useSession } from '../lib/session';
import { Button, ButtonLink, Strip } from '../ui/kit';
import { Retry } from '../ui/icons';

export function useTitle(title: string) { useEffect(() => { document.title = title ? `${title} | Recall` : 'Recall'; }, [title]); }

let first = true;
/** After a page change, moves focus to the new heading so that keyboard and screen reader users start in the right place. */
function FocusHeading() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (first) { first = false; return; }
    let tries = 0;
    const find = () => { const h = document.querySelector<HTMLElement>('main h1'); if (h) { h.tabIndex = -1; if (!document.activeElement?.closest('main')) h.focus({ preventScroll: true }); } else if (tries++ < 20) t = window.setTimeout(find, 50); };
    let t = window.setTimeout(find, 0);
    return () => clearTimeout(t);
  }, [pathname]);
  return null;
}
export function Root() { return <><Outlet /><FocusHeading /><ScrollRestoration getKey={(l) => (l.pathname === '/materials' || l.pathname === '/decks' ? l.pathname : l.key)} /></>; }

/** Shown when a screen cannot load. Without a connection that means it is not stored on this device yet. */
export function Broken() {
  const error = useRouteError(), online = useOnline(), signedIn = useSession((s) => s.user !== null);
  const chunk = error instanceof TypeError && /import|fetch|module/i.test(error.message);
  useEffect(() => { if (!chunk) console.error(error); }, [error, chunk]);
  const offline = !online || chunk;
  return (
    <main className="page grid min-h-[70dvh] content-center justify-items-start gap-6">
      <Strip gaps={[0, 0.15, 0.5, 1.2]} className="h-14 text-[3.5rem]" lit={1} />
      <h1 className="t-h1 max-w-[18ch]">{offline ? 'This page needs a connection' : 'This page stopped working'}</h1>
      <p className="max-w-prose text-ink-2">{offline ? 'It has not been saved on this device yet. Your decks, reviews and saved summaries still work offline.' : 'Your work is saved on this device. Reload the page to carry on.'}</p>
      <div className="flex flex-wrap gap-2"><Button icon={Retry} onClick={() => location.reload()}>Try again</Button>{signedIn && <ButtonLink to="/today" variant="line" reloadDocument>Go to Today</ButtonLink>}</div>
    </main>
  );
}
