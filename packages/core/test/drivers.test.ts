import { createECDH, randomBytes } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { SQSClient } from '@aws-sdk/client-sqs';
import { TextractClient } from '@aws-sdk/client-textract';
import { generateVAPIDKeys } from 'web-push';
import { describe, expect, it } from 'vitest';
import { SesMailer } from '../src/drivers/mail.js';
import { TextractRecognizer } from '../src/drivers/ocr.js';
import { WebPushSender } from '../src/drivers/push.js';
import { SqsQueue } from '../src/drivers/queue.js';
import { S3Storage } from '../src/drivers/storage.js';
import { loadEnv } from '../src/env.js';
import { baseEnv } from './helpers.js';

const vapid = generateVAPIDKeys();
const env = loadEnv({ ...baseEnv, MONGODB_URI: 'mongodb://x', S3_BUCKET: 'bucket', JOBS_QUEUE_URL: 'https://sqs.example/jobs', REMINDERS_QUEUE_URL: 'https://sqs.example/reminders', MAIL_FROM: 'Recall <hi@example.com>', SES_CONFIGURATION_SET: 'set', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:a@example.com' });
const aws = { region: 'us-east-1', credentials: { accessKeyId: 'x', secretAccessKey: 'y' } };
/** Answers a client's commands without any network. */
function fake<T extends { send: unknown }>(client: T, reply: (name: string, input: Record<string, unknown>) => unknown) { const calls: { name: string; input: Record<string, unknown> }[] = []; client.send = (async (c: { constructor: { name: string }; input: Record<string, unknown> }) => { calls.push({ name: c.constructor.name, input: c.input }); return reply(c.constructor.name, c.input); }) as never; return calls; }

describe('AWS drivers', () => {
  it('S3 forms expire and fix the key, type and size', async () => {
    const t = await new S3Storage(env, new S3Client(aws)).presignUpload({ key: 'users/u/materials/m/original', mime: 'application/pdf', maxBytes: 1000 });
    const policy = JSON.parse(Buffer.from(t.fields.Policy!, 'base64').toString()) as { expiration: string; conditions: unknown[] };
    expect(policy.conditions).toEqual(expect.arrayContaining([['content-length-range', 1, 1000], ['eq', '$Content-Type', 'application/pdf'], { key: 'users/u/materials/m/original' }]));
    expect(Date.parse(policy.expiration) - Date.now()).toBeLessThanOrEqual(15 * 60_000);
    expect(t.fields['Content-Type']).toBe('application/pdf');
  });
  it('S3 reports a missing file, and deletes a folder page by page', async () => {
    const c = new S3Client(aws); let left = 2;
    const calls = fake(c, (n) => { if (n === 'HeadObjectCommand') throw Object.assign(new Error(), { $metadata: { httpStatusCode: 404 } }); if (n === 'ListObjectsV2Command') return left-- > 0 ? { Contents: [{ Key: 'a' }] } : {}; return {}; });
    const s = new S3Storage(env, c); expect(await s.size('x')).toBeNull(); await s.deletePrefix('users/u/');
    expect(calls.filter((x) => x.name === 'DeleteObjectsCommand')).toHaveLength(2);
  });
  it('SQS picks the queue by message type', async () => {
    const c = new SQSClient(aws), calls = fake(c, () => ({})), q = new SqsQueue(env, c);
    await q.send({ type: 'job', jobId: 'j' }); await q.send({ type: 'reminder', userId: 'u', date: 'd', channel: 'email' });
    expect(calls.map((x) => x.input.QueueUrl)).toEqual(['https://sqs.example/jobs', 'https://sqs.example/reminders']);
  });
  it('SES sends both parts and the unsubscribe headers', async () => {
    const c = new SESv2Client(aws), calls = fake(c, () => ({}));
    await new SesMailer(env, c).send({ to: 'b@example.com', subject: 'S', text: 'T', html: 'H', headers: { 'List-Unsubscribe': '<https://x>' } });
    expect(calls[0]!.input).toMatchObject({ FromEmailAddress: 'Recall <hi@example.com>', ConfigurationSetName: 'set', Content: { Simple: { Headers: [{ Name: 'List-Unsubscribe', Value: '<https://x>' }] } } });
  });
  it('Textract lines keep their paragraphs', async () => {
    const line = (Text: string, Top: number) => ({ BlockType: 'LINE', Text, Geometry: { BoundingBox: { Top, Height: 0.02 } } });
    const c = new TextractClient(aws); fake(c, () => ({ Blocks: [{ BlockType: 'PAGE' }, line('Title', 0.1), line('First', 0.2), line('second', 0.225)] }));
    expect(await new TextractRecognizer(env, c).recognize({ bytes: new Uint8Array(1), page: 1, fileHash: '' })).toBe('Title\n\nFirst\nsecond');
  });
  it('web push signs and encrypts, and fails only at the network', async () => {
    const ec = createECDH('prime256v1'); ec.generateKeys();
    const sub = { endpoint: 'https://127.0.0.1:9/x', keys: { p256dh: ec.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } };
    await expect(new WebPushSender(env).send(sub, { title: 't', body: 'b', url: 'u' })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });
});
