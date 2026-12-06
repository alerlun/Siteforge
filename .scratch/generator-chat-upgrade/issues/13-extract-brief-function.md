# 13: extract-brief Edge Function

Status: done

Spec: `docs/superpowers/specs/2026-12-06-generator-brief-card-design.md` ("Server: new Edge Function extract-brief")

**What to build:** A new Edge Function `extract-brief` that reads one chat message with Haiku and returns the business fields it mentions, an explicitly requested language, and whether the message is an edit or a new site. It is free (no credits) and rate-limited per user.

**Blocked by:** none

**Status:** ready-for-agent

- [x] `POST { prompt, hasSite }` → `{ intent, business: {name,type,location,phone,address,hours}, language }`
- [x] getUser, rate limit (30/min/user), zod input; `verify_jwt = true` in config.toml
- [x] Haiku answer parsed and validated; invalid/unknown → null; language only from LANGUAGE_CODES
- [x] `hasSite: false` → intent always `new`
- [x] No credit deduction, no ledger row
- [ ] Deployed only after approval; smoke test returns 401 without a token
