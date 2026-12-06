# 04: Options panel with business info

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, "Options panel", "Request shape")

**What to build:** A collapsible "Options" panel in the chat column above the input: open by default in a new chat without a site, collapsed once a site exists; on mobile an "Options" button next to the input opens it as a bottom sheet. This first version holds business info: name, business type, location, phone, address, opening hours. Arriving from a lead pre-fills them, including business type (which is lost today). The values are sent to generate-site as `options.business`, validated server-side, and used in the brief. The one-click path from Leads still works with nothing touched.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Panel opens/collapses per the defaults above; mobile bottom sheet works
- [ ] Lead hand-off fills all available fields, including business type
- [ ] `options` is validated with zod (short trimmed strings); invalid input returns 400
- [ ] `options.business` wins over the legacy top-level business fields; the legacy fields are still accepted
- [ ] Phone, address and hours appear in the generated site when given
- [ ] `npm run build` passes; verified manually from a lead and from a blank chat
