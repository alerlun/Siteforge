# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install
npm run dev          # Vite dev server on :5173
npm run build        # production build to dist/
npm run stripe:test  # copy .env.test Stripe keys into .env + upsert Supabase `config` rows
npm run stripe:live  # same with .env.live
```

## Arbetsregler
- Ändra aldrig produktionsdatabasen direkt. Alla DB-ändringar görs som migrationsfiler i supabase/migrations som jag granskar först.
- Fråga innan du raderar filer, tabeller eller kolumner.
- Gör en liten, avgränsad ändring i taget och förklara vad du ändrat.
- Kör build/lint/tester efter varje ändring om sådana finns.
- Svara på svenska.

No test runner, linter, or typecheck is configured. Verify frontend changes with `npm run build` and manually in the browser.

Edge Functions (Deno) deploy individually: `supabase functions deploy <name>`. Secrets via `supabase secrets set`. DB changes: add a new migration file `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` (one focused change per file), have it reviewed, then apply it (`supabase db push` or the SQL editor). Never edit `supabase/schema.sql` — it is a frozen baseline of the schema as of 2026-10-07; the current schema = `schema.sql` + all migrations in order.

## Architecture

SiteForge: AI website generator for local-business outreach. Generate a site for a business, scrape leads, track sales.

**Frontend** (`src/`): React 18 + Vite + Tailwind, React Router v6 (routes in `src/App.jsx`). `/app/*` is behind `ProtectedRoute`; Leads/Stats/Settings/Editor are lazy-loaded. Deployed on Vercel (`vercel.json` sets strict CSP — new third-party origins need adding to `connect-src`/`script-src` there).

**Backend** is Supabase only: Postgres + RLS, Auth, and Deno Edge Functions in `supabase/functions/`. The browser talks to the DB directly via supabase-js (RLS-protected) for plain reads, and calls Edge Functions through `callFunction()` in `src/lib/api.js` for anything privileged (AI, Stripe, scraping, credits, referrals). `callFunction` also parses SSE: `generate-site` streams `text/event-stream` and the client reads until a `result` or `error` event; pre-stream failures are plain JSON with non-2xx status (`err.status`, `err.data`).

**Edge Function conventions** (`supabase/functions/_shared/`): `auth.ts` (`getUser` validates the bearer token; `adminClient` uses the service role and bypasses RLS), `guards.ts` (`HttpError`, bounded body readers, `clientIp`), `ratelimit.ts` (Postgres-backed via `check_rate_limit()` RPC — no external service), `validation.ts`, `cors.ts`, `stripe.ts`, `referral.ts`. `stripe-webhook` has `verify_jwt = false` (set in `supabase/config.toml`) and verifies signatures itself. Functions that are new must be added to `config.toml` if they need non-default JWT behaviour.

**AI**: `generate-site` and `edit-element` call the Anthropic API (`ANTHROPIC_MODEL`, a Haiku model for classification). The system prompt in `generate-site/index.ts` locks design families (Editorial Boutique / Brutalist / Gradient Mesh) and takes a `style` + creative seed. Output is HTML rendered in sandboxed iframes (CSP `frame-src 'self' blob:`). The Editor page does element-level edits through `edit-element`.

**Credits system**: usage is metered in credits, not generation counts. Cost = `(input_tokens*inRate + output_tokens*outRate) * margin`. Rates and monthly allowances (free/pro) live in **two places that must be kept in sync**: the DB `config` table and `src/lib/credits.js` (client-side estimates for pre-flight checks). Server deducts through the `deduct_credits` RPC and records in `credit_ledger`; monthly reset via `reset_monthly_counters()` (pg_cron). `_shared/auth.ts` `PLAN_LIMITS`: `leads` is the live monthly lead quota (`scrape-leads`); `generations` is legacy.

**Stripe mode** is runtime-selected by the `stripe_mode` row in the `config` table (`test`|`live`); `_shared/stripe.ts` picks `*_TEST` / `*_LIVE` secrets accordingly (live has no fallback). `scripts/stripe-switch.js` flips the local `.env` and the DB row together.

**Referrals**: `claim-referral`, `generate-referral-code`, `referral-stats` functions + `referral_activations` table + `process_referrals()` and `handle_new_user()` in `schema.sql` (baseline; later changes in `supabase/migrations/`); client side in `src/lib/referral.js` (pending code is stored client-side until signup completes). Design docs in `docs/superpowers/specs/` and plans in `docs/superpowers/plans/`.

**Env**: `VITE_*` vars are public and bundled; everything else is server-only and lives in Supabase secrets. `.env`, `.env.test`, `.env.live` are gitignored; `.env.example` is the reference list. `SECURITY_AUDIT.md` documents the hardening pass and `supabase/README.md` lists required dashboard settings (auth rate limits, redirect URLs).

## Agent skills

### Workflow for new features

Take every new feature or larger change through these five steps, in this order. Do not skip a step or start the next one before the user has confirmed that the current one is finished. Bug fixes and small, contained changes do not need the workflow.

1. **`/grill-me`**: interview the user until the design is settled. Write no spec and no code yet.
2. **`/to-spec`**: turn the conversation into a spec in `docs/superpowers/specs/` (not `.scratch/`).
3. **`/to-tickets`**: break the spec into tickets under `.scratch/<feature-slug>/issues/`.
4. **`/tdd`**: implement the tickets one at a time, test-first (red → green), with a build after each ticket.
5. **`/improve-codebase-architecture`**: look for deepening opportunities in the code that was just built.

`/grill-me`, `/to-spec`, `/to-tickets` and `/improve-codebase-architecture` can only be started by the user typing them. Never imitate them by hand. At the end of each step, say which command comes next, for example "Klart. Nästa steg: skriv `/to-spec`." Claude can start `/tdd` itself once the user has said go.

The project has no test runner yet (see Commands). The first time step 4 runs, propose a setup (Vitest for `src/`, `deno test` for `supabase/functions/`) and wait for the user's go before installing anything.

### Issue tracker

Issues live as local markdown files under `.scratch/<feature-slug>/issues/`, not GitHub Issues. The `gh` CLI is installed (`C:\Program Files\GitHub CLI`, may need adding to PATH) and is used for PRs. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) plus `done` for merged work, recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root (created lazily). See `docs/agents/domain.md`.
