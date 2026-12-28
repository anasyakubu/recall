import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { readConfig, RecallStack } from '../lib/recall-stack.js';

let t: Template;
beforeAll(() => {
  const dist = resolve(import.meta.dirname, '../../apps/workers/dist');
  if (!existsSync(dist)) { mkdirSync(dist, { recursive: true }); writeFileSync(`${dist}/jobs.mjs`, ''); }
  const app = new App({ context: JSON.parse(readFileSync(resolve(import.meta.dirname, '../cdk.json'), 'utf8')).context });
  t = Template.fromStack(new RecallStack(app, 'Test', readConfig(app)));
});
const statements = () => Object.values(t.findResources('AWS::IAM::Policy')).flatMap((p) => p.Properties.PolicyDocument.Statement as { Action: string | string[]; Resource: unknown }[]);

describe('stack', () => {
  it('keeps the bucket private and open only to the app for browser uploads', () => {
    t.hasResourceProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true }, CorsConfiguration: { CorsRules: [Match.objectLike({ AllowedOrigins: ['https://recall.example.com'], AllowedMethods: ['POST', 'GET', 'HEAD'] })] } });
    t.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
  });
  it('gives every queue a dead-letter queue with an alarm', () => {
    t.resourceCountIs('AWS::SQS::Queue', 4);
    t.hasResourceProperties('AWS::SQS::Queue', { VisibilityTimeout: 960, RedrivePolicy: Match.objectLike({ maxReceiveCount: 5 }) });
    t.hasResourceProperties('AWS::SQS::Queue', { VisibilityTimeout: 360, RedrivePolicy: Match.objectLike({ maxReceiveCount: 4 }) });
    t.resourceCountIs('AWS::CloudWatch::Alarm', 4);
  });
  it('reports failures per message', () => { const m = Object.values(t.findResources('AWS::Lambda::EventSourceMapping')); expect(m).toHaveLength(2); m.forEach((x) => expect(x.Properties.FunctionResponseTypes).toEqual(['ReportBatchItemFailures'])); });
  it('runs the dispatcher every 15 minutes', () => { t.hasResourceProperties('AWS::Scheduler::Schedule', { ScheduleExpression: 'cron(0/15 * * * ? *)' }); });
  it('trusts only the production deployment of one Vercel project', () => {
    t.hasResourceProperties('AWS::IAM::Role', { AssumeRolePolicyDocument: { Statement: [Match.objectLike({ Action: 'sts:AssumeRoleWithWebIdentity', Condition: { StringEquals: { 'oidc.vercel.com/your-team-slug:aud': 'https://vercel.com/your-team-slug', 'oidc.vercel.com/your-team-slug:sub': 'owner:your-team-slug:project:recall-api:environment:production' } } })] } });
  });
  it('grants no wildcard actions, and "all resources" only to Textract', () => {
    for (const s of statements()) {
      const actions = [s.Action].flat(); expect(actions).not.toContain('*'); actions.forEach((a) => expect(a).not.toMatch(/^\w+:\*$/));
      if (s.Resource === '*') expect(actions).toEqual(['textract:DetectDocumentText']);
    }
  });
  it('makes no access keys, and keeps secrets out of function settings', () => {
    t.resourceCountIs('AWS::IAM::AccessKey', 0); t.resourceCountIs('AWS::IAM::User', 0);
    for (const f of Object.values(t.findResources('AWS::Lambda::Function'))) for (const k of Object.keys(f.Properties.Environment?.Variables ?? {})) expect(['MONGODB_URI', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ACCESS_TOKEN_SECRET', 'LINK_SECRET', 'VAPID_PRIVATE_KEY']).not.toContain(k);
  });
  it('gives every function the database name', () => { for (const f of Object.values(t.findResources('AWS::Lambda::Function'))) if (f.Properties.Environment?.Variables?.SECRET_ARN) expect(f.Properties.Environment.Variables.MONGODB_DB).toBe('recall'); });
  it('sends bounces and complaints to the handler', () => { t.hasResourceProperties('AWS::SES::ConfigurationSetEventDestination', { EventDestination: Match.objectLike({ MatchingEventTypes: ['bounce', 'complaint'] }) }); });
});
