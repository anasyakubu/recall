import type { Course, Material } from '@recall/shared';
import { plural } from '@recall/shared';
import { useState } from 'react';
import type { Icon } from '@phosphor-icons/react';
import { create } from '../../data/store';
import { useCourses } from '../../data/hooks';
import { FileDoc, FilePdf, FilePpt, FileText, Image } from '../../ui/icons';
import { Button, Dialog, Field, Select } from '../../ui/kit';

export const KIND_ICON: Record<string, Icon> = { pdf: FilePdf, pptx: FilePpt, docx: FileDoc, text: FileText, image: Image };
export const unitText = (m: Material) => (m.unitName === 'photo' ? '1 photo' : plural(m.passageCount, m.unitName));
const COLORS = ['lilac', 'sky', 'sage', 'sand', 'coral'] as const;

export function NewCourse({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState(''), courses = useCourses();
  return (
    <Dialog open={open} onClose={onClose} title="New course">
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; onDone(await create('course', { name: name.trim(), color: COLORS[(courses?.length ?? 0) % COLORS.length] })); setName(''); onClose(); }}>
        <Field label="Name" placeholder="Biology 201" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
        <Button type="submit" full disabled={!name.trim()}>Create course</Button>
      </form>
    </Dialog>
  );
}
export function CourseSelect({ value, onChange, label = 'Course' }: { value: string | null; onChange: (id: string | null) => void; label?: string }) {
  const courses = useCourses(), [adding, setAdding] = useState(false);
  return <><Select label={label} value={value ?? ''} onChange={(e) => (e.target.value === '+' ? setAdding(true) : onChange(e.target.value || null))}><option value="">No course</option>{courses?.map((c: Course) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="+">New course…</option></Select><NewCourse open={adding} onClose={() => setAdding(false)} onDone={onChange} /></>;
}
