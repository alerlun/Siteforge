# 07: Options saved per chat

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 2, "Persistence")

**What to build:** The panel's choices are saved with the chat and come back when the chat is reopened. A chat created by a generation stores the options it was built with.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] New migration file adds a nullable jsonb `options` column to chat sessions (file only — applied after the user has reviewed it)
- [ ] Existing chat-session RLS covers the column; no new policy needed (verify)
- [ ] The client saves on change (debounced) and loads on chat select; switching chats never leaks options between them
- [ ] A new chat created server-side stores the submitted options
- [ ] `npm run build` passes; verified manually by reloading the page and reopening a chat
