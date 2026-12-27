import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useOnline } from '../../data/hooks';
import { cx, BLOCK } from '../../lib/cx';
import { Logo, Note } from '../../ui/kit';

/** A solid column that shows the idea, beside a plain form. On phones it becomes a short band. */
export function AuthFrame({ title, children, tone = 'sun', aside }: { title: string; children: ReactNode; tone?: keyof typeof BLOCK; aside: string }) {
  const online = useOnline();
  return (
    <div className="grid min-h-dvh md:grid-cols-[minmax(20rem,5fr)_7fr]">
      <aside className={cx('flex flex-col justify-between gap-6 px-4 py-5 text-block md:rounded-r-block md:p-10', BLOCK[tone])}>
        <Link to="/" aria-label="Recall home" className="self-start rounded-md"><Logo /></Link>
        <div className="hidden md:block">
          <Schedule />
          <p className="t-h1 mt-10 max-w-[14ch]">{aside}</p>
        </div>
      </aside>
      <main className="flex items-start px-4 py-10 md:items-center md:px-16 lg:px-24">
        <div className="w-full max-w-md">
          <h1 className="t-h1 mb-6">{title}</h1>
          {!online && <Note tone="info" className="mb-5">You are offline. Connect to the internet to continue.</Note>}
          {children}
        </div>
      </main>
    </div>
  );
}
/** One card and the days it comes back on. The gaps are to scale on a square-root axis. */
function Schedule() {
  const days = [0, 1, 4, 11, 27, 60];
  return <div aria-hidden className="relative h-20">{days.map((d) => <span key={d} className="absolute top-0 h-14 w-[7%] rounded-[6px] bg-block" style={{ left: `${Math.sqrt(d / 60) * 93}%` }} />)}<span className="absolute bottom-0 left-0 text-sm font-semibold">Today</span><span className="absolute right-0 bottom-0 text-sm font-semibold">2 months</span></div>;
}
