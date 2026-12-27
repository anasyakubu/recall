import { BLOCK_COLORS, type BlockColor } from '@recall/shared';
import { useState } from 'react';
import { useDecks } from '../data/hooks';
import { create } from '../data/store';
import { BLOCK, cx } from '../lib/cx';
import { Area, Button, Dialog, Field, Select } from './kit';
import { CourseSelect } from '../screens/materials/shared';

export interface DeckValues { title: string; description: string; color: BlockColor; tags: string[]; courseId: string | null }
export const BLANK_DECK: DeckValues = { title: '', description: '', color: 'lilac', tags: [], courseId: null };
export function DeckForm({ value, action, onSave }: { value: DeckValues; action: string; onSave: (v: DeckValues) => Promise<void> }) {
  const [v, setV] = useState(value), [tags, setTags] = useState(value.tags.join(', ')), [error, setError] = useState('');
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (!v.title.trim()) { setError('Give the deck a name'); return; } await onSave({ ...v, title: v.title.trim(), tags: [...new Set(tags.split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 30) }); }}>
      <Field label="Name" value={v.title} maxLength={160} autoFocus placeholder="Cell transport" error={error || undefined} onChange={(e) => { setV({ ...v, title: e.target.value }); setError(''); }} />
      <fieldset><legend className="mb-2 text-sm font-semibold">Color</legend><div className="flex gap-2">{BLOCK_COLORS.filter((c) => c !== 'sun').map((c) => <label key={c} title={c} className={cx('relative size-11 rounded-control border-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt', BLOCK[c], v.color === c ? 'border-ink' : 'border-transparent')}><input type="radio" name="color" aria-label={c} checked={v.color === c} onChange={() => setV({ ...v, color: c })} className="absolute inset-0 cursor-pointer opacity-0" /></label>)}</div></fieldset>
      <Area label="Description" rows={2} value={v.description} maxLength={2000} hint="Optional" onChange={(e) => setV({ ...v, description: e.target.value })} />
      <Field label="Tags" value={tags} hint="Separate with commas" onChange={(e) => setTags(e.target.value)} />
      <CourseSelect value={v.courseId} onChange={(courseId) => setV({ ...v, courseId })} />
      <Button type="submit" full>{action}</Button>
    </form>
  );
}
export function NewDeck({ open, onClose, onDone, start = BLANK_DECK }: { open: boolean; onClose: () => void; onDone: (id: string) => void; start?: DeckValues }) {
  return <Dialog open={open} onClose={onClose} title="New deck"><DeckForm value={start} action="Create deck" onSave={async (v) => { const id = await create('deck', { ...v }); onClose(); onDone(id); }} /></Dialog>;
}
export function DeckSelect({ value, onChange, label = 'Deck', start }: { value: string; onChange: (id: string) => void; label?: string; start?: DeckValues }) {
  const decks = useDecks(), [adding, setAdding] = useState(false);
  return <><Select label={label} value={value} onChange={(e) => (e.target.value === '+' ? setAdding(true) : onChange(e.target.value))}>{!value && <option value="">Choose a deck</option>}{decks?.filter((d) => d.archivedAt === null || d.id === value).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}<option value="+">New deck…</option></Select><NewDeck open={adding} onClose={() => setAdding(false)} onDone={onChange} {...(start ? { start } : {})} /></>;
}
