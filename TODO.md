# SiteForge: open items

Feature work is tracked as issue files under `.scratch/<feature>/issues/` (see `docs/agents/issue-tracker.md`). This file holds loose ends that belong to no feature.

## To verify by hand

- Image uploads in the generator chat, signed in: upload, build with own images and inspiration images, then an edit that adds an image. Confirm Claude receives the Storage images.
- Uploaded images are private to their owner: with a second account, try to read or link the first account's `site_assets` rows (anonymous access is already confirmed blocked).
- Google sign-in: an earlier `redirect_uri_mismatch` report was never confirmed fixed. The setup steps are in `README.md` → "Google sign-in (OAuth)".

## Search

- Google Search Console: after the favicon fix (PR #16), request indexing for `https://siteforge.one/` and check that the icon shows in results.
