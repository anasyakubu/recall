export type Theme = 'system' | 'light' | 'dark';
const media = matchMedia('(prefers-color-scheme: dark)');
let current: Theme = 'system';
function paint() {
  const dark = current === 'dark' || (current === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#121019' : '#FFFFFF');
}
export function setTheme(t: Theme) { current = t; try { localStorage.setItem('recall:theme', t); } catch { /* lasts for this visit */ } paint(); }
media.addEventListener('change', paint);
try { current = (localStorage.getItem('recall:theme') as Theme | null) ?? 'system'; } catch { /* system */ }
paint();
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
