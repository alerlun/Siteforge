# 06: Business mode from a lead

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Starting a chat from Leads (allow-listed user) builds a business site on the project engine with today's locked marketing-site rules (section order hero → trust/stats → services → testimonial → CTA → footer, copywriting rules), adapted to components and pages. The lead's info is prefilled in the brief card as today, and the project stores the lead and mode `business`.

**Blocked by:** 03

**Status:** done

- [x] Seam-1 test: a request with `leadId` builds in business mode and stores the lead; without it, free mode
- [x] Generated business site contains the required sections in the locked order
- [x] Leads → Generate opens the brief card with the lead's info, as today
- [x] `npm run build` passes; verified manually from a real lead

## Comments

**2026-12-13: implemented, waiting for deploy and a manual check.**

- `generateProjectSchema` accepts `leadId`. A build with a `leadId` checks that the lead is the caller's (404 `lead_not_found` before any credits or AI call), then runs in business mode.
- Business mode: plan and file prompts get the locked rules from generate-site adapted to components and pages: home page sections in the order hero → trust/stats → services → testimonial → CTA → footer (each a component), extra sections between testimonial and CTA, 1 to 3 pages, copywriting rules, contact details only as written. Free mode is unchanged.
- The project stores `lead_id`, `mode: 'business'` and `site_type: 'business'`; the chat session is the lead's (found by `lead_id` as in generate-site, or created with it). Free-mode projects now also store `site_type` from the card.
- Seam 1: 16 tests. New: a lead build is business mode, stores the lead on project and session, and the locked order reaches the model; another user's lead is a 404 with no reservation and no AI call (green at once, written in the same step).
- Client: `projectMode` no longer excludes lead chats; `leadId` goes to generate-project. A lead's card shows today's business fields (no site-type row); the extract answer keeps only the described style.
- `vite.config.js`: Vitest now includes `src/**` tests only; it was also picking up the Deno test file and failing on `jsr:` imports (already broken on main).

**2026-12-13: done.** `generate-project` deployed, PR #22 merged (b7c9bd0), Vercel production green. Verified on siteforge.one: a build from the lead "Mr. Barber Arvika" opened the card with the lead's info and saved a business project with `lead_id`; its Home renders Nav → Hero → Stats → ServicesPreview → Testimonial → CTA → Footer. The test exposed a bundler bug (a generated CSS reset outside Tailwind's layers cancelled `mx-auto`/padding), fixed in PR #23.
