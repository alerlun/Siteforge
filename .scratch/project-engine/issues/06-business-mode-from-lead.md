# 06: Business mode from a lead

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Starting a chat from Leads (allow-listed user) builds a business site on the project engine with today's locked marketing-site rules (section order hero → trust/stats → services → testimonial → CTA → footer, copywriting rules), adapted to components and pages. The lead's info is prefilled in the brief card as today, and the project stores the lead and mode `business`.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Seam-1 test: a request with `leadId` builds in business mode and stores the lead; without it, free mode
- [ ] Generated business site contains the required sections in the locked order
- [ ] Leads → Generate opens the brief card with the lead's info, as today
- [ ] `npm run build` passes; verified manually from a real lead
