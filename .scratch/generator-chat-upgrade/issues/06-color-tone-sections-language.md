# 06: Brand colour, tone, sections and language

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, items 3–6)

**What to build:** The options panel gains a brand colour picker (overrides the preset accent), a tone choice (Professional / Friendly / Luxurious / Playful), checkboxes for extra sections (Pricing, FAQ, Gallery, Opening hours, Contact form, Map; the base sections are always there) and a language choice (Auto by default, or one of the languages the detector supports). Each choice visibly shapes the generated site.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Validation: colour `#rrggbb`, tone and sections from fixed lists, language from the supported codes
- [ ] All four go into the dynamic system block; the cached static block is unchanged
- [ ] Auto language keeps today's detection; an explicit choice overrides it
- [ ] With nothing set, output matches today's behaviour
- [ ] `npm run build` passes; verified manually for each control
