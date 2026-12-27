import type { Icon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cx } from '../lib/cx';
import { Back as BackIcon, Close, Down, More as MoreIcon, Warning } from './icons';

/* ---------- Buttons ---------- */
const VARIANT = {
  ink: 'bg-ink text-on-ink hover:opacity-85', line: 'border border-line-strong text-ink hover:border-ink hover:bg-sunken', soft: 'bg-sunken text-ink hover:bg-line',
  bare: 'text-ink hover:bg-sunken', danger: 'bg-danger text-canvas hover:opacity-90',
  /** On a colored block, which stays the same in both themes. */
  block: 'bg-block text-white hover:bg-block-2', blockLine: 'border border-block text-block hover:bg-block/10',
} as const;
const SIZE = { sm: 'h-9 px-3.5 text-sm gap-1.5', md: 'h-11 px-5 gap-2', lg: 'h-14 px-7 text-lg gap-2.5' } as const;
interface Look { variant?: keyof typeof VARIANT; size?: keyof typeof SIZE; icon?: Icon | undefined; iconEnd?: Icon; full?: boolean }
const look = ({ variant = 'ink', size = 'md', full }: Look) => cx('inline-flex shrink-0 select-none items-center justify-center rounded-full text-center font-semibold whitespace-nowrap transition duration-100 active:scale-[0.98] disabled:opacity-45 disabled:active:scale-100', VARIANT[variant], SIZE[size], full && 'w-full');
const px = (s?: Look['size']) => (s === 'lg' ? 24 : s === 'sm' ? 16 : 20);

export function Button({ variant, size, icon: I, iconEnd: E, full, busy, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & Look & { busy?: boolean; ref?: Ref<HTMLButtonElement> }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cx(look({ variant, size, full } as Look), className)}>{busy ? <Pulse /> : I && <I size={px(size)} aria-hidden />}{children}{E && <E size={px(size)} aria-hidden />}</button>;
}
export function ButtonLink({ variant, size, icon: I, iconEnd: E, full, className, children, ...p }: LinkProps & Look) {
  return <Link {...p} className={cx(look({ variant, size, full } as Look), className)}>{I && <I size={px(size)} aria-hidden />}{children as ReactNode}{E && <E size={px(size)} aria-hidden />}</Link>;
}
export function IconButton({ icon: I, label, size = 20, className, weight, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string; size?: number; weight?: 'fill' | 'bold'; ref?: Ref<HTMLButtonElement> }) {
  return <button type="button" aria-label={label} title={label} {...p} className={cx('grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-100 hover:bg-sunken disabled:opacity-40', className)}><I size={size} aria-hidden {...(weight ? { weight } : {})} /></button>;
}

/** Waiting is drawn as the interval strip: blocks that light up one after another. */
export function Pulse({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-flex h-3 items-stretch', className)}>{[0, 3, 6].map((gap, i) => <span key={i} className="w-1 animate-pulse rounded-[2px] bg-current" style={{ marginLeft: gap, animationDelay: `${i * 160}ms` }} />)}</span>;
}
export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div role="status" className="grid min-h-60 place-items-center text-ink-3"><span className="flex items-center gap-3 text-sm"><Pulse />{label}</span></div>;
}

/* ---------- The interval strip ---------- */
export function Strip({ gaps, className, bar = 'bg-ink', lit }: { gaps: number[]; className?: string; bar?: string; lit?: number }) {
  return <span aria-hidden className={cx('flex items-stretch', className)}>{gaps.map((g, i) => <span key={i} className={cx('aspect-[2/5] h-full shrink-0 rounded-[18%/8%]', bar, lit !== undefined && i >= lit && 'opacity-20')} style={{ marginLeft: `${g}em` }} />)}</span>;
}
export const LOGO_GAPS = [0, 0.08, 0.2, 0.42];
export function Logo({ className }: { className?: string }) {
  return <span className={cx('inline-flex items-center gap-2.5 font-display text-2xl font-bold tracking-[-0.045em]', className)}><Strip gaps={LOGO_GAPS} className="h-[0.72em]" bar="bg-current" />Recall</span>;
}
/** Progress as separate blocks, never a smooth bar. */
export function Segments({ value, max, label, className, on = 'bg-ink', off = 'bg-line', cap = 24 }: { value: number; max: number; label: string; className?: string; on?: string; off?: string; cap?: number }) {
  const n = Math.max(1, Math.min(cap, max)), filled = max <= 0 ? 0 : value >= max ? n : Math.min(n - 1, Math.floor((value / max) * n) + (value > 0 && (value / max) * n < 1 ? 1 : 0));
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} className={cx('flex h-3 gap-[3px]', className)}>{Array.from({ length: n }, (_, i) => <span key={i} data-on={i < filled} className={cx('seg min-w-0 flex-1 rounded-[3px] transition-colors duration-200', i < filled ? on : off)} />)}</div>;
}

/* ---------- Fields ---------- */
interface Wrap { label: ReactNode; hint?: ReactNode; error?: string | undefined; hideLabel?: boolean }
function useField({ hint, error }: Wrap) { const id = useId(); return { id, describedBy: [hint && `${id}-h`, error && `${id}-e`].filter(Boolean).join(' ') || undefined }; }
function Around({ id, label, hint, error, hideLabel, children, className }: Wrap & { id: string; children: ReactNode; className?: string | undefined }) {
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block text-sm font-semibold'}>{label}</label>
      {children}
      {error && <p id={`${id}-e`} className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-danger"><Warning size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
      {hint && <p id={`${id}-h`} className="mt-1.5 text-sm text-ink-2">{hint}</p>}
    </div>
  );
}
export function Field({ label, hint, error, hideLabel, className, ...p }: InputHTMLAttributes<HTMLInputElement> & Wrap & { ref?: Ref<HTMLInputElement> }) {
  const w = { label, hint, error, hideLabel } as Wrap, { id, describedBy } = useField(w);
  return <Around {...w} id={id} className={className}><input {...p} id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="field h-11" /></Around>;
}
export function Area({ label, hint, error, hideLabel, className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & Wrap & { ref?: Ref<HTMLTextAreaElement> }) {
  const w = { label, hint, error, hideLabel } as Wrap, { id, describedBy } = useField(w);
  return <Around {...w} id={id} className={className}><textarea rows={4} {...p} id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="field block field-sizing-content max-h-[50dvh] min-h-24 resize-y" /></Around>;
}
export function Select({ label, hint, error, hideLabel, className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & Wrap) {
  const w = { label, hint, error, hideLabel } as Wrap, { id, describedBy } = useField(w);
  return <Around {...w} id={id} className={className}><span className="relative block"><select {...p} id={id} aria-describedby={describedBy} className="field h-11 appearance-none truncate pr-10">{children}</select><Down size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2" /></span></Around>;
}
export function SearchField({ label, value, onChange, className, placeholder = label }: { label: string; value: string; onChange: (v: string) => void; className?: string; placeholder?: string }) {
  return <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={cx('field h-11 rounded-full px-5', className)} />;
}
export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0"><label htmlFor={id} className="font-semibold">{label}</label>{hint && <p id={`${id}-h`} className="text-sm text-ink-2">{hint}</p>}</div>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-describedby={hint ? `${id}-h` : undefined} disabled={disabled} onClick={() => onChange(!checked)} className={cx('relative mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50', checked ? 'border-ink bg-ink' : 'border-line-strong bg-canvas')}>
        <span className={cx('absolute top-1/2 left-1 size-5 -translate-y-1/2 rounded-full transition-transform duration-150 ease-base', checked ? 'translate-x-[18px] bg-canvas' : 'bg-line-strong')} />
      </button>
    </div>
  );
}
/** A set of choices shown as pills. One answer, or several with `multi`. */
export function Choices<T extends string | number>({ label, options, value, onChange, multi, hideLabel, hint }: { label: string; options: readonly { value: T; label: ReactNode; disabled?: boolean }[]; value: readonly T[]; onChange: (v: T[]) => void; multi?: boolean; hideLabel?: boolean; hint?: ReactNode }) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={hideLabel ? 'sr-only' : 'mb-2 text-sm font-semibold'}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => { const on = value.includes(o.value); return (
          <label key={o.value} className={cx('relative inline-flex h-10 items-center rounded-full border px-4 text-sm font-semibold transition-colors duration-100 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt', on ? 'border-ink bg-ink text-on-ink' : 'border-line-strong hover:border-ink', o.disabled && 'opacity-45')}>
            <input type={multi ? 'checkbox' : 'radio'} name={name} checked={on} disabled={o.disabled} className="absolute inset-0 cursor-pointer opacity-0" onChange={() => onChange(multi ? (on ? value.filter((v) => v !== o.value) : [...value, o.value]) : [o.value])} />
            {o.label}
          </label>); })}
      </div>
      {hint && <p className="mt-2 text-sm text-ink-2">{hint}</p>}
    </fieldset>
  );
}
export function Checkbox({ label, hideLabel, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; hideLabel?: boolean }) {
  return <label className={cx('inline-flex min-h-6 items-center gap-2.5', className)}><input type="checkbox" {...p} className="check" /><span className={hideLabel ? 'sr-only' : ''}>{label}</span></label>;
}

/* ---------- Dialog and menu ---------- */
export function Dialog({ open, onClose, title, children, footer, width = '30rem' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: string }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} className="sheet" style={{ '--sheet-w': width } as React.CSSProperties} onCancel={(e) => { e.preventDefault(); onClose(); }} onClose={() => { if (open) onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {open && (
        <div className="flex flex-col gap-5 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:p-7">
          <div className="flex items-start justify-between gap-3"><h2 id={id} className="t-h2 pt-1.5">{title}</h2><IconButton icon={Close} label="Close" onClick={onClose} className="-mt-0.5 -mr-2" /></div>
          {children}
          {footer && <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
export function Confirm({ open, onClose, title, children, action, onConfirm, danger }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => void | Promise<void>; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <Dialog open={open} onClose={onClose} title={title} footer={<><Button variant="line" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'ink'} busy={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{action}</Button></>}><div className="space-y-3 text-ink-2">{children}</div></Dialog>;
}

export interface MenuItem { label: string; icon?: Icon; run: () => void; danger?: boolean; disabled?: boolean }
export function Menu({ label, items, trigger, align = 'right', className }: { label: string; items: (MenuItem | false)[]; trigger?: (p: ComponentProps<'button'>) => ReactNode; align?: 'left' | 'right'; className?: string }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), id = useId();
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)')?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away); return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => { setOpen(false); box.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus(); };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const all = [...list.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };
  const props = { 'aria-haspopup': 'menu' as const, 'aria-expanded': open, 'aria-controls': id, onClick: () => setOpen(!open) };
  return (
    <div ref={box} className={cx('relative', className)} onKeyDown={open ? keys : undefined}>
      {trigger ? trigger(props) : <IconButton {...props} icon={MoreIcon} label={label} />}
      {open && (
        <div ref={list} id={id} role="menu" aria-label={label} className={cx('animate-enter absolute z-30 mt-1 min-w-52 rounded-card border border-line bg-raised p-1.5 shadow-lift', align === 'right' ? 'right-0' : 'left-0')}>
          {items.filter((i): i is MenuItem => i !== false).map(({ label: text, icon: I, run, danger, disabled }) => (
            <button key={text} role="menuitem" type="button" tabIndex={-1} disabled={disabled} onClick={() => { close(); run(); }} className={cx('flex min-h-11 w-full items-center gap-3 rounded-field px-3 text-left text-[0.95rem] font-medium whitespace-nowrap hover:bg-sunken focus:bg-sunken disabled:opacity-45', danger && 'text-danger')}>{I && <I size={18} aria-hidden />}{text}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Tabs ---------- */
export function Tabs<T extends string>({ label, tabs, value, onChange, className }: { label: string; tabs: readonly { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const i = (tabs.findIndex((t) => t.value === value) + step + tabs.length) % tabs.length;
    onChange(tabs[i]!.value); e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[i]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={keys} className={cx('flex gap-1 overflow-x-auto [scrollbar-width:none]', className)}>
      {tabs.map((t) => <button key={t.value} type="button" role="tab" id={`tab-${t.value}`} aria-selected={t.value === value} aria-controls={`panel-${t.value}`} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)} className={cx('-outline-offset-3 inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 font-semibold transition-colors duration-100', t.value === value ? 'bg-ink text-on-ink' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>{t.label}{t.count ? <span className="t-fig text-sm opacity-70">{t.count}</span> : null}</button>)}
    </div>
  );
}
export const TabPanel = ({ id, children, className }: { id: string; children: ReactNode; className?: string }) => <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} className={className}>{children}</div>;

/* ---------- Messages ---------- */
export function Note({ tone = 'plain', children, action, className }: { tone?: 'plain' | 'error' | 'info'; children: ReactNode; action?: ReactNode; className?: string }) {
  return <div role={tone === 'error' ? 'alert' : undefined} className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card px-4 py-3 text-[0.95rem]', tone === 'error' ? 'bg-danger-soft text-ink' : tone === 'info' ? 'bg-cobalt-soft text-ink' : 'bg-sunken text-ink-2', className)}><div className="min-w-0 flex-1 basis-56">{children}</div>{action}</div>;
}
export function Empty({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return <div className={cx('flex flex-col items-start gap-4 rounded-block bg-sunken p-6 md:p-10', className)}><Strip gaps={[0, 0.12, 0.35, 0.8]} className="h-9 text-[2.25rem]" bar="bg-line-strong" /><div className="max-w-prose space-y-1.5"><h2 className="t-h2">{title}</h2>{children && <div className="text-ink-2">{children}</div>}</div>{action && <div className="flex flex-wrap gap-2">{action}</div>}</div>;
}
export function PageHead({ title, back, actions, menu, children }: { title: ReactNode; back?: { to: string; label: string }; actions?: ReactNode; menu?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 md:mb-8">
      {back && <Link to={back.to} className="-ml-1 mb-2 inline-flex h-8 items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-2 hover:text-ink"><BackIcon size={16} aria-hidden />{back.label}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4"><div className={cx('flex min-w-0 items-center justify-between gap-2', Boolean(menu) && 'max-md:w-full')}><h1 tabIndex={-1} className="t-h1 min-w-0 max-w-[24ch]">{title}</h1>{menu && <div className="shrink-0 self-start">{menu}</div>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>
      {children && <div className="mt-2 max-w-prose text-ink-2">{children}</div>}
    </header>
  );
}
