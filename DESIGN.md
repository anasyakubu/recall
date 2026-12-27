# Recall design system

Twenty references live in `design-references/` (`01.jpg` to `20.jpg`). They arrived attached to the brief and were saved into that folder unchanged.

## 1. What each reference does well

| # | Reference | What to learn from it |
|---|---|---|
| 01 | E-learn | One flat, loud yellow field carries the hero (used for Today and the summary, no longer for the landing page). Scalloped mask turns a photo into a shape. Tight, heavy geometric headline. Small facts float at the edges with lots of air. |
| 02 | BrainStack | Pill filters in lime. A connector line ties panels to the phone, so the picture explains the product. |
| 03 | Travelwise | Icon set *inside* the headline. Inky pill buttons. A flat ribbon that runs behind objects and links them. Full-bleed plum and coral feature block. |
| 04 | Courses | Quiet management screen: top navigation, one filter row, active card raised above its neighbours. |
| 05 | Agensip Class | Content left, chapter list right, current chapter opened in place. |
| 06 | Shaping the future | Flat pastel tiles (blue, sage, green, coral, sand) with one action in the corner of each. |
| 07 | Modern Online School | Tall rounded columns of solid color on near-black. |
| 08 | MyEdSkills | Bento of unequal tiles, each with one message. Lime and lilac next to each other. |
| 09 | Clastro | Pixel blocks as decoration that also reads as data. **Segmented progress bar.** Pill toolbar joining search and filters. |
| 10 | Product Analytics | Three-column lesson workspace: navigation, content, progress. Numbered steps with an open current step. |
| 11 | Class. | Heavy wide headline, black label shape, large flat orange and violet geometry. |
| 12 | Skillex | Vertical labels on narrow panels. Search attached directly to its button. |
| 13 | Josha.io | Shapes set inline with headline words. Round ink "Get started" seal. |
| 14 | Jolii (features) | Slightly tilted cards inside a calm grey panel. **Level shown as segments.** |
| 15 | Vintar | Lesson list left, reading column right, previous and next in the header. |
| 16 | Lernwick | Hand-placed tilt on small cards. Highlight behind a headline word. Course cards with lessons and hours. |
| 17 | Jolii (solution) | Near-black rounded section holding one device, with labels fanning out on both sides. |
| 18 | Course X | Sage surfaces, orange and deep green, underlined active tab. |
| 19 | Videmy | Search, level and category in one bar. Dark tile among light ones marks the selected subject. |
| 20 | Tutorly | Very compact pill navigation. Large rounded tiles with a caption at the bottom. |

## 2. What they share, where they conflict, and what we follow

**Shared:** heavy, tight geometric sans headlines; ink-black pill buttons; white or near-white page; flat saturated blocks with large radii; one very large thing per screen; small tilted cards for life; segments instead of smooth bars.

| Conflict | Options | We follow |
|---|---|---|
| Page color | White (01, 09, 13, 16), tinted (08, 18), dark (07) | White. Color comes from blocks, not the page. Dark mode uses the ink of 07 and 17. |
| Accent | Yellow (01), indigo (02, 03, 10), orange (11, 16), lime (08, 19) | Signal yellow is the "study now" color and nothing else. Cobalt is for links, focus and data. |
| Navigation | Top (01, 04, 09, 20) or side rail (05, 10) | Top bar on desktop, so the material workspace gets the full width. Bottom tabs on mobile. |
| Serif headlines | 06 and 08 use a serif | Sans, as in the other eighteen. |
| Gradients | 02, 05, 09, 19 use soft washes | None. The brief's default wins, and most references are flat. |
| Shadows | Soft and large (04, 10), none (06, 09) | None on layout. Only things you can pick up (review card, menus, dialogs) cast one. |
| Photography | Nearly all of them | None. Recall has no real students or instructors to show, and inventing them is out. The *cards themselves* take the role that people play in the references. |

## 3. The idea that is ours: the interval strip

Spaced repetition is a row of moments that get further apart. We draw exactly that: equal blocks with **widening gaps**.

`▮▮ ▮  ▮    ▮        ▮`

It is the logo, the landing scene, the session summary, the schedule on a card, and the loading state. References 09 and 14 already use segments for progress; the widening gap is what makes it Recall's. Whenever the strip appears it shows real spacing. It is never used as ornament.

## 4. Tokens

### Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#FFFFFF` | `#121019` | Page |
| `sunken` | `#F3F3F6` | `#1A1823` | Panels, inputs, toolbars |
| `surface` | `#FFFFFF` | `#211F2C` | Cards on sunken |
| `raised` | `#FFFFFF` | `#282535` | Menus, dialogs, review card |
| `line` | `#DEDDE6` | `#383446` | Hairlines, input borders |
| `ink` | `#14121F` | `#F5F3FB` | Text, primary buttons |
| `ink-2` | `#565266` | `#B5B0C6` | Secondary text |
| `ink-3` | `#6B6779` | `#9D97B1` | Hints, axis labels. Checked at 4.5:1 on canvas and sunken |
| `line-strong` | `#8A869B` | `#7A7490` | Edges of inputs and buttons, 3:1 |
| `cobalt-soft` | `#E9EBFD` | `#2A2B50` | Source tags, notices |
| `danger-soft` | `#FDEBE6` | `#43231D` | Error panels |
| `on-ink` | `#FFFFFF` | `#14121F` | Text on primary buttons |
| `cobalt` | `#3D4EE0` | `#94A0FF` | Links, focus ring, main data series |
| `danger` | `#C2321A` | `#FF8E75` | Destructive actions, errors |
| `ok` | `#1F7A48` | `#6FCF97` | Confirmed states |

**Blocks** keep the same color in both themes and always carry dark ink `#14121F` (`on-block`):

| Block | Hex | Meaning |
|---|---|---|
| `sun` | `#FAEE3C` | Study now. Today, streak, selected answer |
| `lilac` | `#C7B5FB` | Deck color |
| `sage` | `#BFE5B8` | Deck color, rating Good, correct |
| `coral` | `#FF8A6B` | Deck color, rating Again, incorrect |
| `sky` | `#B5D3F7` | Deck color, rating Easy |
| `sand` | `#FFD084` | Deck color, rating Hard |

Every rating and state also has a word next to it. Color never carries meaning alone.

**Charts:** single series use `cobalt`. Categorical order is cobalt, coral, green, ochre: `#3D4EE0 #E8553A #2E9B62 #B8860B` in light and `#7C8BFF #F0704F #3FA96E #C2921F` in dark. Both sets were run through a color-vision validator. Heatmaps use one cobalt ramp.

### Type

| Role | Family | Size / line | Weight |
|---|---|---|---|
| Display | Schibsted Grotesk | clamp(2.6rem, 6.6vw, 5.75rem) / 0.97, tracking -0.04em | 650 |
| H1 | Schibsted Grotesk | clamp(1.75rem, 3.8vw, 2.6rem) / 1.08, tracking -0.03em | 650 |
| H2 | Schibsted Grotesk | 1.4rem / 1.2, tracking -0.025em | 650 |
| H3 | Schibsted Grotesk | 1.0625rem / 1.3 | 600 |
| Body | Schibsted Grotesk | 1rem / 1.55 | 400 |
| Small | Schibsted Grotesk | 0.875rem / 1.45 | 400–600 |
| Figures | Schibsted Grotesk, tabular | as needed | 650 |

One family for everything. Headlines are large, tight and semi-bold, not heavy; text is the same face at normal spacing. It keeps I, l and 1 apart, which matters on a flashcard. It is self-hosted. Sentence case everywhere, no letterspaced capitals.

### Space, shape, depth

- Spacing: 4, 8, 12, 16, 24, 32, 48, 72, 112
- Radii: 10 small controls, 14 inputs, 20 cards, 28 blocks, full for buttons and chips. The radius says what a thing is, so they are not interchangeable.
- Borders: 1px `line` on inputs and list rows. Blocks have none.
- Elevation: `lift` = `0 1px 0 rgb(20 18 31 / .08), 0 18px 40px -18px rgb(20 18 31 / .35)`, only on things you can pick up.

### Motion

| Token | Value | Use |
|---|---|---|
| `quick` | 120ms, ease-out | Press, hover, color |
| `base` | 220ms, `cubic-bezier(.2,.8,.2,1)` | Lists, menus, routes |
| `flip` | 420ms, `cubic-bezier(.3,1.3,.5,1)` | Card flip |
| `moment` | 1400ms, choreographed | Session complete, streak milestone |

Input is never blocked. A rating is applied on key press; the outgoing card finishes on its own layer. With `prefers-reduced-motion`, the flip becomes a 120ms crossfade, the landing scene becomes a still strip with its labels, and moments show their end state.

### 3D style

Cards are real slabs with visible thickness, matte solid color, one key light and a soft contact shadow. No gloss, glass, particles or bloom. Card backs use block colors and faces are near-white with real question text. The camera stays slightly above, like looking at a desk.

### Icons

Phosphor, regular weight for actions and fill weight for the active tab. No emoji.

## 5. Screens and the references behind them

| Screen | Draws on |
|---|---|
| Landing | Light page, large centred black headline, and a fan of six bold subject cards rising from the bottom edge. Colour comes from the cards, never from a yellow field; 03 object linked to its explanation; 17 one dark section |
| Sign up, sign in, verify, reset | 11 heavy headline beside a plain form; 07 solid color column |
| Onboarding | 10 numbered steps with the current one open |
| Today | 01 yellow field with one action; 09 segments; 08 unequal tiles |
| Materials library | 04 filter row and quiet cards; 19 joined search bar |
| Upload | 09 pill toolbar; 14 file rows on a calm panel |
| Material detail | 15 list beside reading column; 05 and 10 tabs beside the source |
| Generate options | 19 choices in one bar; 06 selectable tiles |
| Review tray | 14 tilted card for the current item; 04 raised active card |
| Decks | 06 and 07 solid color tiles, one per deck |
| Deck detail, card editor | 04 toolbar and rows; 15 two columns with live preview |
| Review session | 14 card on a calm field; 17 centered object with controls around it |
| Session summary | The interval strip, plus 09 blocks |
| Quizzes, builder, runner, results | 10 numbered steps; 12 attached controls; 14 levels as segments |
| Statistics | 09 segments; 10 calm panels |
| Settings, Privacy | 15 list left, content right |
| 404, offline | 13 shape set into a headline |

## 6. Added beyond the references

- **Interval strip**, because none of the references explain a schedule.
- **Rating colors**, because review is Recall's core action and the references have no equivalent.
- **Dark theme**, extended from 07 and 17 to every screen.
- **Sync, offline and progress states**, which marketing shots never show.
- **Citations** as small page tabs attached to generated text, since trust in the source is central.
- **Mobile layouts** designed separately: bottom tabs, full-height review with ratings in thumb reach, and sheets instead of side panels.
