import { renderCloze, type Card } from '@recall/shared';
import { useImage } from '../data/hooks';
import { cx } from '../lib/cx';
import { Markdown } from './markdown';

export type FaceCard = Pick<Card, 'type' | 'front' | 'back' | 'frontImageId' | 'backImageId'>;
/** What each side shows for one prompt of a card. Reversed cards swap sides, and gap cards hide one gap at a time. */
export function faces(c: FaceCard, ord: number): { q: { text: string; image: string | null }; a: { text: string; image: string | null } } {
  const front = { text: c.front, image: c.frontImageId }, back = { text: c.back, image: c.backImageId };
  if (c.type === 'reversed' && ord === 1) return { q: back, a: front };
  if (c.type === 'cloze') return { q: { text: renderCloze(c.front, ord, 'question'), image: c.frontImageId }, a: { text: `${renderCloze(c.front, ord, 'answer')}${c.back.trim() ? `\n\n${c.back}` : ''}`, image: c.backImageId ?? c.frontImageId } };
  return { q: front, a: back };
}
export function CardImage({ id, className }: { id: string; className?: string }) {
  const { url, missing } = useImage(id);
  if (missing) return <p className="rounded-field bg-sunken px-4 py-3 text-sm text-ink-2">This picture is not on this device.</p>;
  return url ? <img src={url} alt="Picture on this card" className={cx('max-h-[38dvh] max-w-full rounded-field object-contain', className)} /> : <span className="block h-40 w-full animate-pulse rounded-field bg-sunken" />;
}
export function Face({ text, image, className }: { text: string; image: string | null; className?: string }) {
  const long = text.length > 220;
  return <div className={cx('flex w-full flex-col items-center gap-5', long ? 'text-left' : 'text-center', className)}>{image && <CardImage id={image} />}{text.trim() && <Markdown className={cx('w-full', long ? 'text-lg' : text.length > 90 ? 'text-xl md:text-2xl' : 'font-display text-2xl leading-tight font-semibold md:text-[2rem]')}>{text}</Markdown>}</div>;
}
