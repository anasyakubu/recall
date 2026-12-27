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
- Two-sided cards and cloze cards have one schedule per side or gap, stored as `units` on the card.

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
- The local text recognizer returns stored text for the sample files. For other scans it returns a notice that says so.
