// Seam 1: the generate-project handler as a black box (phase-1 spec, "Testing Decisions").
// Anthropic is stubbed with canned plan and file responses; the database is in memory.
// Run: deno test supabase/functions/generate-project/
import { assertEquals, assert } from 'jsr:@std/assert@1';
import { createHandler } from './handler.ts';
import { fakeAnthropic, fakeDb, projectRequest, readResponse, type CannedCall } from './test-fakes.ts';

const APP = `import { Routes, Route } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Work from './pages/Work.jsx';
export default function App() {
  return <Routes><Route path="/" element={<Home />} /><Route path="/work" element={<Work />} /></Routes>;
}`;
const HOME = `import { motion } from 'framer-motion';
export default function Home() { return <motion.h1>Anna Berg, photographer</motion.h1>; }`;
const WORK = `export default function Work() { return <h1>Selected work</h1>; }`;

const PORTFOLIO_FILES: Record<string, string> = {
  'src/App.jsx': APP,
  'src/pages/Home.jsx': HOME,
  'src/pages/Work.jsx': WORK,
};

function planFor(files: Record<string, string>): string {
  return JSON.stringify({
    title: 'Anna Berg Photography',
    designSystem: 'Warm stone palette, serif headings',
    pages: [{ route: '/', name: 'Home' }, { route: '/work', name: 'Work' }],
    files: Object.keys(files).map((path) => ({ path, purpose: `the ${path} file` })),
  });
}

function writtenFiles(files: Record<string, string>): string {
  return Object.entries(files).map(([path, src]) => `<<<FILE ${path}>>>\n${src}\n<<<END>>>`).join('\n\n');
}

// Plan first, then every file call "writes" all planned files (the handler keeps the
// ones it asked that call for).
function portfolioModel(files = PORTFOLIO_FILES, usage = { plan: [1000, 500], file: [2000, 3000] }) {
  return fakeAnthropic((_body, n): CannedCall => n === 0
    ? { text: planFor(files), input: usage.plan[0], output: usage.plan[1] }
    : { text: writtenFiles(files), input: usage.file[0], output: usage.file[1] });
}

function handlerWith(db = fakeDb(), model = portfolioModel()) {
  const handler = createHandler({
    supabase: db.client,
    anthropicFetch: model.fetch,
    apiKey: 'test-key',
    rateLimit: () => Promise.resolve(null),
  });
  return { handler, db, model };
}

const PORTFOLIO_PROMPT = { prompt: 'A portfolio for Anna Berg, a photographer: home and work pages' };

Deno.test('free-mode build saves a project and its first version and returns the files', async () => {
  const { handler, db } = handlerWith();

  const { status, events } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT)));

  assertEquals(status, 200);
  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(result.files, PORTFOLIO_FILES);
  assertEquals(result.mode, 'free');

  assertEquals(db.tables.projects.length, 1);
  const project = db.tables.projects[0];
  assertEquals(project.id, result.projectId);
  assertEquals(project.user_id, 'user-1');
  assertEquals(project.mode, 'free');
  assertEquals(project.lead_id ?? null, null);
  assertEquals(project.current_version_id, result.versionId);

  assertEquals(db.tables.project_versions.length, 1);
  const version = db.tables.project_versions[0];
  assertEquals(version.id, result.versionId);
  assertEquals(version.project_id, project.id);
  assertEquals(version.label, 'Original');
  assertEquals(version.files, PORTFOLIO_FILES);
});

function rejected(events: unknown[]) {
  return events.find((e) => (e as { type: string }).type === 'error') as { error: string; detail?: string } | undefined;
}

Deno.test('a file outside src/ is rejected, nothing is saved and the credits are refunded', async () => {
  const files = { ...PORTFOLIO_FILES, 'vite.config.js': 'export default {}' };
  const { handler, db } = handlerWith(fakeDb(), portfolioModel(files));

  const { events } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT)));

  const error = rejected(events);
  assertEquals(error?.error, 'invalid_output');
  assert(error?.detail?.includes('vite.config.js'));
  assertEquals(events.some((e) => e.type === 'result'), false);
  assertEquals(db.tables.projects.length, 0);
  assertEquals(db.tables.project_versions.length, 0);
  assertEquals(db.rpcCalls.map((c) => c.name), ['reserve_credits', 'refund_credits']);
});

Deno.test('an import outside the library whitelist is rejected', async () => {
  const files = { ...PORTFOLIO_FILES, 'src/pages/Work.jsx': `import { Camera } from 'lucide-react';\n${WORK}` };
  const { handler, db } = handlerWith(fakeDb(), portfolioModel(files));

  const { events } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT)));

  const error = rejected(events);
  assertEquals(error?.error, 'invalid_output');
  assert(error?.detail?.includes('lucide-react'));
  assert(error?.detail?.includes('src/pages/Work.jsx'));
  assertEquals(db.tables.projects.length, 0);
  assertEquals(db.rpcCalls.at(-1)?.name, 'refund_credits');
});

Deno.test('credits are reserved up front and settled to the summed usage of every call', async () => {
  // Plan: 1000 in / 500 out. Three files -> three file calls of 2000 in / 3000 out each.
  // input 7000, output 9500 -> (7000 * 1 + 9500 * 5) * 1.1 = 59950 credits.
  const { handler, db } = handlerWith();

  const { events } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT)));

  assertEquals(db.rpcCalls.map((c) => c.name), ['reserve_credits', 'settle_credits']);
  const [reserve, settle] = db.rpcCalls;
  assertEquals(reserve.args.p_user_id, 'user-1');
  // (1500 + 4 * 6000 + (4000 + 4 * 8000) * 5) * 1.1 for a build without chat history
  assertEquals(reserve.args.p_amount, 226050);
  assertEquals(settle.args.p_ledger_id, 'reservation-1');
  assertEquals(settle.args.p_credits, 59950);
  assertEquals(settle.args.p_input_tokens, 7000);
  assertEquals(settle.args.p_output_tokens, 9500);
  assertEquals(events.find((e) => e.type === 'result')?.creditsUsed, 59950);
});

Deno.test('an upstream failure refunds the reservation and arrives as an error event', async () => {
  const model = fakeAnthropic(() => 529);
  const { handler, db } = handlerWith(fakeDb(), model);

  const res = await handler(projectRequest(PORTFOLIO_PROMPT));
  const { status, events } = await readResponse(res);

  assertEquals(status, 200); // the stream had started
  assert(rejected(events));
  assertEquals(db.rpcCalls.map((c) => c.name), ['reserve_credits', 'refund_credits']);
  assertEquals(db.tables.projects.length, 0);
});

Deno.test('too few credits answers 402 as plain JSON before any AI call', async () => {
  const { handler, db, model } = handlerWith(fakeDb({ balance: 1000 }));

  const { status, json } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT)));

  assertEquals(status, 402);
  assertEquals(json.error, 'insufficient_credits');
  assertEquals(json.estimate, 226050);
  assertEquals(model.requests.length, 0);
  assertEquals(db.rpcCalls.length, 0);
});

Deno.test('invalid input answers 400 and a rate-limited caller 429, both plain JSON', async () => {
  const { handler } = handlerWith();
  const bad = await readResponse(await handler(projectRequest({ prompt: '' })));
  assertEquals(bad.status, 400);
  assertEquals(bad.json.error, 'invalid_input');

  const db = fakeDb();
  const limited = createHandler({
    supabase: db.client,
    anthropicFetch: portfolioModel().fetch,
    apiKey: 'test-key',
    rateLimit: () => Promise.resolve(new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'Content-Type': 'application/json' } })),
  });
  const res = await readResponse(await limited(projectRequest(PORTFOLIO_PROMPT)));
  assertEquals(res.status, 429);
  assertEquals(db.rpcCalls.length, 0);
});

Deno.test('a request without a valid token answers 401', async () => {
  const { handler } = handlerWith();
  const { status } = await readResponse(await handler(projectRequest(PORTFOLIO_PROMPT, 'bad-token')));
  assertEquals(status, 401);
});

// ── Repair (ticket 04) ──────────────────────────────────────────────────────

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function seedProject(db: ReturnType<typeof fakeDb>, files: Record<string, string>, owner = 'user-1') {
  db.tables.projects.push({ id: PROJECT_ID, user_id: owner, mode: 'free', title: 'Anna Berg Photography', session_id: 'session-1', current_version_id: 'version-0' });
  db.tables.project_versions.push({ id: 'version-0', project_id: PROJECT_ID, user_id: owner, files, label: 'Original' });
}

const BROKEN_WORK = 'export default function Work() { return <h1>Selected work</h1>; ';
const FIXED_WORK = 'export default function Work() { return <h1>Selected work, fixed</h1>; }';
const REPAIR_ERRORS = [{ file: 'src/pages/Work.jsx', line: 1, column: 60, message: 'Unexpected token' }];

Deno.test('a repair request rewrites only the files named in the errors and saves a new version', async () => {
  const db = fakeDb();
  seedProject(db, { ...PORTFOLIO_FILES, 'src/pages/Work.jsx': BROKEN_WORK });
  // The model also "rewrites" Home.jsx; that file had no error, so it must stay as it was.
  const model = fakeAnthropic((): CannedCall => ({
    text: writtenFiles({ 'src/pages/Work.jsx': FIXED_WORK, 'src/pages/Home.jsx': 'export default () => null;' }),
    input: 4000, output: 600,
  }));
  const { handler } = handlerWith(db, model);

  const { status, events } = await readResponse(await handler(projectRequest({
    projectId: PROJECT_ID, repair: { errors: REPAIR_ERRORS },
  })));

  assertEquals(status, 200);
  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(result.projectId, PROJECT_ID);
  assertEquals(result.files, { ...PORTFOLIO_FILES, 'src/pages/Work.jsx': FIXED_WORK });

  assertEquals(db.tables.project_versions.length, 2);
  const repaired = db.tables.project_versions.find((v) => v.id === result.versionId)!;
  assertEquals(repaired.files, result.files);
  assertEquals(repaired.project_id, PROJECT_ID);
  assertEquals(db.tables.projects[0].current_version_id, result.versionId);
  // The original version is untouched.
  assertEquals(db.tables.project_versions[0].files['src/pages/Work.jsx'], BROKEN_WORK);

  // Reserved and settled like an edit: 4000 in / 600 out -> (4000 + 3000) * 1.1 = 7700.
  assertEquals(db.rpcCalls.map((c) => c.name), ['reserve_credits', 'settle_credits']);
  assertEquals(db.rpcCalls[0].args.p_action, 'edit');
  assertEquals(db.rpcCalls[1].args.p_credits, 7700);
});

Deno.test('a repair request for another user\'s project answers 404 before any AI call', async () => {
  const db = fakeDb();
  seedProject(db, PORTFOLIO_FILES, 'someone-else');
  const { handler, model } = handlerWith(db);

  const { status } = await readResponse(await handler(projectRequest({
    projectId: PROJECT_ID, repair: { errors: REPAIR_ERRORS },
  })));

  assertEquals(status, 404);
  assertEquals(model.requests.length, 0);
  assertEquals(db.rpcCalls.length, 0);
});

// ── Brief options reach the build (ticket 05) ───────────────────────────────

import presets from '../_shared/style-presets.json' with { type: 'json' };

// Everything the model is told for the build: the plan call and every file call.
async function buildRequests(options: Record<string, unknown>, prompt = PORTFOLIO_PROMPT.prompt): Promise<string[]> {
  const { handler, model } = handlerWith();
  const { events } = await readResponse(await handler(projectRequest({ prompt, options })));
  assert(events.some((e) => e.type === 'result'), `build failed: ${JSON.stringify(events)}`);
  return model.requests.map((r) => `${r.system}\n${JSON.stringify(r.messages)}`);
}

function presetNamesIn(text: string): string[] {
  return presets.map((p) => p.name).filter((name) => text.includes(name));
}

Deno.test('a chosen style preset is used, even when the message also describes a style', async () => {
  const chosen = presets[1];
  const requests = await buildRequests({ styleId: chosen.id, styleText: 'dark and moody, neon accents' });
  for (const text of requests) {
    assertEquals(presetNamesIn(text), [chosen.name]);
    assertEquals(text.includes('dark and moody, neon accents'), false);
  }
});

Deno.test('a style described in the message wins over a random preset', async () => {
  const requests = await buildRequests({ styleText: 'dark and moody, neon accents' });
  for (const text of requests) {
    assert(text.includes('dark and moody, neon accents'));
    assertEquals(presetNamesIn(text), []);
  }
});

Deno.test('without a chosen or described style, one preset is picked as a starting point', async () => {
  const requests = await buildRequests({});
  const names = presetNamesIn(requests[0]);
  assertEquals(names.length, 1);
  for (const text of requests) assertEquals(presetNamesIn(text), names);
});

Deno.test('brand colour, tone, sections, language and the site type fields reach every call', async () => {
  const requests = await buildRequests({
    brandColor: '#c2410c',
    tone: 'playful',
    sections: ['faq', 'pricing'],
    language: 'sv',
    siteType: 'portfolio',
    details: { name: 'Anna Berg', profession: 'Architectural photographer', projects: 'Kista Tower; Lund library', contact: 'anna@example.com' },
  });
  for (const text of requests) {
    for (const expected of ['#c2410c', 'Playful', 'FAQ', 'Pricing', 'Swedish', 'portfolio', 'Architectural photographer', 'Kista Tower; Lund library', 'anna@example.com']) {
      assert(text.includes(expected), `missing "${expected}"`);
    }
  }
});

const LEAD_ID = '22222222-2222-4222-8222-222222222222';

// The locked marketing-site order must reach the model in this order (spec, Q5/Q6).
function assertLockedOrder(text: string) {
  const at = ['hero', 'trust', 'services', 'testimonial', 'CTA', 'footer'].map((w) => text.indexOf(w));
  assert(at.every((i) => i >= 0), `missing a locked section: ${at}`);
  assert(at.every((i, k) => k === 0 || i > at[k - 1]), `sections out of order: ${at}`);
}

Deno.test('a build with a leadId runs in business mode with the locked sections and stores the lead', async () => {
  const db = fakeDb();
  db.tables.leads = [{ id: LEAD_ID, user_id: 'user-1', name: 'Blue Leaf Coffee' }];
  const { handler, model } = handlerWith(db);

  const { events } = await readResponse(await handler(projectRequest({ prompt: 'Website for Blue Leaf Coffee', leadId: LEAD_ID })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(result.mode, 'business');
  const project = db.tables.projects[0];
  assertEquals(project.mode, 'business');
  assertEquals(project.lead_id, LEAD_ID);
  assertEquals(db.tables.chat_sessions[0].lead_id, LEAD_ID);
  assertLockedOrder(JSON.stringify(model.requests[0].system));
});

Deno.test("a leadId that is not the caller's lead is a 404 before any credits or AI call", async () => {
  const db = fakeDb();
  db.tables.leads = [{ id: LEAD_ID, user_id: 'someone-else' }];
  const { handler, model } = handlerWith(db);

  const { status, json } = await readResponse(await handler(projectRequest({ prompt: 'Website for Blue Leaf Coffee', leadId: LEAD_ID })));

  assertEquals(status, 404);
  assertEquals(json.error, 'lead_not_found');
  assertEquals(model.requests.length, 0);
  assertEquals(db.rpcCalls.length, 0);
  assertEquals(db.tables.projects.length, 0);
});

const HERO_ID = '33333333-3333-4333-8333-333333333331';
const LOGO_ID = '33333333-3333-4333-8333-333333333332';
const FOREIGN_ID = '33333333-3333-4333-8333-333333333333';

function dbWithImages() {
  const db = fakeDb();
  db.tables.site_assets = [
    { id: HERO_ID, user_id: 'user-1', kind: 'asset', role: 'hero', storage_path: 'user-1/hero.webp', width: 1920, height: 1080, created_at: '2026-12-13T10:00:00Z' },
    { id: LOGO_ID, user_id: 'user-1', kind: 'asset', role: 'logo', storage_path: 'user-1/logo.webp', width: 400, height: 400, created_at: '2026-12-13T10:01:00Z' },
    { id: FOREIGN_ID, user_id: 'someone-else', kind: 'asset', role: 'gallery', storage_path: 'someone-else/secret.webp', width: 800, height: 600, created_at: '2026-12-13T10:02:00Z' },
  ];
  return db;
}

const IMAGE_FILES: Record<string, string> = {
  ...PORTFOLIO_FILES,
  'src/pages/Home.jsx': `export default function Home() {
  return <header><img src="{{IMG:logo}}" alt="Logo" /><div style={{ backgroundImage: "url('{{IMG:hero}}')" }}>Anna Berg</div><img src="{{IMG:gallery}}" alt="Invented" /></header>;
}`,
};

Deno.test("uploaded images: placeholders become the caller's own image URLs in the saved files", async () => {
  const db = dbWithImages();
  const { handler, model } = handlerWith(db, portfolioModel(IMAGE_FILES));

  const { events } = await readResponse(await handler(projectRequest({ ...PORTFOLIO_PROMPT, assetIds: [HERO_ID, LOGO_ID, FOREIGN_ID] })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  const home = db.tables.project_versions[0].files['src/pages/Home.jsx'];
  assert(home.includes('<img src="https://storage.test/site-assets/user-1/logo.webp" alt="Logo" />'), home);
  assert(home.includes("url('https://storage.test/site-assets/user-1/hero.webp')"), home);
  assertEquals(home.includes('{{IMG:'), false, home);
  assertEquals(home.includes('alt="Invented"'), false, home);
  assertEquals(result.files['src/pages/Home.jsx'], home);
  // The model saw the caller's own images (512 px) and never the other user's.
  const seen = JSON.stringify(model.requests);
  assert(seen.includes('user-1/hero_512.webp') && seen.includes('user-1/logo_512.webp'), 'own images not shown');
  assertEquals(seen.includes('secret'), false);
});

Deno.test("the reservation includes the caller's own images, not other users'", async () => {
  const db = dbWithImages();
  const { handler } = handlerWith(db, portfolioModel(IMAGE_FILES));

  await readResponse(await handler(projectRequest({ ...PORTFOLIO_PROMPT, assetIds: [HERO_ID, LOGO_ID, FOREIGN_ID] })));

  // 226050 for a build without history, plus 2 own images × 350 tokens × 1.1 margin.
  assertEquals(db.rpcCalls[0], { name: 'reserve_credits', args: { p_user_id: 'user-1', p_amount: 226820, p_action: 'generation' } });
});

// ─── Chat edits (ticket 08) ─────────────────────────────────────────────────

// Call 0 is the classifier; call 1 the edit, answering with file operations.
function editModel(label: string, operations: string, usage = { input: 3000, output: 400 }) {
  return fakeAnthropic((_body, n): CannedCall => n === 0
    ? { text: label, input: 150, output: 3 }
    : { text: operations, input: usage.input, output: usage.output });
}

function editHandler(db: ReturnType<typeof fakeDb>, model: ReturnType<typeof fakeAnthropic>) {
  return createHandler({
    supabase: db.client,
    anthropicFetch: model.fetch,
    apiKey: 'test-key',
    rateLimit: () => Promise.resolve(null),
    model: 'big-model',
    smallModel: 'small-model',
  });
}

const RETITLE_WORK = `<<<EDIT src/pages/Work.jsx>>>
<<<<<<< SEARCH
return <h1>Selected work</h1>;
=======
return <h1>Recent projects</h1>;
>>>>>>> REPLACE
<<<END>>>`;

Deno.test('a small chat edit runs on the small model, changes one file and saves one new version', async () => {
  const db = fakeDb();
  seedProject(db, PORTFOLIO_FILES);
  const model = editModel('EDIT_SMALL', RETITLE_WORK);

  const { events } = await readResponse(await editHandler(db, model)(projectRequest({
    prompt: 'Rename the work heading to Recent projects', projectId: PROJECT_ID,
  })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(model.requests[0].model, 'small-model'); // the classifier
  assertEquals(model.requests[1].model, 'small-model');
  assertEquals(result.files['src/pages/Work.jsx'], WORK.replace('Selected work', 'Recent projects'));
  assertEquals(result.files['src/App.jsx'], APP);
  assertEquals(result.files['src/pages/Home.jsx'], HOME);

  assertEquals(db.tables.projects.length, 1);
  assertEquals(db.tables.project_versions.length, 2);
  const version = db.tables.project_versions.find((v) => v.id === result.versionId)!;
  assertEquals(version.files, result.files);
  assertEquals(version.label, 'Rename the work heading to Recent projects');
  assertEquals(db.tables.projects[0].current_version_id, result.versionId);
});

Deno.test('a large chat edit runs on the main model and can add a page', async () => {
  const db = fakeDb();
  seedProject(db, PORTFOLIO_FILES);
  const ABOUT = 'export default function About() { return <h1>About Anna</h1>; }';
  const ops = `<<<FILE src/pages/About.jsx>>>
${ABOUT}
<<<END>>>
<<<EDIT src/App.jsx>>>
<<<<<<< SEARCH
import Work from './pages/Work.jsx';
=======
import Work from './pages/Work.jsx';
import About from './pages/About.jsx';
>>>>>>> REPLACE
<<<<<<< SEARCH
<Route path="/work" element={<Work />} />
=======
<Route path="/work" element={<Work />} /><Route path="/about" element={<About />} />
>>>>>>> REPLACE
<<<END>>>`;
  const model = editModel('EDIT_LARGE', ops);

  const { events } = await readResponse(await editHandler(db, model)(projectRequest({ prompt: 'Add an about page', projectId: PROJECT_ID })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(model.requests[1].model, 'big-model');
  assertEquals(result.files['src/pages/About.jsx'], ABOUT);
  assert(result.files['src/App.jsx'].includes(`import About from './pages/About.jsx';`));
  assert(result.files['src/App.jsx'].includes('<Route path="/about" element={<About />} />'));
  assertEquals(result.files['src/pages/Home.jsx'], HOME);
  assertEquals(result.files['src/pages/Work.jsx'], WORK);
});

Deno.test('an edit that does not match the files fails with edit_failed, saves nothing and charges only what it used', async () => {
  const db = fakeDb();
  seedProject(db, PORTFOLIO_FILES);
  const model = editModel('EDIT_SMALL', RETITLE_WORK.replace('Selected work', 'A heading that is not there'));

  const { events } = await readResponse(await editHandler(db, model)(projectRequest({ prompt: 'Rename the heading', projectId: PROJECT_ID })));

  const error = rejected(events);
  assertEquals(error?.error, 'edit_failed');
  assert(error?.detail?.includes('src/pages/Work.jsx'), error?.detail);
  assertEquals(db.tables.project_versions.length, 1);
  assertEquals(db.tables.projects[0].current_version_id, 'version-0');
  // Classifier 150 in / 3 out plus edit 3000 in / 400 out: (3150 + 403 × 5) × 1.1 = 5681.5.
  assertEquals(db.rpcCalls.map((c) => c.name), ['reserve_credits', 'settle_credits']);
  assertEquals(db.rpcCalls[1].args.p_credits, 5682);
});

Deno.test('NEW in a chat with a project builds a second project in the same chat', async () => {
  const SESSION_ID = '44444444-4444-4444-8444-444444444444';
  const db = fakeDb();
  db.tables.chat_sessions.push({ id: SESSION_ID, user_id: 'user-1' });
  seedProject(db, PORTFOLIO_FILES);
  const model = fakeAnthropic((_body, n): CannedCall => n === 0
    ? { text: 'NEW', input: 150, output: 3 }
    : n === 1
    ? { text: planFor(PORTFOLIO_FILES), input: 1000, output: 500 }
    : { text: writtenFiles(PORTFOLIO_FILES), input: 2000, output: 3000 });

  const { events } = await readResponse(await editHandler(db, model)(projectRequest({
    prompt: 'Now make a site for my brother, a carpenter', projectId: PROJECT_ID, sessionId: SESSION_ID,
  })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(db.tables.projects.length, 2);
  const second = db.tables.projects.find((p) => p.id === result.projectId)!;
  assert(second.id !== PROJECT_ID);
  assertEquals(second.session_id, SESSION_ID);
  assertEquals(db.tables.projects.find((p) => p.id === PROJECT_ID)!.current_version_id, 'version-0');
});

Deno.test("action 'edit' (Apply changes, a chip) is never turned into a new project", async () => {
  const db = fakeDb();
  seedProject(db, PORTFOLIO_FILES);
  const model = editModel('NEW', RETITLE_WORK);

  const { events } = await readResponse(await editHandler(db, model)(projectRequest({
    prompt: 'Rename the work heading to Recent projects', projectId: PROJECT_ID, action: 'edit',
  })));

  const result = events.find((e) => e.type === 'result');
  assert(result, `no result event: ${JSON.stringify(events)}`);
  assertEquals(result.projectId, PROJECT_ID);
  assertEquals(db.tables.projects.length, 1);
  assertEquals(model.requests[1].model, 'big-model');
});

Deno.test('the edit reservation matches the client pre-flight estimate', async () => {
  const { estimateCredits } = await import('../../../src/lib/credits.js');
  const chars = Object.values(PORTFOLIO_FILES).reduce((n, src) => n + src.length, 0);
  for (const [label, type] of [['EDIT_SMALL', 'projectEditSmall'], ['EDIT_LARGE', 'projectEditLarge']]) {
    const db = fakeDb();
    seedProject(db, PORTFOLIO_FILES);
    await readResponse(await editHandler(db, editModel(label, RETITLE_WORK))(projectRequest({ prompt: 'Change it', projectId: PROJECT_ID })));
    assertEquals(db.rpcCalls[0].args.p_amount, estimateCredits(type, chars), label);
  }
});
