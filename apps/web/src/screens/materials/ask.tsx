import type { Artifact, AskContent, AskEvent, SourceRef } from '@recall/shared';
import { useEffect, useRef, useState } from 'react';
import { useOnline } from '../../data/hooks';
import { queries } from '../../data/jobs';
import { remove } from '../../data/store';
import { syncNow } from '../../data/sync';
import { call, messageOf } from '../../lib/api';
import { Markdown } from '../../ui/markdown';
import { Button, Field, IconButton, Note, Pulse } from '../../ui/kit';
import { Trash } from '../../ui/icons';
import { Cite } from '../../ui/source';

const MARK = /\[\[(\d+)\]\]/g;
/** An answer with its citations set beside the sentence that they support. */
export function Answer({ content, onOpen }: { content: AskContent; onOpen: (s: SourceRef) => void }) {
  return (
    <div className="space-y-3">
      {content.answer.split(/\n{2,}/).map((para, i) => {
        const cites = [...new Set([...para.matchAll(MARK)].map((m) => Number(m[1])))].map((n) => content.citations[n - 1]).filter((c): c is SourceRef => Boolean(c));
        return <div key={i}><Markdown>{para.replace(MARK, '').replace(/ +([.,;:])/g, '$1')}</Markdown>{cites.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{cites.map((c) => <Cite key={`${c.materialId}${c.passage}`} label={c.label} onClick={() => onOpen(c)} />)}</div>}</div>;
      })}
      {!content.found && <p className="text-sm text-ink-2">Recall only answers from this material.</p>}
    </div>
  );
}

export function AskPanel({ materialId, history, onOpen, topics }: { materialId: string; history: Artifact[]; onOpen: (s: SourceRef) => void; topics: string[] }) {
  const online = useOnline(), [q, setQ] = useState(''), [asked, setAsked] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const ask = async (question: string) => {
    if (question.trim().length < 3 || busy) return;
    setAsked(question.trim()); setText(''); setError(''); setBusy(true); stop.current = new AbortController();
    try {
      const r = await call('/materials/ask', { body: { question, materials: [{ materialId }] }, signal: stop.current.signal });
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader(); let rest = '', done = false;
      for (;;) {
        const { value, done: end } = await reader.read(); if (end) break;
        const parts = (rest + value).split('\n\n'); rest = parts.pop()!;
        for (const part of parts) {
          const e = JSON.parse(part.replace(/^data: /, '')) as AskEvent;
          if (e.type === 'text') setText((t) => t + e.text); else if (e.type === 'error') throw new AskError(e.message); else done = true;
        }
      }
      if (!done) throw new AskError('The answer was cut off. Ask again.');
      await syncNow(); setQ(''); setAsked(''); setText('');
    } catch (e) { if (!stop.current?.signal.aborted) setError(e instanceof AskError ? e.message : messageOf(e)); } finally { setBusy(false); void queries.invalidateQueries({ queryKey: ['usage'] }); }
  };
  return (
    <div className="space-y-6">
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}><Field label="Ask about this material" value={q} onChange={(e) => setQ(e.target.value)} disabled={!online} maxLength={1000} placeholder="How does osmosis differ from diffusion?" className="flex-1" />{busy ? <Button variant="line" onClick={() => { stop.current?.abort(); setBusy(false); setAsked(''); }}>Stop</Button> : <Button type="submit" disabled={!online || q.trim().length < 3}>Ask</Button>}</form>
      {!online && <Note tone="info">Asking needs a connection. Earlier answers are still here.</Note>}
      {!history.length && !asked && online && topics.length > 0 && <div><p className="mb-2 text-sm text-ink-2">Try one of these</p><div className="flex flex-wrap gap-2">{topics.slice(0, 3).map((t) => <Button key={t} size="sm" variant="line" onClick={() => { void ask(`What are the main points about ${t}?`); }} className="max-w-full"><span className="truncate">Main points about {t}</span></Button>)}</div></div>}
      {asked && <article className="space-y-3" aria-busy={busy}><h3 className="t-h3">{asked}</h3>{error ? <Note tone="error" action={<Button size="sm" onClick={() => { void ask(asked); }}>Ask again</Button>}>{error}</Note> : text ? <div aria-live="polite"><Markdown>{text.replace(MARK, '').replace(/\[\[?\d*\]?$/, '')}</Markdown></div> : <p role="status" className="flex items-center gap-3 text-ink-2"><Pulse className="text-cobalt" />Looking through the pages</p>}</article>}
      {history.map((a) => { const c = a.content as AskContent; return <article key={a.id} data-testid="answer" className="border-t border-line pt-5"><div className="mb-2 flex items-start justify-between gap-2"><h3 className="t-h3 pt-2">{c.question}</h3><IconButton icon={Trash} label="Delete answer" size={18} onClick={() => { void remove('artifact', [a.id]); }} /></div><Answer content={c} onOpen={onOpen} /></article>; })}
    </div>
  );
}
class AskError extends Error {}
