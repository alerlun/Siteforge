# 03: Prefactor — shared style presets file

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, "Shared style presets")

**What to build:** The style presets move out of the generate-site function into one shared JSON file that both the Edge Function and the frontend can import. Each preset gets a stable `id` and a `swatches` array of 3 hex colours alongside its name, palette, typography and layout. Generation behaves exactly as today (random preset).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] One JSON source of truth; no preset list left in the function code
- [ ] Every preset has a unique `id` and 3 `swatches` matching its palette
- [ ] The frontend can import the file through Vite (verified by a build that imports it)
- [ ] The cached static system block text is unchanged apart from what the presets produce
- [ ] `npm run build` passes; one generation verified after deploying the function
