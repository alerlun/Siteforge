# SiteForge — SEO Indexing Design (Phase 1: Brand Search)

**Date:** 2026-12-05  
**Status:** Implemented (merged; favicon fix in PR #16)  
**Goal:** `siteforge.one` appears in Google when someone searches "siteforge" / "siteforge.one".

## Context

The production domain moved to `siteforge.one` (DNS at one.com, hosted on Vercel). The site does not show up in Google yet. Findings on 2026-12-05:

- `www.siteforge.one` and `siteforge-vert.vercel.app` already 308-redirect to `https://siteforge.one/`. No redirect work needed.
- `https://siteforge.one/robots.txt` returns `200 text/html`: the SPA rewrite in `vercel.json` serves `index.html` because no `public/` folder exists. Google gets no robots.txt and no sitemap.
- `index.html` has only `<title>SiteForge</title>`: no description, canonical, Open Graph or structured data.
- Landing page copy is English. Theme: bg `#0a0a0a`, border `#1e1e1e`, muted `#6b6b6b`, text `#e5e5e5`, accent `#f59e0b`, headings in DM Mono.
- No share-sized image exists; only square logo marks in `src/lib/img/`.

## Scope

**In:** brand-search indexing for an English, international audience.  
**Out (later phase):** ranking on generic keywords ("AI website generator"), prerendering/SSR, per-route meta tags, Swedish version / hreflang.

---

## 1. Code changes

One branch (e.g. `seo-indexing`), three commits, `npm run build` after each. Vercel serves files from `public/` (copied to `dist/`) before applying the catch-all rewrite, so `vercel.json` needs no change.

### Commit 1: `public/robots.txt` + `public/sitemap.xml`

```
User-agent: *
Disallow: /app/
Disallow: /reset-password

Sitemap: https://siteforge.one/sitemap.xml
```

Sitemap URLs: `https://siteforge.one/`, `/privacy`, `/terms`. `/login` and `/signup` stay crawlable but are not listed (form-only pages add no search value).

### Commit 2: `<head>` in `index.html`

| Tag | Value |
|---|---|
| `<html lang>` | `en` (already set) |
| `<title>` | `SiteForge — AI websites for local businesses` |
| `meta description` | Find local businesses without a website, generate one with AI in minutes, and pitch the owner. SiteForge runs the whole outreach loop in one workspace. |
| `link rel=canonical` | `https://siteforge.one/` |
| `og:type / og:site_name / og:title / og:description / og:url` | `website` / `SiteForge` / title / description / `https://siteforge.one/` |
| `og:image` (+ width/height) | `https://siteforge.one/og.png`, 1200×630 |
| `twitter:card` | `summary_large_image` (title, description, image as above) |

JSON-LD `Organization` block: `name` SiteForge, `url` `https://siteforge.one`, `logo` a public absolute logo URL, `sameAs` = the user's X, Product Hunt and Linktree URLs (**pending from user**).

Note: canonical is static for all routes (SPA, one `index.html`). Acceptable for phase 1 since only `/` matters for brand search; per-route canonicals belong to the later phase. A logo file must be copied into `public/` so `logo` and `og:image` have stable, unhashed URLs. JSON-LD as inline `<script type="application/ld+json">` is data, not script, and is not blocked by the CSP.

### Commit 3: OG image

- Source: `scripts/og-image.html` (1200×630, kept so the image can be regenerated).
- Output: `public/og.png`, rendered with headless Edge (`msedge --headless --screenshot --window-size=1200,630`). No new npm dependency.
- Design: bg `#0a0a0a` with a `#1e1e1e` frame; logo mark + "SiteForge" in DM Mono at top left; headline "Build websites for local businesses." with "In minutes." on a second line in `#f59e0b`; `siteforge.one` in `#6b6b6b` at the bottom.

---

## 2. Manual steps (owner)

1. **Search Console:** add a **Domain** property for `siteforge.one` and verify with the DNS TXT record at one.com.
2. **After deploy:** submit `https://siteforge.one/sitemap.xml` and use URL Inspection → Request indexing on `https://siteforge.one/`.
3. **Backlinks:** make sure Product Hunt, Linktree and X link directly to `https://siteforge.one` (not the old `vercel.app` URL).

## 3. Verification

- `curl -I https://siteforge.one/robots.txt` and `/sitemap.xml` return `text/plain` / `application/xml`, not `text/html`.
- `https://siteforge.one/og.png` returns the image; the X Card Validator / LinkedIn Post Inspector show the large card.
- Google Rich Results Test detects the `Organization` block.
- Search Console shows the sitemap as "Success" and `/` as indexed; `site:siteforge.one` returns results within days to a couple of weeks.
