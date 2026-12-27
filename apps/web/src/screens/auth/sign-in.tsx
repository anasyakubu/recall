import { plural, type SessionResponse } from '@recall/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { pendingFor } from '../../data/db';
import { enter } from '../../lib/account';
import { authPost } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Button, Confirm, Field, Note } from '../../ui/kit';
import { AuthFrame } from './frame';
import { useForm } from './use-form';

export default function SignIn() {
  useTitle('Sign in');
  const { user, ended } = useSession(), go = useNavigate(), [params] = useSearchParams();
  const [pending, setPending] = useState(0), [other, setOther] = useState<SessionResponse | null>(null);
  useEffect(() => { if (user) void pendingFor(user.id).then(setPending); }, [user]);
  const finish = async (s: SessionResponse) => { await enter(s); const next = params.get('next') ?? ''; await go(/^\/(?!\/)[^\\]*$/.test(next) ? next : '/today', { replace: true }); };
  const f = useForm(async ({ email, password }) => {
    const s = await authPost<SessionResponse>('signin', { email, password });
    if (user && pending && s.user.id !== user.id) setOther(s); else await finish(s);
  });
  return (
    <AuthFrame title={ended ? 'Sign in again' : 'Welcome back'} tone="lilac" aside="Your next cards are waiting.">
      {ended && user && <Note tone="info" className="mb-5">Your session ended. {pending ? `${plural(pending, 'change')} on this device will sync once you are back.` : 'Your decks are still on this device.'}</Note>}
      <form onSubmit={f.onSubmit} noValidate className="space-y-4">
        {f.error && <Note tone={f.code === 'unverified' ? 'info' : 'error'}>{f.error}</Note>}
        <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={ended ? user?.email : undefined} required error={f.fields.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required error={f.fields.password} />
        <Button type="submit" full size="lg" busy={f.busy}>Sign in</Button>
      </form>
      <p className="mt-6 flex flex-wrap justify-between gap-3"><Link className="link" to="/reset-password">Forgot your password?</Link><span>New here? <Link className="link" to="/sign-up">Create an account</Link></span></p>
      <Confirm open={other !== null} onClose={() => { setOther(null); void authPost('signout').catch(() => undefined); }} title="Use a different account?" action="Remove them and continue" danger onConfirm={() => finish(other!)}>
        <p>This device still holds {plural(pending, 'change')} by {user?.email} that never synced. Continuing removes them for good.</p>
      </Confirm>
    </AuthFrame>
  );
}
