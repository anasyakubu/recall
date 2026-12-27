import type { SessionResponse } from '@recall/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { enter } from '../../lib/account';
import { authPost } from '../../lib/api';
import { Button, Field, Note } from '../../ui/kit';
import { toast } from '../../ui/toast';
import { AuthFrame } from './frame';
import { useForm } from './use-form';

export default function Reset() {
  useTitle('Reset your password');
  const [params] = useSearchParams(), token = params.get('token'), go = useNavigate(), [sent, setSent] = useState('');
  const ask = useForm(async ({ email = '' }) => { await authPost('forgot', { email }); setSent(email); });
  const set = useForm(async ({ password }) => { await enter(await authPost<SessionResponse>('reset', { token, password })); toast({ text: 'Password changed. Other devices were signed out.' }); await go('/today', { replace: true }); });
  if (token) return (
    <AuthFrame title="Choose a new password" tone="sky" aside="Something you will remember. Fitting, really.">
      <form onSubmit={set.onSubmit} noValidate className="space-y-4">
        {set.error && <Note tone="error" action={set.code === 'link_expired' && <Link className="link" to="/reset-password">Get a new link</Link>}>{set.error}</Note>}
        <Field label="New password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters. This signs you out on your other devices." error={set.fields.password} />
        <Button type="submit" full size="lg" busy={set.busy}>Save password</Button>
      </form>
    </AuthFrame>
  );
  return (
    <AuthFrame title={sent ? 'Check your email' : 'Reset your password'} tone="sky" aside="Something you will remember. Fitting, really.">
      {sent ? <p>If <strong>{sent}</strong> has an account, a link to choose a new password is on its way. It works for one hour.</p> : (
        <form onSubmit={ask.onSubmit} noValidate className="space-y-4">
          {ask.error && <Note tone="error">{ask.error}</Note>}
          <Field label="Email" name="email" type="email" autoComplete="email" required error={ask.fields.email} hint="We will send you a link to choose a new one." />
          <Button type="submit" full size="lg" busy={ask.busy}>Send the link</Button>
        </form>
      )}
      <p className="mt-6"><Link className="link" to="/sign-in">Back to sign in</Link></p>
    </AuthFrame>
  );
}
