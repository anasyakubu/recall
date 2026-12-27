import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { memo, useEffect, useMemo, useState } from 'react';
import { cx } from '../lib/cx';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const math = (display: boolean, rule: RegExp) => ({
  name: display ? 'mathBlock' : 'math', level: 'inline' as const,
  start: (s: string) => { const i = s.indexOf('$'); return i < 0 ? undefined : i; },
  tokenizer(s: string) { const m = rule.exec(s); return m ? { type: display ? 'mathBlock' : 'math', raw: m[0], text: m[1]!.trim() } : undefined; },
  renderer: (t: { text?: string }) => `<span data-math="${escape(t.text ?? '')}"${display ? ' data-display="1"' : ''}>${escape(t.text ?? '')}</span>`,
});
const marked = new Marked({ gfm: true, breaks: true, async: false }, {
  extensions: [
    math(true, /^\$\$([^$]+?)\$\$/) as never,
    // A price such as "$5 and $6" is not math: the closing sign must touch its content and not be followed by a digit.
    math(false, /^\$([^\s$](?:[^$\n]*[^\s$\\])?)\$(?!\d)/) as never,
    { name: 'mark', level: 'inline', start: (s: string) => { const i = s.indexOf('=='); return i < 0 ? undefined : i; }, tokenizer(s: string) { const m = /^==(.+?)==/s.exec(s); return m ? { type: 'mark', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]!) } : undefined; }, renderer(t) { return `<mark>${this.parser.parseInline(t.tokens ?? [])}</mark>`; } },
  ],
});
/** Remote images are left out: they would tell other servers when someone studies. Card images have their own field. */
const CLEAN = { ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'a', 'mark', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'span', 'sub', 'sup'], ALLOWED_ATTR: ['href', 'data-math', 'data-display', 'start'], ALLOWED_URI_REGEXP: /^https?:\/\//i, RETURN_DOM_FRAGMENT: true as const };

type Katex = (typeof import('katex'))['default'];
let katex: Katex | null = null, loading: Promise<void> | null = null;
const loadKatex = () => (loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([k]) => { katex = k.default; }).catch(() => { loading = null; }));

export function toHtml(source: string): { html: string; needsMath: boolean } {
  const holder = document.createElement('div');
  holder.append(DOMPurify.sanitize(marked.parse(source) as string, CLEAN) as unknown as DocumentFragment);
  for (const a of holder.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  const spans = [...holder.querySelectorAll<HTMLElement>('[data-math]')];
  // Added after cleaning, from KaTeX's own output with untrusted commands turned off.
  if (katex) for (const el of spans) el.innerHTML = katex.renderToString(el.dataset.math ?? '', { displayMode: el.dataset.display === '1', throwOnError: false, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 });
  return { html: holder.innerHTML, needsMath: spans.length > 0 && !katex };
}
export const Markdown = memo(function Markdown({ children, className }: { children: string; className?: string }) {
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `ready` marks that KaTeX has arrived
  const { html, needsMath } = useMemo(() => toHtml(children), [children, ready]);
  useEffect(() => { if (needsMath) void loadKatex().then(() => setReady(true)); }, [needsMath]);
  return <div className={cx('md', className)} dangerouslySetInnerHTML={{ __html: html }} />;
});
