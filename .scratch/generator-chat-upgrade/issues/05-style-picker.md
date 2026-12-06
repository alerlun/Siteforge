# 05: Style picker

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, item 2)

**What to build:** The options panel shows one card per style preset (name plus 3 colour dots) and a "Surprise me" card, which is the default. Picking a card makes the build use that preset instead of a random one.

**Blocked by:** 03, 04

**Status:** ready-for-agent

- [ ] Cards render from the shared presets file; Surprise me is selected by default
- [ ] `options.styleId` is validated against known preset ids; null/absent means random
- [ ] The selected preset is the one written into the dynamic system block
- [ ] `npm run build` passes; verified manually that two different picks give visibly different sites
