import { formatDuration, normalizeText, plural, questionToCard, scoreAttempt } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { db } from '../../data/db';
import { useDecks, useDoc } from '../../data/hooks';
import { change, create, newId, plain, type Change } from '../../data/store';
import { useSync } from '../../data/sync';
import { cx } from '../../lib/cx';
import { Check, Close, Plus, Retry } from '../../ui/icons';
import { Button, ButtonLink, Choices, Empty, Loading, PageHead, Segments, Select } from '../../ui/kit';
import { Markdown } from '../../ui/markdown';
import { SourceButton } from '../../ui/source';

export default function Results() {
  useTitle('Quiz results');
  const { id } = useParams(), attempt = useDoc('attempt', id), quiz = useDoc('quiz', attempt?.quizId), decks = useDecks(), ready = useSync((s) => s.ready), [show, setShow] = useState<'missed' | 'all'>('missed'), [deckId, setDeckId] = useState<string | null>(null), [made, setMade] = useState<{ deckId: string; n: number; known: number } | null>(null), [busy, setBusy] = useState(false);
  // A deck that already holds cards from the same material is the natural home for the new ones.
  const home = useLiveQuery(async () => (quiz ? quiz.deckId ?? (await db().card.filter((c) => c.deletedAt === null && c.source !== null && quiz.materialIds.includes(c.source.materialId)).first())?.deckId ?? '' : ''), [quiz], '');
  const score = useMemo(() => (quiz && attempt ? scoreAttempt(quiz, attempt) : null), [quiz, attempt]);
  if (attempt === undefined || !decks || (attempt && quiz === undefined) || (!attempt && !ready)) return <Loading />;
  if (!attempt || !quiz || !score) return <div className="page"><Empty title="These results are not here" action={<ButtonLink to="/quizzes">Open quizzes</ButtonLink>}>The quiz may have been deleted.</Empty></div>;
  const target = deckId ?? (decks.some((d) => d.id === home) ? home : ''), all = score.missed.length === 0, listed = quiz.questions.filter((q) => show === 'all' || !(attempt.answers[q.id]?.correct ?? false));
  const makeCards = async () => {
    setBusy(true);
    const to = target || (await create('deck', { title: quiz.title.slice(0, 160), color: 'sky', courseId: null })), have = new Set((await db().card.where('deckId').equals(to).filter((c) => c.deletedAt === null).toArray()).map((c) => normalizeText(plain(c.front)))), at = now();
    const fresh = score.missed.map((q) => ({ q, card: questionToCard(q) })).filter(({ card }) => !have.has(normalizeText(plain(card.front))));
    await change(fresh.map(({ q, card }, i): Change => ({ entity: 'card', id: newId(), patch: { deckId: to, type: 'basic', ...card, source: q.source, createdAt: at + i } })));
    setMade({ deckId: to, n: fresh.length, known: score.missed.length - fresh.length }); setBusy(false);
  };
  return (
    <div className="page">
      <PageHead title={quiz.title} back={{ to: '/quizzes', label: 'Quizzes' }} actions={<ButtonLink to={`/quizzes/${quiz.id}`} variant="line" icon={Retry}>Take again</ButtonLink>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className={cx('rounded-block p-6 text-block md:p-10', all ? 'bg-sage' : 'bg-sky')} aria-label="Score"><p className="t-display" data-testid="score">{score.correct} of {score.total}</p><p className="mt-3 text-lg">{all ? 'Every answer was right.' : `right, in ${formatDuration(attempt.elapsedMs)}.`} {quiz.questions.some((q) => !attempt.answers[q.id]) && `${plural(quiz.questions.filter((q) => !attempt.answers[q.id]).length, 'question')} left open when the time was up.`}</p><Segments value={score.correct} max={score.total} label="Score" on="bg-block" off="bg-block/20" className="mt-8" /></section>
        {!all && <section className="rounded-block bg-sunken p-6 md:p-8" aria-label="Missed questions">{made ? <><h2 className="t-h2">{made.n ? `${plural(made.n, 'card')} added` : 'You already have these cards'}</h2><p className="mt-2 text-ink-2">{made.known > 0 && made.n > 0 && `${made.known} more were already in the deck. `}They come up in your next reviews.</p><div className="mt-5 flex flex-wrap gap-2"><ButtonLink to={`/review?deck=${made.deckId}`}>Study now</ButtonLink><ButtonLink to={`/decks/${made.deckId}`} variant="line">Open deck</ButtonLink></div></>
          : <><h2 className="t-h2">Remember what you missed</h2><p className="mt-2 text-ink-2">Turn {score.missed.length === 1 ? 'the missed question into a card' : `the ${score.missed.length} missed questions into cards`}, with the explanation on the back.</p><Select className="mt-5" label="Add to" value={target} onChange={(e) => setDeckId(e.target.value)}><option value="">New deck: {quiz.title}</option>{decks.filter((d) => d.archivedAt === null).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select><Button className="mt-4" icon={Plus} busy={busy} onClick={() => { void makeCards(); }}>Add {plural(score.missed.length, 'card')}</Button></>}</section>}
      </div>
      {(score.topics.length > 1 || score.topics[0]?.topic !== 'General') && <section className="mt-12" aria-labelledby="topics"><h2 id="topics" className="t-h2 mb-4">By topic</h2><ul className="divide-y divide-line border-y border-line">{score.topics.map((t) => <li key={t.topic} className="grid items-center gap-x-8 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_16rem_5rem]"><span className="font-semibold">{t.topic}</span><Segments value={t.correct} max={t.total} label={`${t.topic}: right answers`} on="bg-cobalt" cap={16} /><span className="text-sm tabular-nums md:text-right">{t.correct} of {t.total}</span></li>)}</ul></section>}
      <section className="mt-12" aria-labelledby="questions"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 id="questions" className="t-h2">Questions</h2>{!all && <Choices label="Show" hideLabel options={[{ value: 'missed', label: `Missed (${score.missed.length})` }, { value: 'all', label: `All (${score.total})` }]} value={[show]} onChange={([v]) => setShow(v!)} />}</div>
        <ol className="divide-y divide-line border-y border-line">{(all ? quiz.questions : listed).map((q) => { const a = attempt.answers[q.id], ok = a?.correct ?? false; return (
          <li key={q.id} className="flex gap-4 py-5"><span className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-block', ok ? 'bg-sage' : 'bg-coral')}>{ok ? <Check size={16} weight="bold" aria-hidden /> : <Close size={16} weight="bold" aria-hidden />}<span className="sr-only">{ok ? 'Right' : 'Missed'}</span></span><div className="min-w-0 flex-1 space-y-1.5"><Markdown className="font-semibold">{q.prompt}</Markdown>{!ok && <p className="text-ink-2">You answered: {a?.value || 'nothing'}</p>}<p>Answer: <strong>{q.answer}</strong></p>{q.explanation && <Markdown className="text-ink-2">{q.explanation}</Markdown>}<div className="flex flex-wrap gap-3 pt-1">{q.source && <SourceButton source={q.source} />}{q.cardId && quiz.deckId && <Link className="link text-sm" to={`/decks/${quiz.deckId}/cards/${q.cardId}`}>Open the card</Link>}</div></div></li>); })}</ol></section>
    </div>
  );
}
