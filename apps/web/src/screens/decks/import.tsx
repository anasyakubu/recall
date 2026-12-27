import { clozeNumbers, normalizeText, parseCsv, plural, type CardType } from '@recall/shared';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { useDeckCards, useDoc } from '../../data/hooks';
import { change, newId, plain } from '../../data/store';
import { Upload } from '../../ui/icons';
import { Button, ButtonLink, Checkbox, Empty, Loading, Note, PageHead, Select } from '../../ui/kit';
import { toast } from '../../ui/toast';

const FIELDS = ['front', 'back', 'tags', 'type'] as const, LABEL = { front: 'Front', back: 'Back', tags: 'Tags', type: 'Type' } as const;
type Map = Record<(typeof FIELDS)[number], number>;
const MAX = 5000;
function guess(head: string[]): Map { const at = (...names: string[]) => head.findIndex((h) => names.includes(normalizeText(h))); const front = at('front', 'question', 'term', 'word', 'prompt'), back = at('back', 'answer', 'definition', 'meaning', 'translation'); return { front: front < 0 ? 0 : front, back: back < 0 ? (head.length > 1 ? 1 : -1) : back, tags: at('tags', 'tag'), type: at('type', 'card type') }; }

export default function Import() {
  const { deckId = '' } = useParams(), deck = useDoc('deck', deckId), existing = useDeckCards(deckId), go = useNavigate();
  useTitle('Import cards');
  const [rows, setRows] = useState<string[][] | null>(null), [header, setHeader] = useState(true), [map, setMap] = useState<Map>({ front: 0, back: 1, tags: -1, type: -1 }), [skipDup, setSkipDup] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const read = async (f: File | undefined) => {
    if (!f) return; setError('');
    if (f.size > 5_000_000) { setError('This file is larger than 5 MB. Split it into parts.'); return; }
    const r = parseCsv(await f.text()); if (!r.length) { setError('This file has no rows.'); return; }
    if (r[0]!.length < 2 && !r.some((x) => x.length > 1)) { setError('Recall found only one column. The file needs at least two: a question and an answer.'); return; }
    const looks = r[0]!.some((h) => ['front', 'back', 'question', 'answer', 'term', 'definition'].includes(normalizeText(h)));
    setRows(r.slice(0, MAX + 1)); setHeader(looks); setMap(looks ? guess(r[0]!) : { front: 0, back: 1, tags: -1, type: -1 });
  };
  const result = useMemo(() => {
    const out: { front: string; back: string; tags: string[]; type: CardType }[] = []; let empty = 0, dup = 0; const known = new Set((existing ?? []).map((c) => normalizeText(plain(c.front))));
    for (const r of (rows ?? []).slice(header ? 1 : 0)) {
      const get = (k: keyof Map) => (map[k] >= 0 ? (r[map[k]] ?? '').trim() : ''), front = get('front').slice(0, 10_000), back = get('back').slice(0, 10_000), t = get('type').toLowerCase();
      const type: CardType = clozeNumbers(front).length ? 'cloze' : t.startsWith('rev') ? 'reversed' : 'basic';
      if (!front || (!back && type !== 'cloze')) { empty++; continue; }
      const key = normalizeText(plain(front)); if (skipDup && known.has(key)) { dup++; continue; } known.add(key);
      out.push({ front, back, type, tags: [...new Set(get('tags').split(/[,; ]+/).map((x) => x.replace(/^#/, '').slice(0, 40)).filter(Boolean))].slice(0, 30) });
    }
    return { out, empty, dup };
  }, [rows, header, map, skipDup, existing]);
  if (deck === undefined || !existing) return <Loading />;
  if (!deck) return <div className="page"><Empty title="This deck is not here" action={<ButtonLink to="/decks">Open decks</ButtonLink>} /></div>;
  const cols = Math.max(0, ...(rows ?? []).slice(0, 50).map((r) => r.length)), names = Array.from({ length: cols }, (_, i) => (header && rows?.[0]?.[i]) || `Column ${i + 1}`);
  const add = async () => { setBusy(true); const at = now(); for (let i = 0; i < result.out.length; i += 500) await change(result.out.slice(i, i + 500).map((c, j) => ({ entity: 'card', id: newId(), patch: { deckId, ...c, createdAt: at + i + j } }))); toast({ text: `${plural(result.out.length, 'card')} added` }); await go(`/decks/${deckId}`); };
  return (
    <div className="page max-w-5xl"><PageHead title="Import cards" back={{ to: `/decks/${deckId}`, label: deck.title }}>From a CSV or TSV file, such as one exported from a spreadsheet.</PageHead>
      {error && <Note tone="error" className="mb-5">{error}</Note>}
      <label className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 font-semibold text-on-ink hover:opacity-85 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt"><Upload size={20} aria-hidden />{rows ? 'Choose another file' : 'Choose file'}<input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" aria-label="CSV file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {rows && <div className="mt-8 space-y-8">
        <section><h2 className="t-h2 mb-4">Which column is which?</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{FIELDS.map((k) => <Select key={k} label={LABEL[k]} value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}>{k !== 'front' && <option value={-1}>Not in this file</option>}{names.map((n, i) => <option key={i} value={i}>{n}</option>)}</Select>)}</div>
          <div className="mt-4 flex flex-col gap-2"><Checkbox label="The first row has column names" checked={header} onChange={(e) => setHeader(e.target.checked)} /><Checkbox label="Skip cards this deck already has" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} /></div></section>
        <section><h2 className="t-h2 mb-1">{plural(result.out.length, 'card')} to add</h2><p className="mb-4 text-sm text-ink-2">{[result.dup && `${plural(result.dup, 'duplicate')} skipped`, result.empty && `${plural(result.empty, 'row')} without a question or answer skipped`, rows.length > MAX && `only the first ${MAX} rows are read`].filter(Boolean).join(', ')}</p>
          {result.out.length > 0 && <div className="overflow-x-auto rounded-card border border-line" tabIndex={0} role="group" aria-label="Preview of cards"><table className="w-full min-w-130 text-left text-sm"><thead className="bg-sunken"><tr>{['Front', 'Back', 'Tags'].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead><tbody>{result.out.slice(0, 8).map((c, i) => <tr key={i} className="border-t border-line align-top"><td className="max-w-72 px-4 py-2.5">{plain(c.front)}</td><td className="max-w-72 px-4 py-2.5">{plain(c.back)}</td><td className="px-4 py-2.5">{c.tags.join(', ')}</td></tr>)}</tbody></table></div>}
          <Button className="mt-5" size="lg" busy={busy} disabled={!result.out.length} onClick={() => { void add(); }}>Add {plural(result.out.length, 'card')}</Button></section>
      </div>}
    </div>
  );
}
