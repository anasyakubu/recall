import { useState } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../../app/root';
import { authPost } from '../../lib/api';
import { Button, Field, Note } from '../../ui/kit';
import { toast } from '../../ui/toast';
import { AuthFrame } from './frame';
import { useForm } from './use-form';

export default function SignUp() {
  useTitle('Create an account');
  const [sent, setSent] = useState<{ email: string; password: string } | null>(null), [again, setAgain] = useState(false);
  const post = (email: string, password: string) => authPost('signup', { email, password, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const f = useForm(async ({ email = '', password = '' }) => { await post(email, password); setSent({ email, password }); });
  if (sent) return (
    <AuthFrame title="Check your email" tone="lilac" aside="One tap and you are in.">
      <p>We sent a link to <strong>{sent.email}</strong>. Open it on this device to finish. It works for 24 hours.</p>
      <p className="mt-3 text-ink-2">Nothing there? Look in your spam folder, or send it again.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="line" busy={again} onClick={async () => { setAgain(true); try { await post(sent.email, sent.password); toast({ text: 'Sent again' }); } catch { toast({ text: 'Could not send it. Try again in a minute.', tone: 'error' }); } finally { setAgain(false); } }}>Send it again</Button>
        <Button variant="bare" onClick={() => setSent(null)}>Use a different address</Button>
      </div>
    </AuthFrame>
  );
  return (
    <AuthFrame title="Create your account" aside="Study a card today. See it again just before you would forget.">
      <form onSubmit={f.onSubmit} noValidate className="space-y-4">
        {f.error && <Note tone="error">{f.error}</Note>}
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" required error={f.fields.email} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters. A few random words work well." error={f.fields.password} />
        <Button type="submit" full size="lg" busy={f.busy}>Create account</Button>
      </form>
      <p className="mt-5 text-sm text-ink-2">Uploaded files may be processed by an AI provider. <Link className="link" to="/privacy">Read what happens to your data</Link>.</p>
      <p className="mt-6">Already have an account? <Link className="link" to="/sign-in">Sign in</Link></p>
    </AuthFrame>
  );
}
