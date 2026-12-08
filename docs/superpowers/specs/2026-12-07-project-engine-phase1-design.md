# SiteForge — Project Engine, Phase 1: Engine, Preview, Versions

**Date:** 2026-12-07  
**Status:** ready-for-agent  
**Parent:** `2026-12-07-project-engine-overview-design.md` (all Q-numbers below refer to its decision table).  
**Goal:** Replace the single-file HTML engine with a project engine: the AI writes a small React + Vite + Tailwind project, the browser builds and previews it, chat and element edits change files, every change is a restorable version, and any kind of site (not only local-business pages) can be built. Ship behind `config.build_pipeline`, then remove the HTML engine.

## Problem Statement

As a user of SiteForge I can only produce one kind of site: a single-page marketing site for a local business, in a fixed section order, as one HTML file. If I am a freelancer who wants a portfolio, or I want to build a personal site, an event page or anything with several pages and real interactivity (filterable gallery, lightbox, animations), the generator fights me: it forces business sections, has no pages, and every chat edit rewrites one large HTML document. I cannot see or reason about the structure of what was built, and the quality ceiling is what fits in one file.

## Solution

When I describe a site in the chat, SiteForge builds a real project: a handful of React components and pages styled with Tailwind. The browser compiles it in a second or two and shows a live preview I can click through, page by page. When I ask for a change, only the affected files change, so edits are fast and cheap. In the Editor I can click an element and ask for a change to exactly that element. Every change is saved as a version I can go back to. If I start from a lead, I get today's proven business-site layout; otherwise I can build whatever I describe — a portfolio, a personal site, an event page — in the style I ask for. I can still download the result as one HTML file, as today. Sites I built before keep working as they are.

## User Stories

1. As a freelancer, I want to describe a portfolio in the chat, so that SiteForge builds a portfolio instead of a local-business page.
2. As a freelancer, I want my portfolio to have several pages (e.g. home, projects, about, contact), so that it feels like a real site.
3. As a freelancer, I want a filterable project gallery with a lightbox, so that visitors can browse my work.
4. As a user, I want tasteful animations and scroll effects, so that the site feels alive and modern.
5. As a user building my own personal site, I want to use the same chat without picking a lead, so that I can start immediately.
6. As a seller starting from a lead, I want the business site to keep today's proven section order, so that my outreach conversion does not drop.
7. As a seller starting from a lead, I want the lead's business info prefilled in the brief card, as today, so that I do not retype it.
8. As a user, I want the brief card to recognise what kind of site I am asking for (business, portfolio, personal, event, other), so that it asks for the fields that matter for that type.
9. As a freelancer, I want the portfolio brief to ask for my name, profession, projects and contact details, so that the generated content is about me and not a fictional business.
10. As a user, I want to pick a style in the brief card, so that the site has the look I want.
11. As a user, I want my own style description in the prompt to win over presets, so that I can ask for exactly the aesthetic I have in mind.
12. As a user who does not care about style, I want "Surprise me" to still pick a varied preset, so that sites do not all look the same.
13. As a user, I want brand colour, tone, extra sections and language options to keep working, so that nothing I rely on today disappears.
14. As a user, I want the site written in the right language for my client's location, as today, so that I do not have to ask for it.
15. As a user, I want my uploaded images (logo, hero, gallery) to appear in the generated project, as today, so that the site shows real content.
16. As a user, I want to see build progress while the project is generated, so that I know it is working.
17. As a user, I want the preview to appear as soon as the project is generated, without waiting for a server build, so that iteration is fast.
18. As a user, I want to navigate between the pages of my site inside the preview, so that I can check every page.
19. As a user, I want to switch the preview between desktop and mobile widths, as today, so that I can check responsiveness.
20. As a user, I want a clear message if the generated project fails to compile, and an automatic repair attempt, so that I am not left with a blank preview.
21. As a user, I want to ask for a change in the chat and have only the affected files updated, so that the rest of my site stays exactly as it was.
22. As a user, I want small text or colour tweaks to be cheap, so that I do not burn credits on trivial edits.
23. As a user, I want structural changes (new page, new section, layout rework) to be handled by the stronger model, so that they come out well.
24. As a user, I want to say "make a completely different site" in the same chat and get a new project, as today with edit-vs-new detection, so that I do not have to open a new chat.
25. As a user in the Editor, I want to click an element in the preview and describe a change to it, so that the edit lands on exactly that element.
26. As a user, I want every AI change saved as a version with a short label, so that I can see the history of my site.
27. As a user, I want to restore any earlier version, so that I can undo a change I did not like.
28. As a user, I want restoring to create a new version rather than delete history, so that I never lose work.
29. As a user, I want my project and its history to survive reloads and new devices, so that work is never only in the browser.
30. As a user, I want to download my site as a single HTML file, as today, so that I can hand it over before publishing exists.
31. As a user, I want sites I generated before this change to stay viewable and downloadable, so that past work is not lost.
32. As a user, I want to see what a build or edit will roughly cost before I send it, so that I am not surprised.
33. As a user, I want to be stopped before a request if I do not have enough credits, as today, so that a build does not fail half-way.
34. As a user, I want credits reserved up front and the unused part returned, as today, so that I pay only for what was used.
35. As a Pro user, I want 2,200,000 credits per month, so that I can build around 18 full projects plus many edits.
36. As a Free user, I want 200,000 credits per month, so that I can build at least one full project and try a few edits.
37. As a Free or Pro user at launch, I want my current balance raised to the new allowance if it is lower, so that I can use the new engine right away.
38. As the owner, I want the new engine behind a switch with a beta allow-list, so that I can test it on my own account before everyone gets it.
39. As the owner, I want Stats and sale tracking to keep working for projects, so that I still see what I have sold.
40. As the owner, I want the HTML engine removed once the project engine is verified, so that there is one engine to maintain.
41. As the owner, I want generation to finish inside the Edge Function time limit, so that large projects do not time out.
42. As the owner, I want the generated code limited to a known set of libraries, so that every project builds in the browser and later on Vercel.
43. As the owner, I want projects stored so that only their owner can read them, so that customer sites are private.

## Implementation Decisions

### Modules

- **Project engine (new Edge Function, `generate-project`).** Owns build and edit for projects. Replaces `generate-site` and `edit-element` for the project pipeline. Reuses the shared modules for style presets, generator options (tone, sections, languages), language detection, site assets (`{{IMG:key}}` placeholders and URL swap), auth, guards, rate limiting and the credit reserve/settle RPCs.
- **Project scaffold (shared, fixed, not AI-written).** `package.json`, Vite config, Tailwind setup, `index.html`, the entry file and a router shell are provided by the engine. The AI writes only the app's own components, pages, data files and styles. This saves output tokens and guarantees every project has the same build setup.
- **In-browser bundler (new client module).** Pure interface: `files → { html } | { errors }`. Compiles each file's JSX/TS and imports to CommonJS with Sucrase (pure JavaScript; esbuild-wasm was dropped in ticket 01 because it crashes in Safari's WebAssembly engine), wires the files and the whitelisted libraries together with a small module loader inside the document, resolves the libraries from prebuilt CommonJS files served from SiteForge's own origin (no npm CDN at runtime), applies Tailwind via the Tailwind browser runtime, and returns one self-contained HTML document. The document starts with an error reporter that posts uncaught runtime errors to the host page. That document is used for the preview iframe (blob URL, as today) and for the single-file download. In development mode it also injects source locations (see element edits).
- **Brief extraction (`extract-brief`, extended).** Also returns `siteType` (`business | portfolio | personal | event | other`) and type-specific fields. Still Haiku, free of credits, rate-limited.
- **Chat and Editor pages.** Use the project pipeline when the caller's pipeline is `project`: show build progress, render the bundler output, list versions, restore, element select.

### Library whitelist

Generated code may import only: `react`, `react-dom`, `react-router-dom` (hash routing, so the preview and any static host work without rewrites) and `framer-motion`. No icon libraries (rule kept from the HTML engine). Google Fonts via `<link>` only. Imports outside the whitelist are a build error and trigger the repair step.

### Modes and prompts

- **Business mode** when the request carries a `leadId`: the locked marketing-site prompt (section order, copy rules) adapted to components and pages. Behaviour otherwise as today. (Q5, Q6)
- **Free mode** otherwise: no locked sections. The prompt gets the brief including `siteType`, and type guidance (e.g. a portfolio needs work samples, an about section and contact). (Q3)
- **Style** (Q7): the brief card's preset if chosen; else a style described in the prompt wins; else a random preset as a starting point. Brand colour, tone, extra sections and language options apply in both modes.

### Build flow (two-stage, to stay inside the Edge Function time limit)

1. **Plan** (Sonnet, small output): a design system (Tailwind theme tokens, fonts, palette), the page list, and the file list with one-line purpose and props contract per file.
2. **Write files** (Sonnet, parallel calls, one per group of files): each call gets the plan and writes its files in full. Streamed progress events report files as they finish.
3. **Assemble and validate** on the server: merge scaffold + written files, swap image placeholders, reject paths outside the allowed source folder, check imports against the whitelist.
4. **Repair** (client-triggered, at most once): if the bundler reports errors, the client sends them back; the engine fixes only the failing files.

### Edit flow

- The existing Haiku classifier is extended from `EDIT | NEW` to `EDIT_SMALL | EDIT_LARGE | NEW`. `NEW` starts a new project in the same chat (as today). `EDIT_SMALL` (copy, colour, spacing tweaks) is handled by Haiku; `EDIT_LARGE` (new page or section, layout or behaviour changes) by Sonnet. (Q18)
- The model receives the file tree and the full content of the project's source files (projects are small; if the source exceeds a size cap, only files the plan marks as relevant plus the tree are sent) and returns **file operations**: per-file SEARCH/REPLACE blocks (the HTML engine's edit-block approach, now scoped to a file), whole-file writes, or deletes. An operation that cannot be applied fails the edit with `edit_failed` and refunds the reservation, as today.
- **Element edits** (Editor): the bundler's development mode stamps each JSX element with a source location attribute. Clicking an element sends the change request plus that location to the edit flow, which treats it as an `EDIT_SMALL` scoped to that file unless the classifier says otherwise.

### Data model (one migration per change)

- **`projects`**: id, user_id, lead_id (nullable), chat session id, title, mode (`business | free`), site_type, options (jsonb, same shape as chat options), current_version_id, status and sale_price (so Stats keeps working, mirroring `generated_sites`), created_at, updated_at.
- **`project_versions`**: id, project_id, user_id, files (jsonb map path → content, AI-written files only; the scaffold is not stored), label (instruction or "Original"), created_at. Immutable.
- **`chat_messages`** gains nullable `project_id` and `project_version_id`, next to the existing `site_id`, so a message points at the version it produced.
- **RLS**: owners read their own projects and versions. Writes go through the engine (service role). Restore is a client insert of a new version row copying an older one's files (same pattern as `site_versions`), and updating `current_version_id` through a security-definer RPC that checks ownership.
- **Pipeline switch**: `config.build_pipeline` (`legacy | project`) plus a new `config.project_pipeline_users` allow-list. A security-definer RPC `get_build_pipeline()` returns the caller's pipeline; the client calls it once at startup.
- **Credits**: migration sets `credit_monthly_pro = 2200000` and `credit_monthly_free = 200000` and raises current balances below the new allowance to it, with ledger rows (`action_type` for a plan change, via `grant_credits`). `MONTHLY_ALLOWANCE` in the client credit module is updated in the same change.

### Credits and estimates

- Cost formula unchanged: `(input × inRate + output × outRate) × margin`, margin stays 1.1. (Q15, Q34)
- New estimate types `projectBuild`, `projectEditSmall`, `projectEditLarge`, defined identically on server and client (the existing "must match" rule). Build reserves for plan + all file calls; the actual usage of every call is summed and settled once.
- Output budget per file-writing call is capped so a full build stays around 25–40k output tokens in total.

### API contract (`generate-project`)

Request: `{ prompt, sessionId, projectId?, leadId?, brief?, options?, assetIds?, history?, repair?: { errors }, target?: { file, location } }`.  
Response: `text/event-stream`, same transport as today, read by `callFunction()`. Events: `step` (plan / file written / assembling), `result` (`{ projectId, versionId, files, mode, credits }`), `error`. Pre-stream failures stay plain JSON with non-2xx (`402` insufficient credits, `429` rate limit, `400` validation).

### Legacy

- `generated_sites`, `site_versions` and their pages stay readable; legacy sites keep view and single-file download.
- After phase 1 is verified on the allow-list and then for everyone, a final ticket removes `generate-site` and `edit-element` and the HTML-engine UI paths. Deleting functions and code needs the user's explicit go (project rule).

### CSP

No CSP change: the bundler is plain JavaScript, the preview document's scripts are inline (already allowed), and the vendored libraries and the Tailwind runtime are served from SiteForge's own origin.

## Testing Decisions

- **Good tests check external behaviour only**: what goes in through the public interface and what comes out or is stored. No assertions on prompts' exact wording, internal helper calls or the order of private steps.
- **Seam 1 — the `generate-project` handler as a black box** (`deno test`). The handler is exported as a function taking the request plus injected dependencies (an Anthropic `fetch` and a Supabase client). Tests stub Anthropic with canned plan/file/edit responses and use an in-memory fake for the handful of tables and RPCs it touches. Cases: build in business mode (lead) vs free mode; style precedence; files saved as a new version with label; image placeholders swapped for URLs; disallowed paths/imports rejected; credits reserved and settled to actual usage, refunded on failure; 402 before the stream when credits are short; edit classified small/large routes to the right model; SEARCH/REPLACE edit applied to one file leaves others untouched; unapplicable edit → `edit_failed` + refund; `NEW` in an existing chat creates a new project; repair touches only failing files.
- **Seam 2 — the in-browser bundler** (Vitest + jsdom). Cases: a valid multi-page project returns one HTML document containing the compiled app; hash routes render each page; a syntax error returns an error pointing at the file; a non-whitelisted import returns an error; development mode adds source-location attributes, production mode does not.
- **No other seams.** File-operation application, prompt building and classification are covered through seam 1.
- **Prior art:** none — the repo has no tests yet. The first `/tdd` ticket proposes the setup (Vitest for `src/`, `deno test` for `supabase/functions/`) and waits for the user's go, as `CLAUDE.md` requires.
- Each ticket also ends with `npm run build` and a manual check in the browser.

## Out of Scope

Everything in phases 2–4: publishing and hosting, custom domains, badge, zip download with source and `dist/`, help page, raised image limits and copying images into projects, contact forms, file tree and code editing, per-client projects, client preview link and comments, project transfer, "Find clients" framing. Also out: converting legacy HTML sites into projects, libraries beyond the whitelist, databases or auth inside generated sites, and the Places API change (separate small change, Q33).

## Further Notes

- **Ticket 01 (spike)** proved the bundler in the real app. esbuild-wasm was tried first and dropped (panics in Safari's WebAssembly engine, blank preview on iPhone); the shipped bundler uses Sucrase. The bundler interface (`files → html | errors`) did not change. Details in the ticket's comments.
- The Edge Function wall-clock limit is the reason for the two-stage parallel build; the plan's file grouping should keep each call well under it.
- Supabase Edge Functions are deployed individually (`supabase functions deploy generate-project`); `extract-brief` must be redeployed after its change.
- The credit numbers and margin reasoning are in the parent spec's Economics section.
