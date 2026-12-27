import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DetectDocumentTextCommand, TextractClient } from '@aws-sdk/client-textract';
import type { Env } from '../env.js';
import { awsConfig } from './aws.js';

export interface OcrInput { bytes: Uint8Array; page: number; /** SHA-256 of the uploaded file */ fileHash: string }
export interface TextRecognizer { recognize(input: OcrInput): Promise<string> }

/** Each call sends one image, or one page cut out of a PDF. */
export class TextractRecognizer implements TextRecognizer {
  private client: TextractClient;
  constructor(env: Env, client?: TextractClient) { this.client = client ?? new TextractClient({ ...awsConfig(env), maxAttempts: 6, retryMode: 'adaptive' }); }
  async recognize({ bytes }: OcrInput) {
    const out = await this.client.send(new DetectDocumentTextCommand({ Document: { Bytes: bytes } }));
    let text = '', lastBottom = 0, lastHeight = 0;
    for (const b of out.Blocks ?? []) {
      if (b.BlockType !== 'LINE' || !b.Text) continue;
      const box = b.Geometry?.BoundingBox;
      const top = box?.Top ?? 0, height = box?.Height ?? 0;
      if (text) text += top - lastBottom > Math.max(height, lastHeight) * 0.8 ? '\n\n' : '\n';
      text += b.Text;
      lastBottom = top + height; lastHeight = height;
    }
    return text;
  }
}

export const LOCAL_OCR_NOTICE = 'Local mode does not recognize text. Replace this with the text from your scan, or set OCR_DRIVER=textract to use the real service. Everything after this step works the same way.';

/** Development only. Returns stored text for known sample files. */
export class LocalRecognizer implements TextRecognizer {
  private dir: string;
  constructor(env: Env) { this.dir = resolve(env.LOCAL_OCR_DIR); }
  async recognize({ page, fileHash }: OcrInput) {
    try {
      const stored = JSON.parse(await readFile(resolve(this.dir, `${fileHash}.json`), 'utf8')) as Record<string, string>;
      return stored[String(page)] ?? '';
    } catch { return LOCAL_OCR_NOTICE; }
  }
}
