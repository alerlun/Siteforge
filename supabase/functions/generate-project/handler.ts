// generate-project — builds a multi-file React + Tailwind project (phase-1 spec,
// "Build flow"): a plan call, then parallel file-writing calls, then server-side
// validation. Streams SSE like generate-site; pre-stream failures are plain JSON.
//
// The handler takes its dependencies (Supabase service-role client, Anthropic fetch,
// rate limiter) as arguments so it can be tested as a black box (handler.test.ts).
// index.ts wires the real ones.
import { corsHeaders } from '../_shared/cors.ts';
import { readBoundedJson, errorResponse, fromHttpError, clientIp, HttpError } from '../_shared/guards.ts';
import { generateProjectSchema, type GenerateOptions } from '../_shared/validation.ts';
import { STYLE_PRESETS } from '../_shared/style-presets.ts';
import { LANGUAGES, SITE_TYPES } from '../_shared/generator-options.ts';
import optionLists from '../_shared/generator-options.json' with { type: 'json' };
import estimateConfig from '../_shared/project-estimate.json' with { type: 'json' };
import libraries from '../_shared/project-libraries.json' with { type: 'json' };
import {
  ASSET_IMAGE_TOKENS, REFERENCE_IMAGE_TOKENS, editAssetsText, imageBlocks, loadAssets, placeAssets, referenceUrls,
  referencesPrompt, replaceImagePlaceholders, type PlacedAsset,
} from '../_shared/site-assets.ts';

// deno-lint-ignore no-explicit-any
type SupabaseLike = any;

export interface HandlerDeps {
  supabase: SupabaseLike;
  anthropicFetch: typeof fetch;
  apiKey: string;
  // Returns a 429 response when the key is over its limit, otherwise null.
  rateLimit: (key: string) => Promise<Response | null>;
  model?: string;
  // Classifier and small edits (EDIT_SMALL).
  smallModel?: string;
}

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_MODEL = 'claude-sonnet-4-6';
const DEFAULT_SMALL_MODEL = 'claude-haiku-4-5-20251001';
const ANTHROPIC_VERSION = '2023-06-01';
const BUILD = estimateConfig.build;
const ALLOWED_LIBRARIES = Object.keys(libraries);

// ─── Credits ────────────────────────────────────────────────────────────────

interface CreditRates { inRate: number; outRate: number; margin: number }
interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

async function getCreditRates(supabase: SupabaseLike): Promise<CreditRates> {
  const { data } = await supabase.from('config').select('key, value')
    .in('key', ['credit_in_rate', 'credit_out_rate', 'credit_margin']);
  const m = new Map<string, string>((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]));
  return {
    inRate: parseFloat(m.get('credit_in_rate') ?? '1'),
    outRate: parseFloat(m.get('credit_out_rate') ?? '5'),
    margin: parseFloat(m.get('credit_margin') ?? '1.1'),
  };
}

// Same formula as generate-site: cache writes 2x, cache reads 0.1x the input rate.
function computeCredits(u: TokenUsage, r: CreditRates): number {
  const input = u.input_tokens * r.inRate
    + (u.cache_creation_input_tokens ?? 0) * r.inRate * 2
    + (u.cache_read_input_tokens ?? 0) * r.inRate * 0.1;
  // Rounded to 6 decimals first: 205500 * 1.1 is 226050.00000000003 in floating point,
  // which Math.ceil would turn into one extra credit.
  return Math.ceil(Number(((input + u.output_tokens * r.outRate) * r.margin).toFixed(6)));
}

// Keep in sync with estimateCredits('projectBuild') in src/lib/credits.js; both read
// _shared/project-estimate.json.
// imageTokens: the uploaded images, which only the plan call sees (ASSET_IMAGE_TOKENS per
// own image, REFERENCE_IMAGE_TOKENS per inspiration image, as in generate-site).
export function projectBuildEstimate(rates: CreditRates, historyChars: number, imageTokens = 0): number {
  return computeCredits({
    input_tokens: BUILD.baseInputTokens + Math.ceil(historyChars / BUILD.textCharsPerToken) + imageTokens
      + BUILD.fileGroups * BUILD.fileGroupInputTokens,
    output_tokens: BUILD.planOutputTokens + BUILD.fileGroups * BUILD.fileGroupOutputTokens,
  }, rates);
}

function addUsage(total: TokenUsage, u: TokenUsage): void {
  total.input_tokens += u.input_tokens ?? 0;
  total.output_tokens += u.output_tokens ?? 0;
  total.cache_read_input_tokens = (total.cache_read_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  total.cache_creation_input_tokens = (total.cache_creation_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
}

// ─── Prompts ────────────────────────────────────────────────────────────────

const PROJECT_RULES = `TECHNICAL RULES (the project is built in the browser; break one and it does not run):
- React 18 function components in .jsx files, ES modules. Every file lives under src/.
- src/App.jsx default-exports App, which renders the pages with <Routes> and <Route> from react-router-dom. The entry file already wraps App in a HashRouter: never add a Router yourself.
- Pages go in src/pages/, shared components in src/components/, content data in src/data/.
- Imports: relative paths to the project's own files (with the file extension), or ONLY these libraries: ${ALLOWED_LIBRARIES.filter((l) => !l.includes('/')).join(', ')}. No icon libraries, no other packages.
- Styling: Tailwind CSS utility classes only (Tailwind v4, applied at runtime). Use arbitrary values like bg-[#1c1917] or font-[Fraunces] for the design system. An optional src/index.css may hold @import url(...) for Google Fonts and a few base styles; import it from App.jsx.
- No external images and no image URLs (the user's own image placeholders, when listed, are the only exception): otherwise use gradients, shapes, typography and coloured blocks.
- No emojis anywhere.
- Navigation between pages with <Link> or <NavLink>; every page reachable from the navigation.
- Fully responsive (320px to 1440px), mobile-first.`;

const TONE_PROMPTS: Record<string, string> = {
  professional: 'Professional: precise, confident, trustworthy.',
  friendly: 'Friendly: warm and welcoming, plain words, second person.',
  luxurious: 'Luxurious: refined, understated, exclusive.',
  playful: 'Playful: light, witty and energetic, but clear.',
};

// Guidance per site type for free mode (the brief card's site type).
const SITE_TYPE_GUIDANCE: Record<string, string> = {
  business: 'a business site: what it offers, why choose it, how to get in touch',
  portfolio: 'a portfolio: the work front and centre (projects with titles and short descriptions), an about section and clear contact details',
  personal: 'a personal site: who the person is, what they do or care about, and how to reach them',
  event: 'an event site: date, time and place up front, the programme, practical information and how to sign up or get in touch',
  other: 'a site shaped around what it is for, as described',
};

// The user's brief for the model: site type and its fields, business details, style,
// brand colour, tone, extra sections and language. Style precedence (spec, Q7): a preset
// chosen in the card; else a style the user described; else a random preset as a start.
function briefText(options: GenerateOptions | null | undefined): string {
  const parts: string[] = [];
  const siteType = SITE_TYPES.find((t) => t.id === options?.siteType);
  if (siteType) parts.push(`SITE TYPE: ${siteType.id}, ${SITE_TYPE_GUIDANCE[siteType.id] ?? ''}.`);
  const details = siteType?.fields
    .map((f) => [f.label, String(options?.details?.[f.key as keyof typeof options.details] ?? '').trim()])
    .filter(([, v]) => v) ?? [];
  if (details.length) parts.push(`FROM THE USER (use exactly as written, never invent more):\n${details.map(([k, v]) => `- ${k}: ${v}`).join('\n')}`);
  const biz = options?.business;
  const bizLines = biz
    ? [['Business name', biz.name], ['Business type', biz.type], ['Location', biz.location], ['Phone', biz.phone], ['Address', biz.address], ['Opening hours', biz.hours]]
      .filter(([, v]) => v)
    : [];
  if (bizLines.length) parts.push(`BUSINESS (show exactly as written, never invent contact details):\n${bizLines.map(([k, v]) => `- ${k}: ${v}`).join('\n')}`);

  const preset = STYLE_PRESETS.find((p) => p.id === options?.styleId);
  const described = options?.styleText?.trim();
  if (preset) {
    parts.push(`STYLE (chosen by the user): ${preset.name}. Colors: ${preset.palette}. Type: ${preset.typography}. Layout: ${preset.layout}.`);
  } else if (described) {
    parts.push(`STYLE (described by the user, follow it): ${described}`);
  } else {
    const start = STYLE_PRESETS[Math.floor(Math.random() * STYLE_PRESETS.length)];
    parts.push(`STYLE: if the request describes a style, follow it. Otherwise start from this preset: ${start.name}. Colors: ${start.palette}. Type: ${start.typography}. Layout: ${start.layout}.`);
  }
  if (options?.brandColor) parts.push(`BRAND COLOR: use ${options.brandColor} as the accent colour.`);
  if (options?.tone && TONE_PROMPTS[options.tone]) parts.push(`TONE OF VOICE: ${TONE_PROMPTS[options.tone]}`);
  const sections = (options?.sections ?? [])
    .map((id) => optionLists.sections.find((x) => x.id === id)?.label)
    .filter(Boolean);
  if (sections.length) parts.push(`INCLUDE THESE SECTIONS where they fit the site: ${sections.join(', ')}.`);
  const lang = LANGUAGES.find((l) => l.code === options?.language);
  parts.push(lang
    ? `LANGUAGE: write every visible word in ${lang.name} (${lang.nativeName}).`
    : 'LANGUAGE: write every visible word in the language of the request.');
  return parts.join('\n\n');
}

type Mode = 'business' | 'free';

// Business mode (a chat started from a lead): today's locked marketing-site rules from
// generate-site, adapted to components and pages (spec, Q5/Q6).
const BUSINESS_RULES = `BUSINESS MODE: a marketing site for the local business in the brief, built to win it as a client.
- The home page (src/pages/Home.jsx) has these sections in exactly this order: hero (bold value prop) → trust/stats → services → testimonial → CTA → footer. Make each section its own component in src/components/. Extra sections the user asked for go between the testimonial and the CTA.
- 1 to 3 pages. The home page carries the full order above; add a page (for example services in detail, or contact) only if it helps the business. Every page shares the same navigation and footer.
- Unique to THIS business: derive the palette, voice and copy from its name, type and location. No generic industry defaults.
- Write real, specific marketing copy, like a copywriter who studied this business. Not "We are committed to excellence."
- Show the phone, address and opening hours exactly as written in the brief. Never invent contact details.`;

const FREE_RULES = `Free mode: there is no fixed section list. Choose pages and sections that suit the request (a portfolio needs work samples, an about section and contact details; an event needs date, place and programme; and so on). 2 to 5 pages.`;

// The user's uploaded images for a project build. The plan call sees them (512 px); the
// file calls get this list only, and the plan says where each image goes.
function projectImagesText(placed: PlacedAsset[]): string {
  if (!placed.length) return '';
  const list = placed.map((p) => `- {{IMG:${p.key}}}: ${p.role}${p.width && p.height ? ` (${p.width}x${p.height})` : ''}`).join('\n');
  return `\n\nTHE USER'S OWN IMAGES:
${list}
- Use these exact placeholders as image sources: <img src="{{IMG:key}}" alt="..." /> or style={{ backgroundImage: "url('{{IMG:key}}')" }}. They are replaced with real image URLs afterwards.
- Never invent other image URLs or placeholders. Place each image where its role says: the logo in the navigation and footer, the hero image in the hero, gallery, team and interior images in fitting sections, with a short, specific alt text.
- Use every image at least once.`;
}

const modeRules = (mode: Mode) => (mode === 'business' ? BUSINESS_RULES : FREE_RULES);

const planSystem = (mode: Mode) => `You are a senior product designer and React developer planning a multi-page website for a freelancer or small business. The site will be written by other developers from your plan, file by file, so the plan must be precise.

${PROJECT_RULES}

${modeRules(mode)}

Return ONLY a JSON object, no markdown, no commentary:
{
  "title": "short site title",
  "designSystem": "palette (hex values), fonts, spacing, radius, motion: concrete enough that every file looks consistent",
  "pages": [{ "route": "/", "name": "Home" }],
  "files": [{ "path": "src/App.jsx", "purpose": "what it renders", "exports": "default export and props, e.g. default ProjectCard({ title, year, tags })" }]
}
List every file the site needs, including src/App.jsx, at most 14 files. Keep data (texts, project lists) in src/data/ files.`;

function fileSystemPrompt(mode: Mode): string {
  return `You are a senior React developer writing files for a planned multi-page website. Follow the plan's design system exactly so every file looks consistent, and respect the exports and props of every planned file you import.

${PROJECT_RULES}
${mode === 'business' ? `\n${BUSINESS_RULES}\n` : ''}
Write real, specific copy, never lorem ipsum. Write each requested file in full.

OUTPUT FORMAT: for every requested file, exactly:
<<<FILE path/of/file.jsx>>>
(complete file content)
<<<END>>>
Nothing before, between or after the files: no markdown fences, no commentary.`;
}

// ─── Anthropic ──────────────────────────────────────────────────────────────

async function callClaude(
  deps: HandlerDeps,
  system: string,
  user: string | Array<Record<string, unknown>>,
  maxTokens: number,
  temperature: number,
  model = deps.model ?? DEFAULT_MODEL,
): Promise<{ text: string; usage: TokenUsage }> {
  const res = await deps.anthropicFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': deps.apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      system,
      messages: [{ role: 'user', content: user }],
      stream: true,
    }),
  });
  if (!res.ok) throw new Error(`anthropic_error: ${res.status} ${await res.text()}`);

  // Streamed so the worker receives data continuously (see generate-site).
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  const usage: TokenUsage = { input_tokens: 0, output_tokens: 0 };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      // deno-lint-ignore no-explicit-any
      let ev: any;
      try { ev = JSON.parse(line.slice(6)); } catch { continue; }
      if (ev.type === 'message_start') {
        const u = ev.message?.usage ?? {};
        usage.input_tokens = u.input_tokens ?? 0;
        usage.cache_creation_input_tokens = u.cache_creation_input_tokens ?? 0;
        usage.cache_read_input_tokens = u.cache_read_input_tokens ?? 0;
      } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        text += ev.delta.text ?? '';
      } else if (ev.type === 'message_delta' && ev.usage) {
        usage.output_tokens = ev.usage.output_tokens ?? 0;
      }
    }
  }
  return { text, usage };
}

// ─── Plan, files, validation ────────────────────────────────────────────────

interface Plan {
  title: string;
  designSystem: string;
  pages: Array<{ route: string; name: string }>;
  files: Array<{ path: string; purpose?: string; exports?: string }>;
}

function generationFailed(detail: string): HttpError {
  return new HttpError(502, 'generation_failed', detail);
}

function parsePlan(text: string): Plan {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  // deno-lint-ignore no-explicit-any
  let plan: any;
  try { plan = JSON.parse(text.slice(start, end + 1)); } catch { throw generationFailed('The plan was not valid JSON.'); }
  if (!Array.isArray(plan?.files) || !plan.files.length) throw generationFailed('The plan listed no files.');
  const files = plan.files.filter((f: unknown) => typeof (f as { path?: unknown })?.path === 'string');
  return {
    title: String(plan.title ?? '').slice(0, 120),
    designSystem: String(plan.designSystem ?? ''),
    pages: Array.isArray(plan.pages) ? plan.pages : [],
    files,
  };
}

// Splits the planned files into at most BUILD.fileGroups groups of similar size.
function groupFiles(paths: string[]): string[][] {
  const n = Math.min(BUILD.fileGroups, paths.length);
  const groups: string[][] = Array.from({ length: n }, () => []);
  paths.forEach((p, i) => groups[i % n].push(p));
  return groups;
}

const FILE_BLOCK_RE = /<<<FILE\s+([^>\s]+)\s*>>>\r?\n([\s\S]*?)\r?\n?<<<END>>>/g;

function parseFiles(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(FILE_BLOCK_RE)) out.set(m[1].trim(), m[2]);
  return out;
}

const PATH_RE = /^src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:jsx|js|css)$/;
const IMPORT_RES = [
  /\bimport\s+[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bexport\s+[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g,
];

function invalidOutput(detail: string): HttpError {
  return new HttpError(502, 'invalid_output', detail);
}

// Rejects files outside src/ and imports outside the library whitelist.
function validateFiles(files: Record<string, string>): void {
  if (!files['src/App.jsx']) throw invalidOutput('The project has no src/App.jsx.');
  for (const [path, src] of Object.entries(files)) {
    if (!PATH_RE.test(path)) throw invalidOutput(`File path not allowed: "${path}".`);
    if (path.endsWith('.css')) continue;
    for (const re of IMPORT_RES) {
      for (const m of src.matchAll(re)) {
        const spec = m[1];
        if (spec.startsWith('./') || spec.startsWith('../')) continue;
        if (!ALLOWED_LIBRARIES.includes(spec)) {
          throw invalidOutput(`${path} imports "${spec}", which is not allowed. Allowed libraries: ${ALLOWED_LIBRARIES.join(', ')}.`);
        }
      }
    }
  }
}

// ─── Repair ─────────────────────────────────────────────────────────────────

const REPAIR = estimateConfig.repair;

// Keep in sync with estimateCredits('projectRepair') in src/lib/credits.js; both read
// _shared/project-estimate.json. codeChars = all source characters of the project.
export function projectRepairEstimate(rates: CreditRates, codeChars: number): number {
  return computeCredits({
    input_tokens: REPAIR.baseInputTokens + Math.ceil(codeChars / REPAIR.codeCharsPerToken),
    output_tokens: REPAIR.outputTokens,
  }, rates);
}

function repairSystemPrompt(): string {
  return `You are a senior React developer fixing build errors in a multi-page website. You receive every file of the project and the errors the browser bundler reported. Rewrite ONLY the files you are asked to fix, completely, so the errors go away. Keep their design, content and exports as they are; change only what the fix needs.

${PROJECT_RULES}

OUTPUT FORMAT: for every file you are asked to fix, exactly:
<<<FILE path/of/file.jsx>>>
(complete file content)
<<<END>>>
Nothing before, between or after the files: no markdown fences, no commentary.`;
}

// ─── Chat edits ─────────────────────────────────────────────────────────────

type EditSize = 'small' | 'large';
const EDIT = { small: estimateConfig.editSmall, large: estimateConfig.editLarge };

// Keep in sync with estimateCredits('projectEditSmall' | 'projectEditLarge') in
// src/lib/credits.js; both read _shared/project-estimate.json. codeChars = all source
// characters of the project; the base covers the classifier, rules and instruction.
export function projectEditEstimate(rates: CreditRates, size: EditSize, codeChars: number): number {
  const e = EDIT[size];
  return computeCredits({
    input_tokens: e.baseInputTokens + Math.ceil(codeChars / e.codeCharsPerToken),
    output_tokens: e.outputTokens,
  }, rates);
}

type EditLabel = 'EDIT_SMALL' | 'EDIT_LARGE' | 'NEW';

const CLASSIFY_SYSTEM = `You classify one message from a user who already has a website built and visible on screen. Reply with EXACTLY one word and nothing else:
EDIT_SMALL if it asks for a small change to the current site: wording, a colour, spacing, sizes, an image swap, a tweak to one element or section;
EDIT_LARGE if it asks for a bigger change to the current site: a new page or section, a layout rework, new behaviour or interactivity, changes across many parts;
NEW if it asks for a completely different website (another business, person or purpose).`;

function parseLabel(text: string): EditLabel {
  const t = text.toUpperCase();
  if (t.includes('NEW')) return 'NEW';
  if (t.includes('SMALL')) return 'EDIT_SMALL';
  return 'EDIT_LARGE';
}

function editSystemPrompt(mode: Mode, assetsText: string): string {
  return `You are a senior React developer changing an existing multi-page website. You receive every file of the project and a change request from its owner. Apply the requested change precisely.

${PROJECT_RULES}

${modeRules(mode)}

RULES FOR CHANGES:
- Apply ONLY what the change request asks. Do not redesign, do not touch unrelated parts, do not "improve" things that were not mentioned.
- Keep the existing design system, palette, fonts, layout, copy and language unless the request asks to change them.
- Respect the exports and props of the files you do not change. A new page needs a <Route> in src/App.jsx and a link in the navigation.
- If the request is vague, make the smallest reasonable change that satisfies it.

${assetsText}OUTPUT FORMAT: return only file operations, any number, in this form:

To change part of a file, one or more SEARCH/REPLACE blocks inside an EDIT:
<<<EDIT src/path/File.jsx>>>
<<<<<<< SEARCH
(an exact, contiguous excerpt of that file, copied character for character)
=======
(the text that replaces it)
>>>>>>> REPLACE
<<<END>>>

To create a file or rewrite one completely:
<<<FILE src/path/File.jsx>>>
(complete file content)
<<<END>>>

To delete a file:
<<<DELETE src/path/File.jsx>>>

- Each SEARCH excerpt must appear EXACTLY ONCE in its file. Include enough surrounding lines to make it unique, but keep it short. Blocks in one EDIT must not overlap.
- Prefer EDIT for small changes; use FILE for new files or when most of a file changes.
- Nothing before, between or after the operations: no explanation, no markdown fences.`;
}

function editFailed(detail: string): HttpError {
  return new HttpError(502, 'edit_failed', detail);
}

const OPERATION_RE = /<<<(EDIT|FILE)\s+([^>\s]+)\s*>>>\r?\n([\s\S]*?)\r?\n?<<<END>>>|<<<DELETE\s+([^>\s]+)\s*>>>/g;
const EDIT_BLOCK_RE = /<<<<<<< SEARCH\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n?>>>>>>> REPLACE/g;

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) count++;
  return count;
}

// Applies SEARCH/REPLACE blocks to one file. Every block must match exactly once;
// otherwise the whole edit is rejected rather than saving a half-applied change.
function applyBlocks(path: string, src: string, body: string): string {
  const blocks = [...body.matchAll(EDIT_BLOCK_RE)].map((m) => ({ search: m[1], replace: m[2] }));
  if (!blocks.length) throw editFailed(`The edit of ${path} has no SEARCH/REPLACE blocks.`);
  let out = src;
  for (const [i, b] of blocks.entries()) {
    let search = b.search;
    let n = countOccurrences(out, search);
    if (n === 0 && search.trim() && search.trim() !== search) {
      // Tolerate leading/trailing whitespace differences around the excerpt.
      search = search.trim();
      n = countOccurrences(out, search);
    }
    if (n !== 1) {
      throw editFailed(`Edit block ${i + 1} for ${path} ${n === 0 ? 'did not match the file' : `matched ${n} places`}.`);
    }
    out = out.replace(search, () => b.replace);
  }
  return out;
}

// Applies the model's file operations to the current files. Returns the new file map and
// the paths written (for the image placeholder swap). Files not named stay byte-identical.
function applyOperations(current: Record<string, string>, text: string): { files: Record<string, string>; written: string[] } {
  const files = { ...current };
  const written = new Set<string>();
  const ops = [...text.matchAll(OPERATION_RE)];
  if (!ops.length) throw editFailed('The model returned no file operations.');
  for (const m of ops) {
    if (m[4]) {
      const path = m[4].trim();
      if (!(path in files)) throw editFailed(`Cannot delete ${path}: no such file.`);
      delete files[path];
      written.delete(path);
    } else if (m[1] === 'FILE') {
      const path = m[2].trim();
      files[path] = m[3];
      written.add(path);
    } else {
      const path = m[2].trim();
      if (!(path in files)) throw editFailed(`Cannot edit ${path}: no such file.`);
      files[path] = applyBlocks(path, files[path], m[3]);
      written.add(path);
    }
  }
  return { files, written: [...written] };
}

// ─── Handler ────────────────────────────────────────────────────────────────

type Send = (obj: unknown) => Promise<void>;

// One unit of AI work behind a credit reservation. `run` streams progress through
// `send`, adds every call's usage to `total`, saves its result and returns the `result`
// event; the handler settles the reservation to `total` afterwards.
interface Job {
  estimate: number;
  action: 'generation' | 'edit';
  // Tokens spent before the reservation (the edit classifier); added to the settled total.
  preUsage?: TokenUsage;
  run: (send: Send, total: TokenUsage) => Promise<Record<string, unknown>>;
}

export function createHandler(deps: HandlerDeps) {
  const supabase = deps.supabase;

  // Saves a version and makes it the project's current one.
  async function saveVersion(projectId: string, userId: string, files: Record<string, string>, label: string): Promise<string> {
    const { data: version, error } = await supabase.from('project_versions').insert({
      project_id: projectId, user_id: userId, files, label,
    }).select('id').single();
    if (error) throw new Error(error.message);
    await supabase.from('projects').update({ current_version_id: version.id, updated_at: new Date().toISOString() }).eq('id', projectId);
    return version.id;
  }

  // A build with a leadId is business mode; the lead must be the caller's (404 otherwise).
  // deno-lint-ignore no-explicit-any
  async function buildJob(input: any, userId: string, rates: CreditRates): Promise<Job> {
    const { prompt, options, history, sessionId } = input;
    // Uploaded images: only the caller's own rows, whatever ids were sent.
    const { assets: assetRows, references: referenceRows } = await loadAssets(supabase, userId, input.assetIds);
    const placed = placeAssets(supabase, assetRows);
    const refUrls = referenceUrls(supabase, referenceRows);
    const imageTokens = assetRows.length * ASSET_IMAGE_TOKENS + referenceRows.length * REFERENCE_IMAGE_TOKENS;
    const imagesText = projectImagesText(placed);
    let leadId: string | null = null;
    if (input.leadId) {
      const { data: lead } = await supabase.from('leads').select('id')
        .eq('id', input.leadId).eq('user_id', userId).maybeSingle();
      if (!lead) throw new HttpError(404, 'lead_not_found');
      leadId = lead.id;
    }
    const mode: Mode = leadId ? 'business' : 'free';
    const historyChars = (history ?? []).reduce((n: number, m: { content: string }) => n + m.content.length, 0);
    return {
      estimate: projectBuildEstimate(rates, historyChars, imageTokens),
      action: 'generation',
      run: async (send, total) => {
        await send({ type: 'progress', mode: 'project', step: 'plan', pct: 2 });
        const historyText = (history ?? [])
          .filter((m: { role: string }) => m.role === 'user' || m.role === 'assistant')
          .map((m: { role: string; content: string }) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n');
        const request = `${historyText ? `EARLIER IN THIS CHAT:\n${historyText}\n\n` : ''}REQUEST:\n${prompt}\n\n${briefText(options)}`;

        const planSys = planSystem(mode) + imagesText
          + (placed.length ? "\n- In each file's purpose, name the image placeholders it uses." : '')
          + (refUrls.length ? `\n\n${referencesPrompt(refUrls.length)}` : '');
        const planUser = placed.length || refUrls.length
          ? [...imageBlocks(placed, refUrls), { type: 'text', text: request }]
          : request;
        const planCall = await callClaude(deps, planSys, planUser, BUILD.planOutputTokens, 0.9);
        addUsage(total, planCall.usage);
        const plan = parsePlan(planCall.text);

        const paths = [...new Set(plan.files.map((f) => f.path))];
        const groups = groupFiles(paths);
        await send({ type: 'progress', step: 'files', pct: 15, files: paths });
        const planText = JSON.stringify(plan, null, 2);
        const written: Record<string, string> = {};
        let groupsDone = 0;
        await Promise.all(groups.map(async (group) => {
          const call = await callClaude(
            deps, fileSystemPrompt(mode) + imagesText,
            `${request}\n\nPLAN:\n${planText}\n\nWRITE THESE FILES: ${group.join(', ')}`,
            BUILD.fileGroupOutputTokens, 0.7,
          );
          addUsage(total, call.usage);
          const files = parseFiles(call.text);
          for (const path of group) {
            const src = files.get(path);
            if (src === undefined) throw generationFailed(`The model did not write ${path}.`);
            written[path] = replaceImagePlaceholders(src, placed);
          }
          groupsDone++;
          await send({ type: 'progress', step: 'file', pct: 15 + Math.round((groupsDone / groups.length) * 75), written: group });
        }));

        await send({ type: 'progress', step: 'assemble', pct: 95 });
        const files: Record<string, string> = {};
        for (const path of paths) files[path] = written[path];
        validateFiles(files);

        let resolvedSessionId: string | null = null;
        if (sessionId) {
          const { data: ex } = await supabase.from('chat_sessions').select('id')
            .eq('id', sessionId).eq('user_id', userId).maybeSingle();
          if (ex) resolvedSessionId = ex.id;
        }
        if (!resolvedSessionId && leadId) {
          const { data: ex } = await supabase.from('chat_sessions').select('id')
            .eq('lead_id', leadId).eq('user_id', userId).maybeSingle();
          if (ex) resolvedSessionId = ex.id;
        }
        if (!resolvedSessionId) {
          const { data: created } = await supabase.from('chat_sessions')
            .insert({ user_id: userId, title: (plan.title || prompt).slice(0, 60), lead_id: leadId, options: options ?? null })
            .select('id').single();
          resolvedSessionId = created?.id ?? null;
        } else {
          await supabase.from('chat_sessions').update({ updated_at: new Date().toISOString() }).eq('id', resolvedSessionId);
        }

        const { data: project, error: projectErr } = await supabase.from('projects').insert({
          user_id: userId, session_id: resolvedSessionId, title: plan.title || null,
          lead_id: leadId, mode, site_type: mode === 'business' ? 'business' : options?.siteType ?? null,
          options: options ?? null, status: 'pending',
        }).select().single();
        if (projectErr) throw new Error(projectErr.message);
        const versionId = await saveVersion(project.id, userId, files, 'Original');
        return { projectId: project.id, versionId, files, mode, title: plan.title, sessionId: resolvedSessionId };
      },
    };
  }

  // Pre-stream part of a repair: loads the caller's project (404 otherwise) and works
  // out which files the errors name. The job rewrites only those files.
  // deno-lint-ignore no-explicit-any
  async function repairJob(input: any, userId: string, rates: CreditRates): Promise<Job> {
    const { data: project } = await supabase.from('projects').select('*')
      .eq('id', input.projectId).eq('user_id', userId).maybeSingle();
    if (!project?.current_version_id) throw new HttpError(404, 'project_not_found');
    const { data: version } = await supabase.from('project_versions').select('files')
      .eq('id', project.current_version_id).eq('user_id', userId).maybeSingle();
    if (!version) throw new HttpError(404, 'project_not_found');
    const current: Record<string, string> = version.files;
    const errors: Array<{ file?: string | null; line?: number | null; message: string }> = input.repair.errors;
    const failing = [...new Set(errors.map((e) => e.file).filter((f): f is string => Boolean(f && f in current)))];
    if (!failing.length) throw new HttpError(400, 'nothing_to_repair');
    const codeChars = Object.values(current).reduce((n, src) => n + src.length, 0);

    return {
      estimate: projectRepairEstimate(rates, codeChars),
      action: 'edit',
      run: async (send, total) => {
        await send({ type: 'progress', mode: 'project', step: 'repair', pct: 10, files: failing });
        const listing = Object.entries(current).map(([path, src]) => `<<<FILE ${path}>>>\n${src}\n<<<END>>>`).join('\n\n');
        const errorText = errors.map((e) => `- ${e.file ?? '(unknown file)'}${e.line ? `:${e.line}` : ''}: ${e.message}`).join('\n');
        const call = await callClaude(
          deps, repairSystemPrompt(),
          `PROJECT FILES:\n${listing}\n\nBUILD ERRORS:\n${errorText}\n\nFIX THESE FILES: ${failing.join(', ')}`,
          REPAIR.outputTokens, 0.2,
        );
        addUsage(total, call.usage);
        const rewritten = parseFiles(call.text);
        const files = { ...current };
        for (const path of failing) {
          const src = rewritten.get(path);
          if (src === undefined) throw generationFailed(`The repair did not rewrite ${path}.`);
          files[path] = src;
        }
        await send({ type: 'progress', step: 'assemble', pct: 95 });
        validateFiles(files);
        const versionId = await saveVersion(project.id, userId, files, 'Repair');
        return {
          projectId: project.id, versionId, files, mode: project.mode, title: project.title,
          sessionId: project.session_id, repaired: failing,
        };
      },
    };
  }

  // A chat message with a project on screen: the classifier decides between a small edit
  // (small model), a large edit (main model) and a new project in the same chat (NEW).
  // deno-lint-ignore no-explicit-any
  async function editJob(input: any, userId: string, rates: CreditRates): Promise<Job> {
    const { data: project } = await supabase.from('projects').select('*')
      .eq('id', input.projectId).eq('user_id', userId).maybeSingle();
    if (!project?.current_version_id) throw new HttpError(404, 'project_not_found');
    const { data: version } = await supabase.from('project_versions').select('files')
      .eq('id', project.current_version_id).eq('user_id', userId).maybeSingle();
    if (!version) throw new HttpError(404, 'project_not_found');
    const current: Record<string, string> = version.files;

    const classifier = await callClaude(deps, CLASSIFY_SYSTEM, input.prompt, 8, 0, deps.smallModel ?? DEFAULT_SMALL_MODEL)
      .catch(() => null);
    const parsedLabel: EditLabel = classifier ? parseLabel(classifier.text) : 'EDIT_LARGE';
    // action 'edit': the client already knows it is an edit (Apply changes, a chip), so the
    // classifier only picks the size.
    const label: EditLabel = parsedLabel === 'NEW' && input.action === 'edit' ? 'EDIT_LARGE' : parsedLabel;
    const preUsage = classifier?.usage;
    // A new site in the same chat; a lead's chat stays in business mode.
    if (label === 'NEW') return { ...(await buildJob({ ...input, leadId: input.leadId ?? project.lead_id }, userId, rates)), preUsage };

    const size: EditSize = label === 'EDIT_SMALL' ? 'small' : 'large';
    const codeChars = Object.values(current).reduce((n, src) => n + src.length, 0);
    const { assets: assetRows } = await loadAssets(supabase, userId, input.assetIds);
    const placed = placeAssets(supabase, assetRows);

    return {
      estimate: projectEditEstimate(rates, size, codeChars),
      action: 'edit',
      preUsage,
      run: async (send, total) => {
        await send({ type: 'progress', mode: 'project', step: 'edit', pct: 10, size });
        const listing = Object.entries(current).map(([path, src]) => `<<<FILE ${path}>>>\n${src}\n<<<END>>>`).join('\n\n');
        const call = await callClaude(
          deps, editSystemPrompt(project.mode === 'business' ? 'business' : 'free', editAssetsText(placed)),
          `PROJECT FILES:\n${listing}\n\nCHANGE REQUEST:\n${input.prompt}`,
          EDIT[size].outputTokens, 0.2,
          size === 'small' ? deps.smallModel ?? DEFAULT_SMALL_MODEL : deps.model ?? DEFAULT_MODEL,
        );
        addUsage(total, call.usage);
        const { files, written } = applyOperations(current, call.text);
        for (const path of written) files[path] = replaceImagePlaceholders(files[path], placed);
        await send({ type: 'progress', step: 'assemble', pct: 95 });
        validateFiles(files);
        const versionId = await saveVersion(project.id, userId, files, String(input.prompt).trim().slice(0, 120));
        return {
          projectId: project.id, versionId, files, mode: project.mode, title: project.title,
          sessionId: project.session_id, edited: true, size,
        };
      },
    };
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    try {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      if (!token) return errorResponse(401, 'Unauthorized');
      const { data: auth, error: authErr } = await supabase.auth.getUser(token);
      const user = auth?.user;
      if (authErr || !user) return errorResponse(401, 'Unauthorized');

      const ipBlocked = await deps.rateLimit(clientIp(req));
      if (ipBlocked) return ipBlocked;
      const userBlocked = await deps.rateLimit(user.id);
      if (userBlocked) return userBlocked;

      const parsed = generateProjectSchema.safeParse(await readBoundedJson(req, MAX_BODY_BYTES));
      if (!parsed.success) return errorResponse(400, 'invalid_input', parsed.error.flatten());

      const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (!profile) return errorResponse(404, 'profile_not_found');
      const rates = await getCreditRates(supabase);

      const job = parsed.data.repair
        ? await repairJob(parsed.data, user.id, rates)
        : parsed.data.projectId && parsed.data.action !== 'build'
        ? await editJob(parsed.data, user.id, rates)
        : await buildJob(parsed.data, user.id, rates);

      const balance = Number(profile.credit_balance ?? 0);
      const insufficient = () => new Response(
        JSON.stringify({ error: 'insufficient_credits', balance, estimate: job.estimate }),
        { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
      if (balance < job.estimate) return insufficient();

      const { data: reservationId, error: reserveErr } = await supabase.rpc('reserve_credits', {
        p_user_id: user.id, p_amount: job.estimate, p_action: job.action,
      });
      if (reserveErr) throw new Error(`reserve_credits: ${reserveErr.message}`);
      if (!reservationId) return insufficient();

      // ── SSE ──
      const enc = new TextEncoder();
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      const sse: Send = async (obj) => {
        try { await writer.write(enc.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { /* client gone */ }
      };
      const hb = setInterval(() => { void sse({ type: 'heartbeat' }); }, 5_000);

      (async () => {
        const total: TokenUsage = { input_tokens: 0, output_tokens: 0 };
        if (job.preUsage) addUsage(total, job.preUsage);
        let settled = false;
        try {
          const result = await job.run(sse, total);

          // Settle to the real cost of every call.
          const creditsUsed = computeCredits(total, rates);
          const { error: settleErr } = await supabase.rpc('settle_credits', {
            p_ledger_id: reservationId,
            p_credits: creditsUsed,
            p_input_tokens: total.input_tokens,
            p_output_tokens: total.output_tokens,
            p_cache_write_tokens: total.cache_creation_input_tokens ?? 0,
            p_cache_read_tokens: total.cache_read_input_tokens ?? 0,
            p_site_id: null,
          });
          if (settleErr) console.error('[generate-project] settle_credits failed:', reservationId, settleErr.message);
          else settled = true;

          await sse({ type: 'result', ...result, creditsUsed });
        } catch (err) {
          console.error('[generate-project] failed:', err instanceof Error ? err.message : String(err));
          // An edit the model wrote but that could not be applied has used real tokens:
          // charge what it cost, at most the reservation (as generate-site, AUDIT-APP.md L1).
          if (!settled && err instanceof HttpError && err.code === 'edit_failed' && total.output_tokens > 0) {
            const { error: chargeErr } = await supabase.rpc('settle_credits', {
              p_ledger_id: reservationId,
              p_credits: Math.min(computeCredits(total, rates), job.estimate),
              p_input_tokens: total.input_tokens,
              p_output_tokens: total.output_tokens,
              p_cache_write_tokens: total.cache_creation_input_tokens ?? 0,
              p_cache_read_tokens: total.cache_read_input_tokens ?? 0,
              p_site_id: null,
            });
            if (chargeErr) console.error('[generate-project] settle_credits (edit_failed) failed:', reservationId, chargeErr.message);
            else settled = true;
          }
          if (!settled) {
            const { error: refundErr } = await supabase.rpc('refund_credits', { p_ledger_id: reservationId });
            if (refundErr) console.error('[generate-project] refund_credits failed:', reservationId, refundErr.message);
          }
          if (err instanceof HttpError) {
            await sse({ type: 'error', error: err.code, detail: err.detail, status: err.status });
          } else {
            await sse({ type: 'error', error: 'Generation failed. Please try again.', status: 502 });
          }
        } finally {
          clearInterval(hb);
          try { await writer.close(); } catch { /* already closed */ }
        }
      })();

      return new Response(readable, {
        headers: { ...corsHeaders, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
      });
    } catch (err) {
      return fromHttpError(err);
    }
  };
}
