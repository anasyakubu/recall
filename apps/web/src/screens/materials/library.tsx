import { normalizeText, plural, type Course, type Material } from '@recall/shared';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { useCourses, useDecks, useMaterials, useOnline, useSettings } from '../../data/hooks';
import { queries } from '../../data/jobs';
import { change, remove, save } from '../../data/store';
import { db } from '../../data/db';
import { syncNow } from '../../data/sync';
import { isReading } from '../../data/uploads';
import { api, messageOf } from '../../lib/api';
import { BLOCK, cx } from '../../lib/cx';
import { ago } from '../../lib/format';
import { now } from '../../data/clock';
import { Edit, FileText, Folder, Plus, Trash } from '../../ui/icons';
import { Button, ButtonLink, Checkbox, Choices, Confirm, Dialog, Empty, Field, Loading, Menu, Note, PageHead, Pulse, SearchField } from '../../ui/kit';
import { toast } from '../../ui/toast';
import { CourseSelect, KIND_ICON, NewCourse, unitText } from './shared';

export default function Library() {
  useTitle('Materials');
  const all = useMaterials(), courses = useCourses(), online = useOnline(), [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(''), [picked, setPicked] = useState<string[]>([]), [newCourse, setNewCourse] = useState(false), [renaming, setRenaming] = useState<Course | null>(null), [dropping, setDropping] = useState<Course | null>(null);
  const course = params.get('course');
  const shown = useMemo(() => { const q = normalizeText(search); return (all ?? []).filter((m) => m.status !== 'uploading' && (!course || (course === 'none' ? !m.courseId : m.courseId === course)) && (!q || normalizeText(`${m.title} ${m.fileName}`).includes(q))); }, [all, search, course]);
  if (!all || !courses) return <Loading />;
  const groups = [...courses.map((c) => ({ course: c as Course | null, items: shown.filter((m) => m.courseId === c.id) })), { course: null, items: shown.filter((m) => !courses.some((c) => c.id === m.courseId)) }].filter((g) => g.items.length || (g.course && !search && !course) || g.course?.id === course);
  const empty = !all.length && !courses.length, chosen = all.filter((m) => picked.includes(m.id));
  return (
    <div className="page">
      <PageHead title="Materials" actions={!empty && <><Button variant="line" icon={Folder} className="max-sm:!px-4" onClick={() => setNewCourse(true)}>New course</Button><ButtonLink to="/materials/add" icon={Plus} className="max-sm:!px-4">Add material</ButtonLink></>} />
      {empty ? (
        <Empty title="Start with one file" action={<ButtonLink to="/materials/add" icon={Plus}>Add material</ButtonLink>}>Slides, a chapter, a Word document or a photo of your notes. Recall reads it once and keeps every page findable.</Empty>
      ) : <>
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-center">
          <SearchField label="Search materials" value={search} onChange={setSearch} className="md:max-w-72" />
          {courses.length > 0 && <Choices label="Course" hideLabel value={[course ?? '']} onChange={([v]) => setParams(v ? { course: v } : {}, { replace: true })} options={[{ value: '', label: 'All' }, ...courses.map((c) => ({ value: c.id, label: c.name })), { value: 'none', label: 'No course' }]} />}
        </div>
        {!shown.length && (search || course) && <Empty title={search ? `Nothing matches “${search}”` : 'Nothing here yet'} action={search ? <Button variant="line" onClick={() => setSearch('')}>Clear search</Button> : <ButtonLink to={`/materials/add${course && course !== 'none' ? `?course=${course}` : ''}`}>Add material</ButtonLink>} />}
        <div className="space-y-10">
          {groups.filter(() => shown.length || !course).map((g) => (
            <section key={g.course?.id ?? 'none'} aria-label={g.course?.name ?? 'No course'}>
              <div className="mb-3 flex min-h-11 items-center gap-3">{g.course && <span aria-hidden className={cx('h-7 w-5 rounded-[6px]', BLOCK[g.course.color])} />}<h2 className="t-h2">{g.course?.name ?? (courses.length ? 'No course' : 'All materials')}</h2>
                {g.course && <Menu label={`Options for ${g.course.name}`} align="left" items={[{ label: 'Rename', icon: Edit, run: () => setRenaming(g.course) }, { label: 'Delete course', icon: Trash, danger: true, run: () => setDropping(g.course) }]} />}</div>
              {g.items.length ? <ul className="divide-y divide-line border-y border-line">{g.items.map((m) => <Item key={m.id} m={m} picked={picked.includes(m.id)} onPick={(on) => setPicked((p) => (on ? [...p, m.id] : p.filter((x) => x !== m.id)))} />)}</ul> : <p className="text-ink-2">Nothing here yet. <Link className="link" to={`/materials/add?course=${g.course!.id}`}>Add material</Link></p>}
            </section>
          ))}
        </div>
      </>}
      {chosen.length > 0 && (
        <div role="region" aria-label="Selected materials" className="animate-enter fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-xl items-center gap-3 rounded-full bg-ink py-2 pr-2 pl-5 text-on-ink shadow-lift md:bottom-6">
          <span className="min-w-0 flex-1 truncate font-semibold">{chosen.length} selected</span><button className="px-2 text-sm font-medium underline underline-offset-3" onClick={() => setPicked([])}>Clear</button>
          <ButtonLink size="sm" to={`/generate?materials=${picked.join(',')}`} className="!bg-on-ink !text-ink" aria-disabled={!online}>Study together</ButtonLink>
        </div>
      )}
      <NewCourse open={newCourse} onClose={() => setNewCourse(false)} onDone={(id) => setParams({ course: id }, { replace: true })} />
      <Rename doc={renaming && { id: renaming.id, name: renaming.name }} title="Rename course" onClose={() => setRenaming(null)} onSave={(name) => save('course', renaming!.id, { name })} />
      <Confirm open={dropping !== null} onClose={() => setDropping(null)} title={`Delete “${dropping?.name}”?`} action="Delete course" danger onConfirm={async () => {
        const c = dropping!; const inside = all.filter((m) => m.courseId === c.id), decks = await db().deck.filter((d) => d.courseId === c.id).toArray();
        await change([...inside.map((m) => ({ entity: 'material' as const, id: m.id, patch: { courseId: null } })), ...decks.map((d) => ({ entity: 'deck' as const, id: d.id, patch: { courseId: null } }))]); await remove('course', [c.id]); setDropping(null); setParams({}, { replace: true });
      }}><p>Its materials and decks stay. They move to “No course”.</p></Confirm>
    </div>
  );
}

export function Rename({ doc, title, onClose, onSave }: { doc: { id: string; name: string } | null; title: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  return <Dialog open={doc !== null} onClose={onClose} title={title}><form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')).trim(); if (!name) return; await onSave(name); onClose(); }}><Field label="Name" name="name" defaultValue={doc?.name} maxLength={160} required autoFocus /><Button type="submit" full>Save name</Button></form></Dialog>;
}

function Item({ m, picked, onPick }: { m: Material; picked: boolean; onPick: (on: boolean) => void }) {
  const settings = useSettings(), I = KIND_ICON[m.kind ?? 'text'] ?? FileText, ready = m.status === 'ready' && m.ocrReviewed;
  const state = isReading(m) ? `Reading${m.progress && m.progress.total > 1 ? `, ${m.progress.done} of ${m.progress.total}` : ''}` : m.status === 'failed' ? 'Could not be read' : !m.ocrReviewed ? 'Check recognized text' : unitText(m);
  return (
    <li className="group flex items-center gap-2 md:gap-4">
      <Checkbox label={`Select ${m.title}`} hideLabel checked={picked} disabled={!ready} onChange={(e) => onPick(e.target.checked)} className="grid size-11 shrink-0 place-items-center md:-ml-3" />
      <Link to={`/materials/${m.id}`} className="flex min-h-18 min-w-0 flex-1 items-center gap-4 py-3"><I size={26} aria-hidden className="hidden shrink-0 text-ink-2 xs:block" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold group-hover:underline group-hover:underline-offset-4">{m.title}</span><span className={cx('flex items-center gap-2 text-sm', m.status === 'failed' ? 'text-danger' : 'text-ink-2')}>{isReading(m) && <Pulse className="text-cobalt" />}{state}</span></span><span className="hidden shrink-0 text-sm text-ink-2 md:block">Added {ago(m.createdAt, now(), settings?.timezone ?? 'UTC')}</span></Link>
      <MaterialMenu m={m} />
    </li>
  );
}

export function MaterialMenu({ m, onDeleted }: { m: Material; onDeleted?: () => void }) {
  const online = useOnline(), [open, setOpen] = useState<'rename' | 'move' | 'delete' | null>(null), [course, setCourse] = useState(m.courseId), close = () => setOpen(null);
  return <>
    <Menu label={`Options for ${m.title}`} items={[{ label: 'Rename', icon: Edit, run: () => setOpen('rename') }, { label: 'Move to course', icon: Folder, run: () => { setCourse(m.courseId); setOpen('move'); } }, { label: online ? 'Delete' : 'Delete (needs a connection)', icon: Trash, danger: true, disabled: !online, run: () => setOpen('delete') }]} />
    <Rename doc={open === 'rename' ? { id: m.id, name: m.title } : null} title="Rename material" onClose={close} onSave={(title) => save('material', m.id, { title })} />
    <Dialog open={open === 'move'} onClose={close} title="Move to course" footer={<Button disabled={course === m.courseId} onClick={async () => { close(); await save('material', m.id, { courseId: course }); toast({ text: 'Material moved' }); }}>Move</Button>}><CourseSelect value={course} onChange={setCourse} /></Dialog>
    <DeleteMaterial m={m} open={open === 'delete'} onClose={close} onDeleted={onDeleted} />
  </>;
}
function DeleteMaterial({ m, open, onClose, onDeleted }: { m: Material; open: boolean; onClose: () => void; onDeleted?: (() => void) | undefined }) {
  const [keep, setKeep] = useState<'keep' | 'delete'>('keep'), decks = useDecks();
  return (
    <Confirm open={open} onClose={onClose} title={`Delete “${m.title}”?`} action="Delete material" danger onConfirm={async () => {
      try {
        await api(`/materials/${m.id}?generated=${keep}`, { method: 'DELETE' }); await db().passage.where('materialId').equals(m.id).delete(); queries.removeQueries({ queryKey: ['passages', m.id] });
        await syncNow(); onClose(); onDeleted?.(); toast({ text: 'Material deleted' });
      } catch (e) { toast({ text: messageOf(e), tone: 'error' }); }
    }}>
      <p>The file and the text read from it are removed for good, so citations can no longer open.</p>
      <div className="space-y-2 pt-1 text-ink">{([['keep', 'Keep what was made from it', 'Cards, quizzes, summaries and key terms stay.'], ['delete', 'Delete that too', `This includes cards in your ${plural(decks?.length ?? 0, 'deck')}. Things also made from other materials stay.`]] as const).map(([v, t, d]) => (
        <label key={v} className={cx('flex gap-3 rounded-card border p-4 has-focus-visible:outline-3 has-focus-visible:outline-cobalt', keep === v ? 'border-ink bg-sunken' : 'border-line')}><input type="radio" name="gen" checked={keep === v} onChange={() => setKeep(v)} className="mt-1 size-4 accent-ink" /><span><span className="block font-semibold">{t}</span><span className="text-sm text-ink-2">{d}</span></span></label>))}</div>
      {tone(m) && <Note>{tone(m)}</Note>}
    </Confirm>
  );
}
const tone = (m: Material) => (isReading(m) ? 'Recall is still reading this file. Deleting it stops that.' : '');
