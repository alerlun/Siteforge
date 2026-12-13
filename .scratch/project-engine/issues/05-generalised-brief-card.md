# 05: Generalised brief card

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** The brief card works for any kind of site. `extract-brief` also returns `siteType` (business, portfolio, personal, event, other) and fields that fit it (for a portfolio: name, profession, projects, contact). The card shows those fields. Everything the card holds (site type, fields, style preset, brand colour, tone, sections, language) reaches `generate-project`. Style precedence: the card's preset if chosen; else a style described in the prompt; else a random preset as a starting point.

**Blocked by:** 03

**Status:** done

- [x] A portfolio message produces a card with portfolio fields; a business message still produces today's business fields
- [x] `extract-brief` stays credit-free and rate-limited; redeployed
- [x] Seam-1 tests: chosen preset wins; described style wins over random; brand colour, tone, sections and language reach the build
- [x] Options still persist per chat as today
- [x] `npm run build` passes; verified manually with a portfolio and a business prompt

## Comments

**2026-12-08: implemented, waiting for deploy and a manual check.**

- Site types live in `_shared/generator-options.json` (`siteTypes`: business, portfolio, personal, event, other, each with its own fields), read by the server schema, `extract-brief`, the card and the client brief state, so they cannot drift.
- `generateOptionsSchema` gains `siteType`, `details` (the type's fields, unknown keys dropped) and `styleText` (a style described in words). `generate-site` ignores them.
- `extract-brief` (still Haiku, free, rate-limited) also returns `siteType`, `details` and `style`; `max_tokens` 300 → 600 for the longer answer.
- `generate-project`: the brief text now carries the site type with guidance, its fields, business details, extra sections (previously dropped), brand colour, tone and language. Style precedence: chosen preset → described style → random preset.
- Seam 1: 14 tests (4 new, two of them red before the change; "chosen preset wins" passed already because `styleText` was not accepted yet). They check what reaches the model (preset names, the described style, colour, tone, section labels, language, the portfolio fields), not the wording.
- Client: the card gets a "kind of site" row, the type's own fields instead of the business fields, and a "Describe a style" field, only for project-engine users (`showSiteTypes`). For everyone else the extract answer is stripped of site type, details and style before merging, so the HTML engine's brief and payload stay exactly as before. Options persist through `optionsPayload` → `chat_sessions.options` as today.

**2026-12-13: done.** `extract-brief` and `generate-project` deployed, PR #21 merged (eb022b8), Vercel production green. Verified on siteforge.one by the user: a portfolio prompt gave portfolio fields and a portfolio site, a business prompt gave today's business fields.
