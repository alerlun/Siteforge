// extract-brief — reads one chat message with Haiku and returns the kind of site, the
// business details or the site type's own fields it mentions, a style described in words,
// an explicitly requested language, and whether it asks for a new site or an edit of the
// one on screen. Free for the user (no credits), rate-limited per user.
// The chat's BriefCard uses the answer to pre-fill its fields; on any failure the client
// just shows an empty card, so errors here are never shown to the user.
import { corsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/auth.ts';
import { readBoundedJson, errorResponse, fromHttpError } from '../_shared/guards.ts';
import { briefAnswerSchema, extractBriefSchema } from '../_shared/validation.ts';
import { enforce } from '../_shared/ratelimit.ts';
import { LANGUAGES, SITE_TYPES } from '../_shared/generator-options.ts';

const MODEL = Deno.env.get('ANTHROPIC_CLASSIFY_MODEL') ?? 'claude-haiku-4-5-20251001';
const ANTHROPIC_VERSION = '2023-06-01';
const MAX_BODY_BYTES = 16 * 1024;
// The client gives up after ~4 s; don't keep the worker busy much longer than that.
const ANTHROPIC_TIMEOUT_MS = 8000;


function systemPrompt(hasSite: boolean): string {
  const languages = LANGUAGES.map((l) => `${l.code} (${l.name})`).join(', ');
  const types = SITE_TYPES.filter((t) => t.fields.length)
    .map((t) => `${t.id}: ${t.fields.map((f) => f.key).join(', ')}`).join('; ');
  return [
    'You read one message a user typed into a website generator and extract facts about the website they want.',
    'Reply with ONE JSON object and nothing else, in exactly this shape:',
    '{"intent":"new"|"edit","siteType":"business"|"portfolio"|"personal"|"event"|"other","business":{"name":string|null,"type":string|null,"location":string|null,"phone":string|null,"address":string|null,"hours":string|null},"details":{...},"style":string|null,"language":string|null}',
    'Rules:',
    '- Only copy facts the message actually states. Never guess or invent. Unknown = null.',
    '- siteType: "business" for a company, shop or service selling to customers; "portfolio" for showing someone\'s work (photographer, designer, developer, artist…); "personal" for a personal or CV-style site; "event" for a wedding, conference, party or other event; "other" for anything else.',
    '- business: only for siteType "business", otherwise all null. name: the business name as written. type: what kind of business, short, without articles (e.g. "Bakery", "Car repair shop"). location: city or area. phone, address, hours: only if written, copied as written.',
    `- details: only for the other site types, otherwise {}. Keys per type: ${types}. Copy short values as written; projects/about/programme/purpose may summarise what the message says in one or two sentences.`,
    '- style: a visual style the message describes in words (colours, mood, references, e.g. "dark and moody with neon accents"), copied briefly; null if none.',
    `- language: only if the message explicitly asks for the website to be written in a language. Use one of these codes: ${languages}. Otherwise null.`,
    hasSite
      ? '- intent: a website is already on screen. "edit" if the message asks to change, fix, adjust, restyle, add to or remove from that website; "new" if it asks for a different website. If it is an edit, the other fields may all be null.'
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
        max_tokens: 600,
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
      siteType: result.siteType,
      business: result.business,
      details: result.details,
      style: result.style,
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
