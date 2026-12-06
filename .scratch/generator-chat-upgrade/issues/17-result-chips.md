# 17: Chips under the result

Status: done

Spec: `docs/superpowers/specs/2026-12-06-generator-brief-card-design.md` ("Chips after a build")

**What to build:** Under the latest assistant result: 🎨 Style · ✏️ Business info · ➕ Section · ⋯ More. Each opens a small card with only that part. Its button comes from `optionChanges`: Rebuild · ~N credits (style/language) or Apply changes · ~N credits (everything else); disabled with no change. One card open at a time. Replaces the pending bar.

**Blocked by:** 14

**Status:** ready-for-agent

- [x] Four chips under the latest result only, hidden while generating
- [x] Each chip card shows just its section
- [x] Apply/Rebuild via existing optionChanges/editRequest with credit estimate
- [x] Pending bar removed
- [x] `npm run build` passes
