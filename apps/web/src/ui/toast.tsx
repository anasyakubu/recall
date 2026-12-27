import { useEffect } from 'react';
import { create } from 'zustand';
import { cx } from '../lib/cx';
import { CheckCircle, Close, Warning } from './icons';

interface Toast { id: number; text: string; tone: 'ok' | 'error' | 'plain'; action?: { label: string; run: () => void }; sticky?: boolean; to?: string }
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let n = 0;
export function toast(t: { text: string; tone?: Toast['tone']; action?: Toast['action']; sticky?: boolean; to?: string }) {
  const id = ++n;
  useToasts.setState((s) => ({ list: [...s.list.filter((x) => x.text !== t.text).slice(-2), { tone: 'ok', ...t, id } as Toast] }));
}
/** A message that leads to a page has done its work once that page is open. */
export const arrived = (path: string) => useToasts.setState((s) => (s.list.some((t) => t.to === path) ? { list: s.list.filter((t) => t.to !== path) } : s));
const drop = (id: number) => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) }));

function Item({ t }: { t: Toast }) {
  useEffect(() => { if (t.sticky) return; const x = setTimeout(() => drop(t.id), t.action || t.tone === 'error' ? 9000 : 4500); return () => clearTimeout(x); }, [t]);
  return (
    <div className="animate-enter pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-card bg-ink py-2.5 pr-2 pl-4 text-on-ink shadow-lift">
      {t.tone !== 'plain' && (t.tone === 'error' ? <Warning size={20} weight="fill" className="shrink-0" aria-hidden /> : <CheckCircle size={20} weight="fill" className="shrink-0" aria-hidden />)}
      <p className="min-w-0 flex-1 text-sm font-medium">{t.text}</p>
      {t.action && <button className="rounded-full bg-on-ink px-3 py-1.5 text-sm font-semibold text-ink" onClick={() => { t.action!.run(); drop(t.id); }}>{t.action.label}</button>}
      <button aria-label="Close message" className="grid size-9 shrink-0 place-items-center rounded-full opacity-80 hover:opacity-100" onClick={() => drop(t.id)}><Close size={16} aria-hidden /></button>
    </div>
  );
}
export function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div role="status" aria-live="polite" className={cx('toasts pointer-events-none fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 md:inset-x-auto md:right-6 md:bottom-6')}>
      {list.map((t) => <Item key={t.id} t={t} />)}
    </div>
  );
}
