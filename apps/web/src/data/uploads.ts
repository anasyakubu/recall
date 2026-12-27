import type { Material, UploadTarget } from '@recall/shared';
import { create } from 'zustand';
import { api, ApiError, messageOf } from '../lib/api';
import { db } from './db';
import { syncNow } from './sync';

export interface Upload { id: string; name: string; size: number; phase: 'waiting' | 'sending' | 'checking' | 'done' | 'failed'; progress: number; error: string; retryable: boolean; materialId: string | null }
interface Entry { file: File; courseId: string | null; abort: AbortController }
/** Lives outside the upload screen, so leaving it does not stop anything. */
export const useUploads = create<{ list: Upload[] }>(() => ({ list: [] }));
const entries = new Map<string, Entry>();
const set = (id: string, patch: Partial<Upload>) => useUploads.setState((s) => ({ list: s.list.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
const PARALLEL = 3;

const EXT = /\.(pdf|pptx|docx|txt|md|markdown|jpe?g|png|heic|heif)$/i;
export const ACCEPT = '.pdf,.pptx,.docx,.txt,.md,.markdown,.jpg,.jpeg,.png,.heic,.heif,.ppt,.doc';
/** Quick answers before anything is sent. The server and the worker check again. */
function precheck(f: File, maxMb: number): string {
  const old = /\.(ppt|doc)$/i.exec(f.name);
  if (old) return `Recall cannot read old .${old[1]!.toLowerCase()} files. Open it, save it as .${old[1]!.toLowerCase()}x or PDF, and add that version.`;
  if (!EXT.test(f.name)) return 'Recall can read PDF, .pptx, .docx, text, Markdown and photos (JPG, PNG, HEIC).';
  if (f.size === 0) return 'This file is empty.';
  if (f.size > maxMb * 1024 * 1024) return `This file is larger than ${maxMb} MB. Compress it or split it into parts.`;
  return '';
}
function post(t: UploadTarget, file: File, signal: AbortSignal, onProgress: (p: number) => void): Promise<void> {
  // fetch cannot report upload progress, so this one request uses XMLHttpRequest.
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest(), form = new FormData();
    for (const [k, v] of Object.entries(t.fields)) form.append(k, v);
    form.append('file', file, file.name);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status < 300 ? ok() : no(new ApiError('upload', 'The file storage refused this upload. Try again.', x.status)));
    x.onerror = () => no(new ApiError('offline', 'The upload was interrupted. Check your connection and try again.'));
    x.onabort = () => no(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => x.abort(), { once: true });
    x.open('POST', t.url); x.send(form);
  });
}
async function run(id: string) {
  const e = entries.get(id)!, { signal } = e.abort;
  let materialId: string | null = null;
  try {
    set(id, { phase: 'sending', progress: 0, error: '' });
    const r = await api<{ material: Material; upload: UploadTarget }>('/materials', { body: { fileName: e.file.name, size: e.file.size, mime: e.file.type, courseId: e.courseId }, signal });
    materialId = r.material.id; set(id, { materialId });
    await post(r.upload, e.file, signal, (progress) => set(id, { progress }));
    set(id, { phase: 'checking', progress: 1 });
    await api(`/materials/${materialId}/complete`, { method: 'POST', signal });
    set(id, { phase: 'done' }); entries.delete(id);
  } catch (err) {
    // The half-made material must not stay in the library.
    if (materialId) void api(`/materials/${materialId}?generated=delete`, { method: 'DELETE' }).catch(() => undefined);
    if (signal.aborted) return;
    set(id, { phase: 'failed', materialId: null, error: messageOf(err), retryable: !(err instanceof ApiError && (err.status === 415 || err.status === 413)) });
  } finally { next(); void syncNow(); }
}
function next() {
  const { list } = useUploads.getState();
  let room = PARALLEL - list.filter((u) => u.phase === 'sending' || u.phase === 'checking').length;
  for (const u of list) if (u.phase === 'waiting' && room-- > 0) void run(u.id);
}
export function addFiles(files: Iterable<File>, courseId: string | null, maxMb: number) {
  const added = [...files].map((file): Upload => {
    const id = crypto.randomUUID(), error = precheck(file, maxMb);
    entries.set(id, { file, courseId, abort: new AbortController() });
    return { id, name: file.name || 'Photo.jpg', size: file.size, phase: error ? 'failed' : 'waiting', progress: 0, error, retryable: false, materialId: null };
  });
  useUploads.setState((s) => ({ list: [...added, ...s.list] }));
  next();
}
export function cancelUpload(id: string) { entries.get(id)?.abort.abort(); entries.delete(id); useUploads.setState((s) => ({ list: s.list.filter((u) => u.id !== id) })); next(); }
export function retryUpload(id: string) { const e = entries.get(id); if (!e) return; e.abort = new AbortController(); set(id, { phase: 'waiting', error: '' }); next(); }
export const clearDone = () => useUploads.setState((s) => ({ list: s.list.filter((u) => u.phase !== 'done') }));
export function dropUploads() { for (const e of entries.values()) e.abort.abort(); entries.clear(); useUploads.setState({ list: [] }); }
export const isReading = (m: Material) => m.status === 'queued' || m.status === 'reading';
export const rereading = (id: string) => db().material.update(id, { status: 'queued', error: null, progress: null });
