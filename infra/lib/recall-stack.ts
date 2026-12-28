import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Duration, RemovalPolicy, Stack, type App, type StackProps } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { OpenIdConnectProvider, PolicyStatement, Role, ServicePrincipal, WebIdentityPrincipal, type IOpenIdConnectProvider } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function as Lambda, Runtime } from 'aws-cdk-lib/aws-lambda';
import { SnsEventSource, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods } from 'aws-cdk-lib/aws-s3';
import { CfnSchedule } from 'aws-cdk-lib/aws-scheduler';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { ConfigurationSet, EmailIdentity, EmailSendingEvent, EventDestination, Identity } from 'aws-cdk-lib/aws-ses';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs';
import { CfnOutput } from 'aws-cdk-lib';

export interface Config {
  webOrigin: string; mailDomain: string; mailFrom: string; alarmEmail: string; vercelTeam: string; vercelProject: string; existingVercelProviderArn: string;
  aiProvider: string; aiFallbackProvider: string; vapidPublicKey: string; vapidSubject: string;
  /** Settings shared with the API: the database name, model IDs, prices and limits. */
  settings: Record<string, string>;
}

/** Model IDs, prices and limits come from the API's example file, so there is one list of defaults. Override any of them with -c NAME=value. */
const SETTINGS = ['MONGODB_DB', 'OPENAI_MAIN_MODEL', 'OPENAI_FAST_MODEL', 'OPENAI_MAIN_PRICE', 'OPENAI_FAST_PRICE', 'OPENAI_EFFORT', 'ANTHROPIC_MAIN_MODEL', 'ANTHROPIC_FAST_MODEL', 'ANTHROPIC_MAIN_PRICE', 'ANTHROPIC_FAST_PRICE', 'ANTHROPIC_EFFORT', 'AI_TIMEOUT_MS', 'AI_SECTION_CHARS', 'AI_DAILY_TOKENS', 'OCR_DAILY_PAGES', 'MAX_FILE_MB', 'MAX_PAGES'];
export function readConfig(app: App): Config {
  const get = (k: string) => String(app.node.tryGetContext(k) ?? '');
  const defaults = new Map(readFileSync(resolve(import.meta.dirname, '../../apps/api/.env.example'), 'utf8').split('\n').map((l) => /^([A-Z_]+)=(\S*)/.exec(l)).filter((m) => m !== null).map((m) => [m[1]!, m[2]!]));
  const settings = Object.fromEntries(SETTINGS.map((k) => [k, get(k) || defaults.get(k) || '']));
  return { webOrigin: get('webOrigin').replace(/\/$/, ''), mailDomain: get('mailDomain'), mailFrom: get('mailFrom'), alarmEmail: get('alarmEmail'), vercelTeam: get('vercelTeam'), vercelProject: get('vercelProject'), existingVercelProviderArn: get('existingVercelProviderArn'), aiProvider: get('aiProvider') || 'openai', aiFallbackProvider: get('aiFallbackProvider'), vapidPublicKey: get('vapidPublicKey'), vapidSubject: get('vapidSubject'), settings };
}

const JOB_TIMEOUT = Duration.minutes(15);

export class RecallStack extends Stack {
  constructor(app: App, id: string, c: Config, props?: StackProps) {
    super(app, id, props);

    /* ---------- Files ---------- */
    const bucket = new Bucket(this, 'Files', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL, encryption: BucketEncryption.S3_MANAGED, enforceSSL: true, removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ abortIncompleteMultipartUploadAfter: Duration.days(1) }],
      cors: [{ allowedOrigins: [c.webOrigin], allowedMethods: [HttpMethods.POST, HttpMethods.GET, HttpMethods.HEAD], allowedHeaders: ['*'], exposedHeaders: ['ETag'], maxAge: 3600 }],
    });

    /* ---------- Queues ---------- */
    const dead = (name: string) => new Queue(this, name, { encryption: QueueEncryption.SQS_MANAGED, enforceSSL: true, retentionPeriod: Duration.days(14) });
    const jobsDead = dead('JobsDead'), remindersDead = dead('RemindersDead');
    // AWS advises a visibility timeout of six times the function's. A job's own lease stops double work, so a little over one run is enough and retries stay quick.
    const jobs = new Queue(this, 'Jobs', { encryption: QueueEncryption.SQS_MANAGED, enforceSSL: true, visibilityTimeout: Duration.minutes(16), deadLetterQueue: { queue: jobsDead, maxReceiveCount: 5 } });
    const reminders = new Queue(this, 'Reminders', { encryption: QueueEncryption.SQS_MANAGED, enforceSSL: true, visibilityTimeout: Duration.minutes(6), retentionPeriod: Duration.hours(3), deadLetterQueue: { queue: remindersDead, maxReceiveCount: 4 } });

    /* ---------- Email ---------- */
    const configurationSet = new ConfigurationSet(this, 'Mail', { reputationMetrics: true });
    const mailEvents = new Topic(this, 'MailEvents', { enforceSSL: true });
    configurationSet.addEventDestination('ToTopic', { destination: EventDestination.snsTopic(mailEvents), events: [EmailSendingEvent.BOUNCE, EmailSendingEvent.COMPLAINT] });
    const identity = new EmailIdentity(this, 'MailDomain', { identity: Identity.domain(c.mailDomain), configurationSet });
    const sendMail = () => new PolicyStatement({
      actions: ['ses:SendEmail'], resources: [identity.emailIdentityArn, this.formatArn({ service: 'ses', resource: 'configuration-set', resourceName: configurationSet.configurationSetName })],
      conditions: { StringLike: { 'ses:FromAddress': `*@${c.mailDomain}` } },
    });

    /* ---------- Functions ---------- */
    const secret = new Secret(this, 'Secret', { secretName: 'recall/app', description: 'MONGODB_URI, ACCESS_TOKEN_SECRET, LINK_SECRET, OPENAI_API_KEY, ANTHROPIC_API_KEY, VAPID_PRIVATE_KEY as JSON' });
    const environment = {
      NODE_ENV: 'production', WEB_ORIGIN: c.webOrigin, SECRET_ARN: secret.secretArn, MONGO_AUTO_INDEX: 'off',
      STORAGE_DRIVER: 's3', MAIL_DRIVER: 'ses', QUEUE_DRIVER: 'sqs', OCR_DRIVER: 'textract', PUSH_DRIVER: c.vapidPublicKey ? 'webpush' : 'off',
      S3_BUCKET: bucket.bucketName, JOBS_QUEUE_URL: jobs.queueUrl, REMINDERS_QUEUE_URL: reminders.queueUrl, MAIL_FROM: c.mailFrom, SES_CONFIGURATION_SET: configurationSet.configurationSetName,
      AI_PROVIDER: c.aiProvider, AI_FALLBACK_PROVIDER: c.aiFallbackProvider, VAPID_PUBLIC_KEY: c.vapidPublicKey, VAPID_SUBJECT: c.vapidSubject, ...c.settings,
    };
    const dist = resolve(import.meta.dirname, '../../apps/workers/dist');
    if (!existsSync(dist)) throw new Error('Build the workers first: pnpm build');
    const fn = (name: string, file: string, o: { memorySize: number; timeout: Duration }) => {
      const f = new Lambda(this, name, {
        runtime: Runtime.NODEJS_22_X, architecture: Architecture.ARM_64, handler: `${file}.handler`, code: Code.fromAsset(dist), environment, ...o,
        logGroup: new LogGroup(this, `${name}Logs`, { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      });
      secret.grantRead(f);
      return f;
    };

    const worker = fn('Worker', 'jobs', { memorySize: 2048, timeout: JOB_TIMEOUT });
    // One job per run: each may use all of the memory and time.
    worker.addEventSource(new SqsEventSource(jobs, { batchSize: 1, reportBatchItemFailures: true, maxConcurrency: 10 }));
    jobs.grantSendMessages(worker);
    bucket.grantReadWrite(worker);
    worker.addToRolePolicy(new PolicyStatement({ actions: ['textract:DetectDocumentText'], resources: ['*'] }));

    const sender = fn('ReminderSender', 'jobs', { memorySize: 512, timeout: Duration.minutes(1) });
    sender.addEventSource(new SqsEventSource(reminders, { batchSize: 5, reportBatchItemFailures: true, maxConcurrency: 5 }));
    sender.addToRolePolicy(sendMail());

    const dispatcher = fn('Dispatcher', 'dispatcher', { memorySize: 512, timeout: Duration.minutes(5) });
    reminders.grantSendMessages(dispatcher);
    const schedulerRole = new Role(this, 'SchedulerRole', { assumedBy: new ServicePrincipal('scheduler.amazonaws.com', { conditions: { StringEquals: { 'aws:SourceAccount': this.account } } }) });
    dispatcher.grantInvoke(schedulerRole);
    new CfnSchedule(this, 'EveryQuarterHour', { scheduleExpression: 'cron(0/15 * * * ? *)', flexibleTimeWindow: { mode: 'OFF' }, target: { arn: dispatcher.functionArn, roleArn: schedulerRole.roleArn, retryPolicy: { maximumRetryAttempts: 3, maximumEventAgeInSeconds: 600 } } });

    fn('MailEventHandler', 'ses-events', { memorySize: 256, timeout: Duration.seconds(30) }).addEventSource(new SnsEventSource(mailEvents));

    /* ---------- Access for the API on Vercel ---------- */
    const issuer = `oidc.vercel.com/${c.vercelTeam}`;
    const provider: IOpenIdConnectProvider = c.existingVercelProviderArn
      ? OpenIdConnectProvider.fromOpenIdConnectProviderArn(this, 'Vercel', c.existingVercelProviderArn)
      : new OpenIdConnectProvider(this, 'Vercel', { url: `https://${issuer}`, clientIds: [`https://vercel.com/${c.vercelTeam}`] });
    const api = new Role(this, 'ApiRole', {
      description: 'Used by the Recall API on Vercel, production only', maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.openIdConnectProviderArn, { StringEquals: { [`${issuer}:aud`]: `https://vercel.com/${c.vercelTeam}`, [`${issuer}:sub`]: `owner:${c.vercelTeam}:project:${c.vercelProject}:environment:production` } }),
    });
    api.addToPolicy(new PolicyStatement({ actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], resources: [bucket.arnForObjects('users/*')] }));
    // Listing is needed to delete a folder, and to tell a missing file from a forbidden one.
    api.addToPolicy(new PolicyStatement({ actions: ['s3:ListBucket'], resources: [bucket.bucketArn] }));
    api.addToPolicy(new PolicyStatement({ actions: ['sqs:SendMessage'], resources: [jobs.queueArn] }));
    api.addToPolicy(sendMail());

    /* ---------- Alarms ---------- */
    const alarms = new Topic(this, 'Alarms', { enforceSSL: true });
    if (c.alarmEmail) alarms.addSubscription(new EmailSubscription(c.alarmEmail));
    const alarm = (name: string, metric: Alarm['metric'], threshold: number, text: string) => new Alarm(this, name, { metric, threshold, evaluationPeriods: 1, comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD, treatMissingData: TreatMissingData.NOT_BREACHING, alarmDescription: text }).addAlarmAction(new SnsAction(alarms));
    const five = { period: Duration.minutes(5) };
    alarm('JobsDeadAlarm', jobsDead.metricApproximateNumberOfMessagesVisible(five), 1, 'A background job failed five times. Look in the JobsDead queue.');
    alarm('RemindersDeadAlarm', remindersDead.metricApproximateNumberOfMessagesVisible(five), 1, 'A reminder failed four times. Look in the RemindersDead queue.');
    alarm('DispatcherErrors', dispatcher.metricErrors(five), 1, 'The reminder dispatcher failed.');
    alarm('JobsWaiting', jobs.metricApproximateAgeOfOldestMessage(five), 1800, 'Background jobs have been waiting for more than 30 minutes.');

    /* ---------- What the API needs to know ---------- */
    const out = { AWSROLEARN: api.roleArn, AWSREGION: this.region, S3BUCKET: bucket.bucketName, JOBSQUEUEURL: jobs.queueUrl, SESCONFIGURATIONSET: configurationSet.configurationSetName, SecretName: secret.secretName, StorageOrigin: `https://${bucket.bucketRegionalDomainName}` };
    for (const [k, value] of Object.entries(out)) new CfnOutput(this, k, { value });
    identity.dkimRecords.forEach((r, i) => new CfnOutput(this, `Dkim${i + 1}`, { value: `CNAME ${r.name} -> ${r.value}` }));
  }
}
