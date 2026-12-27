import { Link } from 'react-router';
import { useTitle } from '../app/root';
import { useSession } from '../lib/session';
import { Logo } from '../ui/kit';

const PARTS: [string, string[]][] = [
  ['What Recall stores', ['Your email address and a one-way hash of your password. We cannot read your password.', 'The files you upload, the text read from them, and everything made from them.', 'Your decks, cards, reviews, quiz results and settings.', 'For each AI request: the provider, the model, the number of tokens, how long it took and what it cost. Not the content.']],
  ['Who processes your files', ['When you generate cards, quizzes, summaries or key terms, or ask a question, the text of the pages you chose is sent to an AI provider: OpenAI or Anthropic, depending on how this copy of Recall is set up. The upload screen names the one in use.', 'Scanned pages and photos are sent to Amazon Textract to recognize the text.', 'Files, email and background work run on Amazon Web Services. The database runs on MongoDB Atlas, and the website on Vercel.', 'Do not upload material that you are not allowed to share with these companies.']],
  ['What stays on your device', ['Your decks, cards, reviews and saved summaries are kept in this browser, so that you can study offline.', 'Signing out removes them from the device. Recall warns you first if something has not been synced.']],
  ['Cookies', ['One, to keep you signed in. Scripts cannot read it. There are no advertising or tracking cookies.']],
  ['Reminders', ['Only if you turn them on. Every reminder email has a link that stops them with one tap.']],
  ['Your choices', ['Download everything as a JSON file from Settings.', 'Delete a material to remove its file and text. You choose whether to keep the cards made from it.', 'Delete your account to remove all of it: files, text, cards, reviews and your address.']],
];
export default function Privacy() {
  useTitle('Privacy');
  const user = useSession((s) => s.user);
  return (
    <>
      <header className="page !pb-0"><Link to={user ? '/today' : '/'} aria-label="Recall home" className="rounded-md"><Logo /></Link></header>
      <main className="page grid gap-x-16 gap-y-10 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="md:sticky md:top-10 md:self-start"><h1 className="t-h1">What happens to your data</h1><p className="mt-3 text-ink-2">The short version: it is used to help you study, and for nothing else. Recall does not sell it or show ads.</p>
          <nav aria-label="On this page" className="mt-6 hidden space-y-1 md:block">{PARTS.map(([t], i) => <a key={t} href={`#p${i}`} className="block rounded-md py-1 font-medium text-ink-2 hover:text-ink">{t}</a>)}</nav></div>
        <div className="space-y-10">{PARTS.map(([t, lines], i) => <section key={t} id={`p${i}`} className="scroll-mt-8"><h2 className="t-h2 mb-3">{t}</h2><ul className="max-w-prose space-y-2.5">{lines.map((l) => <li key={l}>{l}</li>)}</ul></section>)}</div>
      </main>
    </>
  );
}
