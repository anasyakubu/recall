import type { SourceRef } from '@recall/shared';
import { useState, type ReactNode } from 'react';
import { findQuote, usePassages } from '../data/passages';
import { useDoc } from '../data/hooks';
import { isOffline } from '../lib/api';
import { cx } from '../lib/cx';
import { ButtonLink, Dialog, Loading } from './kit';

/** A page tab: the small mark that says where something came from. */
export function Cite({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return <button type="button" onClick={onClick} aria-label={`Source: ${label}`} className={cx('inline-flex min-h-6 max-w-full items-center rounded-[7px] rounded-bl-none bg-cobalt-soft px-2 py-0.5 text-left align-baseline text-[0.8rem] font-semibold text-cobalt hover:underline', className)}><span className="truncate">{label}</span></button>;
}
export function Quoted({ text, quote }: { text: string; quote?: string | undefined }): ReactNode {
  const at = quote ? findQuote(text, quote) : null;
  return at ? <>{text.slice(0, at[0])}<mark data-testid="quote" className="rounded-[4px] bg-sun px-0.5 text-block">{text.slice(...at)}</mark>{text.slice(at[1])}</> : text;
}
/** Shows a cited passage without leaving the page. */
export function SourceButton({ source, className }: { source: SourceRef; className?: string }) {
  const [open, setOpen] = useState(false);
  return <><Cite label={source.label} onClick={() => setOpen(true)} {...(className ? { className } : {})} /><Dialog open={open} onClose={() => setOpen(false)} title={source.label} width="40rem"><Peek source={source} /></Dialog></>;
}
function Peek({ source }: { source: SourceRef }) {
  const m = useDoc('material', source.materialId), q = usePassages(source.materialId, Boolean(m)), p = q.data?.find((x) => x.index === source.passage);
  if (m === null) return <div className="space-y-3 text-ink-2"><p>The material was deleted. This is the sentence that was cited:</p><blockquote className="border-l-3 border-line pl-3 text-ink">{source.quote}</blockquote></div>;
  if (q.isLoading || m === undefined) return <Loading label="Opening the page" />;
  if (!p) return <div className="space-y-3 text-ink-2"><p>{isOffline(q.error) ? 'This page has not been saved on this device. The cited sentence:' : 'This page could not be opened. The cited sentence:'}</p><blockquote className="border-l-3 border-line pl-3 text-ink">{source.quote}</blockquote></div>;
  return <><div tabIndex={0} aria-label={`Text of ${source.label}`} className="max-h-[50dvh] overflow-y-auto rounded-card bg-sunken p-4 whitespace-pre-wrap md:p-5"><Quoted text={p.text} quote={source.quote} /></div><div className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 truncate text-sm text-ink-2">{m.title}</p><ButtonLink size="sm" variant="line" to={sourceLink(source)}>Open in material</ButtonLink></div></>;
}
export const sourceLink = (s: SourceRef) => `/materials/${s.materialId}?p=${s.passage}&quote=${encodeURIComponent(s.quote.slice(0, 300))}`;
