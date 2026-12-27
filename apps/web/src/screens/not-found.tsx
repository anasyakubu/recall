import { useTitle } from '../app/root';
import { useSession } from '../lib/session';
import { ButtonLink } from '../ui/kit';

export default function NotFound() {
  useTitle('Page not found');
  const user = useSession((s) => s.user);
  return (
    <main className="page grid min-h-dvh content-center justify-items-start gap-8">
      <h1 className="t-display flex flex-wrap items-center gap-x-[0.2em]">This page<span className="inline-flex items-center gap-[0.2em]"><span aria-hidden className="inline-block h-[0.78em] w-[0.6em] -rotate-12 rounded-[0.12em] bg-coral" />slipped</span> your mind</h1>
      <p className="max-w-prose text-lg text-ink-2">Ours too. Nothing lives at this address.</p>
      <div className="flex flex-wrap gap-2"><ButtonLink to={user ? '/today' : '/'} size="lg">{user ? 'Go to Today' : 'Go to the start'}</ButtonLink></div>
    </main>
  );
}
