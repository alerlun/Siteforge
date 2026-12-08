# 05: Generalised brief card

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** The brief card works for any kind of site. `extract-brief` also returns `siteType` (business, portfolio, personal, event, other) and fields that fit it (for a portfolio: name, profession, projects, contact). The card shows those fields. Everything the card holds (site type, fields, style preset, brand colour, tone, sections, language) reaches `generate-project`. Style precedence: the card's preset if chosen; else a style described in the prompt; else a random preset as a starting point.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] A portfolio message produces a card with portfolio fields; a business message still produces today's business fields
- [ ] `extract-brief` stays credit-free and rate-limited; redeployed
- [ ] Seam-1 tests: chosen preset wins; described style wins over random; brand colour, tone, sections and language reach the build
- [ ] Options still persist per chat as today
- [ ] `npm run build` passes; verified manually with a portfolio and a business prompt
