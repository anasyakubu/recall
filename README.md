# Recall

Turn lectures, slides, chapters and photos of notes into flashcards, quizzes and summaries, then review each card just before you forget it. Works offline.

## Run it

You need Node 22.12 or later and pnpm 10. You do **not** need an AWS account, AI keys or a MongoDB install.

```bash
corepack enable
```

```bash
pnpm install
```

```bash
pnpm dev
```

Open http://localhost:5173. The first start writes `apps/api/.env` with random local secrets and downloads a MongoDB program (needs internet once). To use your own database, set `MONGODB_URI` (the server) and `MONGODB_DB` (the database name) in `apps/api/.env`.

For a ready-made account with a month of study history, leave `pnpm dev` running and use a second terminal:

```bash
pnpm seed
```

Then sign in with `demo@example.com` and `correct horse battery`. The seed refuses to run in production.

### What is different on your computer

| In production | Locally |
| --- | --- |
| S3 | Files in `.local/` |
| SQS and Lambda | The same job code, inside the API process |
| SES email | Emails are written to `.local/mail` and the terminal shows their links |
| Textract | Stored text for the files in `samples/`. Any other scan gets a notice that says so |
| OpenAI or Anthropic | A local stand-in that builds simple questions from the text. It is not an AI model |

To try a real model, set `AI_PROVIDER` and its key in `apps/api/.env`. This costs money.

`samples/` has files to try: a PDF, a scanned PDF, PowerPoint files (one with 100 slides), a Word file, Markdown and photos of notes.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit and integration tests, with a temporary MongoDB |
| `pnpm build` | Builds every package and app |
| `pnpm typecheck` and `pnpm lint` | Static checks |
| `pnpm test:e2e` | Browser tests against the production build. Run `pnpm build` first |
| `pnpm --filter @recall/e2e screenshots` | Every screen at three widths, light and dark, into `.local/screenshots` |
| `pnpm --filter @recall/e2e metrics` | Loading speed, JavaScript size and card flip smoothness |
| `pnpm synth` | Builds the CloudFormation template. Creates nothing in AWS |
| `pnpm test:live-ai` | One real call per provider that has a key. **Costs money** |

The browser tests need Chromium once: `pnpm --filter @recall/e2e exec playwright install chromium`.

## Layout

| Folder | Contents |
| --- | --- |
| `apps/web` | React app, offline data and sync, service worker |
| `apps/api` | Express API, runs as one Vercel Function |
| `apps/workers` | Lambda functions: background jobs, reminders, bounced mail |
| `packages/shared` | Schemas, scheduling, merging and statistics, used by browser and server |
| `packages/core` | Server code used by the API and the workers: database, storage, AI, file reading |
| `infra` | AWS CDK stack |
| `e2e` | Playwright tests and measuring tools |

## Read next

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): put it online, step by step
- [docs/DECISIONS.md](docs/DECISIONS.md): choices and their reasons
- [docs/metrics.md](docs/metrics.md): how every number in the app is calculated, and measured performance
- [DESIGN.md](DESIGN.md): the design system
- [PROGRESS.md](PROGRESS.md): what is built and how it was checked
