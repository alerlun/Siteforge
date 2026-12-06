# 08: Apply changes vs Rebuild once a site exists

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, "Changing options after a site exists")

**What to build:** When a site is already on screen and the user changes options, the panel offers the right action. Changed brand colour, tone, sections or business info → "Apply changes", sent as an edit with a generated change request (e.g. "Change the accent colour to #…", "Add a FAQ section"). Changed style or language → "Rebuild with new style", a new build with its credit estimate shown before the click.

**Blocked by:** 05, 06

**Status:** ready-for-agent

- [ ] The panel knows which options differ from those the current site was built with
- [ ] Apply changes produces a readable edit request and goes through edit mode
- [ ] Rebuild forces a new build (not classified as an edit) and shows its credit cost
- [ ] Credit pre-flight in the chat uses the estimate for the chosen action
- [ ] `npm run build` passes; verified manually for both paths
