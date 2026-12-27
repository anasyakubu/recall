import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { messageOf } from '../../lib/api';
import { ApiError } from '../../lib/api';
import { Button, ButtonLink, Note } from '../../ui/kit';
import { AuthFrame } from './frame';

export default function Unsubscribe() {
  useTitle('Reminder emails');
  const [params] = useSearchParams(), token = params.get('token') ?? '', [state, setState] = useState<'ask' | 'busy' | 'done'>('ask'), [error, setError] = useState('');
  const stop = async () => {
    setState('busy'); setError('');
    try {
      const r = await fetch(`/api/reminders/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
      if (!r.ok) { const b = await r.json().catch(() => null) as { error?: { message: string } } | null; throw new ApiError('failed', b?.error?.message ?? 'That did not work. Try again.'); }
      setState('done');
    } catch (e) { setState('ask'); setError(e instanceof ApiError ? messageOf(e) : 'You seem to be offline. Try again in a moment.'); }
  };
  return (
    <AuthFrame title={state === 'done' ? 'Reminder emails are off' : 'Stop reminder emails?'} tone="sand" aside="Your cards will still be here.">
      {error && <Note tone="error" className="mb-5">{error}</Note>}
      <p className="text-ink-2">{state === 'done' ? 'You will not get any more of them. You can turn them back on in Settings.' : 'You will still get emails about your account, such as password resets.'}</p>
      <div className="mt-6 flex flex-wrap gap-2">{state === 'done' ? <ButtonLink to="/settings/reminders">Open reminder settings</ButtonLink> : <><Button busy={state === 'busy'} onClick={() => { void stop(); }}>Stop the emails</Button><ButtonLink to="/settings/reminders" variant="line">Change the time instead</ButtonLink></>}</div>
    </AuthFrame>
  );
}
