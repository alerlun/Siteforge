# 09: Upload your own images

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 3, "Upload UX", "Storage", "Metadata")

**What to build:** In the options panel, a "Your images" drop zone lets the user add the business's logo and photos. Each image gets a role (Logo, Hero, Gallery, Team, Interior, Other), shows as a thumbnail and can be removed. The browser downscales to max 1 920 px and converts to webp before uploading. Images belong to the chat and are still there when it is reopened; deleting the chat keeps the images.

**Blocked by:** 04

**Status:** ready-for-agent

- [x] Migration file 1: public `site-assets` bucket, 3 MB limit, webp/png/jpeg only; policies allow insert/delete only in the user's own folder and cap each user at 300 files (file only — applied after review)
- [x] Migration file 2: `site_assets` table (user, chat, storage path, kind asset/reference, role, width, height, created_at) with owner-only RLS; chat delete sets the chat to null (file only — applied after review)
- [x] Accepts jpg/png/webp up to 10 MB; rejects others with a clear message
- [x] Role can be set and changed; removing deletes both the file and the row
- [ ] Another user can neither read the rows nor write into the folder (verified for anon on 2026-12-06; second logged-in user still to test)
- [ ] `npm run build` passes; verified manually
