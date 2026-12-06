# SiteForge

Find local businesses without a website, generate one with AI, pitch the owner and track the sale, all in one workspace. Live at https://siteforge.one.

Stack: React 18 + Vite + Tailwind (Vercel), Supabase (Postgres + RLS, Auth, Storage, Deno Edge Functions), Anthropic Claude, Stripe, Google Places.

---

## Quick start

```bash
npm install
cp .env.example .env   # fill in values, see .env.example
npm run dev            # http://localhost:5173
npm run build          # production build to dist/
```

There is no test runner or linter: verify with `npm run build` and in the browser.

---

## Accounts you need

1. **Supabase**: a project; Project URL, anon key and service_role key (Settings → API).
2. **Anthropic**: an API key (console.anthropic.com).
3. **Google Cloud**: an API key with the **Places API** enabled (lead scraping).
4. **Stripe**: test and live keys, and a recurring Product *SiteForge Pro* (price ID `price_…`) in each mode.
5. **Vercel**: hosts the frontend.

---

## Environment

`.env.example` lists every variable with comments. `VITE_*` variables are public and bundled into the client; everything else is server-only and lives in Supabase secrets (Edge Functions) or Vercel env. `.env`, `.env.test` and `.env.live` are gitignored.

Edge Function secrets (`supabase secrets set NAME=value`):

| Secret | Used by |
| --- | --- |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (default `claude-sonnet-4-6`), `ANTHROPIC_CLASSIFY_MODEL` (default Haiku) | `generate-site`, `edit-element`, `extract-brief` |
| `GOOGLE_PLACES_API_KEY` | `scrape-leads` |
| `STRIPE_SECRET_KEY_TEST/_LIVE`, `STRIPE_PRO_PRICE_ID_TEST/_LIVE`, `STRIPE_WEBHOOK_SECRET_TEST/_LIVE` | Stripe functions |
| `APP_URL`, `ALLOWED_ORIGINS` | redirects and CORS |

`supabase/README.md` lists the full secret set and the dashboard settings (auth rate limits, redirect URLs, captcha).

### Stripe mode

The active mode is the `stripe_mode` row (`test` | `live`) in the `config` table; `_shared/stripe.ts` picks the `*_TEST` or `*_LIVE` secrets from it (live has no fallback).

```bash
npm run stripe:test    # copy .env.test Stripe keys into .env and set stripe_mode=test
npm run stripe:live    # same with .env.live
```

---

## Database

The schema is `supabase/schema.sql` (a frozen baseline as of 2026-10-07, never edited) plus every file in `supabase/migrations/`, applied in order. A change is a new migration file `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql`, applied with `supabase db push` or the SQL editor.

---

## Google sign-in (OAuth)

Without these steps "Continue with Google" fails with `Error 400: redirect_uri_mismatch`.

1. **Google Cloud Console** → APIs & Services → **Credentials** → the OAuth 2.0 Web client.
2. **Authorized JavaScript origins**: `https://<PROJECT_REF>.supabase.co`, `https://siteforge.one`, `http://localhost:5173`.
3. **Authorized redirect URIs**: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`.
4. **OAuth consent screen**: External, app name and support email, published.
5. **Supabase** → Authentication → Providers → **Google**: enable, paste the Client ID and Client Secret.

---

## Edge Functions

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase functions deploy <name>
```

| Function | What it does |
| --- | --- |
| `generate-site` | Builds and edits sites with Claude (streams progress as SSE) |
| `extract-brief` | Reads business info and intent out of the first chat message |
| `edit-element` | Edits one selected element in the Editor |
| `scrape-leads` | Finds businesses through Google Places |
| `create-checkout`, `create-portal`, `stripe-webhook` | Stripe subscription |
| `claim-referral`, `generate-referral-code`, `referral-stats` | Referrals |
| `delete-account` | Deletes the user, their data and uploaded images |

All functions require a signed-in user except `stripe-webhook`, which has `verify_jwt = false` in `supabase/config.toml` and verifies the Stripe signature itself.

### Stripe webhook

Endpoint `https://<PROJECT_REF>.functions.supabase.co/stripe-webhook`, one per Stripe mode, with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid` and `customer.subscription.deleted`. Put each signing secret in `STRIPE_WEBHOOK_SECRET_TEST` / `_LIVE`.

---

## Plans and credits

AI usage is metered in **credits**: `(input_tokens × inRate + output_tokens × outRate) × margin`. Rates and monthly allowances live in the `config` table and in `src/lib/credits.js` (client-side estimates); keep the two in sync. Allowances reset monthly through `pg_cron`.

| | Free | Pro ($29.99/mo) |
| --- | --- | --- |
| Credits / month | 68k | 680k |
| Leads / month | 10 | 100 |
| Lead export to CSV | no | yes |

Lead limits are `PLAN_LIMITS` in `supabase/functions/_shared/auth.ts`.

Stripe test card: `4242 4242 4242 4242`, any future expiry, any CVC.

---

## Project layout

```
src/                      React app (routes in src/App.jsx)
public/                   robots.txt, sitemap.xml, favicons, og.png
supabase/functions/       Deno Edge Functions (_shared/ holds auth, rate limits, validation, Stripe)
supabase/schema.sql       frozen baseline schema
supabase/migrations/      every schema change since the baseline
scripts/stripe-switch.js  Stripe mode switch
docs/                     specs, plans and agent docs
```
