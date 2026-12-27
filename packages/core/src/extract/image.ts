import convert from 'heic-convert';
import { Jimp } from 'jimp';
import { JobError } from '../errors.js';

const MAX_BYTES = 5 * 1024 * 1024, MAX_PIXELS = 60_000_000;

/** Reads width and height from the header, so that a huge image is refused before it is decoded. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] === 0x89 && b.length > 24) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (b[0] === 0xff) for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: v.getUint16(i + 5), width: v.getUint16(i + 7) };
    i += m === 0xff || (m >= 0xd0 && m <= 0xd9) ? (m === 0xff ? 1 : 2) : 2 + v.getUint16(i + 2);
  }
  return null;
}

/** Turns a photo into a JPEG or PNG small enough for text recognition. */
export async function prepareImage(bytes: Uint8Array, format: 'jpeg' | 'png' | 'heic'): Promise<Uint8Array> {
  const bad = () => new JobError('corrupt_file', 'This photo is damaged and cannot be opened. Take it again, or save it as a JPG.');
  let out = bytes;
  if (format === 'heic') {
    try { out = new Uint8Array(await convert({ buffer: bytes as Uint8Array<ArrayBufferLike>, format: 'JPEG', quality: 0.9 })); } catch { throw bad(); }
  }
  const size = imageSize(out);
  if (!size || !size.width || !size.height) throw bad();
  if (size.width * size.height > MAX_PIXELS) throw new JobError('too_large', 'This photo has too many pixels. Save a smaller copy and upload that.');
  if (out.length <= MAX_BYTES && Math.max(size.width, size.height) <= 10_000) return out;
  try {
    const img = await Jimp.read(Buffer.from(out));
    img.scaleToFit({ w: 3500, h: 3500 });
    return new Uint8Array(await img.getBuffer('image/jpeg', { quality: 85 }));
  } catch { throw bad(); }
}
