# SiteForge — Generator Chat Upgrade Design

**Date:** 2026-12-05  
**Status:** Implemented (merged in PR #13–#15)  
**Goal:** Make the generator chat richer and more engaging: real progress steps while a site is built, optional controls over what gets generated, and image uploads (the business's own images + inspiration references).

## Context

Findings on 2026-12-05:

- `src/pages/Chat.jsx` has a single textarea. `meta` (businessName / businessType / clientLocation) only exists when arriving from a lead. While generating, the thread shows a `TypingIndicator` only.
- `Leads.jsx` `generateForLead` passes name, address, phone and rating as prompt text; `meta` gets `businessName` and `clientLocation` but **not** `business_type`, although the lead row has it.
- `generate-site` already streams from Anthropic token by token (`callClaude`, `stream: true`) but forwards only `heartbeat` events to the client; then one `result` or `error`.
- Style is chosen server-side at random from `STYLE_PRESETS` (≈10 presets) in `generate-site/index.ts`. The user cannot pick one. (CLAUDE.md's "Editorial Boutique / Brutalist / Gradient Mesh" is stale.)
- The build system prompt forbids external resources except Google Fonts, so sites contain only image placeholders.
- No Supabase Storage is used anywhere. `chat_sessions` has no column for settings.
- `vercel.json` CSP already has `img-src 'self' data: blob: https:`, so thumbnails from Supabase Storage need no CSP change. The preview iframe is a blob document and does not inherit the CSP.
- Edit mode sends the full `currentHtml` (≤ 500 kB) back to Claude on every chat edit, so base64-embedded images would be expensive.

## Principles

- The fast path stays: Leads → Chat → **Generate** in one click. Every new control is optional with a sensible default (random style, no images).
- Three independent deliverables, built and reviewed in order, one branch + PR each.
- DB changes only as migration files in `supabase/migrations/`, reviewed before being applied.
- `npm run build` after every change; manual verification in the browser.

**Later (out of scope):** live streaming preview of the half-built site, quick-suggestion chips after a generation ("Make it darker", "Add pricing"), automatic cleanup of unused uploaded images.

---

## Part 1 — Progress steps

**Branch:** `generator-progress`. No migration.

### Server (`generate-site`)

New SSE event type alongside `heartbeat` / `result` / `error`:

```json
{ "type": "progress", "step": "layout", "pct": 42 }
```

- `callClaude` gets an optional `onDelta(textSoFar, outputTokensSoFar)` callback, called as text deltas arrive.
- A small step detector watches the accumulated text and emits each step **once, in order** (never goes backwards). Steps are emitted as IDs; the client owns the wording.
- `pct` = based on the current step and output tokens vs. the expected size (≈ 9 000 tokens for a build), capped at 95 until `result`. Emitted at most every ~1 s.

**New build steps:**

| Step id | Trigger | Text (client) |
|---|---|---|
| `brief` | stream opened | Reading the brief |
| `concept` | first token | Sketching the concept |
| `styles` | `<style` seen | Choosing colors & typography |
| `nav` | `<nav` or `<header` after `</style>` | Building the navigation |
| `layout` | first `<section` / hero | Starting on the layout |
| `copy` | ~50 % of expected tokens | Writing the copy |
| `footer` | `<footer` | Adding the footer |
| `final` | `<script` or `</body>` | Doing the final touches |
| `done` | `result` event | Done |

If the output is skeletal and the server retries: emit `{ "type": "progress", "step": "retry" }` → "Fixing a hiccup — rebuilding", and the step list restarts from `concept`.

**Edit steps:** `edit_read` "Reading your request" (stream opened) → `edit_apply` "Applying changes" (first token) → `edit_check` "Checking the result" (after the Claude call, during `applyEditBlocks` / save) → `done`.

The response to the client says which mode was chosen up front, as the first event: `{ "type": "progress", "mode": "build" | "edit", "step": "brief" | "edit_read" }`.

### Client

- `readSSE` in `src/lib/api.js` accepts an optional `onEvent` callback; `callFunction(name, body, { onEvent })` passes it through. `progress` events go to the callback; `result` / `error` behave as today.
- New `GenerationProgress` component replaces `TypingIndicator` in the thread: a checklist (done = check, current = pulsing, upcoming = dimmed) and a thin progress bar. All copy is English.
- On `result` it disappears and the normal assistant message ("Generated site for …") appears. Progress is not stored in chat history.

---

## Part 2 — Generation options

**Branch:** `generator-options`. One migration.

### Options panel

A collapsible "Options" panel in the chat column, above the input. **Open** by default in a new chat without a site, **collapsed** once a site exists. On mobile: an "⚙ Options" button next to the input opens it as a bottom sheet.

Contents (all optional):

1. **Business info**: name, business type, location, phone, address, opening hours. Pre-filled from the lead (including `business_type`, fixing the missing field).
2. **Style**: one card per preset (name + 3 colour dots taken from the preset's palette hex values) plus **Surprise me** (default = today's random pick).
3. **Brand color**: colour picker; overrides the preset accent colour.
4. **Tone**: Professional / Friendly / Luxurious / Playful (default: none = model decides).
5. **Sections**: checkboxes for Pricing, FAQ, Gallery, Opening hours, Contact form, Map. The base sections (hero, trust, services, testimonial, CTA, footer) are always present.
6. **Language**: Auto (default, today's `detectLanguage`) or an explicit choice from the languages the detector already supports.

### Shared style presets

`STYLE_PRESETS` moves to a JSON file shared by the frontend and the Edge Function (e.g. `supabase/functions/_shared/style-presets.json`, imported by Vite from the client too), each preset with an `id`, `name`, `palette`, `typography`, `layout` and a `swatches` array of 3 hex colours. One source of truth.

### Request shape

`generate-site` body gets an optional `options` object, validated with zod in `_shared/validation.ts`:

```ts
options?: {
  business?: { name?, type?, location?, phone?, address?, hours? },  // short trimmed strings
  styleId?: string | null,        // must match a preset id; null = random
  brandColor?: string | null,     // /^#[0-9a-f]{6}$/i
  tone?: 'professional' | 'friendly' | 'luxurious' | 'playful' | null,
  sections?: Array<'pricing'|'faq'|'gallery'|'hours'|'contact'|'map'>,
  language?: string | null,       // language code; null = auto
}
```

The server builds the dynamic system block from these (selected style, accent override, tone, extra sections, language), keeping the static cached block unchanged. Existing top-level `businessName` / `businessType` / `clientLocation` stay accepted for backward compatibility; `options.business` wins when both are set.

### Persistence (migration)

`supabase/migrations/<ts>_chat_sessions_options.sql`: `alter table public.chat_sessions add column if not exists options jsonb;` Existing RLS on `chat_sessions` covers it. The client saves the panel state on change (debounced) and loads it in `selectSession`. A new chat created by `generate-site` stores the options it was built with.

### Changing options after a site exists

- Changed brand colour, tone, sections or business info → button reads **Apply changes**: sent as an edit with a generated change request ("Change the accent colour to #…", "Add a FAQ section").
- Changed style or language → button **Rebuild with new style** with the credit estimate shown; runs a new build.

### Credits

No change to rates. The edit-vs-build estimate in `Chat.jsx` follows the chosen button.

---

## Part 3 — Image uploads

**Branch:** `generator-uploads`. Two migrations.

### Two kinds

- **Your images** (`kind = 'asset'`): logo and photos placed in the site. Each has a role: Logo, Hero, Gallery, Team, Interior, Other.
- **Inspiration** (`kind = 'reference'`): screenshots / images Claude looks at for layout and mood only. Never embedded in the site.

### Upload UX

- Both kinds have a drag-and-drop zone in the options panel.
- A paperclip button in the input and Ctrl+V paste also add images; pasted images default to Inspiration, switchable on the thumbnail.
- Thumbnails show role/kind and a remove button.
- Client-side: accept jpg/png/webp up to 10 MB, downscale to max 1 920 px on the long side, convert to webp, then upload with supabase-js directly to Storage and insert the `site_assets` row.

### Storage (migration 1: bucket + policies)

`<ts>_site_assets_bucket.sql`:

- Public bucket `site-assets`, `file_size_limit` 3 MB, `allowed_mime_types` `image/webp`, `image/png`, `image/jpeg`.
- Path `<user_id>/<random uuid>.webp`.
- `storage.objects` policies: authenticated users may insert/delete only under their own `<user_id>/` folder; insert also requires the user to have fewer than 300 objects in the bucket (abuse cap against free image hosting). Read is public (bucket is public).

### Metadata (migration 2: table)

`<ts>_site_assets_table.sql`:

```sql
create table public.site_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.chat_sessions(id) on delete set null,
  storage_path text not null,
  kind text not null check (kind in ('asset','reference')),
  role text check (role in ('logo','hero','gallery','team','interior','other')),
  width int, height int,
  created_at timestamptz default now()
);
```

RLS: select/insert/update/delete only where `user_id = auth.uid()`. Index on `(session_id, created_at)`.

Deleting a chat keeps the images (`on delete set null`), so a site already sent to a client keeps working. Users can delete single images manually.

### Generation with images

`generate-site` accepts `assetIds?: string[]` (validated as uuids). The server loads those rows for the user (service role, filtered on `user_id`), takes at most **8 assets and 3 references**, and:

- **Assets**: each is sent to Claude as a vision image downscaled to 512 px, labelled with a placeholder and role, e.g. `{{IMG:hero}}`, `{{IMG:gallery-2}}`. The system prompt allows `<img src="{{IMG:…}}">` / CSS `url({{IMG:…}})` for these placeholders only and says to use the logo in the nav/footer and the hero image in the hero. After generation, the server replaces placeholders with public Storage URLs; unknown placeholders are removed.
- **References**: sent as vision images at max 1 200 px with the instruction "use as layout and mood reference; do not copy text, branding or images". New builds only.
- Downscaled variants are produced server-side via Supabase Storage image transformations if available on the plan; otherwise the client uploads an extra 512 px variant next to the original. (Checked during implementation.)
- Image blocks go in the final user message; the options (Part 2) go in the dynamic system block. The cached static system prefix stays unchanged.

**Edits:** the edit prompt gets a text-only list of the chat's assets (placeholder, role, URL), no vision, so "add the team photo to the about section" works cheaply.

### Credits

Image tokens are normal input tokens and are charged through the existing reserve → settle flow. The estimates in `src/lib/credits.js` and `estimateCredits` in `generate-site` add a per-image allowance (≈ 350 tokens per 512 px asset, ≈ 1 600 per reference). Available on Free and Pro.

---

## Verification

Per part: `npm run build`, deploy `generate-site` to the test environment, then manually:

- **Part 1:** new build shows steps in order and ends in Done; edit shows the 4 edit steps; a forced retry shows "rebuilding"; the 45 s idle timeout still works.
- **Part 2:** generation from a lead pre-fills fields including business type; picking a style/colour/tone/sections is visible in the output; options survive reopening the chat; Apply changes vs Rebuild behave as described; with no options touched the output matches today's behaviour.
- **Part 3:** upload, paste and remove work; limits are enforced (file size, count per chat, 300 per user); the logo/hero appear in the site and in the downloaded HTML; references influence layout without being embedded; another user cannot read `site_assets` rows or write into someone else's folder.
