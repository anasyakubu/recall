import type { UploadLimits } from '@recall/shared';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { useDoc, useOnline } from '../../data/hooks';
import { syncNow } from '../../data/sync';
import { ACCEPT, addFiles, cancelUpload, retryUpload, useUploads, type Upload as Item } from '../../data/uploads';
import { api, ApiError, messageOf } from '../../lib/api';
import { cx } from '../../lib/cx';
import { fileSize } from '../../lib/format';
import { Camera, Close, Retry, Upload } from '../../ui/icons';
import { Area, Button, ButtonLink, Field, IconButton, Note, PageHead, Pulse, Segments, TabPanel, Tabs } from '../../ui/kit';
import { CourseSelect, unitText } from './shared';

export const useLimits = () => useQuery({ queryKey: ['limits'], queryFn: () => api<UploadLimits>('/materials/limits'), staleTime: Infinity }).data;
const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} or ${a.at(-1)}` : a[0] ?? '');

export default function Add() {
  useTitle('Add material');
  const [params] = useSearchParams(), [courseId, setCourseId] = useState(params.get('course')), [tab, setTab] = useState<'files' | 'paste'>('files'), online = useOnline(), limits = useLimits(), uploads = useUploads((s) => s.list);
  return (
    <div className="page max-w-5xl">
      <PageHead title="Add material" back={{ to: '/materials', label: 'Materials' }} />
      {!online && <Note tone="info" className="mb-6">Adding material needs a connection, because Recall reads files on its server. You can still write cards by hand.</Note>}
      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0">
          <Tabs label="How to add" tabs={[{ value: 'files', label: 'Files and photos' }, { value: 'paste', label: 'Paste text' }]} value={tab} onChange={setTab} className="mb-4" />
          <TabPanel id={tab}>{tab === 'files' ? <Drop courseId={courseId} maxMb={limits?.maxFileMb ?? 50} disabled={!online} /> : <Paste courseId={courseId} disabled={!online} />}</TabPanel>
          {uploads.length > 0 && <section aria-label="Your files" className="mt-6"><ul className="divide-y divide-line border-y border-line">{uploads.map((u) => <Row key={u.id} u={u} />)}</ul></section>}
        </div>
        <aside className="space-y-6"><CourseSelect value={courseId} onChange={setCourseId} />
          <dl className="space-y-3 text-sm text-ink-2"><div><dt className="font-semibold text-ink">Works with</dt><dd>PDF, .pptx, .docx, text, Markdown, JPG, PNG, HEIC</dd></div><div><dt className="font-semibold text-ink">Limits</dt><dd>{limits ? `${limits.maxFileMb} MB and ${limits.maxPages} pages or slides a file` : '50 MB and 300 pages or slides a file'}</dd></div>
            <div><dt className="font-semibold text-ink">Who reads it</dt><dd>When you generate study items, the text goes to {limits ? list(limits.aiProviders) : 'an AI provider'}. <Link className="link" to="/privacy">Privacy</Link></dd></div></dl></aside>
      </div>
    </div>
  );
}

function Drop({ courseId, maxMb, disabled }: { courseId: string | null; maxMb: number; disabled: boolean }) {
  const [over, setOver] = useState(false), file = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const take = (l: FileList | null) => { if (l?.length) addFiles(l, courseId, maxMb); };
  const drag = (on: boolean) => (e: DragEvent) => { e.preventDefault(); if (!disabled) setOver(on); };
  return (
    <div onDragOver={drag(true)} onDragEnter={drag(true)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files); }}
      className={cx('relative flex flex-col items-start justify-end gap-5 overflow-hidden rounded-block p-6 text-block transition-colors duration-150 md:min-h-80 md:p-8', over ? 'bg-sage' : 'bg-lilac', disabled && 'opacity-50')}>
      <div aria-hidden className="pointer-events-none absolute top-6 right-8 hidden md:block">{[-14, -4, 9].map((r, i) => <span key={r} className={cx('absolute top-0 right-0 h-32 w-24 origin-bottom-right rounded-card border-2 border-block bg-white transition-transform duration-300 ease-base')} style={{ transform: `translateX(${(i - 2) * (over ? 46 : 26)}px) rotate(${over ? r * 0.4 : r}deg)` }}><span className="mx-3 mt-4 block h-1.5 rounded-full bg-block/70" /><span className="mx-3 mt-2 block h-1.5 w-1/2 rounded-full bg-block/30" /></span>)}</div>
      <p className="t-h2 max-w-[18ch] md:text-[2rem]">{over ? 'Let go to add' : <><span className="hidden md:inline">Drop your files here</span><span className="md:hidden">Pick files or take a photo</span></>}</p>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Button variant="block" size="lg" icon={Upload} disabled={disabled} onClick={() => file.current?.click()}>Choose files</Button>
        <Button variant="blockLine" size="lg" icon={Camera} disabled={disabled} onClick={() => camera.current?.click()} className="md:pointer-fine:hidden">Take a photo</Button>
      </div>
      <input ref={file} type="file" multiple accept={ACCEPT} aria-label="Choose files" className="sr-only" tabIndex={-1} onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      <input ref={camera} type="file" accept="image/*" capture="environment" aria-label="Take a photo" className="sr-only" tabIndex={-1} onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

function Row({ u }: { u: Item }) {
  const m = useDoc('material', u.materialId ?? undefined);
  const stage = u.phase === 'done' ? (m?.status === 'ready' ? 'ready' : m?.status === 'failed' ? 'failed' : 'reading') : u.phase;
  const text = { waiting: 'Waiting', sending: `Uploading, ${Math.round(u.progress * 100)}%`, checking: 'Uploaded', reading: m?.progress && m.progress.total > 1 ? `Reading, ${m.progress.done} of ${m.progress.total}` : 'Reading', ready: m ? (m.ocrReviewed ? `Ready, ${unitText(m)}` : 'Ready. Check the recognized text first.') : 'Ready', failed: u.error || m?.error?.message || 'Could not be read' }[stage];
  return (
    <li data-testid="upload" data-stage={stage} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
      <div className="min-w-0 flex-1 basis-52"><p className="truncate font-semibold">{u.name} <span className="font-normal text-ink-2">{fileSize(u.size)}</span></p><p role="status" className={cx('flex items-center gap-2 text-sm', stage === 'failed' ? 'text-danger' : 'text-ink-2')}>{stage === 'reading' && <Pulse className="text-cobalt" />}{text}</p>{stage === 'sending' && <Segments value={Math.round(u.progress * 100)} max={100} cap={30} label={`Upload of ${u.name}`} on="bg-cobalt" className="mt-2 h-2" />}</div>
      {stage === 'ready' && m && <><ButtonLink size="sm" variant="line" to={`/materials/${m.id}`}>{m.ocrReviewed ? 'Open' : 'Check text'}</ButtonLink>{m.ocrReviewed && <ButtonLink size="sm" to={`/generate?materials=${m.id}`}>Make cards</ButtonLink>}</>}
      {stage === 'failed' && (u.retryable ? <Button size="sm" variant="line" icon={Retry} onClick={() => retryUpload(u.id)}>Try again</Button> : m && <ButtonLink size="sm" variant="line" to={`/materials/${m.id}`}>See options</ButtonLink>)}
      {stage !== 'ready' && stage !== 'reading' && stage !== 'checking' && <IconButton icon={Close} label={stage === 'failed' ? `Remove ${u.name}` : `Cancel ${u.name}`} onClick={() => cancelUpload(u.id)} />}
    </li>
  );
}

function Paste({ courseId, disabled }: { courseId: string | null; disabled: boolean }) {
  const go = useNavigate(), [busy, setBusy] = useState(false), [error, setError] = useState<{ all?: string; title?: string; text?: string }>({});
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError({});
      try { const { material } = await api<{ material: { id: string } }>('/materials/paste', { body: { title: f.get('title'), text: f.get('text'), courseId } }); await syncNow(); await go(`/materials/${material.id}`); }
      catch (err) { setError(err instanceof ApiError && Object.keys(err.fields).length ? err.fields : { all: messageOf(err) }); } finally { setBusy(false); }
    }}>
      {error.all && <Note tone="error">{error.all}</Note>}
      <Field label="Title" name="title" placeholder="Lecture 4, cell transport" maxLength={200} error={error.title} disabled={disabled} />
      <Area label="Text" name="text" rows={12} hint="Headings help Recall find topics. Markdown works." error={error.text} disabled={disabled} />
      <Button type="submit" busy={busy} disabled={disabled}>Save text</Button>
    </form>
  );
}
