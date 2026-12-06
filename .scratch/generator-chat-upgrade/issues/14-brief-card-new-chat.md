# 14: BriefCard for new chats (replaces the Options panel)

Status: done

Spec: `docs/superpowers/specs/2026-12-06-generator-brief-card-design.md` ("Flow", "Client")

**What to build:** In a chat without a site, sending a message shows a BriefCard in the thread, pre-filled from extract-brief (skeleton while waiting, empty fields after 4 s or on failure). Name/type/location + a scrollable style row with Surprise me pre-selected + More options ▾ + one Build button with the credit estimate. After Build the card collapses into a summary line. The side panel, bottom sheet and ⚙ Options button are removed.

**Blocked by:** 13

**Status:** ready-for-agent

- [x] Message → card in the thread; fields pre-filled; missing name/type marked "Missing – recommended"
- [x] Phone/address/hours shown up front only if found; else under More options with colour, tone, sections, language
- [x] Build sends prompt + options + `action: 'build'`; options saved to the chat on Build
- [x] Card collapses to a summary line; reopening the chat shows it from `chat_sessions.options`
- [x] Side panel + bottom sheet removed; mobile card full width
- [x] `npm run build` passes
