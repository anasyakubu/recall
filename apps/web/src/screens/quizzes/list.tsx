import { plural, type Quiz } from '@recall/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../../app/root';
import { useAttempts, useOnline, useQuizzes, useSettings } from '../../data/hooks';
import { isRunning, useJobs } from '../../data/jobs';
import { remove, restore, save } from '../../data/store';
import { useSync } from '../../data/sync';
import { now } from '../../data/clock';
import { ago } from '../../lib/format';
import { Edit, Plus, Trash } from '../../ui/icons';
import { ButtonLink, Empty, Loading, Menu, Note, PageHead, Segments } from '../../ui/kit';
import { toast } from '../../ui/toast';
import { Rename } from '../materials/library';
import { JobRow } from '../today';

export default function Quizzes() {
  useTitle('Quizzes');
  const quizzes = useQuizzes(), attempts = useAttempts(), settings = useSettings(), jobs = useJobs().filter((j) => j.kind === 'quiz' && (isRunning(j) || j.status === 'failed')), ready = useSync((s) => s.ready), online = useOnline(), [renaming, setRenaming] = useState<Quiz | null>(null);
  if (!quizzes || !attempts || !settings || (!quizzes.length && !ready)) return <Loading />;
  return (
    <div className="page">
      <PageHead title="Quizzes" actions={(quizzes.length > 0 || jobs.length > 0) && <ButtonLink to="/quizzes/new" icon={Plus}>New quiz</ButtonLink>} />
      {!online && <Note tone="info" className="mb-6">You can take any quiz here offline. Making a new one needs a connection.</Note>}
      {jobs.length > 0 && <ul className="mb-8 divide-y divide-line border-y border-line">{jobs.map((j) => <JobRow key={j.id} job={j} />)}</ul>}
      {!quizzes.length ? !jobs.length && <Empty title="No quizzes yet" action={<ButtonLink to="/quizzes/new" icon={Plus}>New quiz</ButtonLink>}>Make one from a deck or from your materials. It shows which topics you know and which need work, and missed questions can become cards.</Empty>
        : <ul className="divide-y divide-line border-y border-line">{quizzes.map((q) => {
          const mine = attempts.filter((a) => a.quizId === q.id), open = mine.find((a) => a.completedAt === null), last = mine.find((a) => a.completedAt !== null);
          return (
            <li key={q.id} data-testid="quiz-row" className="group flex items-center gap-2">
              <Link to={`/quizzes/${q.id}`} className="grid min-h-20 min-w-0 flex-1 items-center gap-x-8 gap-y-1 py-4 md:grid-cols-[minmax(0,1fr)_9rem] lg:grid-cols-[minmax(0,1fr)_14rem_9rem]"><span className="min-w-0"><span className="t-h3 block truncate group-hover:underline group-hover:underline-offset-4">{q.title}</span><span className="text-sm text-ink-2">{plural(q.questions.length, 'question')}, made {ago(q.createdAt, now(), settings.timezone)}</span></span>
                {last ? <Segments value={last.score ?? 0} max={last.total} label={`Last score for ${q.title}`} on="bg-cobalt" className="max-lg:hidden" /> : <span className="max-lg:hidden" />}<span className="text-sm font-semibold md:text-right">{open ? 'In progress' : last ? `${last.score} of ${last.total} right` : 'Not taken yet'}</span></Link>
              {last && <ButtonLink to={`/results/${last.id}`} size="sm" variant="line" className="max-sm:hidden">Results</ButtonLink>}
              <Menu label={`Options for ${q.title}`} items={[{ label: 'Rename', icon: Edit, run: () => setRenaming(q) }, { label: 'Delete quiz', icon: Trash, danger: true, run: async () => { await remove('quiz', [q.id]); toast({ text: 'Quiz deleted', action: { label: 'Undo', run: () => { void restore('quiz', [q.id]); } } }); } }]} />
            </li>
          );
        })}</ul>}
      <Rename doc={renaming && { id: renaming.id, name: renaming.title }} title="Rename quiz" onClose={() => setRenaming(null)} onSave={(title) => save('quiz', renaming!.id, { title })} />
    </div>
  );
}
