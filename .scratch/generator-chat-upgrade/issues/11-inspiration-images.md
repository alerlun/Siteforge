# 11: Inspiration images

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 3, "Two kinds", "Generation with images")

**What to build:** Besides own images, the user can add inspiration images (e.g. a screenshot of a site they like) from an "Inspiration" drop zone, the paperclip button in the input, or Ctrl+V paste. Pasted images default to Inspiration and can be switched on the thumbnail. On a new build Claude sees them at up to 1 200 px with the instruction to use them as layout and mood reference only, never copying text, branding or images. They are never embedded in the site.

**Blocked by:** 09, 10

**Status:** ready-for-agent

- [x] Paperclip and paste work on desktop; paperclip works on mobile
- [x] Kind can be switched between asset and reference on a thumbnail
- [x] At most 3 references used per build; used for new builds only, not edits
- [x] No reference image URL appears in the generated HTML
- [x] Credit estimates include references
- [ ] `npm run build` passes; verified manually that a reference visibly influences layout
