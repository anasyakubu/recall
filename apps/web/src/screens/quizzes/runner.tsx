import { gradeAnswer, plural, scoreAttempt, type Attempt, type Quiz, type QuizQuestion } from '@recall/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { useAttempts, useDoc } from '../../data/hooks';
import { create, save } from '../../data/store';
import { useSync } from '../../data/sync';
import { cx } from '../../lib/cx';
import { Check, Close, Next, Warning } from '../../ui/icons';
import { Button, ButtonLink, Choices, Empty, Field, IconButton, Loading, Segments } from '../../ui/kit';
import { Markdown } from '../../ui/markdown';
import { SourceButton } from '../../ui/source';

const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
type Answers = Attempt['answers'];

export default function Runner() {
  const { id = '' } = useParams(), quiz = useDoc('quiz', id), attempts = useAttempts(), ready = useSync((s) => s.ready), [running, setRunning] = useState<string | null>(null);
  useTitle(quiz?.title ?? 'Quiz');
  if (quiz === undefined || !attempts || (quiz === null && !ready)) return <Loading />;
  if (!quiz) return <div className="page"><Empty title="This quiz is not here" action={<ButtonLink to="/quizzes">Open quizzes</ButtonLink>}>It may have been deleted on another device.</Empty></div>;
  const attempt = running ? attempts.find((a) => a.id === running) : undefined;
  if (running && !attempt) return <Loading />;
  return attempt ? <Play key={attempt.id} quiz={quiz} start={attempt} /> : <Start quiz={quiz} open={attempts.find((a) => a.quizId === id && a.completedAt === null)} last={attempts.find((a) => a.quizId === id && a.completedAt !== null)} onRun={setRunning} />;
}

function Start({ quiz, open, last, onRun }: { quiz: Quiz; open: Attempt | undefined; last: Attempt | undefined; onRun: (id: string) => void }) {
  const n = quiz.questions.length, [limit, setLimit] = useState(0), go = useNavigate();
  const begin = async () => {
    if (open) await save('attempt', open.id, { deletedAt: now() });
    onRun(await create('attempt', { quizId: quiz.id, answers: {}, position: 0, timeLimitMs: limit || null, elapsedMs: 0, startedAt: now(), completedAt: null, score: null, total: n }));
  };
  return (
    <div className="page max-w-3xl">
      <IconButton icon={Close} label="Back to quizzes" className="mb-6 -ml-3" onClick={() => { void go('/quizzes'); }} />
      <div className="rounded-block bg-sky p-6 text-block md:p-10"><h1 className="t-h1">{quiz.title}</h1><p className="mt-3 text-lg">{plural(n, 'question')}{last ? `. Last time you had ${last.score} of ${last.total} right` : ''}.</p>{quiz.skipped.length > 0 && <p className="mt-2 text-sm">Not covered: {quiz.skipped.map((s) => s.label).join(', ')}. {quiz.skipped[0]!.reason}</p>}
        {open && <div className="mt-6 flex flex-wrap gap-2"><Button variant="block" size="lg" iconEnd={Next} onClick={() => onRun(open.id)}>Continue at question {Math.min(n, open.position + 1)}</Button></div>}</div>
      <div className="mt-8 space-y-6"><Choices label="Timer" value={[limit]} onChange={([v]) => setLimit(v!)} options={[{ value: 0, label: 'Off' }, ...[30, 60, 90].map((s) => ({ value: s * n * 1000, label: `${clock(s * n * 1000)} in total` }))]} hint={limit ? 'The quiz ends when the time is up. The clock stops while Recall is closed.' : undefined} />
        <Button size="lg" variant={open ? 'line' : 'ink'} onClick={() => { void begin(); }}>{open ? 'Start over' : 'Start quiz'}</Button></div>
    </div>
  );
}

function Play({ quiz, start }: { quiz: Quiz; start: Attempt }) {
  const go = useNavigate(), n = quiz.questions.length;
  const [answers, setAnswers] = useState<Answers>(start.answers), [pos, setPos] = useState(Math.min(start.position, n - 1)), [value, setValue] = useState(''), [error, setError] = useState('');
  const elapsed = useRef(start.elapsedMs), [left, setLeft] = useState(start.timeLimitMs ? start.timeLimitMs - start.elapsedMs : null), done = useRef(false), title = useRef<HTMLHeadingElement>(null), live = useRef(answers);
  live.current = answers;
  const q = quiz.questions[pos]!, given = answers[q.id], over = left !== null && left <= 0;
  const finish = async () => {
    if (done.current) return; done.current = true;
    const { correct } = scoreAttempt(quiz, { answers: live.current });
    await save('attempt', start.id, { answers: live.current, elapsedMs: Math.round(elapsed.current), completedAt: now(), score: correct, total: n });
    await go(`/results/${start.id}`, { replace: true });
  };
  const finishRef = useRef(finish); finishRef.current = finish;
  // Time only runs while the quiz is on screen.
  useEffect(() => {
    let last = performance.now();
    const tick = () => { const t = performance.now(); if (document.visibilityState === 'visible') elapsed.current += t - last; last = t; if (start.timeLimitMs) { const l = start.timeLimitMs - elapsed.current; setLeft(l); if (l <= 0) void finishRef.current(); } };
    const hide = () => { tick(); if (!done.current && document.visibilityState === 'hidden') void save('attempt', start.id, { elapsedMs: Math.round(elapsed.current) }); };
    const i = setInterval(tick, 500); document.addEventListener('visibilitychange', hide);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', hide); if (!done.current) void save('attempt', start.id, { elapsedMs: Math.round(elapsed.current) }); };
  }, [start.id, start.timeLimitMs]);
  useEffect(() => { title.current?.focus(); setValue(''); setError(''); }, [pos]);
  const put = (next: Answers) => { setAnswers(next); void save('attempt', start.id, { answers: next, position: pos, elapsedMs: Math.round(elapsed.current) }); };
  const check = () => { if (given || over) return; if (!value.trim()) { setError(q.type === 'typed' ? 'Type an answer first. If you do not know it, choose “I don’t know”.' : 'Choose an answer first.'); return; } put({ ...answers, [q.id]: { value, correct: gradeAnswer(q, value), overridden: false } }); };
  const next = () => { if (pos + 1 >= n) { void finish(); return; } setPos(pos + 1); void save('attempt', start.id, { position: pos + 1, elapsedMs: Math.round(elapsed.current) }); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('dialog')) return;
    const options = choices(q);
    if (/^[1-9]$/.test(e.key) && options[Number(e.key) - 1] && !given && !(e.target as HTMLElement).matches('input[type=text]')) { setValue(options[Number(e.key) - 1]!.value); setError(''); e.preventDefault(); }
    else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button, a')) { e.preventDefault(); if (given) next(); else check(); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 pt-3 pb-6 md:px-8 md:pt-5">
      <header className="flex items-center gap-3"><IconButton icon={Close} label="Leave quiz. Your answers are kept" className="-ml-2" onClick={() => { void go('/quizzes'); }} /><Segments value={Object.keys(answers).length} max={n} label="Questions answered" className="flex-1" cap={n > 40 ? 40 : n} on="bg-cobalt" />{left !== null && <span role="timer" aria-label="Time left" className={cx('t-fig min-w-12 text-right', left < 30_000 && 'text-danger')}>{clock(left)}</span>}</header>
      <main className="flex flex-1 flex-col py-6 md:justify-center md:py-10">
        <p className="mb-2 text-sm text-ink-2">Question {pos + 1} of {n}</p>
        <h1 ref={title} tabIndex={-1} className="mb-6 outline-none"><Markdown className="t-h1 !text-[clamp(1.4rem,3.4vw,2rem)]">{q.prompt}</Markdown></h1>
        <Answer q={q} value={given ? given.value : value} given={given} error={error} onChange={(v) => { setValue(v); setError(''); }} />
        <div aria-live="polite">{given && <Feedback q={q} given={given} onOverride={() => put({ ...answers, [q.id]: { ...given, correct: true, overridden: true } })} />}</div>
      </main>
      <footer className="sticky bottom-0 -mx-4 flex gap-2 bg-canvas px-4 py-3 md:static md:mx-0 md:px-0">{given ? <Button size="lg" iconEnd={Next} onClick={next} className="max-md:flex-1">{pos + 1 >= n ? 'See results' : 'Next question'}</Button> : <><Button size="lg" onClick={check} className="max-md:flex-1">Check answer</Button><Button size="lg" variant="line" className="max-md:!px-5" onClick={() => put({ ...answers, [q.id]: { value: '', correct: false, overridden: false } })}>I don’t know</Button></>}</footer>
    </div>
  );
}
/** True and false are stored in English and only shown in words here. */
const choices = (q: QuizQuestion) => (q.type === 'boolean' ? [{ value: 'True', label: 'True' }, { value: 'False', label: 'False' }] : q.type === 'choice' ? q.options.map((o) => ({ value: o, label: o })) : []);
function Answer({ q, value, given, error, onChange }: { q: QuizQuestion; value: string; given: Answers[string] | undefined; error: string; onChange: (v: string) => void }) {
  const options = useMemo(() => choices(q), [q]);
  if (q.type === 'typed') return <Field key={q.id} type="text" label="Your answer" value={value} disabled={Boolean(given)} error={error || undefined} autoComplete="off" autoCapitalize="off" maxLength={500} onChange={(e) => onChange(e.target.value)} />;
  return (
    <fieldset aria-describedby={error ? 'choice-error' : undefined}><legend className="sr-only">Choose one answer</legend>
      <div className={cx('grid gap-2 md:gap-3', q.type === 'boolean' && 'grid-cols-2')}>{options.map((o, i) => {
        const picked = value === o.value, right = given && o.value === q.answer, wrong = given && picked && !given.correct;
        return <label key={o.value} data-option={o.value} className={cx('relative flex min-h-14 items-center gap-3 rounded-card border-2 px-4 py-3 transition-colors duration-100 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt', right ? 'border-sage bg-sage text-block' : wrong ? 'border-coral bg-coral text-block' : picked ? 'border-ink bg-sunken' : 'border-line', !given && 'hover:border-ink')}>
          <input type="radio" name={q.id} checked={picked} disabled={Boolean(given)} onChange={() => onChange(o.value)} className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" />
          <span aria-hidden className={cx('t-fig grid size-7 shrink-0 place-items-center rounded-control text-sm', right || wrong ? 'bg-block text-white' : picked ? 'bg-ink text-on-ink' : 'bg-sunken')}>{right ? <Check size={16} weight="bold" /> : wrong ? <Close size={16} weight="bold" /> : i + 1}</span><span className="min-w-0"><Markdown>{o.label}</Markdown>{right && <span className="sr-only"> Right answer</span>}{wrong && <span className="sr-only"> Your answer, not right</span>}</span></label>;
      })}</div>
      {error && <p id="choice-error" role="alert" className="mt-3 flex items-center gap-1.5 text-sm font-medium text-danger"><Warning size={16} weight="fill" aria-hidden />{error}</p>}
    </fieldset>
  );
}
function Feedback({ q, given, onOverride }: { q: QuizQuestion; given: Answers[string]; onOverride: () => void }) {
  return <div data-testid="feedback" className="animate-enter mt-6 rounded-card bg-sunken p-5"><p className="t-h3 flex items-center gap-2"><span aria-hidden className={cx('grid size-7 place-items-center rounded-full text-block', given.correct ? 'bg-sage' : 'bg-coral')}>{given.correct ? <Check size={16} weight="bold" /> : <Close size={16} weight="bold" />}</span>{given.overridden ? 'Counted as right' : given.correct ? 'Right' : given.value ? 'Not quite' : 'No problem'}</p>
    {!given.correct && q.type === 'typed' && <p className="mt-2">The answer is <strong>{q.answer}</strong>.</p>}{q.explanation && <Markdown className="mt-2">{q.explanation}</Markdown>}
    <div className="mt-3 flex flex-wrap items-center gap-3">{q.source && <SourceButton source={q.source} />}{!given.correct && q.type === 'typed' && given.value && <button type="button" className="link text-sm" onClick={onOverride}>My answer was right</button>}</div></div>;
}
