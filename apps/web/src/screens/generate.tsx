import { CARD_TYPES, LANGUAGES, plural, type CardType, type Difficulty, type GenerateEstimate, type GenerateRequest, type Material, type QuestionType, type UsageView } from '@recall/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../app/root';
import { useMaterials, useOnline, useSettings } from '../data/hooks';
import { KIND, startJob } from '../data/jobs';
import { api, messageOf } from '../lib/api';
import { cx } from '../lib/cx';
import { percent } from '../lib/format';
import { Cards, Close, Quiz, Summary, Terms } from '../ui/icons';
import { Button, ButtonLink, Choices, Empty, Field, IconButton, Loading, Note, PageHead, Segments, Select } from '../ui/kit';
import { useLimits } from './materials/add';

type Kind = keyof typeof KIND;
type Range = { from: number; to: number };
const TILE: Record<Kind, { icon: typeof Cards; note: string; tone: string }> = {
  cards: { icon: Cards, note: 'Remember it for good', tone: 'bg-lilac' }, quiz: { icon: Quiz, note: 'Find out what you know', tone: 'bg-sky' },
  summary: { icon: Summary, note: 'See the whole in minutes', tone: 'bg-sage' }, terms: { icon: Terms, note: 'Every word you need', tone: 'bg-sand' },
};
export const useUsage = () => useQuery({ queryKey: ['usage'], queryFn: () => api<UsageView>('/usage') }).data;

/** "1-10, 14" as page numbers, to ranges counted from zero. Null when it cannot be read. */
export function parsePages(text: string, count: number): Range[] | null {
  const out: Range[] = [];
  for (const part of text.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*(?:-|–|to)\s*(\d+))?$/.exec(part); if (!m) return null;
    const from = Number(m[1]), to = Number(m[2] ?? m[1]); if (from < 1 || to < from || from > count) return null;
    out.push({ from: from - 1, to: Math.min(to, count) - 1 });
  }
  return out.length ? out : null;
}

function Scope({ m, value, onChange, onRemove }: { m: Material; value: Range[] | null; onChange: (r: Range[] | null) => void; onRemove?: (() => void) | undefined }) {
  const [mode, setMode] = useState<'all' | 'pages' | 'topics'>('all'), [text, setText] = useState(''), [topics, setTopics] = useState<number[]>([]);
  const units = `${m.unitName}s`, options = [{ value: 'all' as const, label: m.unitName === 'photo' ? 'Whole photo' : `All ${m.passageCount} ${units}` }, ...(m.passageCount > 1 ? [{ value: 'pages' as const, label: `Some ${units}` }] : []), ...(m.topics.length > 1 ? [{ value: 'topics' as const, label: 'Topics' }] : [])];
  const pick = (x: 'all' | 'pages' | 'topics') => { setMode(x); onChange(x === 'all' ? [] : x === 'pages' ? parsePages(text, m.passageCount) : topics.length ? topics.map((i) => m.topics[i]!) : null); };
  return (
    <div className="rounded-card bg-sunken p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between gap-2"><p className="min-w-0 truncate font-semibold">{m.title}</p>{onRemove && <IconButton icon={Close} label={`Leave out ${m.title}`} size={16} className="-my-2 -mr-2" onClick={onRemove} />}</div>
      <Choices label={`Which part of ${m.title}`} hideLabel options={options} value={[mode]} onChange={([v]) => pick(v!)} />
      {mode === 'pages' && <Field className="mt-4 max-w-sm" label={m.unitName === 'slide' ? 'Slides' : m.unitName === 'section' ? 'Sections' : 'Pages'} placeholder={`1-${Math.min(10, m.passageCount)}, ${m.passageCount}`} value={text} error={text && !value ? `Use numbers from 1 to ${m.passageCount}, such as 1-5, 8.` : undefined} onChange={(e) => { setText(e.target.value); onChange(parsePages(e.target.value, m.passageCount)); }} />}
      {mode === 'topics' && <div className="mt-4"><Choices multi label="Topics" hideLabel options={m.topics.map((t, i) => ({ value: i, label: <span className="max-w-60 truncate">{t.title}</span> }))} value={topics} onChange={(v) => { setTopics(v); onChange(v.length ? v.map((i) => m.topics[i]!) : null); }} /></div>}
    </div>
  );
}

export interface GeneratorProps { kinds: Kind[]; kind: Kind; onKind?: (k: Kind) => void; materials: Material[]; onRemove?: (id: string) => void; base?: Partial<GenerateRequest>; onStarted: (k: Kind) => void }
export function Generator({ kinds, kind, onKind, materials, onRemove, base, onStarted }: GeneratorProps) {
  const online = useOnline(), limits = useLimits();
  const [ranges, setRanges] = useState<Record<string, Range[] | null>>({}), [auto, setAuto] = useState(true), [count, setCount] = useState(20), [difficulty, setDifficulty] = useState<Difficulty>('mixed'), [cardTypes, setCardTypes] = useState<CardType[]>(['basic', 'cloze']), [questionTypes, setQuestionTypes] = useState<QuestionType[]>(['choice', 'boolean', 'typed']), [focus, setFocus] = useState(''), [language, setLanguage] = useState<string>(LANGUAGES[0]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const counted = kind === 'cards' || kind === 'quiz', valid = materials.every((m) => ranges[m.id] !== null) && (kind !== 'cards' || cardTypes.length > 0) && (kind !== 'quiz' || questionTypes.length > 0);
  const body = useMemo((): GenerateRequest => ({ ...base, kind, materials: materials.map((m) => ({ materialId: m.id, ranges: (ranges[m.id] ?? []).map(({ from, to }) => ({ from, to })) })), count: counted && !auto ? count : null, difficulty, cardTypes, questionTypes, focus, language }), [base, kind, materials, ranges, counted, auto, count, difficulty, cardTypes, questionTypes, focus, language]);
  const sized = useDebounced(JSON.stringify({ ...body, focus: '' }), 350);
  const est = useQuery({ queryKey: ['usage', 'estimate', sized], queryFn: () => api<GenerateEstimate>('/generate/estimate', { body: JSON.parse(sized) as object }), enabled: online && valid, placeholderData: keepPreviousData });
  const big = est.data && est.data.allowed && est.data.shareOfRemaining > 0.5;
  return (
    <form className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await startJob(body); onStarted(kind); } catch (err) { setError(messageOf(err)); setBusy(false); } }}>
      <div className="min-w-0 space-y-8">
        {kinds.length > 1 && <fieldset><legend className="t-h2 mb-4">What do you want?</legend><div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">{kinds.map((k) => { const T = TILE[k], on = k === kind; return <label key={k} className={cx('relative flex min-h-32 flex-col justify-between rounded-card p-4 transition-transform duration-150 ease-base has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt md:min-h-40', on ? `${T.tone} text-block` : 'bg-sunken hover:-translate-y-0.5')}><input type="radio" name="kind" checked={on} onChange={() => onKind?.(k)} className="absolute inset-0 cursor-pointer opacity-0" /><T.icon size={28} weight={on ? 'fill' : 'regular'} aria-hidden /><span><span className="t-h3 block">{KIND[k]}</span><span className="text-sm">{T.note}</span></span></label>; })}</div></fieldset>}
        {materials.length > 0 && <section className="space-y-3"><h2 className="t-h2">From</h2>{materials.map((m) => <Scope key={m.id} m={m} value={ranges[m.id] === undefined ? [] : ranges[m.id]!} onChange={(r) => setRanges((x) => ({ ...x, [m.id]: r }))} onRemove={materials.length > 1 && onRemove ? () => onRemove(m.id) : undefined} />)}</section>}
        <section className="space-y-6"><h2 className="t-h2">How</h2>
          {counted && <div><Choices label="How many" options={[{ value: 1, label: 'Let Recall decide' }, { value: 0, label: 'Choose a number' }]} value={[auto ? 1 : 0]} onChange={([v]) => setAuto(v === 1)} />{!auto && <Field className="mt-3 max-w-32" label="Number" type="number" inputMode="numeric" min={1} max={200} value={count || ''} onChange={(e) => setCount(Math.min(200, Math.max(0, Math.round(Number(e.target.value)))))} required />}</div>}
          {kind === 'cards' && <Choices multi label="Card types" options={CARD_TYPES.map((v) => ({ value: v, label: { basic: 'Question and answer', reversed: 'Both directions', cloze: 'Fill the gap' }[v] }))} value={cardTypes} onChange={setCardTypes} hint={!cardTypes.length && 'Choose at least one.'} />}
          {kind === 'quiz' && <Choices multi label="Question types" options={[{ value: 'choice', label: 'Multiple choice' }, { value: 'boolean', label: 'True or false' }, { value: 'typed', label: 'Typed answer' }]} value={questionTypes} onChange={setQuestionTypes} hint={!questionTypes.length && 'Choose at least one.'} />}
          {counted && <Choices label="Difficulty" options={[{ value: 'mixed', label: 'Mixed' }, { value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} value={[difficulty]} onChange={([v]) => setDifficulty(v!)} />}
          <div className="grid gap-5 md:grid-cols-2"><Field label="Focus on" placeholder="Only what is likely in the exam" maxLength={500} value={focus} onChange={(e) => setFocus(e.target.value)} hint="Optional" /><Select label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></div>
        </section>
      </div>
      <aside className="space-y-5 rounded-block bg-sunken p-5 md:p-6 lg:sticky lg:top-22">
        <UsageMeter />
        {est.data && valid && <p className="text-sm text-ink-2">{est.data.allowed ? <>This reads {plural(est.data.sections, 'section')} and uses about {percent(Math.max(0.01, est.data.shareOfRemaining))} of what is left today.</> : 'This is more than what is left today. Choose fewer pages, or come back tomorrow.'}</p>}
        {big && <Note tone="info" className="!bg-sand !text-block">A big one: more than half of what you have left today. Choose fewer pages to keep some.</Note>}
        {est.isError && valid && online && <Note tone="error">{messageOf(est.error)}</Note>}
        {error && <Note tone="error">{error}</Note>}
        {!online && <Note tone="info">Generating needs a connection.</Note>}
        <Button type="submit" full size="lg" busy={busy} disabled={!online || !valid || est.data?.allowed === false || (counted && !auto && count < 1)}>Make {kind === 'quiz' || kind === 'summary' ? `a ${KIND[kind].toLowerCase()}` : KIND[kind].toLowerCase()}</Button>
        <p className="text-sm text-ink-2">{kind === 'cards' ? 'You check every card before it joins a deck. ' : ''}The text is processed by {limits?.aiProviders[0] ?? 'an AI provider'}. AI makes mistakes, so each item links to its source.</p>
      </aside>
    </form>
  );
}
function useDebounced<T>(value: T, ms: number): T { const [v, set] = useState(value); useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]); return v; }
export function UsageMeter() {
  const u = useUsage(), s = useSettings();
  if (!u) return null;
  const left = Math.max(0, 1 - u.ai.used / u.ai.limit), reset = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', ...(s ? { timeZone: s.timezone } : {}) }).format(u.resetsAt);
  return <div className="space-y-2"><p className="flex justify-between text-sm font-semibold"><span>AI use left today</span><span className="tabular-nums">{percent(left)}</span></p><Segments value={Math.round(left * 100)} max={100} cap={20} label="AI use left today" on="bg-cobalt" /><p className="text-sm text-ink-2">{plural(Math.max(0, u.pages.limit - u.pages.used), 'scanned page')} left. Resets at {reset}.</p></div>;
}

export default function Generate() {
  useTitle('Make study items');
  const [params, setParams] = useSearchParams(), all = useMaterials(), go = useNavigate(), ids = (params.get('materials') ?? '').split(',').filter(Boolean);
  const kind = (Object.keys(KIND).includes(params.get('kind') ?? '') ? params.get('kind') : 'cards') as Kind;
  const materials = useMemo(() => all?.filter((m) => ids.includes(m.id) && m.status === 'ready' && m.ocrReviewed), [all, params.get('materials')]); // eslint-disable-line react-hooks/exhaustive-deps -- ids comes from this parameter
  if (!all || !materials) return <Loading />;
  const open = all.filter((m) => m.status === 'ready' && m.ocrReviewed && !ids.includes(m.id)), put = (l: string[]) => setParams({ kind, materials: l.join(',') }, { replace: true });
  return (
    <div className="page">
      <PageHead title="Make study items" back={materials.length === 1 ? { to: `/materials/${materials[0]!.id}`, label: materials[0]!.title } : { to: '/materials', label: 'Materials' }} />
      {!materials.length ? <Empty title="Choose material first" action={<ButtonLink to="/materials">Open materials</ButtonLink>}>Pick one or more files that Recall has finished reading.</Empty> : <>
        <Generator kinds={['cards', 'quiz', 'summary', 'terms']} kind={kind} onKind={(k) => setParams({ kind: k, materials: ids.join(',') }, { replace: true })} materials={materials} onRemove={(id) => put(ids.filter((x) => x !== id))} onStarted={(k) => { void go(materials.length === 1 ? `/materials/${materials[0]!.id}?tab=${{ cards: 'cards', quiz: 'quizzes', summary: 'summary', terms: 'terms' }[k]}` : k === 'quiz' ? '/quizzes' : '/today'); }} />
        {open.length > 0 && <div className="mt-8 max-w-sm"><Select label="Add another material" value="" onChange={(e) => { if (e.target.value) put([...ids, e.target.value]); }}><option value="">Combine with…</option>{open.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</Select></div>}
      </>}
    </div>
  );
}
