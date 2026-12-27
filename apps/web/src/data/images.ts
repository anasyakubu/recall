import { MAX_IMAGE_BYTES } from '@recall/shared';
import { db } from './db';
import { newId } from './store';
import { syncSoon } from './sync';

const KEEP = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], LONG_SIDE = 1600;
/** Saves a picture on this device straight away. It uploads with the next sync. */
export async function addImage(file: Blob): Promise<string> {
  let blob = file;
  if (!KEEP.includes(file.type) || file.size > 600_000) {
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error('This picture cannot be opened here. Save it as JPG or PNG and try again.');
    if (file.type !== 'image/gif') {
      const k = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height)), canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k); canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.86));
      if (small && (small.size < file.size || !KEEP.includes(file.type))) blob = small;
    }
    bmp.close();
  }
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('Pictures can be up to 8 MB.');
  const id = newId();
  await db().media.add({ id, blob: new Blob([blob], { type: blob.type }), size: blob.size, uploaded: 0 });
  syncSoon();
  return id;
}
