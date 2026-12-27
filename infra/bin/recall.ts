import { App } from 'aws-cdk-lib';
import { RecallStack, readConfig } from '../lib/recall-stack.js';

const app = new App();
new RecallStack(app, 'Recall', readConfig(app), { env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1' }, description: 'Recall: file storage, background jobs, reminders and email' });
