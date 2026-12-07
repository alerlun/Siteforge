# SiteForge — Project Engine ("Lovable for freelancers") Overview

**Date:** 2026-12-07  
**Status:** Accepted (umbrella spec). Phase 1 is specified in `2026-12-07-project-engine-phase1-design.md` (`ready-for-agent`). Phases 2–4 get their own specs when they start.  
**Goal:** Turn SiteForge from a one-page business-site generator into a Lovable-style builder for freelancers: any kind of site (portfolios, personal sites, business sites), built as a real multi-file project, previewed live, edited by chat, published with one click or downloaded.

## Problem Statement

Today every generation is a single-page marketing site for a local business. The system prompt is locked to one section order (hero → trust/stats → services → testimonial → CTA → footer), the input is business info, and the output is one self-contained HTML file that can only be downloaded. A freelancer who wants a portfolio, a personal site or anything that is not a local-business landing page cannot build it. There is no hosting, no multi-page site, no real interactivity beyond what fits in one file, and no way to hand a site to a client except sending a file.

## Solution

A new **project engine** replaces the HTML engine. The AI writes a small React + Vite + Tailwind project (several files, several pages). The browser builds it and shows a live preview. Chat edits change individual files. Sites can be published to `<name>.siteforge.app` (custom domain on Pro) or downloaded as a zip with clear instructions. Freelancers get per-client projects, a client preview link with comments, and project transfer. Lead scraping stays and becomes "Find clients".

## Decisions (settled in the grilling session, 2026-12-07)

| # | Decision |
|---|----------|
| Q1, Q10 | Audience: both sellers who build sites for clients and people building their own site. Same app, same plans and credits; no separate onboarding in v1. |
| Q2 | "Dynamic" means interactive and alive: animations, scroll effects, filterable galleries, lightbox. |
| Q3 | Full freedom of site type: no locked section order outside business mode. |
| Q5, Q6 | Two modes. **Business mode** (the chat started from a lead) keeps today's proven locked marketing-site prompt. **Free mode** (no lead) is fully open. |
| Q7 | Free mode style: if the prompt or brief describes a style, it wins; otherwise a random preset is a starting point, not a constraint. |
| Q11 | Engine: real multi-file React + Vite + Tailwind project, built and previewed in the browser; chat edits change files. |
| Q12, Q19 | One-click publish to `*.siteforge.app` via Vercel for Platforms (wildcard subdomain, custom domains via API). Static build uploaded; no build servers. Download also available. |
| Q13 | Freelancer v1: projects per client, shareable preview link with feedback, hand-over to the client. White-label and invoicing later. |
| Q14 | Lead scraping stays, repositioned as "Find clients". |
| Q15, Q18, Q34 | Pro is 29.99 USD/month. Target ≥ 70 % gross margin per paid plan (API cost of a full allowance plus Google Places ≤ 30 % of price, after Stripe fees). Pro allowance **2,200,000** credits/month, Free **200,000**. Sonnet builds; Haiku handles small edits and classification. |
| Q16 | One engine. Business mode moves onto the project engine as a locked prompt. The HTML engine is removed after phase 1 is verified. Existing sites stay viewable and downloadable as legacy HTML; they are not converted. |
| Q8, Q17, Q30 | Images: today's uploads (site-assets bucket, `{{IMG:key}}` placeholders) are reused. Pro up to 40 own images per project, Free 8; Claude looks at no more than 8 (512 px), the rest are described by role and caption. Galleries read from a data list, so images can be added without regenerating. On publish/download images are copied in as real files. |
| Q20, Q27 | Download: zip with source (`npm install && npm run dev`) and a prebuilt `dist/`, plus a `README.md`, and an in-app help page (English) on running it locally, hosting `dist/` on Netlify/Vercel/plain hosting, and changing text and images. |
| Q21 | Free: publish one site on a subdomain with a "Made with SiteForge" badge. Pro: unlimited sites, no badge, custom domain, zip download. |
| Q22 | Client preview link (no login): the client sees the site and pins comments to elements. The freelancer sees them in the project and can send a comment to the AI as a change request with one click. |
| Q23 | Hand-over: zip export plus "Transfer project" to the client's SiteForge account by e-mail (moves project and published site). |
| Q24 | File tree visible to everyone; hand-editing code is Pro. |
| Q25 | Backend in generated sites v1: contact forms only, posted to a SiteForge endpoint; submissions shown in the project and e-mailed to the owner. No database or auth in generated sites. |
| Q26 | Every AI change is a snapshot; any version can be restored. |
| Q29 | The brief card stays but is generalised: `extract-brief` also detects the site type (business, portfolio, personal, event, other) and shows fields that fit it. |
| Q31 | Reused from the HTML engine: style presets, tone and section options, language detection, image uploads and the credit reserve/settle flow. Only HTML generation and HTML edit blocks are replaced. |
| Q28, Q32 | Built next to the HTML engine behind `config.build_pipeline`, in four phases (below). This umbrella spec plus a detailed spec per phase. |
| Q33, Q35 | Lead cost fix: move `scrape-leads` to Places API (New) Text Search with a field mask (no per-place Details calls, ~10–15× cheaper). Free keeps 10 leads/month. Done as a **separate small change**, not part of this rebuild; postponed by the user on 2026-12-07. |

## Phases

1. **Engine** — project engine, in-browser build and preview, chat edits on files, element select in the Editor, version history, generalised brief card, new credit allowances, single-file HTML download of the built preview. Spec: `2026-12-07-project-engine-phase1-design.md`. The HTML engine is removed at the end of this phase once verified.
2. **Publish and download** — Vercel for Platforms publishing on `*.siteforge.app`, custom domains (Pro), badge (Free), zip download with source + `dist/` + README, help page.
3. **Content** — raised image limits and copying images into projects, contact forms with submissions and e-mail, file tree and Pro code editing.
4. **Freelancer** — projects per client, client preview link with element comments, comment → change request, project transfer, "Find clients" framing of Leads.

## Economics (reference for later phases)

Per Pro user per month at full use, after phase 1 and the Places fix: Claude ≈ 6.0 USD (2.2M credits at the 1.1 token margin on Sonnet rates), Google Places < 1 USD, Stripe ≈ 1.17 USD → ≈ 73 % gross margin on 29.99 USD before hosting. Google prices are from third-party 2026 sources; confirm against the Google Cloud billing report. Hosting cost (phase 2) must be checked against this budget before launch.

## Out of Scope (whole effort)

Databases, auth or payments inside generated sites; white-label; invoicing; separate onboarding or pricing for non-freelancers; converting legacy HTML sites into projects; team accounts.
