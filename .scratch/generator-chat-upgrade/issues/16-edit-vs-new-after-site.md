# 16: Edit vs new site once a site exists

Status: done

Spec: `docs/superpowers/specs/2026-12-06-generator-brief-card-design.md` (Q8)

**What to build:** When a site is on screen, a typed message goes through extract-brief with `hasSite: true`. Intent `edit` → sent straight as an edit (`action: 'edit'`), no card. Intent `new` → a new BriefCard pre-filled with the new business. On failure/timeout, fall back to sending without `action` (server classifier, as today).

**Blocked by:** 14

**Status:** ready-for-agent

- [x] Edit messages behave as today (no card)
- [x] "A site for another business" opens a card
- [x] Failure → old behaviour
- [x] `npm run build` passes
