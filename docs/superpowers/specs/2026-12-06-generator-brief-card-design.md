# SiteForge — Generator Brief Card Design

**Date:** 2026-12-06  
**Status:** Implemented (merged in PR #13–#15)  
**Replaces:** the Options panel UI in Part 2 of `2026-12-05-generator-chat-upgrade-design.md`. That spec's request shape, shared presets, persistence and credit rules still apply.  
**Goal:** Ask for business info and style once, inside the chat thread, after the user has said what they want. Today the side panel and the message box both ask for the same information, and every option is visible at once.

## Problem

On the `generator-options` branch (PR #14), the chat has a fixed Options panel: a side panel on desktop and a bottom sheet on mobile. It holds business info, 18 style cards, brand colour, tone, sections and language. The user also types a message that usually repeats the business name, type and place. This causes two problems:

1. The same information is entered twice.
2. Everything is shown up front, before the user has said anything.

## Decisions (settled in the grilling session, 2026-12-06)

| # | Decision |
|---|----------|
| Q1 | After the user's message, **one card appears in the thread**. It shows what was understood, lets the user fill in what is missing, and has a style picker. This is not a step-by-step wizard. |
| Q2 | The side panel and the mobile bottom sheet are **removed**. Everything happens in the thread. |
| Q3 | Coming from Leads: business info is folded into one summary line with ✎. Only the style row is visible. |
| Q4, Q14 | One **Build** button. Style defaults to "Surprise me", so pressing Build without touching anything does what happens today. |
| Q5, Q10 | Visible by default: name, type, location and the style row. Behind "More options ▾": brand colour, tone, sections, language, plus phone, address and hours (these three are shown up front only when they were found in the text or came from a lead). |
| Q6 | A small Haiku call (`extract-brief`) reads the message and fills the fields. |
| Q7 | The `extract-brief` call costs no credits but is rate-limited. |
| Q8 | The card appears only for a **new site**: the first message in a chat without a site, or a later message that Haiku judges to be about a different business. Normal edits skip the card and work as today. |
| Q9 | No field is required. Missing name or type is marked "Missing – recommended". |
| Q11 | After Build, the card collapses to a summary line. The line is rendered from `chat_sessions.options`. **No new migration.** |
| Q12 | Chips under the latest result: 🎨 Style · ✏️ Business info · ➕ Section · ⋯ More. Each one opens a card with just that part. |
| Q13 | Built on top of `generator-options`. PR #14 is updated before merge. |
| Q15 | If `extract-brief` fails or takes more than about 4 s, the card shows empty fields. It never blocks the user and never shows an error. |
| Q16 | Haiku sets the language only when the text asks for one ("in English"). Otherwise the language stays Auto. |
| Q17 | From Leads, the card opens straight away without a Haiku call. |
| Q18 | Spec and issues come first. Then one issue at a time, each with a build and a commit. Deploying `extract-brief` waits for the user's go-ahead. |

## Flow

```text
New chat, user types "a website for Maria's bakery in Lund"
  ├─ user message appears in the thread
  ├─ BriefCard appears (skeleton while extract-brief runs, ≤ 4 s)
  │    Maria's bakery · Bakery · Lund          ← editable fields, pre-filled
  │    [Surprise me] [swatch] [swatch] …  →    ← one scrollable row, 18 presets
  │    More options ▾                          ← colour, tone, sections, language, phone/address/hours
  │    [ Build · ~N credits ]
  ├─ Build → generate-site { prompt, options, action: 'build' }
  │    card collapses: "Maria's bakery · Bakery · Lund · Editorial Boutique"
  └─ result + chips: 🎨 Style · ✏️ Business info · ➕ Section · ⋯ More

Site exists, user types "make the header bigger"
  └─ extract-brief says intent = edit → sent straight to generate-site as today (no card)

Site exists, user types "now one for Pelle's car repair in Växjö"
  └─ intent = new → a new BriefCard pre-filled with Pelle's info

From Leads → Generate
  └─ Chat opens with the BriefCard at once (no extract-brief call)
       business info folded: "Maria's bakery · Bakery · Lund ✎"
       style row visible → Build
```

### Chips after a build

A chip opens a small card in the thread with only that section:

- 🎨 Style: the style row
- ✏️ Business info: the six fields
- ➕ Section: section toggles
- ⋯ More: colour, tone and language

The button on each card comes from the existing `optionChanges(built, current)`:

- A change to style or language gives **Rebuild · ~N credits** (`action: 'build'`).
- Any other change gives **Apply changes · ~N credits** (`action: 'edit'`, with a change request from `editRequest`).
- With no change, the button is disabled.

Only one card is open at a time. Opening another one closes the current one without applying it.

## Server: new Edge Function `extract-brief`

```text
POST /extract-brief  { prompt: string (≤ 4000), hasSite: boolean }
  getUser → rate limit (check_rate_limit, 30 / min / user) → zod
  Haiku (CLASSIFY_MODEL), max_tokens ~300, JSON-only answer
  → 200 { intent: 'new' | 'edit',
          business: { name, type, location, phone, address, hours },   // null when unknown
          language: code | null }                                      // only when explicitly requested
```

- When `hasSite` is false, the intent is always `new`, and the prompt asks only for the business fields.
- The response is checked with zod. Unknown or invalid values become `null`. Language must be one of `LANGUAGE_CODES`.
- No credits are deducted and nothing is written to `credit_ledger`. The cost is a few hundred Haiku tokens.
- `verify_jwt = true`, set in `supabase/config.toml`.
- The function returns plain JSON, not SSE.

**Effect on `generate-site`:** after `extract-brief` has answered, the client always sends an explicit `action`, so the server's own classifier runs only for old clients. `generate-site` itself does not change.

## Client

```diff
 src/pages/Chat.jsx
-  <OptionsPanel> side panel + mobile bottom sheet + ⚙ Options button
-  pending bar (Apply changes / Rebuild)
+  <BriefCard>        in the thread, for a new site and for chips
+  <ResultChips>      under the latest assistant result
+  send() → extractBrief() → card, or straight to edit
 src/components/
-  OptionsPanel.jsx   (split up, not deleted outright)
+  BriefCard.jsx      business fields, style row, More options, action button
+  StyleRow.jsx       Surprise me + 18 swatch cards, horizontal scroll
+  OptionFields.jsx   colour / tone / sections / language (moved from OptionsPanel)
 src/lib/
+  extractBrief.js    callFunction('extract-brief'), 4 s timeout → null
   optionChanges.js   unchanged
```

- State is kept as today: `options` (the card being edited) and `builtOptions` (what the site on screen was built with). Options are saved per chat with the existing 800 ms debounce, but only when Build or Apply is pressed, not on every keystroke.
- The message text is still sent as `prompt`, so the AI sees everything the user wrote, including details that don't fit a field.
- Mobile: the card takes the full thread width and the style row scrolls sideways. There is no bottom sheet.
- Leads: `generateForLead` keeps passing `prompt` + `meta`. Chat opens in "card open" state instead of putting the prompt in the textarea.

## What does not change

- The request shape to `generate-site` (`options`, `action`, legacy fields), the validation and the system prompt.
- `chat_sessions.options` (migration `20261206120000` is already applied). There is **no new migration**.
- Progress steps (Part 1).
- Credit estimates in `src/lib/credits.js`. The Build button shows the same estimate the send button shows today.

## Issues (to be written in `.scratch/generator-chat-upgrade/issues/`)

1. **13 – `extract-brief` function:** zod, rate limit, Haiku JSON, `config.toml`. Deploy only after approval.
2. **14 – BriefCard for new chats:** send → extract → card → Build. Remove the side panel and the bottom sheet.
3. **15 – Leads straight to the card:** folded business line, no extract call.
4. **16 – Edit vs new after a site exists:** intent from `extract-brief`. Edits skip the card.
5. **17 – Result chips:** small cards with Apply changes / Rebuild. Replaces the pending bar.

Each issue ends with `npm run build` and a commit. When all five are done, PR #14's description is updated.

## Verification

- `npm run build` after every issue.
- Manual test against production (`npm run dev`):
  - a new chat with free text
  - a vague text ("a website")
  - Leads → Generate
  - an edit after a build
  - "a new site for …" after a build
  - every chip
  - mobile width
  - `extract-brief` turned off or failing, so the card shows empty fields
- After `extract-brief` is deployed: a smoke test that returns 401 without a token.

## Out of scope

- Live streaming preview.
- Free-text suggestion chips ("Make it darker").
- Part 3 (images). It comes later, and the upload button will fit into the same card.
