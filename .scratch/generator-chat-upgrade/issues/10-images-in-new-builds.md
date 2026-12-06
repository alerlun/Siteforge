# 10: Your images used in new builds

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 3, "Generation with images", "Credits")

**What to build:** A new build uses the chat's own images. Claude sees each one downscaled to 512 px, labelled with a placeholder and its role (e.g. `{{IMG:logo}}`, `{{IMG:gallery-2}}`), and is allowed to use only those placeholders as image sources. After generation the server swaps placeholders for public image URLs and removes unknown ones. The logo and hero show up in the preview and in the downloaded HTML. Image tokens are charged as normal credits, and the estimates account for them.

**Blocked by:** 09

**Status:** ready-for-agent

- [x] generate-site accepts asset ids (uuids), loads only the caller's rows and uses at most 8 assets
- [x] 512 px variants: no Storage image transformations used; the browser uploads <uuid>_512.webp next to the original (decided 2026-12-06: works on any plan, no transformation billing)
- [x] Image blocks go in the final user message; the cached static system prefix is unchanged
- [x] Placeholder replacement leaves no `{{IMG:` text in the saved HTML
- [x] Client and server credit estimates add a per-image allowance and stay in sync
- [ ] `npm run build` passes; verified manually that logo and hero land in the right places
