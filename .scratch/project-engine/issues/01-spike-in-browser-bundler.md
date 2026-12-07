# 01: Spike — in-browser bundler

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Prove the bundler choice inside the real app. A client module takes a project's files (the fixed scaffold plus AI-written source files) and returns either one self-contained HTML document or a list of build errors. It compiles JSX with esbuild-wasm, resolves the whitelisted libraries (react, react-dom, react-router-dom, framer-motion) from vendored ESM builds served from SiteForge's own origin, and applies Tailwind via the Tailwind browser runtime. A hidden dev-only route renders a hard-coded sample multi-page project in the sandboxed preview iframe (blob URL), under the production CSP with `'wasm-unsafe-eval'` added to `script-src`. This ticket also proposes the test setup (Vitest for the client, `deno test` for Edge Functions) and waits for the user's go before installing anything.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Test setup proposed and approved by the user before any install
- [x] Bundler seam tests (Vitest): valid multi-page project → one HTML document with the compiled app; each hash route renders its page; syntax error → error naming the file; non-whitelisted import → error
- [x] Sample project previews in the sandboxed iframe on the deployed CSP (checked in a Vercel preview deploy), no third-party origins added
- [x] Measured and written down under `## Comments`: download size, first-build and rebuild time on desktop and a phone
- [x] If the spike fails, the fallback (self-hosted Sandpack bundler) is recorded here with the same `files → html | errors` interface, and the user decides before 03 starts
- [x] `npm run build` passes

## Comments

**2026-12-07 (update 3): preview confirmed on a real iPhone.**

Vercel preview (commit ca70ac7), iOS 26.6.1 Safari: the sample portfolio renders in the sandboxed blob iframe, the same setup as the app. The spike page now also has diagnostic variants (A: blob + sandbox as in the app, B: srcdoc, C: blob without sandbox, D: tiny document); each reports whether its document started and how much React rendered into `#root`, and the page lists CSP violations. iPhone: A and C render (`#root` 635 chars, same as desktop), no CSP violations. B fails only because react-router cannot parse `about:srcdoc`, so srcdoc is not an option. Not fully explained: the previous deploy (dcfa786, same CSP) was reported blank; nothing in the preview path changed since, so it was most likely a stale page.

Measurements (Sucrase bundler):

| | desktop (local prod build, headless) | iPhone (iOS 26.6.1, Vercel preview) |
|---|---|---|
| library + Tailwind load | 5–15 ms (localhost) | 187–233 ms |
| first build of the sample portfolio | 35–106 ms | 1255–1647 ms |
| rebuild after a one-file edit | 4 ms | 9–13 ms |
| bundled document | 766 KB | 766 KB |

Download: spike chunk incl. Sucrase ~52 KB gzip; vendored libraries + Tailwind runtime ~234 KB gzip, fetched once from SiteForge's own origin. No WebAssembly. The first build on a phone takes ~1.5 s (cause not profiled); rebuilds are near-instant, so chat edits will feel fast.

---


**2026-12-07 (update 2): the blank iPhone preview was the CSP, not the bundler.**

With the Sucrase bundler the iPhone was still blank (iOS 26.6.1: libs 187 ms, first build 1255 ms, rebuild 9 ms, document 766 KB). Playwright WebKit with the real `vercel.json` headers reproduced it: `Refused to load blob:… because it does not appear in the frame-ancestors directive`. A blob document inherits the app's CSP, and WebKit applies the inherited `frame-ancestors 'none'` to the blob iframe (Chromium does not). With `frame-ancestors 'self'` WebKit renders the preview; other sites still cannot frame SiteForge.

This also affects today's Chat and Editor previews (same blob + sandbox iframe), so they are most likely blank on iPhone in production now. The fix ships with this branch.

---

**2026-12-07 (update): esbuild-wasm replaced by Sucrase + a small CommonJS loader.**

The first approach (below) worked in Chrome but the preview was blank on an iPhone (iOS 26.6.1, Safari). Reproduced with Playwright WebKit: esbuild-wasm panics inside Safari's WebAssembly engine (`fatal error: concurrent map read and map write` from esbuild's Go parser). Not fixable on our side.

New bundler, same `files → { html } | { errors }` interface, all tests unchanged and green:
- Sucrase (pure JS, 3.35.1) compiles each file's JSX/TypeScript and imports to CommonJS; syntax errors carry file/line/column.
- A tiny loader in the document defines every module with a specifier → module table resolved at bundle time; one inline script, no WebAssembly, no workers.
- The whitelisted libraries are prebuilt as CommonJS (esbuild-wasm now runs only in Node at build time, as a devDependency); other whitelisted libraries stay `require()` calls, so one React per project. The React-core workaround below is no longer needed.
- CSP is back to exactly what `main` has (`'wasm-unsafe-eval'` and `worker-src` removed).
- The 2.7 MB esbuild.wasm download is gone; the spike chunk including Sucrase is ~52 KB gzip.
- The document starts with an ES5 error reporter that posts uncaught errors to the host page (`siteforge:runtime-error`), and the spike page shows them plus the user agent.
- Verified locally: WebKit and Chromium both render the sample portfolio.

iPhone numbers with esbuild-wasm (preview blank): init 1394–1451 ms, first build 1109–1335 ms, rebuild 310–375 ms.

---

**Earlier, 2026-12-07: esbuild-wasm works in Chrome (superseded above).**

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
