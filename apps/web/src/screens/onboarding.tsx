
import * as m from 'motion/react-m';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTitle } from '../app/root';
import { now } from '../data/clock';
import { useSettings } from '../data/hooks';
import { saveSettings } from '../data/store';
import { syncNow, useSync } from '../data/sync';
import { cx } from '../lib/cx';
import { Check } from '../ui/icons';
import { Button, Choices, Field, Loading, Logo, Note, Select, Switch } from '../ui/kit';

const ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return []; } })();
export function ZoneSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const all = useMemo(() => [...new Set([value, ...ZONES])].sort(), [value]);
  return <Select label="Time zone" value={value} onChange={(e) => onChange(e.target.value)} hint={`It is now ${new Intl.DateTimeFormat('en', { timeZone: value, hour: 'numeric', minute: '2-digit', weekday: 'long' }).format(now())} there.`}>{all.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</Select>;
}

/** Numbered because it is a sequence: finished steps show their answer, and one step is open at a time. */
export default function Onboarding() {
  useTitle('Set up');
  const s = useSettings(), ready = useSync((x) => x.ready), phase = useSync((x) => x.phase), go = useNavigate();
  const [step, setStep] = useState(0), [studying, setStudying] = useState(''), [goal, setGoal] = useState(20), [zone, setZone] = useState(''), [remind, setRemind] = useState(true), [time, setTime] = useState('18:00'), [busy, setBusy] = useState(false);
  useEffect(() => { if (s && ready && !zone) { setZone(s.timezone); setStudying(s.studying); setGoal(s.dailyGoal); setTime(s.reminders.time); } }, [s, ready, zone]);
  if (!s || !ready) return phase === 'offline' || phase === 'failed' ? <div className="page"><Note tone="error" action={<Button size="sm" onClick={() => { void syncNow(); }}>Try again</Button>}>Recall needs a connection to set up your account.</Note></div> : <Loading label="Getting your account ready" />;
  const finish = async (to: string) => {
    setBusy(true);
    await saveSettings({ studying: studying.trim(), dailyGoal: goal, timezone: zone, onboardedAt: now(), reminders: { ...s.reminders, enabled: remind, channels: ['email'], time } });
    void syncNow(); await go(to, { replace: true });
  };
  const steps = [
    { title: 'What are you studying?', answer: studying || 'Skipped', body: <Field label="Subject, course or exam" placeholder="Biology, second year" value={studying} maxLength={120} onChange={(e) => setStudying(e.target.value)} hint="Recall uses this to name things. You can leave it empty." /> },
    { title: 'How much each day?', answer: `${goal} reviews a day`, body: <Choices label="Reviews a day" options={[{ value: 10, label: '10, light' }, { value: 20, label: '20, steady' }, { value: 40, label: '40, serious' }, { value: 80, label: '80, exam soon' }]} value={[goal]} onChange={([v]) => setGoal(v!)} hint={`About ${Math.max(1, Math.round((goal * 9) / 60))} minutes a day at a normal pace.`} /> },
    { title: 'When should Recall remind you?', answer: remind ? `${time}, by email` : 'No reminders', body: <div className="space-y-5"><ZoneSelect value={zone} onChange={setZone} /><Switch label="Email me when cards are due" hint="Only on days when something is due and your goal is not met." checked={remind} onChange={setRemind} />{remind && <Field label="Time" type="time" value={time} onChange={(e) => { if (e.target.value) setTime(e.target.value); }} className="max-w-40" />}</div> },
  ];
  const last = step === steps.length;
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:py-14">
      <Logo className="mb-10" />
      <h1 className="t-h1 mb-8">{last ? 'Now give Recall something to work with' : 'Three quick questions'}</h1>
      <ol className="space-y-3">
        {steps.map((x, i) => (
          <li key={x.title} className={cx('rounded-block transition-colors duration-200', i === step ? 'bg-sunken p-5 md:p-7' : 'px-5 py-3 md:px-7')}>
            <div className="flex items-center gap-4">
              <span aria-hidden className={cx('t-fig grid size-9 shrink-0 place-items-center rounded-full', i < step ? 'bg-sage text-block' : i === step ? 'bg-ink text-on-ink' : 'bg-sunken text-ink-3')}>{i < step ? <Check size={18} weight="bold" /> : i + 1}</span>
              <h2 className={cx('t-h3 flex-1', i > step && 'text-ink-3')}>{x.title}</h2>
              {i < step && <button type="button" onClick={() => setStep(i)} className="link shrink-0 text-right text-sm" aria-label={`Change: ${x.title} ${x.answer}`}>{x.answer}</button>}
            </div>
            {i === step && <m.form initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="mt-5 space-y-5" onSubmit={(e) => { e.preventDefault(); setStep(i + 1); }}>{x.body}<Button type="submit">Continue</Button></m.form>}
          </li>
        ))}
      </ol>
      {last && (
        <div className="mt-6 rounded-block bg-sun p-6 text-block md:p-8">
          <h2 className="t-h2">Upload a lecture, chapter or photo of your notes</h2>
          <p className="mt-2 max-w-prose">Recall reads it and suggests cards. You choose which ones to keep.</p>
          <div className="mt-6 flex flex-wrap gap-2"><Button variant="block" size="lg" busy={busy} onClick={() => { void finish('/materials/add'); }}>Add material</Button><Button variant="blockLine" size="lg" disabled={busy} onClick={() => { void finish('/decks?new=1'); }}>Write my own cards</Button></div>
        </div>
      )}
    </div>
  );
}
