# 01: Progress steps for new builds

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 1)

**What to build:** While a new site is being generated, the chat shows a live checklist of real steps (Reading the brief → Sketching the concept → Choosing colors & typography → Building the navigation → Starting on the layout → Writing the copy → Adding the footer → Doing the final touches → Done) and a thin progress bar, instead of the plain typing indicator. Steps come from what Claude is actually writing: the server watches the streamed HTML and emits `progress` SSE events carrying the mode (build/edit), a step id and a percentage. The client owns the wording (English). When the result arrives the checklist disappears and the usual assistant message appears; progress is never stored in chat history.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Server emits a first `progress` event with `mode` as soon as the stream opens, then each build step once, in order, never going backwards
- [ ] `pct` rises with output tokens, is capped at 95 until the result, and is sent at most about once per second
- [ ] The client SSE reader passes `progress` events to an optional callback; `result`, `error`, heartbeat and the 45 s idle timeout behave as before
- [ ] Checklist shows done (check), current (pulsing) and upcoming (dimmed) steps plus the bar, on desktop and mobile
- [ ] On result the checklist is replaced by the normal "Generated site for …" message; on error it is replaced by the error
- [ ] `npm run build` passes; verified manually with a real generation
