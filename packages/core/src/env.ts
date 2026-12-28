import { z } from 'zod';

const blank = (v: unknown) => (v === '' ? undefined : v);
const opt = z.preprocess(blank, z.string().optional());
const int = (d: number) => z.preprocess(blank, z.coerce.number().int().positive().default(d));
const price = z.preprocess(blank, z.string().regex(/^\d+(\.\d+)?,\d+(\.\d+)?$/, 'Use "input,output" in US dollars per million tokens').default('0,0'))
  .transform((s) => { const [input, output] = s.split(',').map(Number); return { input: input!, output: output! }; });
const pick = <const T extends readonly [string, ...string[]]>(values: T, d: NoInfer<T[number]>) => z.preprocess(blank, z.enum(values).default(d as never));

const schema = z.object({
  NODE_ENV: z.preprocess(blank, z.string().default('development')),
  LOG_LEVEL: z.preprocess(blank, z.string().default('info')),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.preprocess(blank, z.string().max(63).regex(/^[^\s/\\."$*<>:|?]+$/, 'Use letters, numbers, "-" and "_" only').optional()),
  WEB_ORIGIN: z.url().transform((u) => u.replace(/\/$/, '')),
  ALLOWED_ORIGINS: z.preprocess(blank, z.string().default('')).transform((s) => s.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)),
  ACCESS_TOKEN_SECRET: z.string().min(32, 'Use at least 32 characters'),
  LINK_SECRET: z.string().min(32, 'Use at least 32 characters'),

  STORAGE_DRIVER: pick(['s3', 'local'], 's3'),
  MAIL_DRIVER: pick(['ses', 'local'], 'ses'),
  QUEUE_DRIVER: pick(['sqs', 'local'], 'sqs'),
  OCR_DRIVER: pick(['textract', 'local'], 'textract'),
  PUSH_DRIVER: pick(['webpush', 'local', 'off'], 'webpush'),
  LOCAL_DIR: z.preprocess(blank, z.string().default('.local')),
  LOCAL_OCR_DIR: z.preprocess(blank, z.string().default('samples/ocr')),

  AWS_REGION: z.preprocess(blank, z.string().default('us-east-1')),
  AWS_ROLE_ARN: opt,
  S3_BUCKET: opt,
  JOBS_QUEUE_URL: opt,
  REMINDERS_QUEUE_URL: opt,
  MAIL_FROM: opt,
  SES_CONFIGURATION_SET: opt,

  AI_PROVIDER: pick(['openai', 'anthropic', 'mock'], 'openai'),
  AI_FALLBACK_PROVIDER: z.preprocess(blank, z.enum(['openai', 'anthropic', 'mock']).optional()),
  OPENAI_API_KEY: opt, OPENAI_MAIN_MODEL: opt, OPENAI_FAST_MODEL: opt, OPENAI_MAIN_PRICE: price, OPENAI_FAST_PRICE: price, OPENAI_EFFORT: opt,
  ANTHROPIC_API_KEY: opt, ANTHROPIC_MAIN_MODEL: opt, ANTHROPIC_FAST_MODEL: opt, ANTHROPIC_MAIN_PRICE: price, ANTHROPIC_FAST_PRICE: price, ANTHROPIC_EFFORT: opt,
  AI_TIMEOUT_MS: int(180_000),
  AI_SECTION_CHARS: int(12_000),

  AI_DAILY_TOKENS: int(600_000),
  OCR_DAILY_PAGES: int(100),
  MAX_FILE_MB: int(50),
  MAX_PAGES: int(300),

  VAPID_PUBLIC_KEY: opt, VAPID_PRIVATE_KEY: opt, VAPID_SUBJECT: opt,
});
export type Env = Omit<z.output<typeof schema>, 'MONGODB_DB'> & { MONGODB_DB: string; production: boolean };

/** The database named in a connection string. Without one, MongoDB would quietly use "test". */
const dbInUri = (uri: string) => /^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]+)/.exec(uri)?.[1];

export class ConfigError extends Error { override name = 'ConfigError'; }

/** `role` decides which settings are required: the API never sends reminders, and some workers never use AI. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(`Invalid environment:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === 'production' || Boolean(source.VERCEL) || Boolean(source.AWS_LAMBDA_FUNCTION_NAME);
  const problems: string[] = [];
  const need = (keys: (keyof typeof e)[], why: string) => { for (const k of keys) if (!e[k]) problems.push(`${k} is required ${why}`); };

  if (production) {
    for (const k of ['STORAGE_DRIVER', 'MAIL_DRIVER', 'QUEUE_DRIVER', 'OCR_DRIVER', 'PUSH_DRIVER'] as const) if (e[k] === 'local') problems.push(`${k}=local is for development only`);
    if (e.AI_PROVIDER === 'mock' || e.AI_FALLBACK_PROVIDER === 'mock') problems.push('The mock AI provider is for development only');
    if (!e.WEB_ORIGIN.startsWith('https://')) problems.push('WEB_ORIGIN must use https');
  }
  if (e.STORAGE_DRIVER === 's3') need(['S3_BUCKET'], 'when STORAGE_DRIVER=s3');
  if (e.MAIL_DRIVER === 'ses') need(['MAIL_FROM'], 'when MAIL_DRIVER=ses');
  if (e.QUEUE_DRIVER === 'sqs') need(['JOBS_QUEUE_URL'], 'when QUEUE_DRIVER=sqs');
  if (e.PUSH_DRIVER === 'webpush') need(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'], 'when PUSH_DRIVER=webpush');
  for (const p of new Set([e.AI_PROVIDER, e.AI_FALLBACK_PROVIDER])) {
    if (p === 'openai') need(['OPENAI_API_KEY', 'OPENAI_MAIN_MODEL', 'OPENAI_FAST_MODEL'], 'because OpenAI is in use');
    if (p === 'anthropic') need(['ANTHROPIC_API_KEY', 'ANTHROPIC_MAIN_MODEL', 'ANTHROPIC_FAST_MODEL'], 'because Anthropic is in use');
  }
  if (e.AI_FALLBACK_PROVIDER === e.AI_PROVIDER) problems.push('AI_FALLBACK_PROVIDER must differ from AI_PROVIDER');
  if (problems.length) throw new ConfigError(`Invalid environment:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return { ...e, MONGODB_DB: e.MONGODB_DB ?? dbInUri(e.MONGODB_URI) ?? 'recall', production };
}
