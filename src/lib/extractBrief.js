import { callFunction } from './api.js';

// The card never waits longer than this for extract-brief; it then shows empty fields.
const EXTRACT_TIMEOUT_MS = 4000;

// Reads one chat message with the extract-brief Edge Function.
// Resolves to { intent: 'new'|'edit', business: {name,type,location,phone,address,hours}, language }
// or null on any failure or after the timeout: callers fall back to an empty card (or, with a
// site on screen, to the server's own edit/new classifier). Never throws.
export async function extractBrief(prompt, { hasSite = false } = {}) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), EXTRACT_TIMEOUT_MS); });
  const call = callFunction('extract-brief', { prompt: String(prompt).slice(0, 4000), hasSite })
    .catch((err) => {
      console.warn('[extract-brief]', err?.status ?? '', err?.message ?? err);
      return null;
    });
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
