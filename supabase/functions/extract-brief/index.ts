// extract-brief — reads one chat message with Haiku and returns the business details it
// mentions, an explicitly requested language, and whether it asks for a new site or an
// edit of the one on screen. Free for the user (no credits), rate-limited per user.
// The chat's BriefCard uses the answer to pre-fill its fields; on any failure the client
// just shows an empty card, so errors here are never shown to the user.
import { corsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/auth.ts';
import { readBoundedJson, errorResponse, fromHttpError } from '../_shared/guards.ts';
import { briefAnswerSchema, extractBriefSchema } from '../_shared/validation.ts';
import { enforce } from '../_shared/ratelimit.ts';
import { LANGUAGES } from '../_shared/generator-options.ts';

const MODEL = Deno.env.get('ANTHROPIC_CLASSIFY_MODEL') ?? 'claude-haiku-4-5-20251001';
const ANTHROPIC_VERSION = '2023-06-01';
const MAX_BODY_BYTES = 16 * 1024;
// The client gives up after ~4 s; don't keep the worker busy much longer than that.
const ANTHROPIC_TIMEOUT_MS = 8000;


function systemPrompt(hasSite: boolean): string {
  const languages = LANGUAGES.map((l) => `${l.code} (${l.name})`).join(', ');
  return [
    'You read one message a user typed into a website generator and extract facts about the business the website is for.',
    'Reply with ONE JSON object and nothing else, in exactly this shape:',
    '{"intent":"new"|"edit","business":{"name":string|null,"type":string|null,"location":string|null,"phone":string|null,"address":string|null,"hours":string|null},"language":string|null}',
    'Rules:',
    '- Only copy facts the message actually states. Never guess or invent. Unknown = null.',
    '- name: the business name as written. type: what kind of business, short, without articles (e.g. "Bakery", "Car repair shop"). location: city or area.',
    '- phone, address, hours: only if written in the message, copied as written.',
    `- language: only if the message explicitly asks for the website to be written in a language. Use one of these codes: ${languages}. Otherwise null.`,
    hasSite
      ? '- intent: a website is already on screen. "edit" if the message asks to change, fix, adjust, restyle, add to or remove from that website; "new" if it asks for a website for a different business. If it is an edit, business fields may all be null.'
      : '- intent: always "new" (there is no website yet).',
  ].join('\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'Unauthorized');

    const blocked = await enforce('brief', user.id);
    if (blocked) return blocked;

    const raw = await readBoundedJson(req, MAX_BODY_BYTES);
    const parsed = extractBriefSchema.safeParse(raw);
    if (!parsed.success) return errorResponse(400, 'invalid_input', parsed.error.flatten());
    const { prompt, hasSite } = parsed.data;

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) return errorResponse(500, 'api_key_missing');

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 300,
        temperature: 0,
        system: systemPrompt(hasSite),
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('extract_brief_anthropic', res.status, await res.text());
      return errorResponse(502, 'upstream_error');
    }
    const data = await res.json();
    const text: string = (data?.content ?? [])
      .filter((b: { type: string }) => b.type === 'text')
      .map((b: { text: string }) => b.text)
      .join('');

    // Take the outermost {...} so stray words or code fences around the JSON don't matter.
    let answer: unknown = null;
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try { answer = JSON.parse(text.slice(start, end + 1)); } catch { answer = null; }
    }
    // briefAnswerSchema never fails on an object: bad fields become null.
    const result = briefAnswerSchema.parse(answer && typeof answer === 'object' ? answer : {});
    const body = {
      intent: hasSite ? result.intent : 'new',
      business: result.business,
      language: result.language,
    };
    return new Response(JSON.stringify(body), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') return errorResponse(504, 'upstream_timeout');
    return fromHttpError(err);
  }
});
