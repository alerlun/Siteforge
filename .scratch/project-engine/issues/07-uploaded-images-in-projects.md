# 07: Uploaded images in projects

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Images uploaded in the chat (logo, hero, gallery and others, plus inspiration images) are used by project builds and edits exactly as by the HTML engine today: Claude sees the 512 px variants and writes `{{IMG:key}}` placeholders, and the engine swaps them for public URLs in the saved files. Limits stay as today in phase 1 (8 own, 3 inspiration). Image tokens are included in the reservation.

**Blocked by:** 03

**Status:** done

- [x] Seam-1 test: placeholders in written files are replaced by the asset URLs; only the caller's own assets are used
- [x] Credit estimate includes image tokens on server and client alike
- [x] A build with an uploaded logo and hero shows them in the preview
- [x] `npm run build` passes; verified manually

## Comments

**2026-12-13: implemented, waiting for deploy and a manual check.**

- `generateProjectSchema` accepts `assetIds`. The build loads them with the shared `loadAssets` (only the caller's own rows, 8 own + 3 inspiration, as today) and gives them placeholder keys with `placeAssets`.
- Only the plan call sees the images (the 512 px variants, plus the inspiration images, through the shared `imageBlocks`), with the placeholder list and the inspiration rules. The plan names the placeholders each file uses. The file calls get the placeholder list as text only, so image tokens are paid once.
- Every written file goes through the shared `replaceImagePlaceholders`: `{{IMG:key}}` becomes the public URL, an `<img>` with an unknown placeholder is removed, no `{{IMG:` survives. The saved version and the `result` event carry the real URLs.
- Reservation: `projectBuildEstimate` adds 350 tokens per own image and 1600 per inspiration image (as generate-site). The client's `estimateCredits('projectBuild', chars, images)` does the same with the same caps (2 own images: 226,820 on both sides).
- The project rules' "no image URLs" now makes an exception for the listed placeholders.
- Seam 1: 18 tests. New: placeholders become the caller's own URLs (logo `<img>`, hero `backgroundImage`), an invented placeholder's `<img>` is dropped, the model saw the own 512 px images and never another user's; the reservation counts only own images (green at once, implemented in the same step).
- Client: Chat sends `assetIds` to generate-project and passes the image counts to the project estimates.

**2026-12-13: done.** `generate-project` deployed, PR #25 merged (75ad866), Vercel production green. Verified on siteforge.one by the user: a build with an uploaded logo and hero showed both in the preview.
