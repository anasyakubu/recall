import { memo, useEffect, useMemo, useState } from 'react';
import { plain } from '../data/store';
import { cx } from '../lib/cx';

type Rich = typeof import('./rich-text');
let rich: Rich | null = null, loading: Promise<void> | null = null;
/** The formatting engine is heavier than most cards need, so it is fetched when the first formatted text appears. */
export const loadRich = () => (loading ??= import('./rich-text').then((x) => { rich = x; }).catch(() => { loading = null; }));
/** Anything that Markdown, math or HTML could give a meaning to. A plain sentence has none of it. */
export const isFormatted = (s: string) => /[*_`#<>[\]$=~|\\&]|^\s*(?:[-+]|\d+[.)])\s|:\/\/|www\.|@|^ {4}|^\s*-{3}/m.test(s);

export const Markdown = memo(function Markdown({ children, className }: { children: string; className?: string }) {
  const [round, setRound] = useState(0), formatted = isFormatted(children);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `round` marks that a part of the engine has arrived
  const out = useMemo(() => (formatted && rich ? rich.toHtml(children) : null), [children, formatted, round]);
  const needsMath = out?.needsMath ?? false;
  useEffect(() => {
    let live = true; const again = () => { if (live) setRound((n) => n + 1); };
    if (formatted && !rich) void loadRich().then(again); else if (needsMath) void rich!.loadKatex().then(again);
    return () => { live = false; };
  }, [formatted, needsMath, round]);
  if (out) return <div className={cx('md', className)} dangerouslySetInnerHTML={{ __html: out.html }} />;
  return <div className={cx('md', className)}>{(formatted ? plain(children) : children).split(/\n{2,}/).filter((p) => p.trim()).map((p, i) => <p key={i} className="whitespace-pre-line">{p.trim()}</p>)}</div>;
});
