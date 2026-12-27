import { crc32, deflateRawSync } from 'node:zlib';
/** Builds a one-file zip by hand, so that it can be hostile. */
export function bomb({ name, size = 0, claim, text }: { name: string; size?: number; claim?: number; text?: string }): Uint8Array {
  const data = text ? Buffer.from(text) : Buffer.alloc(size, 65), packed = deflateRawSync(data), n = Buffer.from(name), said = claim ?? data.length;
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(said, 22); local.writeUInt16LE(n.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(crc32(data), 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(said, 24); dir.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + packed.length, 16);
  return new Uint8Array(Buffer.concat([local, n, packed, dir, n, end]));
}
