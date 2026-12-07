# 03: Free-mode build end to end (tracer bullet)

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** An allow-listed user types a prompt in the chat with no lead and gets a working multi-page React site in the preview. A new Edge Function `generate-project` reserves credits (new `projectBuild` estimate, identical on server and client), runs the plan call (design system, pages, file list with props contracts) and then parallel file-writing calls on Sonnet, assembles the result with the fixed scaffold, rejects paths outside the source folder and imports outside the whitelist, saves a project and its first version ("Original"), links the chat messages to it, settles credits to the summed actual usage (refund on failure), and streams `result` over the existing SSE transport. The client bundles the files with the 01 bundler and shows the preview. The handler is exported with injected dependencies (Anthropic fetch, Supabase client) so it can be tested as a black box.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [x] Seam-1 tests (`deno test`, stubbed Anthropic, in-memory fake DB): build saves project + version; disallowed path/import rejected; credits reserved then settled to actual usage; refund on failure; 402 before the stream when credits are short
- [x] Pre-stream errors stay plain JSON with non-2xx (402, 429, 400); stream errors arrive as `error` events
- [x] Client pre-flight estimate matches the server reservation (no enabled button that ends in 402)
- [ ] A portfolio prompt yields a multi-page site whose pages are reachable in the preview
- [ ] A full build finishes well inside the Edge Function wall-clock limit (time recorded under `## Comments`)
- [x] Non-allow-listed users still use `generate-site` unchanged
- [ ] Function deployed with `supabase functions deploy generate-project`; `npm run build` passes; verified manually with a real build

## Comments

**2026-12-07: implemented, waiting for deploy and a real build.**

- `supabase/functions/generate-project/`: `handler.ts` (logic, `createHandler(deps)` with injected Supabase client, Anthropic fetch and rate limiter), `index.ts` (real wiring), `handler.test.ts` + `test-fakes.ts` (seam 1, 8 tests, `deno test supabase/functions/generate-project/`). `verify_jwt = true` in `config.toml`.
- Flow: plan call (JSON: title, design system, pages, files) → files split into at most 4 groups, written in parallel (`<<<FILE path>>> … <<<END>>>`) → validation (paths must be `src/**.jsx|js|css`, `src/App.jsx` required, imports relative or whitelisted) → chat session, project, version "Original", `current_version_id` → settle. Any failure refunds and sends an `error` event; `invalid_output` names the file and the import.
- Shared data, read by both server and client so they cannot drift: `_shared/project-libraries.json` (whitelist, now also used by the bundler) and `_shared/project-estimate.json` (`projectBuild` reservation: 226,050 credits without history at today's rates; settled to the real usage).
- Found by the credit test: `205500 * 1.1` is `226050.00000000003` in floating point, so `Math.ceil` charged one extra credit. The project engine rounds to 6 decimals first (server and client); `generate-site` still has the old rounding (off by at most one credit).
- TDD note: the first test drove the handler, but the handler was written with more than that test needed, so the other seven tests checked behaviour already in place rather than driving it (two of them still caught the rounding bug).
- Chat: allow-listed users without a lead build with `generate-project`; the files are bundled in the browser and shown in the existing preview; the assistant message stores `project_id` / `project_version_id`, and reopening the chat rebuilds the preview from that version. Every project-mode message is a new build until ticket 08 (edits); progress reuses the old step list until ticket 04. A project that fails to compile shows the bundler's error (repair: ticket 04).
