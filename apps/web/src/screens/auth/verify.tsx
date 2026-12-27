import type { SessionResponse } from '@recall/shared';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { enter } from '../../lib/account';
import { authPost, isOffline, messageOf } from '../../lib/api';
import { Button, ButtonLink, Loading, Note } from '../../ui/kit';
import { AuthFrame } from './frame';

export default function Verify() {
  useTitle('Confirm your email');
  const [params] = useSearchParams(), token = params.get('token') ?? '', go = useNavigate(), started = useRef(false);
  const [error, setError] = useState<unknown>(token ? null : new Error());
  const run = async () => {
    setError(null);
    try { await enter(await authPost<SessionResponse>('verify', { token })); await go('/welcome', { replace: true }); } catch (e) { setError(e); }
  };
  useEffect(() => { if (token && !started.current) { started.current = true; void run(); } });
  return (
    <AuthFrame title={error ? 'That did not work' : 'Confirming your email'} tone="sage" aside="One tap and you are in.">
      {error ? <><Note tone="error">{token ? messageOf(error) : 'This link is incomplete. Open it again from the email.'}</Note><div className="mt-6 flex flex-wrap gap-2">{isOffline(error) && <Button onClick={() => { void run(); }}>Try again</Button>}<ButtonLink to="/sign-in" variant={isOffline(error) ? 'line' : 'ink'}>Sign in to get a new link</ButtonLink></div></> : <Loading label="This takes a second" />}
    </AuthFrame>
  );
}
