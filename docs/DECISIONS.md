# Decisions

Choices made where the brief left room, with the reason.

## Structure
- **References.** `design-references/` was not on disk, but all 20 images were attached to the brief. They were saved there and used.
- **`packages/core` was added.** The API and the Lambda workers need the same Mongoose models, drivers, AI layer and job handlers. Putting server code in `packages/shared` would leak it into the browser bundle.
- **TypeScript 6.0**, not 7: `typescript-eslint` supports versions below 6.1.
- **`e2e` workspace** holds the Playwright suite and the screenshot script.

## Accounts
- Sign-up always answers the same way, whether or not the address is taken. The verification link opens the session, which proves ownership and avoids account enumeration.
- Refresh tokens rotate. A token that was replaced less than 30 seconds ago is still accepted, so two tabs can refresh at once. After that, reuse revokes the whole session family.
- Cookie routes need an allowed `Origin` and an `X-Recall-Request` header. Everything else uses a bearer token, so it has no CSRF surface.

## Sync
- IDs are UUIDs made on the client. Every synced document has a per-user `seq`, and clients pull everything after their cursor.
- Writes to one user's data take a short lease in MongoDB. The cursor only moves once a batch is complete, so a reader can never skip a change.
- Edits carry a timestamp per field. The later one wins; ties are broken by comparing values, so all devices agree. Client clocks are corrected with the server time learned on each sync.
- Undo is itself a review log that points at the one it cancels. Logs stay immutable and devices still converge.
- Each log stores the desired retention used at the time, and fuzz is off. Replay gives the same result everywhere, even after settings change.
- Two-sided cards and cloze cards have one schedule per side or gap, stored as `units` on the card. Only one of them comes up per day, because seeing one gives the others away.

## Materials
- `.docx` files have no fixed pages, so citations point to numbered sections split at headings. Word's saved page breaks are used as well when present.
- The page limit for `.docx` uses the page count stored in the file, or 500 words per page.
- Topics come from headings, not an AI call. They are free, instant and work before any AI use.
- Textract receives single-page PDFs cut from the original, so no renderer is needed in Lambda.
- Recognized text must be confirmed once before generating from it.

## AI
- The daily limit is counted in tokens and shown as a percentage. An estimate is reserved when a job starts and settled when it ends.
- Anthropic's server-side `fallbacks` option is **not** used. It answers refusals with another model, and the brief says never to fall back on a refusal.
- Prices are env vars beside the model IDs, so changing a model never needs a code change.
- "Ask" sends the whole selection when it is short, and the best-matching passages when it is long.
- Generated items must cite a passage from their own section, and the quote must be found there. Items that fail this are dropped.

## Reminders
- A reminder that falls inside quiet hours is sent when quiet hours end.
- The unique key is written before sending. If the provider's answer is unclear, the reminder is not sent again: a missed reminder is better than two.

## Local development
- `scripts/dev-db.mjs` starts MongoDB without installing it. Set `MONGODB_URI` to use your own.
- `MONGODB_DB` names the database. Left empty, the name in `MONGODB_URI` counts, then `recall`. MongoDB's own default, `test`, is never used by accident.
- The local text recognizer returns stored text for the sample files. For other scans it returns a notice that says so.

## Added while building
- **Confirmation links** carry a hash of the password chosen at that sign-up. If two people sign up with one address, only the password that belongs to the opened link counts.
- **Large scans ask first.** If recognizing a file would use most of the day's pages, the job waits for a yes.
- **Deleting a material** asks whether to keep or delete what was made from it. "Delete" removes cards that cite it, and quizzes and summaries made from it alone. Anything made from several materials stays. A kept card still shows the sentence it cites.
- **Abandoned jobs** are picked up by a sweep that runs with the reminder dispatcher.
- **Queue visibility timeout** is 16 minutes, not six times the Lambda timeout. A lease on the job stops double work, so retries can be quick.
- **API entry file** is `src/index.ts`. Vercel picks its entry by name, and `app.ts` or `server.ts` would be found first.
- **Helmet** is used as separate middlewares, because Vercel's type check cannot call its default export.
- **The `/api` address in `apps/web/vercel.json` is fixed text**, because rewrites cannot read environment variables.
- **`packages/shared` is not bundled**, so the web app ships only what it uses. Zod stays out of the browser.

## Offline and data on the device
- A rating is noted in `localStorage` before anything else, then stored in IndexedDB. A test that closed the app right after 20 quick ratings lost two of them without this.
- Edits waiting to be sent are combined per item, and each batch has an ID, so a lost answer from the server cannot apply it twice.
- The device keeps checking until it has seen every upload and job finish.
- Text of a material is kept on the device after it was opened once.
- A message such as "Cards moved" appears only after the change is saved on the device.
- Signing out deletes everything on the device. If something was not sent yet, the app says so first.
- The quiz clock stops while the app is hidden.

## Interface
- Pictures from other websites are not loaded in Markdown. They would tell that website who studies what.
- Swiping uses a small handler of our own. The drag part of Motion added 19 KB to a page with a budget.
- Card formatting and formulas load only when a card needs them.
- A swipe rates Good (right) or Again (left), and only after the answer was seen.
- During reviews and quizzes, messages appear at the top so they never cover the buttons.
