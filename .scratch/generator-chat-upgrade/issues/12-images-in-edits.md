# 12: Images available to chat edits

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 3, "Edits")

**What to build:** Chat edits know about the chat's own images, so requests like "add the team photo to the about section" work, including images uploaded after the site was built. The edit prompt gets a text-only list (placeholder, role, URL); no vision, so it stays cheap.

**Blocked by:** 10

**Status:** ready-for-agent

- [x] Edit prompt includes the asset list only when the chat has assets
- [x] Placeholders used in an edit are replaced with URLs like in builds
- [x] No image tokens are sent in edit mode
- [ ] `npm run build` passes; verified manually with an image uploaded after the first build
