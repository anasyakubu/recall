import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { UploadTarget } from '@recall/shared';
import { readPayload, signPayload } from '../crypto.js';
import type { Env } from '../env.js';
import { awsConfig } from './aws.js';

export interface Storage {
  /** A short-lived form the browser posts the file to. Type and maximum size are enforced by the receiver. */
  presignUpload(o: { key: string; mime: string; maxBytes: number }): Promise<UploadTarget>;
  presignDownload(key: string, o?: { fileName?: string; mime?: string }): Promise<string>;
  size(key: string): Promise<number | null>;
  get(key: string): Promise<Uint8Array>;
  put(key: string, body: Uint8Array, mime: string): Promise<void>;
  delete(keys: string[]): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
}

const UPLOAD_TTL = 15 * 60, DOWNLOAD_TTL = 5 * 60;
const disposition = (name?: string) => (name ? `inline; filename*=UTF-8''${encodeURIComponent(name)}` : undefined);

export class S3Storage implements Storage {
  private s3: S3Client;
  private bucket: string;
  constructor(env: Env, client?: S3Client) {
    this.s3 = client ?? new S3Client({ ...awsConfig(env), requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });
    this.bucket = env.S3_BUCKET!;
  }
  async presignUpload({ key, mime, maxBytes }: { key: string; mime: string; maxBytes: number }): Promise<UploadTarget> {
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucket, Key: key, Expires: UPLOAD_TTL,
      Fields: { 'Content-Type': mime }, Conditions: [['content-length-range', 1, maxBytes], ['eq', '$Content-Type', mime]],
    });
    return { url, fields, expiresAt: Date.now() + UPLOAD_TTL * 1000 };
  }
  presignDownload(key: string, o: { fileName?: string; mime?: string } = {}) {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition(o.fileName), ResponseContentType: o.mime }), { expiresIn: DOWNLOAD_TTL });
  }
  async size(key: string) {
    try { return (await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))).ContentLength ?? 0; }
    catch (e) { if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null; throw e; }
  }
  async get(key: string) { return (await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))).Body!.transformToByteArray(); }
  async put(key: string, body: Uint8Array, mime: string) { await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mime })); }
  async delete(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const out = await this.s3.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
      if (out.Errors?.length) throw new Error(`Could not delete ${out.Errors.length} stored files`);
    }
  }
  async deletePrefix(prefix: string) {
    for (;;) {
      const page = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix }));
      const keys = (page.Contents ?? []).map((o) => o.Key!);
      if (!keys.length) return;
      await this.delete(keys);
    }
  }
}

export interface LocalTicket { key: string; mime?: string; max?: number; name?: string; exp: number }
/** Development only. Files live on disk and the API serves the signed links. */
export class LocalStorage implements Storage {
  readonly root: string;
  constructor(private env: Env) { this.root = resolve(env.LOCAL_DIR, 'storage'); }
  private path(key: string) {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return p;
  }
  private sign(op: 'put' | 'get', t: LocalTicket) { return signPayload(this.env.LINK_SECRET, `storage-${op}`, t); }
  readTicket(op: 'put' | 'get', token: string): LocalTicket | null {
    const t = readPayload<LocalTicket>(this.env.LINK_SECRET, `storage-${op}`, token);
    return t && t.exp > Date.now() ? t : null;
  }
  async presignUpload({ key, mime, maxBytes }: { key: string; mime: string; maxBytes: number }) {
    const exp = Date.now() + UPLOAD_TTL * 1000;
    return { url: `${this.env.WEB_ORIGIN}/api/local-storage`, fields: { ticket: this.sign('put', { key, mime, max: maxBytes, exp }) }, expiresAt: exp };
  }
  async presignDownload(key: string, o: { fileName?: string; mime?: string } = {}) {
    return `${this.env.WEB_ORIGIN}/api/local-storage/${this.sign('get', { key, mime: o.mime, name: o.fileName, exp: Date.now() + DOWNLOAD_TTL * 1000 })}`;
  }
  async size(key: string) { try { return (await stat(this.path(key))).size; } catch { return null; } }
  async get(key: string) { return new Uint8Array(await readFile(this.path(key))); }
  async put(key: string, body: Uint8Array) { const p = this.path(key); await mkdir(dirname(p), { recursive: true }); await writeFile(p, body); }
  async delete(keys: string[]) { await Promise.all(keys.map((k) => rm(this.path(k), { force: true }))); }
  async deletePrefix(prefix: string) { await rm(this.path(join(prefix, '.')), { recursive: true, force: true }); }
}
