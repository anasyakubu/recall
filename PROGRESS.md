# Progress

Read this first when resuming. `[x]` means it was built **and** checked by running it. `[~]` means built, and checked as far as possible without a live account. The note says what is left.

How things were checked: **unit** = `pnpm test`, **browser** = `pnpm test:e2e` against the production build, **look** = screenshots of every screen at 360, 768 and 1440 px, light and dark, compared with `DESIGN.md` and the references.

## Done means

- [x] A new user can sign up, make a deck, review it, and see correct statistics. *browser: journey.spec*
- [x] With the network off, a cold start opens the app, 20 cards can be reviewed, and reconnecting syncs each review exactly once. *browser: offline.spec, including a lost server answer*
- [x] Reviewing the same card offline on two devices converges on both. *browser: offline.spec, unit: sync.test*
- [~] PDF, `.pptx`, `.docx`, scanned PDF and photo each become cards, a quiz and a cited summary. *browser: files.spec, all five.* **Left:** locally the text of the scan and photo comes from stored samples and the items from the stand-in model. Textract and a real model need your accounts
- [x] A 100-slide deck gives cards from every section. *unit: generate.test*
- [~] Cards, quiz, summary, key terms and Ask work with OpenAI and Anthropic, switched only by `AI_PROVIDER`. *unit: ai.contract.test runs the same tests on both.* **Left:** the responses in these tests were written from the providers' documentation, not recorded from a live call. Run `pnpm test:live-ai` with your keys
- [x] A failed upload or job shows a usable error with retry. *browser: files.spec, quality.spec*
- [x] Lagos and New York each get one reminder at their own local time, and none when nothing is due. *unit: reminders.test.* Sending through SES is under "Left for you"
- [x] Cross-user access tests pass. *unit: api.test, sync.test*
- [~] Both apps build and run as separate Vercel projects, and refresh on a deep link works. *`vercel build` run for both. The API function was started from its output and answered. Deep links and the order of the rules were checked against the web output.* **Left:** no real deployment was made
- [x] Runs locally with no AWS account and no AI keys. *Fresh clone, `pnpm install`, `pnpm dev`, `pnpm seed`, signed in*
- [x] `docs/DEPLOYMENT.md` covers every topic on the list

## Foundation

- [x] Workspace, TypeScript, lint, tests
- [x] `packages/shared`: schemas, FSRS, merge, statistics, time zones, CSV
- [x] `packages/core`: models, indexes, drivers, AI layer, file reading, generation, reminders, export and deletion
- [x] `apps/api`: every route, validation, one error shape, CSRF, rate limits, headers, logs without private data
- [x] `apps/workers`: jobs, reminders, dispatcher, bounced mail, partial batch failures
- [x] `infra`: CDK stack with tests, `cdk synth` runs
- [x] `apps/web`: design tokens, offline database, sync, service worker
- [x] Seed script, sample files, `.env.example` for each app
- [x] README, DESIGN, DECISIONS, metrics, DEPLOYMENT

## Features

- [x] Accounts: sign-up, confirm, sign-in, reset, change password, sign-out, export, deletion, onboarding
- [x] Materials: upload several at once, progress, cancel, retry, camera, paste, courses, search, rename, move, delete with choice
- [x] File checks: real type, password, damage, empty, size, page limit, zip bombs
- [x] Correcting recognized text before generating
- [x] Generating: whole file, range or topics, several materials, options, "more" without repeats, skipped sections named
- [x] Sources open the right page or slide
- [x] AI layer: typed errors, retry with `retry-after`, fallback rules, finished sections kept, cost records, daily limits
- [x] Decks and cards: types, pictures, Markdown, formulas, live preview, bulk edits, duplicates, CSV in and out, archive
- [x] Review tray for suggested cards
- [x] Review: queue, flip, swipe, keyboard, undo, intervals on buttons, summary
- [x] Quizzes: from cards and materials, timer, resume, results by topic, missed questions to cards
- [x] Statistics, with empty states and tables behind the charts
- [x] Offline: everything on the brief's list, pictures kept per deck, sync status, clean sign-out
- [~] Reminders: channels, days, time, quiet hours, one-click unsubscribe, bounces. **Left:** a real email and a real push message

## Screens

Each with loading, empty, error, offline and success states, looked at in all six variants.

- [x] Landing with 3D scene, still version and reduced motion version
- [x] Sign up, sign in, confirm email, reset password, unsubscribe, onboarding
- [x] Today, Materials, Add material, Material, Generate, Check cards
- [x] Decks, Deck, Card editor, Import, Review, Session summary
- [x] Quizzes, New quiz, Quiz, Results
- [x] Statistics, Settings (six sections), Privacy, 404, Offline

## Standards

- [x] No accessibility violations found by axe on public pages and 18 app screens. Keyboard-only session works. **Not done:** a person with a screen reader
- [x] Landing LCP 1.4 s, CLS 0, flip at 60 frames a second, JavaScript under 250 KB. Simulated phone, see `docs/metrics.md`

## Left for you

These need live accounts or cost money, so they were not done: deploying, Textract, SES, web push delivery, OpenAI and Anthropic calls, installing on a real iPhone and Android phone.
