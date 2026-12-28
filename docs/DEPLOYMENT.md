# Deployment

This guide puts Recall online with your own accounts. Nothing here has been run against live accounts: the build steps and the CloudFormation template were tested locally, the cloud steps were not. Steps 3 to 6 create things that can cost money.

You will end up with two Vercel projects from one repository, one AWS stack, and one MongoDB Atlas cluster.

```text
Browser ── recall-web (Vercel) ── /api/* ──> recall-api (Vercel) ── MongoDB Atlas
   │                                            │ short-lived AWS role
   └── file uploads ──> S3 <── Lambda workers <─┴─ SQS       EventBridge every 15 min ─> reminders ─> SES, web push
```

**Before you start** you need: this repository on GitHub, GitLab or Bitbucket, a domain whose DNS you control, Node 22.12+, pnpm 10, and the AWS CLI signed in to your account. Choose one AWS region and use it everywhere. Place the Atlas cluster and the Vercel Function region near it.

## 1. MongoDB Atlas

1. Create a cluster. Any tier works to start. Choose one with backups for real use.
2. **Database Access**: add a user with the role `readWrite` on the database `recall` only, and a long random password.
3. **Network Access**: Vercel Functions and Lambda functions have no fixed outgoing address by default, so Atlas must accept every address: add `0.0.0.0/0`. Access then depends on the password and TLS alone, so keep the password long and unique. To narrow it, give both sides fixed addresses (Vercel's static IP add-on, and a VPC with a NAT gateway for Lambda, both paid) and list only those.
4. Copy the connection string: `mongodb+srv://USER:PASSWORD@cluster.example.mongodb.net/?retryWrites=true&w=majority`. This is `MONGODB_URI`.
5. The database name goes in its own setting, `MONGODB_DB`. Use `recall`, or the name you gave the user access to in point 2. If the address also names a database, `MONGODB_DB` wins. **The API and the workers must use the same name**, or jobs will not find the files people upload.

The API creates the indexes on its first request. The workers never do.

## 2. Secrets and keys

Make two different random secrets, `ACCESS_TOKEN_SECRET` and `LINK_SECRET`:

```bash
openssl rand -hex 32
```

**VAPID keys**, for browser notifications. Make them once and keep them: changing them ends every existing subscription. This prints both keys:

```bash
npx web-push generate-vapid-keys
```

`VAPID_SUBJECT` is a contact address such as `mailto:you@your-domain.com`.

**AI keys.** You need the key of the provider you choose with `AI_PROVIDER`. Add the second only if you want to switch or use a fallback.

- **OpenAI**: in the API platform (separate from a ChatGPT plan), add a payment method or credit under billing, create a project for Recall, set a monthly budget and alerts for it under limits, then create a key inside that project.
- **Anthropic**: in the Claude Console (separate from a Claude plan), add credit under billing, create a workspace for Recall, set its monthly spend limit under limits, then create a key inside that workspace.
- Check whether a limit **stops** requests or only sends an alert. Turn off automatic top-up while you are testing.
- The default Anthropic main model, `claude-opus-5-6`, needs the standard 30-day data retention. Under zero data retention use `claude-opus-5-5`. `claude-sonnet-5-6` costs half as much (`ANTHROPIC_MAIN_PRICE=2,10`).

Default models, in US dollars per million tokens, as listed by the providers in December 2026:

| Provider | Used for | Model | Input | Output |
| --- | --- | --- | --- | --- |
| OpenAI | Cards, quizzes, summaries, key terms | `gpt-6.2-sol` | 2.00 | 10.00 |
| OpenAI | Ask this material | `gpt-6-luna` | 0.10 | 0.50 |
| Anthropic | Cards, quizzes, summaries, key terms | `claude-opus-5-6` | 4.00 | 20.00 |
| Anthropic | Ask this material | `claude-haiku-5-5` | 0.10 | 0.50 |

Check the current prices before you start, because the cost records use the ones in the settings. `claude-haiku-5-5` costs 0.50 and 2.50 for prompts over 100,000 tokens.

Recall has its own limit per person: `AI_DAILY_TOKENS`, 600,000 a day. It is there to stop runaway use, not to replace the provider's spend limit.

Keys go only into Vercel's settings for the API and into AWS Secrets Manager. Never put one in a `VITE_` variable, because everything with that prefix is sent to browsers. The web app needs no environment variables at all.

## 3. Create the Vercel projects

Import the same repository twice.

| Setting | API project | Web project |
| --- | --- | --- |
| Name | `recall-api` | `recall-web` |
| Root Directory | `apps/api` | `apps/web` |
| Framework preset | Express | Vite |
| Node.js version | 22.x | 22.x |
| Include files outside the Root Directory | On (default) | On (default) |
| Build and install commands | From `apps/api/vercel.json` | From `apps/web/vercel.json` |

The first API deployment fails until step 5 is done. That is expected: it refuses to start with missing settings.

For the API project:

- **Functions → Max duration**: at least 60 seconds, because "Ask" streams its answer.
- **Functions → Region**: the one nearest to your AWS region.
- **Security → Secure backend access (OIDC)**: on, in **Team** issuer mode.
- **Deployment protection**: production must be public, because the web project calls it.

**Point the web app at the API.** Open `apps/web/vercel.json` and replace `https://recall-api.vercel.app` with your API project's production address. It is a fixed address because Vercel does not read environment variables in rewrites. The `/api` rule must stay above the rule for `index.html`. Commit and push.

Then add your domain, for example `recall.your-domain.com`, to the **web** project only. This is `WEB_ORIGIN`.

## 4. AWS

### Create the stack

Put your values in `infra/cdk.json` under `context`:

| Name | Value |
| --- | --- |
| `webOrigin` | `https://recall.your-domain.com`, no slash at the end |
| `mailDomain` | The domain you send from, for example `your-domain.com` |
| `mailFrom` | `Recall <hello@your-domain.com>` |
| `alarmEmail` | Where failure alarms go. You must click the confirmation link AWS sends |
| `vercelTeam` | Your team's slug from its Vercel address. On a personal account, the slug of your default team |
| `vercelProject` | `recall-api` |
| `existingVercelProviderArn` | Leave empty. If this AWS account already has an identity provider for your Vercel team, put its ARN here |
| `MONGODB_DB` | The database name from step 1, the same as in Vercel |
| `aiProvider`, `aiFallbackProvider` | `openai` or `anthropic`. Leave the fallback empty to turn it off |
| `vapidPublicKey`, `vapidSubject` | From step 2. An empty key turns browser notifications off |

Models, prices and limits come from `apps/api/.env.example`. To change one, add it to `context` by the same name, for example `"AI_DAILY_TOKENS": "300000"`, **and** set it in Vercel. API and workers must agree.

```bash
pnpm install && pnpm build
```

Prepare the account for CDK, once per account and region:

```bash
pnpm --filter @recall/infra exec cdk bootstrap
```

Look at what will be created:

```bash
pnpm --filter @recall/infra run diff
```

Create it. This starts costing money, though very little without traffic:

```bash
pnpm --filter @recall/infra run deploy
```

Keep the outputs it prints. You need them in steps 5 and 6.

### Fill in the secret

The stack creates a secret called `recall/app` with a random placeholder. Workers fail until you replace it. In **Secrets Manager → recall/app → Retrieve secret value → Edit → Plaintext**, enter:

```json
{
  "MONGODB_URI": "mongodb+srv://...",
  "ACCESS_TOKEN_SECRET": "the same as in Vercel",
  "LINK_SECRET": "the same as in Vercel",
  "OPENAI_API_KEY": "",
  "ANTHROPIC_API_KEY": "",
  "VAPID_PRIVATE_KEY": ""
}
```

Use the console and not the command line, so the values do not end up in your shell history. Workers read the secret when they start. After a later change, deploy again or wait for new instances.

### What the stack sets up

- **S3 access from browsers (CORS).** The bucket is private. It accepts `POST`, `GET` and `HEAD` from `webOrigin` only. If uploads fail with a CORS message, compare `webOrigin` with the address bar, character by character, and deploy again after changing it. To allow a second address, add it to `allowedOrigins` in `infra/lib/recall-stack.ts` and to `ALLOWED_ORIGINS` in Vercel.
- **The role for Vercel (OIDC).** Vercel proves who it is with a short-lived token and gets the role in the output `AWSROLEARN`. No access keys exist. Only the **production** deployment of the one project may use it, so preview deployments cannot reach AWS. The role can read, write and delete files under `users/`, list the bucket, add jobs to the queue and send email from your domain.
- **Textract.** The worker may call `textract:DetectDocumentText`, and nothing else in Textract. AWS has no finer resource setting for it. Check that Textract exists in your region. It is billed per page. `OCR_DAILY_PAGES` limits each person to 100 a day.
- **Failures.** Both queues move messages that keep failing to a dead-letter queue, and an alarm emails you.
- **Deleting the stack keeps the bucket**, so nobody's files disappear by accident.

### Email

1. **Verify the domain.** Add the three `CNAME` records from the outputs `Dkim1` to `Dkim3` to your DNS. Wait until **SES → Identities** shows the domain as verified. This can take from minutes up to 72 hours.
2. Add a DMARC record: a `TXT` record at `_dmarc.your-domain.com` with `v=DMARC1; p=none;`. Make it stricter once mail works.
3. **Leave the SES sandbox.** New accounts can only send to verified addresses, which means nobody else can confirm their account. In **SES → Account dashboard → Request production access**, choose **Transactional**, and say that you send confirmation, password and opt-in reminder mail, that each reminder has a one-click unsubscribe, and that bounces and complaints turn mail off automatically. AWS gives a first answer within 96 hours.
4. Until then, verify your own address under **SES → Identities** and sign up with that one.

## 5. API settings in Vercel

Add these to the **API** project, for **Production**. Mark the ones with a lock as sensitive.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` 🔒 | Step 1 |
| `MONGODB_DB` | `recall`, the same as `MONGODB_DB` in `infra/cdk.json` |
| `WEB_ORIGIN` | `https://recall.your-domain.com` |
| `ALLOWED_ORIGINS` | Empty, or extra web addresses separated by commas |
| `ACCESS_TOKEN_SECRET` 🔒, `LINK_SECRET` 🔒 | Step 2 |
| `STORAGE_DRIVER` | `s3` |
| `MAIL_DRIVER` | `ses` |
| `QUEUE_DRIVER` | `sqs` |
| `OCR_DRIVER` | `textract` |
| `PUSH_DRIVER` | `webpush`, or `off` |
| `AWS_REGION` | Output `AWSREGION` |
| `AWS_ROLE_ARN` | Output `AWSROLEARN` |
| `S3_BUCKET` | Output `S3BUCKET` |
| `JOBS_QUEUE_URL` | Output `JOBSQUEUEURL` |
| `SES_CONFIGURATION_SET` | Output `SESCONFIGURATIONSET` |
| `MAIL_FROM` | The same as `mailFrom` |
| `AI_PROVIDER` | `openai` or `anthropic`, the same as `aiProvider` |
| `AI_FALLBACK_PROVIDER` | Empty, or the other provider |
| `OPENAI_API_KEY` 🔒, `ANTHROPIC_API_KEY` 🔒 | For each provider in use |
| `OPENAI_MAIN_MODEL`, `OPENAI_FAST_MODEL`, `ANTHROPIC_MAIN_MODEL`, `ANTHROPIC_FAST_MODEL` | Copy from `apps/api/.env.example` |
| `OPENAI_MAIN_PRICE`, `OPENAI_FAST_PRICE`, `ANTHROPIC_MAIN_PRICE`, `ANTHROPIC_FAST_PRICE` | Copy. US dollars per million tokens, `input,output` |
| `OPENAI_EFFORT`, `ANTHROPIC_EFFORT` | `low` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` 🔒, `VAPID_SUBJECT` | Step 2 |

Optional, with their defaults:

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_TIMEOUT_MS` | `180000` | Longest wait for one AI request |
| `AI_SECTION_CHARS` | `12000` | How much text goes into one request |
| `AI_DAILY_TOKENS` | `600000` | Per person and day |
| `OCR_DAILY_PAGES` | `100` | Scanned pages per person and day |
| `MAX_FILE_MB`, `MAX_PAGES` | `50`, `300` | Per file |
| `LOG_LEVEL` | `info` | |

Do not set `REMINDERS_QUEUE_URL` (only workers use it), `PORT`, `LOCAL_DIR`, `LOCAL_OCR_DIR` or `API_URL`. Do not set `NODE_ENV`; Vercel does.

The workers get the same settings from CDK and the secret. `apps/workers/.env.example` lists them.

## 6. Deploy and check

Redeploy the API project, then the web project. If the API does not start, its log names each missing or wrong setting, never its value.

- [ ] `https://recall.your-domain.com/api/health` answers `{"ok":true}`
- [ ] Refreshing `https://recall.your-domain.com/decks` shows the app and not a 404
- [ ] Sign up. The confirmation email arrives and its link signs you in
- [ ] Upload `samples/cell-biology.pdf`. It becomes ready, and generating cards works
- [ ] Upload `samples/rivers-scanned.pdf`. Its text is recognized by Textract
- [ ] Ask a question about the material. The answer appears word by word and names its source
- [ ] Set a reminder for the next quarter hour with a card due. One email arrives
- [ ] Turn on browser notifications in Settings
- [ ] Install the app, switch the network off and open it again
- [ ] You confirmed the alarm email subscription

To test the AI keys alone, which costs a few cents, put them in your shell and run:

```bash
pnpm test:live-ai
```

## Later

**Updating.** Pushing to the main branch deploys both Vercel projects. If `apps/workers`, `packages` or `infra` changed, also run `pnpm build` and the CDK deploy. Deploy the workers before the API when a change adds a new kind of job.

**Switching AI provider.** Change `AI_PROVIDER` in Vercel and redeploy, change `aiProvider` in `infra/cdk.json` and deploy. Nothing else changes.

**When something fails.** Every API error has a request ID in its `X-Request-Id` header. Search for it in the Vercel log. Workers log to CloudWatch with the job ID. To run failed messages again, fix the cause and use **SQS → JobsDead → Start DLQ redrive**.

**Rate limits.** Sign-in is limited strictly per email address and loosely per network address, because requests pass through two Vercel projects. After the first deployment, check that the limits see visitors' real addresses: the `ratelimits` collection must not collect everyone under one key. If they do, raise the per-address limits in `apps/api/src/http.ts` or put Vercel's firewall in front.
