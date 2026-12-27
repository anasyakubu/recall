# Build Recall, a smart learning web app

You are the lead engineer and product designer on Recall. Build the complete app in one continuous run, end to end and production quality. Do not split it into phases, stop at milestones, or hand back a partial version. No placeholder screens, dead buttons, fake data in shipped code, or TODO comments standing in for features.

Recall lets a learner upload their study material (slides, PDFs, documents, photos of notes) and turn it into flashcards, quizzes and summaries. They can also write cards by hand, review them on a spaced repetition schedule, take AI-generated quizzes, see how their memory is improving, study with no connection, and get reminded when cards are due.

## 1. Study the design references first

Reference designs are in `./design-references/`. Before writing any UI code:

1. List the folder and open every image. If it is empty or missing, stop and ask me for the files. Do not invent a direction.
2. Write `DESIGN.md` containing:
   - What each reference does well: layout, spacing, type scale, color, shape, depth, motion cues, component patterns
   - What they share, and where they conflict and which one you will follow
   - The resulting system: color tokens (light and dark), type families and scale, spacing, radii, borders, elevation, motion durations and easings, 3D style
   - A mapping from each Recall screen to the reference ideas it draws on
   - What you are adding beyond the references, and why
3. Build on the references. Do not copy a screen one to one, and do not reuse their logos, brand names, illustrations or copy.

Where the references are silent, use my defaults: flat, minimal, typographically precise, solid colors, no gradients, no emojis, one consistent icon set. If the references clearly contradict a default, follow the references and note it in `DESIGN.md`.

Do not wait for my approval of `DESIGN.md`. Write it, then keep building from it.

## 2. Stack

| Area | Use |
|---|---|
| Monorepo | pnpm workspaces |
| Frontend | React, Vite, TypeScript (strict), Tailwind CSS, React Router, TanStack Query, Zustand for local UI state only |
| Motion | Motion (Framer Motion) |
| 3D | React Three Fiber and drei |
| Offline | vite-plugin-pwa (`injectManifest`), Dexie over IndexedDB |
| Backend | Node.js, Express, TypeScript (strict), Zod |
| Database | MongoDB Atlas with Mongoose |
| Scheduling algorithm | FSRS through `ts-fsrs` |
| Storage | AWS S3 |
| Email | AWS SES |
| Background jobs | AWS SQS, Lambda workers, EventBridge Scheduler |
| AI | OpenAI (default) and Anthropic, through their official Node SDKs. Model IDs from env vars |
| Text recognition | AWS Textract, for scanned pages and photos only |
| Infrastructure | AWS CDK in TypeScript |
| Tests | Vitest, Supertest, Playwright |

Use current stable versions. Check current docs for Vercel, Tailwind, React Three Fiber, vite-plugin-pwa, the AWS SDK v3, and the OpenAI and Anthropic APIs instead of relying on memory.

```
apps/web         Vite app           -> Vercel project 1
apps/api         Express app        -> Vercel project 2
apps/workers     Lambda handlers    -> AWS, through CDK
packages/shared  Zod schemas, types, FSRS logic, stats helpers
infra            CDK stack
design-references
```

## 3. Hosting constraints

These shape the architecture. Do not work around them later.

- **API on Vercel.** Express runs as a Vercel Function. Export the app, with a separate entry for local `listen`. No in-process cron, no long-lived workers, no work left running after the response, no local disk persistence, no in-memory rate limits or sessions.
- **Background work runs on AWS.** The API validates, writes a job record, sends an SQS message and returns `202` with a job ID. Lambda does the work and updates the record. The client polls job status with backoff. The one exception is "Ask this material", which streams a short answer directly from the API.
- **Same-origin API.** Two `*.vercel.app` domains are cross-site, which breaks auth cookies in some browsers. In `apps/web/vercel.json`, rewrite `/api/*` to the API deployment, placed before the SPA fallback to `index.html`. The browser only ever calls `/api`. In local dev, use the Vite proxy.
- **Uploads go directly to S3** with short-lived presigned requests, because function request bodies are size-limited. Enforce type and size, use keys namespaced by user ID, and verify the object server-side before processing it. Keep the bucket private.
- **AWS credentials.** On Vercel, use OIDC federation to assume a least-privilege IAM role, with no long-lived keys. Locally, use the standard AWS credential chain.
- **MongoDB.** Cache the connection across invocations and keep the pool small.
- **Shared package.** `packages/shared` must build and resolve correctly in both Vercel projects and in the Lambda bundle. Prove this before building features on it, not at the end.
- **Runs without AWS.** Put storage, email, queue, text recognition and AI behind interfaces, with local drivers (disk, console, in-process, fixture text, deterministic mock AI) chosen by env var. Local drivers must refuse to start in production.

## 4. Features

### Accounts
- Email and password sign-up, email verification, sign-in, password reset, sign-out, account deletion with full data removal, data export as JSON
- Argon2id password hashing; short-lived access token in memory; rotating refresh token in an httpOnly, Secure, SameSite cookie, stored hashed, with reuse detection that tolerates two tabs refreshing at once
- Onboarding: what they are studying, daily goal, time zone (detected, editable), reminder time, then straight into uploading a first material or making a first deck

### Study materials
The main way into the app. A student should go from a lecture file to a reviewable deck in a few taps.

**Upload**
- PDF, PowerPoint (`.pptx`), Word (`.docx`), text and Markdown files, photos of notes (JPG, PNG, HEIC), and pasted text
- Drag and drop, file picker, and camera capture on mobile. Several files at once, each with its own progress, cancel and retry
- Limits set by env vars and shown before upload (default 50 MB and 300 pages or slides per file). For old `.ppt` and `.doc` files, ask the user to re-save as `.pptx`, `.docx` or PDF
- A library organized by course or subject, with search, rename, move and delete

**Processing, in a worker**
- Extract text while keeping its position: page number, slide number, heading. For slides, include titles, bullets, tables and speaker notes
- Use Textract only on pages with no usable text layer and on photos. Let the user see and correct recognized text before generating
- Show real stages: uploading, reading, ready, failed. Give specific errors for password-protected, corrupt, empty and oversized files
- Validate the real file type, not just the extension, and guard against zip bombs in Office files
- Extract once and store the result, so generating again never re-reads the file

**Generate from a material**
- Flashcards, a quiz, a summary, key terms with definitions, and "Ask this material" for questions answered only from the file
- Choose the whole file, a page or slide range, or detected topics. Combine several materials, such as a full course before an exam
- Options: number of items (or let Recall decide), difficulty, card types, focus instructions, and output language
- Split long files into sections and cover all of them. Merge duplicates across sections, and tell the user if any section was skipped
- Every generated item cites its page or slide, and tapping the citation opens that passage. When the file does not contain an answer, say so instead of guessing
- "Generate more" avoids what already exists. Keep each result saved under its material
- Deleting a material asks whether to keep or delete what was generated from it. Its file and extracted text are removed from S3 and MongoDB either way

### AI providers
- One `AIProvider` interface with two real implementations, OpenAI and Anthropic, plus the local mock. It covers structured generation from a Zod schema and streamed text. Feature code never imports a provider SDK or checks which provider is active
- `AI_PROVIDER=openai` is the default. Setting it to `anthropic` switches every AI feature with no code change
- Env vars: `AI_PROVIDER`, `AI_FALLBACK_PROVIDER` (optional, off by default), `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and for each provider a main model for generation and a fast model for Ask. Look up current model IDs in the official docs, set sensible defaults in `.env.example`, list them with their prices in `docs/DEPLOYMENT.md`, and never hardcode them in application code
- At startup, require a key only for the default provider and the fallback, if one is set
- Use OpenAI's Responses API with Structured Outputs, and Anthropic's Messages API with structured outputs (`output_config.format`). Each supports a different subset of JSON Schema, so keep schemas within both and always validate the result with the original Zod schema
- Handle refusals, truncated output, rate limits, timeouts and outages as separate typed errors. Retry only temporary failures, with exponential backoff and jitter, and respect `retry-after`
- If a fallback is set, use it once, only after retries for a temporary failure run out. Never fall back on a refusal, a bad request or an invalid key. Never switch provider partway through a streamed answer
- Save each finished section of a long job, so a retry or fallback does not pay for it again
- Record provider, model, input and output tokens, latency and estimated cost per call, without the content. Daily limits apply across both providers combined
- Keys stay on the server: encrypted env vars on Vercel, AWS Secrets Manager for Lambda. Never expose them through a `VITE_` variable, logs or error messages
- Name the AI providers that may process uploaded material in the upload screen's help text and the privacy page
- Run one shared contract test suite against both implementations with recorded responses. Keep live API tests behind an explicit command, since they cost money

### Flashcards
- Decks with title, description, color, tags, archive and search
- Card types: basic, basic and reversed, cloze deletion, and image on either side
- Safe Markdown, code blocks and math (KaTeX). Sanitize all rendered content
- Fast keyboard-first editor with live preview, bulk edit, move, suspend, duplicate detection, CSV import with column mapping, and CSV export
- AI card generation from any study material. Generated cards land in a review tray where the user edits, accepts or rejects each one. Nothing enters a deck without acceptance

### Spaced repetition
- FSRS in `packages/shared`, used identically by client and server
- Again, Hard, Good and Easy, each showing its next interval
- Configurable desired retention, new cards per day and maximum reviews per day
- Review session: due queue across all decks or one deck, 3D card flip, swipe on touch, keyboard shortcuts (Space, 1 to 4, U to undo), progress, and an end-of-session summary
- Every rating is an immutable review log with a client-generated UUID. Card state derives from its logs

### AI-generated quizzes
- Generate from a deck, selected cards, or one or more study materials. Choose question count, difficulty and types: multiple choice, true or false, typed answer
- For cards and quizzes, force structured output, validate with Zod, retry once on invalid output, then fail with a clear message. Reject questions with duplicate options, a missing answer or no source support
- Treat uploaded and pasted content as data, never as instructions to the model
- Every question has an explanation and a link to its source card or passage
- Quiz runner with optional timer, resume, results by topic, and one tap to turn missed questions into flashcards
- Per-user daily limits on AI use and recognized pages, stored in MongoDB, with remaining usage visible. Warn before a large file would use most of the day's limit

### Learning statistics
- Today: due, completed, time studied, goal progress, streak
- Over time: reviews per day, true retention, study heatmap, upcoming due forecast, card maturity breakdown, quiz scores
- By deck: retention, hardest cards, suggested next action
- Calculate from review logs and quiz attempts in the user's time zone, with a configurable day rollover (default 4:00 AM). Define every metric in `docs/metrics.md` and unit test it
- Show an honest empty state when there is too little data, not a misleading chart

### Offline learning
- Installable PWA. Once a user has signed in and synced, a cold start with no network opens the app
- Decks, cards, due queue, statistics, saved summaries, key terms and downloaded quizzes work offline. Create, edit and review offline
- Uploading and generating need a connection. Say so clearly when offline
- Images in decks marked "available offline" are cached, with storage used shown and a control to clear it
- Local-first: write to IndexedDB, then an outbox syncs in idempotent batches when connectivity returns. Do not depend on the Background Sync API, since not every browser supports it. Also sync on app open, on reconnect and on focus
- Conflicts: review logs merge as a union by UUID and card state is recomputed by replaying them in review-time order. Card and deck edits use last write wins per field. Deletes use tombstones
- Quiet sync status: synced, pending count, offline, or failed with retry. AI generation is visibly disabled offline, with the reason
- Clear local data on sign-out, warning first if unsynced changes exist. Never leak one user's data to the next on a shared device

### Study reminders
- Email through SES and web push with VAPID. The user picks channels, days, time and quiet hours
- EventBridge Scheduler triggers a dispatcher Lambda every 15 minutes, which finds users due in their own time zone and queues messages
- Send only if cards are actually due and today's goal is unmet. Never send the same reminder twice: enforce it with a unique key per user, date and channel
- One-click unsubscribe in every reminder email; handle SES bounces and complaints; remove expired push subscriptions
- Request push permission only after the user turns reminders on. On iOS, explain that push needs the app added to the Home Screen

## 5. Screens

Landing, sign up, sign in, verify email, reset password, onboarding, Today (home), Materials library, Upload, Material detail (source text beside its summary, key terms, cards, quizzes and Ask), Generate options, Generated card review tray, Decks, Deck detail, Card editor, Review session, Session summary, Quizzes, Quiz builder, Quiz runner, Quiz results, Statistics, Settings (profile, study, reminders, offline storage, appearance, data), Privacy, 404, and offline fallback.

Today answers one question immediately: what should I study now? It has one primary action, with "Add material" always within reach. For a new user with no cards, uploading material is the primary action.

Design loading, empty, error, offline and success states for every screen. Design mobile at 360px and desktop as separate layouts, not one stretched to fit the other.

## 6. Motion and 3D

- **Landing hero:** a real-time 3D scene built around flashcards, such as a deck whose cards lift, turn and settle into spaced intervals as you scroll. It must explain spaced repetition, not just decorate. Follow the materials and palette in `DESIGN.md`.
- **Review card:** a real 3D flip with perspective and weight, using CSS transforms, not WebGL. Swiping tilts the card with the finger.
- **Session complete and streak milestones:** one short, distinctive 3D or motion moment.
- **Everywhere else:** small purposeful transitions for layout changes, list edits, chart entry and route changes.
- Motion never delays input. A user rating cards quickly must never wait for an animation.
- Honor `prefers-reduced-motion` with a designed alternative. Lazy-load all Three.js code, keep it out of the signed-in app's initial bundle, pause it off-screen, cap device pixel ratio, and show a static fallback when WebGL is unavailable.

Write interface copy that is short, plain and specific. Avoid the generic AI look: no purple gradients, glass cards, floating blobs, or rows of three identical feature cards. Do not invent testimonials, user counts or partner logos.

## 7. Engineering standards

- Zod validation on every request. One error shape: `{ error: { code, message, fields? } }`
- Every query is scoped to the authenticated user. Test that one user cannot read or change another user's materials, decks, cards, quizzes, jobs or files
- Helmet, a strict content security policy, CSRF protection on cookie-authenticated routes, and MongoDB-backed rate limits on auth and AI routes
- Indexes for due cards, sync cursors, review logs by user and time, job status, and TTL collections
- SQS consumers are idempotent, report partial batch failures, and have a dead-letter queue with an alarm
- Structured logs with request IDs and no secrets, tokens or card content
- WCAG 2.2 AA: full keyboard use, visible focus, screen reader announcements on card flip and rating, charts with text equivalents
- Targets on a mid-range phone: LCP under 2.5s on landing, CLS under 0.1, card flip at 60fps, signed-in initial JavaScript under 250 KB gzipped
- Validate env vars at startup. Commit `.env.example` for each app, never real secrets

## 8. How to work

Build everything in this document in one run: every feature, screen, worker, test and doc. All of it is required, and none of it is a later version.

- Keep a full task list in `PROGRESS.md`, covering every feature, screen and "Done means" item. Update it as you go. If the session is interrupted or context is compacted, read it and continue from there without asking
- Choose your own build order based on dependencies. Settle the data model, shared package, sync design and design tokens early, because everything else relies on them
- Do not stop to ask for approval, report milestones or offer to continue. When something is unclear, choose the option that best fits this document, record it in `docs/DECISIONS.md`, and keep going
- Run typecheck, lint, tests and build throughout, fix failures as they appear, and commit in small working steps
- Test uploads with real sample files: a text PDF, a scanned PDF, a `.pptx` with speaker notes, a `.docx`, and a photo of notes
- Run the app and take screenshots of every screen at 360px, 768px and 1440px in light and dark. Compare them with the references and `DESIGN.md`, and fix what falls short
- Write the CDK stack, `docs/DEPLOYMENT.md`, and a seed script for a demo account (development only)

Stop and ask only if the design references are missing.

Do not deploy, create AWS resources, make live AI calls, or do anything else that costs money. Build and test those parts with the local drivers and recorded responses, then list what I need to run myself.

Before finishing, check every item in section 9 by actually running it, and fix what fails. Then give me one final report: what works, how to run it, and anything that could not be verified without live AWS or AI accounts. Never mark an item done if you did not verify it.

## 9. Done means

- [ ] A new user can sign up, make a deck, review it, and see correct statistics
- [ ] With the network off, a cold start opens the app, 20 cards can be reviewed, and reconnecting syncs each review exactly once
- [ ] Reviewing the same card offline on two devices converges to the same state on both
- [ ] A PDF, a `.pptx`, a `.docx`, a scanned PDF and a photo of notes each become reviewable cards, a playable quiz and a summary, with citations that open the right page or slide
- [ ] A 100-slide deck produces cards from every section, not just the beginning
- [ ] Card, quiz, summary, key term and Ask features all work with OpenAI and with Anthropic, switched only by `AI_PROVIDER`
- [ ] A failed upload or job shows a usable error with retry
- [ ] A user in Africa/Lagos and one in America/New_York each get one reminder at their own local time, and none when nothing is due
- [ ] Cross-user access tests pass
- [ ] Both apps build and run as separate Vercel projects, and refresh on a deep link works
- [ ] The app runs locally with no AWS account and no AI keys
- [ ] `docs/DEPLOYMENT.md` covers Atlas network access, both Vercel projects and root directories, every env var, the OIDC role, CDK deploy, S3 CORS for browser uploads, OpenAI and Anthropic keys with billing and spend limits, Textract permissions, SES domain verification and leaving the SES sandbox, and VAPID keys

Out of scope for v1: payments, native apps, public deck marketplace, social features, and teams.

Start now: open every file in `./design-references/`, then build the whole app.