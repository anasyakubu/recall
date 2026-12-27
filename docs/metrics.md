# Metrics

Every number on Today, Statistics and deck pages is calculated from review logs and quiz attempts, on the device, by `packages/shared/src/stats.ts`. The tests are in `packages/shared/test`. Nothing is estimated or stored as a total, so the numbers work offline and cannot drift.

## Rules for all of them

- **Study day.** A day starts at the learner's day rollover (default 4:00 AM) in their time zone. A review at 1:30 AM counts for the day before. Daylight saving days are 23 or 25 hours long, and still one day.
- **Undone reviews do not count.** An undo is a log that cancels another one. Both are left out.
- **Repeats do not count twice.** Each log has an ID made on the device. The same ID counts once, however often it was sent.
- **Order** is by review time, then by ID, so every device gets the same result.

## Today

| Number | Definition |
| --- | --- |
| Reviews today | Ratings whose study day is today. Every press of Again, Hard, Good or Easy is one review, so a card seen three times counts three times |
| Goal | Reviews today out of the daily goal. The goal is met at or above it |
| Time today | Sum of the time from showing a card to rating it. One review counts at most 60 seconds, so a forgotten open tab does not add hours |
| Streak | Study days in a row with at least one review, ending today or yesterday. Today does not break it until the day is over |
| Longest streak | The longest such run ever |

## Memory

| Number | Definition |
| --- | --- |
| True retention | Of the reviews that test long-term memory, the share rated Hard, Good or Easy. A review tests long-term memory if the card had left the learning steps, its last interval was at least one day, and it is the first time today that this side of the card came up. Shown from 20 such reviews on. Before that, the app says how many are missing |
| Retention by week | The same for blocks of seven study days ending today. A week needs 5 such reviews. Weeks with fewer are a gap in the line, not a zero |
| Target line | The learner's own setting "How much you want to remember" |

## Work

| Number | Definition |
| --- | --- |
| Reviews per day | As "Reviews today", for every day |
| Heatmap | Reviews per study day for 26 weeks, starting on a Monday |
| Due forecast | Card sides due on each of the next days. Overdue ones count for today. New and paused cards are left out |
| Card maturity | Counted per side. **New**: never rated. **Learning**: in the learning or relearning steps. **Young**: interval under 21 days. **Mature**: 21 days or more. **Paused**: suspended |

A two-sided card, or a card with several gaps, has one schedule per side or gap. Each counts on its own.

## Decks and quizzes

| Number | Definition |
| --- | --- |
| Hardest cards | Active cards rated Again at least twice, with the most lapses first, then the highest share of Again. At most five |
| Suggested next action | The first that fits: add cards if the deck is empty, review what is due, fix the wording of cards if at least three are hard and retention is under 80%, learn new cards, rest |
| Quiz score | Right answers out of all questions, for finished quizzes only |

# Performance

Measured on 27 December 2026 on the production build with `pnpm --filter @recall/e2e metrics`, using Chromium on a Linux server. "Slow" means a slow 4G connection (1.6 Mbit/s, 150 ms) and a processor slowed down four times. This **simulates** a mid-range phone. It was not measured on a real one.

| Target | Result |
| --- | --- |
| Landing LCP under 2.5 s | 1.40 s (median of 3, slow) |
| CLS under 0.1 | 0.00 |
| Card flip at 60 frames a second | 60, no late frames, also at 4x slower processor |
| JavaScript after sign-in under 250 KB, gzip | Today 230 KB, Review 243 KB, Statistics 231 KB |

The JavaScript numbers count every file the page fetched, including the ones loaded after the first screen. Two parts load only when a card needs them and are not included: 34 KB for Markdown formatting and 77 KB for formulas. The 3D scene (244 KB) loads on the landing page only, after the text.
