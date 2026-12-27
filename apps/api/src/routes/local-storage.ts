import { AppError, type LocalStorage } from '@recall/core';
import busboy from 'busboy';
import { Router } from 'express';

/** Development only: plays the part of S3, with the same form upload and the same limits. */
export function localStorageRoutes(storage: LocalStorage): Router {
  const r = Router();
  r.post('/', async (req, res) => {
    const { ticket, file, tooLarge } = await new Promise<{ ticket: string; file: Buffer | null; tooLarge: boolean }>((ok, fail) => {
      let ticket = '', file: Buffer | null = null, tooLarge = false;
      const bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: 200 * 1024 * 1024 } });
      bb.on('field', (n, v) => { if (n === 'ticket') ticket = v; });
      bb.on('file', (_n, stream) => {
        const parts: Buffer[] = []; let size = 0; const max = storage.readTicket('put', ticket)?.max ?? 0;
        stream.on('data', (c: Buffer) => { size += c.length; if (size > max) tooLarge = true; else parts.push(c); });
        stream.on('end', () => { file = Buffer.concat(parts); });
      });
      bb.on('close', () => ok({ ticket, file, tooLarge })); bb.on('error', fail); req.pipe(bb);
    });
    const t = storage.readTicket('put', ticket);
    if (!t) throw new AppError(403, 'expired', 'The upload form has expired.');
    if (tooLarge) throw new AppError(413, 'too_large', 'This file is too large.');
    if (!file) throw new AppError(400, 'no_file', 'No file was sent.');
    await storage.put(t.key, file);
    res.status(204).end();
  });
  r.get('/:token', async (req, res) => {
    const t = storage.readTicket('get', req.params.token);
    if (!t || (await storage.size(t.key)) === null) throw new AppError(404, 'not_found', 'That file does not exist.');
    res.setHeader('Content-Type', t.mime ?? 'application/octet-stream');
    if (t.name) res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(t.name)}`);
    res.end(await storage.get(t.key));
  });
  return r;
}
