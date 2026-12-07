# 03: Free-mode build end to end (tracer bullet)

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** An allow-listed user types a prompt in the chat with no lead and gets a working multi-page React site in the preview. A new Edge Function `generate-project` reserves credits (new `projectBuild` estimate, identical on server and client), runs the plan call (design system, pages, file list with props contracts) and then parallel file-writing calls on Sonnet, assembles the result with the fixed scaffold, rejects paths outside the source folder and imports outside the whitelist, saves a project and its first version ("Original"), links the chat messages to it, settles credits to the summed actual usage (refund on failure), and streams `result` over the existing SSE transport. The client bundles the files with the 01 bundler and shows the preview. The handler is exported with injected dependencies (Anthropic fetch, Supabase client) so it can be tested as a black box.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Seam-1 tests (`deno test`, stubbed Anthropic, in-memory fake DB): build saves project + version; disallowed path/import rejected; credits reserved then settled to actual usage; refund on failure; 402 before the stream when credits are short
- [ ] Pre-stream errors stay plain JSON with non-2xx (402, 429, 400); stream errors arrive as `error` events
- [ ] Client pre-flight estimate matches the server reservation (no enabled button that ends in 402)
- [ ] A portfolio prompt yields a multi-page site whose pages are reachable in the preview
- [ ] A full build finishes well inside the Edge Function wall-clock limit (time recorded under `## Comments`)
- [ ] Non-allow-listed users still use `generate-site` unchanged
- [ ] Function deployed with `supabase functions deploy generate-project`; `npm run build` passes; verified manually with a real build
