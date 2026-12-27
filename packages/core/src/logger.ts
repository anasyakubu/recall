import { pino, type DestinationStream, type Logger } from 'pino';
export type { Logger };
/** Request bodies, tokens, email addresses and study content are never passed to the logger. Redaction is a second line of defence. */
export function createLogger(level = process.env.LOG_LEVEL || 'info', to?: DestinationStream): Logger {
  return pino({
    level, base: null, timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ['*.password', '*.token', '*.accessToken', '*.authorization', '*.cookie', '*.email', '*.front', '*.back', '*.text', 'password', 'token', 'authorization', 'cookie', 'email'], censor: '[hidden]' },
    serializers: { err: (e: Error & { code?: unknown; status?: unknown }) => ({ name: e.name, message: e.message, code: e.code, status: e.status, stack: e.stack }) },
  }, ...(to ? [to] : []) as [DestinationStream]);
}
