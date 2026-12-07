# 01: Spike — in-browser bundler

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Prove the bundler choice inside the real app. A client module takes a project's files (the fixed scaffold plus AI-written source files) and returns either one self-contained HTML document or a list of build errors. It compiles JSX with esbuild-wasm, resolves the whitelisted libraries (react, react-dom, react-router-dom, framer-motion) from vendored ESM builds served from SiteForge's own origin, and applies Tailwind via the Tailwind browser runtime. A hidden dev-only route renders a hard-coded sample multi-page project in the sandboxed preview iframe (blob URL), under the production CSP with `'wasm-unsafe-eval'` added to `script-src`. This ticket also proposes the test setup (Vitest for the client, `deno test` for Edge Functions) and waits for the user's go before installing anything.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Test setup proposed and approved by the user before any install
- [x] Bundler seam tests (Vitest): valid multi-page project → one HTML document with the compiled app; each hash route renders its page; syntax error → error naming the file; non-whitelisted import → error
- [ ] Sample project previews in the sandboxed iframe on the deployed CSP (checked in a Vercel preview deploy), no third-party origins added
- [ ] Measured and written down under `## Comments`: esbuild-wasm download size, first-build and rebuild time on desktop and a mid-range phone
- [x] If the spike fails, the fallback (self-hosted Sandpack bundler) is recorded here with the same `files → html | errors` interface, and the user decides before 03 starts
- [x] `npm run build` passes

## Comments

**2026-12-07, spike result: esbuild-wasm works; no fallback needed.**

Setup (approved by the user): `vitest` 3.2.4 + `jsdom` 26.1.0 (dev), `esbuild-wasm` 0.28.2, `framer-motion` 14.14.0, `@tailwindcss/browser` 4.3.5 (pinned; newer vitest/jsdom need Vite 6 / Node 22.22). `npm test` runs `vitest run`; `npm run vendor` (also run before dev/build/test) prebuilds the whitelisted libraries into `public/vendor/` (gitignored).

Design notes found during the spike:
- React and React DOM are CommonJS and `require` each other, so they are prebuilt together as one internal core module; the four React specifiers are thin ESM re-exports. framer-motion and react-router-dom keep React as a bare import. One copy of React per project.
- esbuild's `external` also matches subpaths (`react-dom` swallowed `react-dom/client`), so the vendor build marks externals by exact name.
- The output is one self-contained HTML document (app + libraries + Tailwind runtime inlined), usable for both preview and download.
- CSP: added `'wasm-unsafe-eval'` to `script-src` and `worker-src 'self' blob:` (esbuild-wasm runs in a blob worker). No third-party origins added.
- Spike page is at `/dev/bundler` (public, unlinked, no data, no API calls) so it can be checked on a Vercel preview without an account.

Measurements, local production build served with the vercel.json headers, headless Chromium, desktop:

| | |
|---|---|
| esbuild.wasm | 14.0 MB raw, 3.8 MB gzip, 2.7 MB brotli (one-time, then cached) |
| vendored libs + Tailwind runtime | ~234 KB gzip total (react-core 46, framer-motion 84, router 28, tailwind 75) |
| esbuild + vendor init (localhost) | 71–94 ms |
| first build of the sample portfolio | 748–774 ms |
| rebuild after a one-file edit | 393–406 ms |
| bundled document | 626 KB (framer-motion and the Tailwind runtime are most of it) |

Checked in the browser: no console errors and no CSP violations; Tailwind classes applied; hash routing between pages; the gallery filter works (Portrait → 3 items); framer-motion animations; the rebuilt document shows the edit.

Still open (needs the user):
- Preview on a real Vercel preview deploy (needs the branch pushed).
- Cold-load time of esbuild.wasm over a real network, and build times on a mid-range phone (CPU throttling is blocked in the browse tool).
