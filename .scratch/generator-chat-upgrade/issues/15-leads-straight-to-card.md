# 15: Leads → Generate opens the card directly

Status: done

Spec: `docs/superpowers/specs/2026-12-06-generator-brief-card-design.md` (Q3, Q17)

**What to build:** Arriving from Leads, the chat opens with the BriefCard already shown (no extract-brief call). Business info is folded into one line "Name · Type · Place ✎" that expands to the fields; the style row is visible.

**Blocked by:** 14

**Status:** ready-for-agent

- [x] No textarea pre-fill; the card opens immediately with lead meta
- [x] Folded business line with ✎ to expand
- [x] Build uses the lead prompt text as `prompt` and passes leadId as today
- [x] `npm run build` passes
