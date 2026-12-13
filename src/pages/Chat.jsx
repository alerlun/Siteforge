import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, isProUser } from '../lib/auth.jsx';
import { supabase } from '../lib/supabase.js';
import { restoreProjectVersion } from '../lib/projectVersions.js';
import ProjectHistory from '../components/ProjectHistory.jsx';
import { callFunction } from '../lib/api.js';
import { downloadHtml } from '../lib/utils.js';
import { getBrowserBundler } from '../lib/bundler/browser.js';
import { estimateCredits, formatCredits, formatCreditsShort, MONTHLY_ALLOWANCE } from '../lib/credits.js';
import SaleModal from '../components/SaleModal.jsx';
import SessionsPanel from '../components/SessionsPanel.jsx';
import { editRequest, optionChanges } from '../lib/optionChanges.js';
import BriefCard from '../components/BriefCard.jsx';
import { ChipCard, ResultChips } from '../components/ResultChips.jsx';
import {
  briefSummary, businessFromMeta, defaultOptions, EXTRA_BUSINESS_KEYS, mergeExtracted, optionsFromSaved, optionsPayload,
} from '../lib/briefOptions.js';
import { extractBrief } from '../lib/extractBrief.js';
import ImagesField from '../components/ImagesField.jsx';
import { ACCEPT_ATTR } from '../lib/siteAssets.js';
import {
  deleteAsset, linkAssetsToSession, listAssets, rejectReason, updateAsset, uploadAsset,
} from '../lib/siteAssets.js';

// generate-site accepts at most 40 history messages of up to 4000 chars each
// (_shared/validation.ts); longer chats send only the most recent ones.
const HISTORY_LIMIT = 40;
const HISTORY_MAX_CHARS = 4000;

// Desktop layout: the chat and preview columns never get narrower than this. Dragging the
// divider past the preview's minimum (by COLLAPSE_OVERSHOOT) folds the preview to the side.
const CHAT_MIN_W = 320;
const PREVIEW_MIN_W = 480;
const DIVIDER_W = 4;
const COLLAPSE_OVERSHOOT = 80;

// Messages typed while a BriefCard is open are `pending`: shown, but not sent as history
// (they go into the build's prompt) and not yet saved.
function historyFor(messages) {
  return messages
    .filter((m) => !m.pending)
    .slice(-HISTORY_LIMIT)
    .map((m) => ({ role: m.role, content: String(m.content ?? '').slice(0, HISTORY_MAX_CHARS) }));
}

// Project engine (generate-project): compiles the project's files in the browser into
// one HTML document for the preview and download. Returns { html } or { errors }.
async function bundleProject(files) {
  const bundler = await getBrowserBundler();
  return bundler.bundle(files);
}

// One line per bundler error, for the failure card.
function describeBuildError(e) {
  const where = e.file ? `${e.file}${e.line ? `:${e.line}` : ''}: ` : '';
  return `${where}${e.message}`;
}

// Folds a generate-project progress event into the project checklist state. Stages only
// move forward; `written` collects the files reported as done.
const PROJECT_STAGES = ['plan', 'files', 'assemble', 'check', 'repair'];
// All source characters of a project (the size of a chat edit's input).
function projectChars(project) {
  return Object.values(project?.files ?? {}).reduce((n, src) => n + src.length, 0);
}

function projectProgressReducer(prev, ev) {
  const base = prev?.mode === 'project' ? prev : { mode: 'project', stage: 'plan', files: [], written: [], pct: 0 };
  const pct = Math.max(base.pct, ev.pct ?? 0);
  if (ev.step === 'files') return { ...base, stage: 'files', files: ev.files ?? base.files, pct };
  // A chat edit (ticket 08): one call instead of a plan and files.
  if (ev.step === 'edit') return { ...base, kind: 'edit', stage: 'files', pct };
  if (ev.step === 'file') return { ...base, written: [...base.written, ...(ev.written ?? [])], pct };
  if (ev.step === 'repair') return { ...base, stage: 'repair', repairFiles: ev.files ?? [], pct: Math.max(base.pct, 90) };
  if (PROJECT_STAGES.indexOf(ev.step) > PROJECT_STAGES.indexOf(base.stage)) return { ...base, stage: ev.step, pct };
  return { ...base, pct };
}

function useMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const fn = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  }, []);
  return mobile;
}

export default function Chat() {
  const { user, profile, refreshProfile, pipeline } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialPrompt = location.state?.prompt ?? '';
  const initialMeta = location.state?.meta ?? null;
  const initialLeadId = location.state?.leadId ?? null;
  // Arrived from Leads → Generate: everything about the business is known, so the chat
  // opens straight to the BriefCard (business info folded, no extract-brief call). If the
  // lead already has a chat, that chat is opened instead once sessions load.
  const fromLead = Boolean(initialLeadId && initialPrompt);

  const isMobile = useMobile();
  const [mobileTab, setMobileTab] = useState('chat');

  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState(null);

  const [messages, setMessages] = useState(() => (
    fromLead ? [{ role: 'user', content: initialPrompt, pending: true }] : []
  ));
  const [input, setInput] = useState(fromLead ? '' : initialPrompt);
  // The brief (generation options), see defaultOptions() in lib/briefOptions.js.
  const [options, setOptions] = useState(() => defaultOptions(initialMeta));
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // The open BriefCard, null when none: { prompt, reading, upfront, building, fromLead }.
  // prompt = every message typed since the card opened; building = hidden while generating;
  // fromLead = opened from Leads (business info starts folded).
  // The chat's uploaded images (site_assets rows + url) and uploads still in flight
  // ({ tempId, name, kind }). Images added in a chat that does not exist yet have no
  // session_id until the first build creates the chat (see runGeneration).
  const [assets, setAssets] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [assetError, setAssetError] = useState('');
  // Bumped whenever another chat is shown, so a slow upload or list lands only in its own.
  const chatGenRef = useRef(0);
  const activeSessionRef = useRef(null);
  activeSessionRef.current = activeSessionId;
  // Image counts for the build estimates (lib/credits.js caps them like the server).
  const imageCounts = {
    assets: assets.filter((x) => x.kind === 'asset').length,
    references: assets.filter((x) => x.kind === 'reference').length,
  };
  // The open result-chip card ('style' | 'business' | 'sections' | 'more'), null when none.
  const [chipCard, setChipCard] = useState(null);
  // extract-brief is deciding whether a message is an edit or a new site.
  const [classifying, setClassifying] = useState(false);
  // The brief of the site on screen while a "new site" card is open (see openBrief).
  const optionsBeforeBriefRef = useRef(null);
  const [brief, setBrief] = useState(() => (fromLead ? {
    prompt: initialPrompt,
    reading: false,
    upfront: EXTRA_BUSINESS_KEYS.filter((k) => String(businessFromMeta(initialMeta)[k] ?? '').trim()),
    building: false,
    fromLead: true,
  } : null));
  // Guards against a slow extract-brief answer landing after the chat changed or a newer
  // message was sent; lastExtractRef = the previous answer (see mergeExtracted).
  const extractReqRef = useRef(0);
  const lastExtractRef = useRef(null);
  // The options the site on screen was built with (null without a site). After reopening
  // a chat this is the saved brief, the closest record available.
  const [builtOptions, setBuiltOptions] = useState(null);
  const [leadId, setLeadId] = useState(initialLeadId);
  const [html, setHtml] = useState('');
  // The project on screen ({ id, versionId, files }), null for a legacy site or none. A
  // chat message with a project on screen is sent as an edit of it (ticket 08); History
  // lists and restores its versions (ticket 09).
  const [shownProject, setShownProject] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [latestSite, setLatestSite] = useState(null);
  const [busy, setBusy] = useState(false);
  // Latest generate-site progress ({ mode, step, done }); null when idle.
  const [progress, setProgress] = useState(null);
  const [limitHit, setLimitHit] = useState(false);
  const [error, setError] = useState('');
  // A project whose current version does not compile, even after the automatic repair:
  // { projectId, sessionId, title, errors }. Shown with a retry button.
  const [projectFailure, setProjectFailure] = useState(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [referralNudge, setReferralNudge] = useState(false);
  const [sidebarW, setSidebarW] = useState(224);
  const [genW, setGenW] = useState(620);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const rowRef = useRef(null);
  const chatColRef = useRef(null);
  const dragWRef = useRef(0);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(null);
  const threadRef = useRef(null);

  const creditBalance = profile?.credit_balance ?? 0;
  const isPro = isProUser(profile);
  const monthlyAllowance = MONTHLY_ALLOWANCE[isPro ? 'pro' : 'free'];
  // With a site on screen the message is usually an edit; the server classifies it and
  // answers 402 if it turns out to be a (more expensive) new build the balance can't cover.
  // Allow-listed users build projects with generate-project: free mode (ticket 03), or
  // business mode when the chat belongs to a lead (ticket 06). Every project-mode message
  // is a new build for now; chat edits of projects come with ticket 08.
  const projectMode = pipeline === 'project';
  const genEstimate = projectMode && shownProject && html
    ? estimateCredits('projectEditSmall', projectChars(shownProject))
    : projectMode
    ? estimateCredits('projectBuild', historyFor(messages).reduce((n, m) => n + m.content.length, 0), imageCounts)
    : html
    ? estimateCredits('edit', html.length)
    : estimateCredits('generation', historyFor(messages).reduce((n, m) => n + m.content.length, 0), imageCounts);
  const planLabel = isPro ? '[PRO]' : '[FREE]';

  // Load sessions on mount.
  const loadSessions = useCallback(async () => {
    if (!user?.id) return;
    setSessionsLoading(true);
    const { data, error: err } = await supabase
      .from('chat_sessions')
      .select('id, title, lead_id, created_at, updated_at')
      .order('updated_at', { ascending: false });
    setSessionsLoading(false);
    if (err) {
      console.error(err);
      return;
    }
    setSessions(data ?? []);
  }, [user?.id]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  // Render the AI-generated site through a blob: URL rather than srcDoc. Two reasons:
  // (1) A blob document does NOT inherit the app's Content-Security-Policy, so generated
  //     sites can freely use their own inline scripts, fonts, and external images.
  // (2) Combined with a sandbox that omits `allow-same-origin`, the preview runs in an
  //     opaque origin and cannot read the parent's localStorage — where the Supabase
  //     session token lives. This stops generated/edited HTML from exfiltrating the
  //     user's auth token (XSS / token theft). The URL is revoked when html changes.
  useEffect(() => {
    if (!html) { setPreviewUrl(''); setFullscreen(false); return; }
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [html]);

  // Pick the default session once sessions load.
  // - Arrived from a lead: open that lead's existing chat if one exists;
  //   otherwise leave activeSessionId null so the first generate creates one
  //   tied to the lead — never hijack an unrelated recent chat.
  // - Arrived plain: open the most recent session.
  useEffect(() => {
    if (sessionsLoading) return;
    if (activeSessionId) return;
    if (sessions.length === 0) return;
    if (initialLeadId) {
      const match = sessions.find((s) => s.lead_id === initialLeadId);
      if (match) selectSession(match.id);
      return;
    }
    selectSession(sessions[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsLoading, sessions]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, busy]);

  function closeBrief() {
    extractReqRef.current += 1;
    lastExtractRef.current = null;
    optionsBeforeBriefRef.current = null;
    setBrief(null);
    setChipCard(null);
  }

  // Result chips. Options edited in a chip card are only a draft: closing the card or
  // opening another one puts back what the site on screen was built with.
  function revertToBuilt() {
    if (!builtOptions) return;
    optionsRef.current = builtOptions;
    setOptions(builtOptions);
  }
  function openChip(id) {
    revertToBuilt();
    setChipCard(id);
  }
  async function applyChip(changes) {
    const ok = changes.rebuild
      ? await runGeneration(changes.rebuildReason, { action: 'build', estimate: rebuildEstimate })
      : await runGeneration(editRequest(changes.edits), { action: 'edit', estimate: applyEstimate });
    if (ok) setChipCard(null);
  }

  async function selectSession(id) {
    selectingRef.current = id;
    closeBrief();
    const sessionLeadId = sessions.find((s) => s.id === id)?.lead_id ?? null;
    setActiveSessionId(id);
    setLeadId(sessionLeadId);
    setMessages([]);
    setHtml('');
    setShownProject(null);
    setLatestSite(null);
    setError('');
    setProjectFailure(null);
    setLimitHit(false);
    // Start from defaults so one chat's options never show up in another; a lead's own
    // chat starts from the lead's details.
    setOptions(defaultOptions(sessionLeadId && sessionLeadId === initialLeadId ? initialMeta : null));
    setBuiltOptions(null);
    resetImages();
    if (!id) return;
    const [{ data: msgs }, { data: sites }, { data: sessionRow }, chatAssets] = await Promise.all([
      supabase.from('chat_messages').select('*').eq('session_id', id).order('created_at'),
      supabase.from('generated_sites').select('*').eq('session_id', id).order('created_at', { ascending: false }).limit(1),
      supabase.from('chat_sessions').select('options').eq('id', id).maybeSingle(),
      listAssets(id),
    ]);
    // Another chat was picked while this one loaded.
    if (selectingRef.current !== id) return;
    setMessages(
      (msgs ?? []).map((m) => ({ role: m.role, content: m.content, siteId: m.site_id })),
    );
    const site = sites?.[0];
    // The newest message that produced something decides what the preview shows: a
    // project version (project engine) or the legacy site.
    const lastBuilt = [...(msgs ?? [])].reverse().find((m) => m.site_id || m.project_version_id);
    if (lastBuilt?.project_version_id) {
      // The project's current version (a repair or restore may be newer than the message).
      const { data: proj } = await supabase.from('projects').select('current_version_id')
        .eq('id', lastBuilt.project_id).maybeSingle();
      const { data: version } = await supabase.from('project_versions').select('files')
        .eq('id', proj?.current_version_id ?? lastBuilt.project_version_id).maybeSingle();
      if (version?.files) {
        const out = await bundleProject(version.files).catch((e) => ({ errors: [{ message: e.message }] }));
        if (selectingRef.current === id) {
          setShownProject({ id: lastBuilt.project_id, versionId: proj?.current_version_id ?? lastBuilt.project_version_id, files: version.files });
          if (out.html) setHtml(out.html);
          else setProjectFailure({ projectId: lastBuilt.project_id, sessionId: id, title: null, errors: out.errors });
        }
      }
    } else if (site) {
      setLatestSite(site);
      setHtml(site.html_output ?? '');
    }
    let loaded = null;
    if (sessionRow?.options) {
      loaded = optionsFromSaved(sessionRow.options);
    } else if (site) {
      // Chats from before options were saved: fall back to the site's business fields.
      loaded = defaultOptions({
        businessName: site.business_name,
        businessType: site.business_type,
        clientLocation: site.client_location,
      });
    }
    if (loaded) setOptions(loaded);
    if (site) setBuiltOptions(loaded);
    setAssets(chatAssets);
  }

  // ── Uploaded images ──
  function resetImages() {
    chatGenRef.current += 1;
    setAssets([]);
    setUploads([]);
    setAssetError('');
  }

  async function addImages(files, kind) {
    setAssetError('');
    const problems = [];
    const ok = [];
    for (const file of files) {
      const why = rejectReason(file);
      if (why) problems.push(why); else ok.push(file);
    }
    if (problems.length) setAssetError(problems.join(' '));
    const gen = chatGenRef.current;
    await Promise.all(ok.map(async (file) => {
      const tempId = crypto.randomUUID();
      setUploads((prev) => [...prev, { tempId, name: file.name, kind }]);
      try {
        let row = await uploadAsset({ file, userId: user.id, sessionId: activeSessionRef.current, kind });
        // The first build created the chat while this was uploading: attach it now.
        if (!row.session_id && activeSessionRef.current && gen === chatGenRef.current) {
          await linkAssetsToSession([row.id], activeSessionRef.current);
          row = { ...row, session_id: activeSessionRef.current };
        }
        if (gen === chatGenRef.current) setAssets((prev) => [...prev, row]);
      } catch (err) {
        if (gen === chatGenRef.current) setAssetError((prev) => [prev, err.message].filter(Boolean).join(' '));
      } finally {
        setUploads((prev) => prev.filter((u) => u.tempId !== tempId));
      }
    }));
  }

  async function changeImage(asset, patch) {
    try {
      const row = await updateAsset(asset.id, patch);
      setAssets((prev) => prev.map((a) => (a.id === row.id ? row : a)));
    } catch (err) {
      setAssetError(err.message);
    }
  }

  async function removeImage(asset) {
    try {
      await deleteAsset(asset);
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
    } catch (err) {
      setAssetError(err.message);
    }
  }

  // The brief is saved to the chat when a generation that used it succeeds (runGeneration),
  // not on every keystroke.
  const selectingRef = useRef(null);
  function changeOptions(next) {
    setOptions(next);
  }

  function newSession() {
    setBuiltOptions(null);
    selectingRef.current = null;
    closeBrief();
    setActiveSessionId(null);
    setLeadId(null);
    setMessages([]);
    setHtml('');
    setShownProject(null);
    setLatestSite(null);
    setError('');
    setLimitHit(false);
    // A new chat starts empty: the lead the page was opened with belongs to that lead's
    // own chat, not to every chat started afterwards.
    setOptions(defaultOptions(null));
    resetImages();
  }

  async function deleteSession(id) {
    const { error: delErr } = await supabase.from('chat_sessions').delete().eq('id', id);
    if (delErr) {
      setError(`Could not delete the chat: ${delErr.message}`);
      return;
    }
    if (id === activeSessionId) {
      setActiveSessionId(null);
      // The chat's images are kept in Storage (session_id set null), just not shown.
      resetImages();
      setMessages([]);
      setHtml('');
      setShownProject(null);
      setLatestSite(null);
    }
    loadSessions();
  }

  async function onSubmit(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy || classifying) return;
    // Typing instead of using an open chip card: drop that card's draft.
    if (chipCard) openChip(null);
    // Without a site on screen every message describes the site to build, and a message
    // sent while a card is open adds to that card: show / update the card.
    if (!html || brief) {
      openBrief(text);
      return;
    }
    // A site is on screen: extract-brief decides between an edit and a new site.
    setError('');
    setClassifying(true);
    const req = ++extractReqRef.current;
    const answer = await extractBrief(text, { hasSite: true });
    setClassifying(false);
    if (req !== extractReqRef.current) return; // the chat changed meanwhile
    if (answer?.intent === 'new') {
      openBrief(text, { answer, fresh: true });
      return;
    }
    // Edit, or no answer: sent straight as an edit. Without an answer the server's own
    // classifier decides (action null), as before.
    runGeneration(text, {
      action: answer ? 'edit' : undefined,
      estimate: answer ? applyEstimate : genEstimate,
      clearInput: true,
    });
  }

  // Shows the message, opens (or updates) the BriefCard and fills it from extract-brief.
  // A message sent while the card is open adds to the same brief ("actually it's in Malmö").
  // fresh: a new site while another is on screen: start from an empty brief (the old one
  // is kept, to restore if the user says it was an edit after all).
  // known: an extract-brief answer already fetched for this text (no second call).
  async function openBrief(text, { answer: known = null, fresh = false } = {}) {
    setError('');
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text, pending: true }]);
    if (fresh) {
      optionsBeforeBriefRef.current = optionsRef.current;
      lastExtractRef.current = null;
      optionsRef.current = defaultOptions(null);
      setOptions(optionsRef.current);
    }
    const prompt = brief && !fresh ? `${brief.prompt}\n${text}` : text;
    setBrief((b) => ({
      upfront: [],
      building: false,
      ...(fresh ? {} : b),
      prompt,
      reading: !known,
      fresh: fresh || Boolean(b?.fresh),
    }));
    const req = ++extractReqRef.current;
    // Inside the card the text always describes the new site: read it as such.
    const answer = known ?? await extractBrief(prompt);
    if (req !== extractReqRef.current) return; // chat changed or a newer message was sent
    // Site type, its fields and a described style are for the project engine only; the
    // HTML engine's brief stays business-only, as before. A lead's chat is always a
    // business site, so it keeps only the described style.
    const usable = !answer ? answer
      : !projectMode ? { ...answer, siteType: null, details: {}, style: null }
      : leadId ? { ...answer, siteType: null, details: {} }
      : answer;
    const merged = mergeExtracted(optionsRef.current, usable, lastExtractRef.current);
    if (usable) lastExtractRef.current = usable;
    setOptions(merged);
    const found = EXTRA_BUSINESS_KEYS.filter((k) => String(merged.business[k] ?? '').trim());
    setBrief((b) => (b ? { ...b, reading: false, upfront: [...new Set([...b.upfront, ...found])] } : b));
  }

  async function buildFromBrief() {
    if (!brief || busy) return;
    extractReqRef.current += 1; // a late extract answer must not change what was built
    setBrief((b) => ({ ...b, reading: false, building: true }));
    const ok = await runGeneration(brief.prompt, { action: 'build', estimate: rebuildEstimate, shown: true });
    if (ok) {
      optionsBeforeBriefRef.current = null;
      lastExtractRef.current = null;
      setBrief(null);
    } else {
      // Not enough credits or the build failed: bring the card back to try again.
      setBrief((b) => (b ? { ...b, building: false } : b));
    }
  }

  // "Not a new site": the card was opened for a message that was really an edit of the
  // site on screen. Restore that site's brief and send the text as an edit.
  async function applyBriefAsEdit() {
    if (!brief || busy) return;
    extractReqRef.current += 1;
    const restore = optionsBeforeBriefRef.current;
    if (restore) {
      optionsRef.current = restore;
      setOptions(restore);
    }
    setBrief((b) => ({ ...b, reading: false, building: true }));
    const ok = await runGeneration(brief.prompt, { action: 'edit', estimate: applyEstimate, shown: true });
    if (ok) {
      optionsBeforeBriefRef.current = null;
      lastExtractRef.current = null;
      setBrief(null);
    } else {
      setBrief((b) => (b ? { ...b, building: false } : b));
    }
  }

  // Project engine: compiles a generate-project result in the browser. If the bundler
  // reports errors, sends them back once as a repair (the engine rewrites only the failing
  // files and saves a new version). Returns { html, project } on success, or
  // { project, failure } when the project still does not compile.
  async function compileWithRepair(project, { autoRepair = true } = {}) {
    setProgress((prev) => projectProgressReducer(prev, { step: 'check', pct: 96 }));
    const out = await bundleProject(project.files);
    if (out.html) return { html: out.html, project };
    const failure = { projectId: project.projectId, sessionId: project.sessionId, title: project.title, errors: out.errors };
    if (!autoRepair) return { project, failure };
    try {
      const fixed = await callFunction('generate-project', {
        projectId: project.projectId,
        repair: { errors: out.errors.slice(0, 20) },
      }, { onEvent: (ev) => setProgress((prev) => projectProgressReducer(prev, ev)) });
      const again = await bundleProject(fixed.files);
      if (again.html) return { html: again.html, project: fixed };
      return { project: fixed, failure: { ...failure, errors: again.errors } };
    } catch (err) {
      const reason = err.status === 402 ? 'Not enough credits to fix it automatically.' : (err.data?.detail || err.message);
      return { project, failure: { ...failure, repairError: reason } };
    }
  }

  // History → Restore: adds a copy of the old version as the newest one and shows it.
  // Free (no AI). The chat gets a note pointing at the restored version.
  async function restoreVersion(versionId) {
    const project = shownProject;
    if (!project || busy) return;
    setError('');
    const restored = await restoreProjectVersion(supabase, { projectId: project.id, versionId, userId: user.id });
    const out = await bundleProject(restored.files).catch((e) => ({ errors: [{ message: e.message }] }));
    setShownProject({ id: project.id, versionId: restored.versionId, files: restored.files });
    if (out.html) {
      setHtml(out.html);
      setProjectFailure(null);
    } else {
      setHtml('');
      setProjectFailure({ projectId: project.id, sessionId: activeSessionId, title: null, errors: out.errors });
    }
    const content = `${restored.label}.`;
    setMessages((prev) => [...prev, { role: 'assistant', content }]);
    if (activeSessionId) {
      const { error: saveErr } = await supabase.from('chat_messages').insert({
        session_id: activeSessionId, user_id: user.id, role: 'assistant', content,
        project_id: project.id, project_version_id: restored.versionId,
      });
      if (saveErr) console.error('[chat] message not saved', saveErr);
    }
  }

  // Retry button on the failure card: one more repair of the current version.
  async function retryProjectRepair() {
    const failure = projectFailure;
    if (!failure || busy) return;
    setError('');
    setBusy(true);
    setProgress({ mode: 'project', stage: 'repair', files: [], written: [], repairFiles: [], pct: 90 });
    try {
      const fixed = await callFunction('generate-project', {
        projectId: failure.projectId,
        repair: { errors: failure.errors.slice(0, 20) },
      }, { onEvent: (ev) => setProgress((prev) => projectProgressReducer(prev, ev)) });
      const out = await bundleProject(fixed.files);
      const sessionToUse = fixed.sessionId ?? activeSessionId;
      const content = out.html ? 'Fixed the build.' : 'Tried to fix the build, but it still does not compile.';
      if (sessionToUse) {
        const { error: saveErr } = await supabase.from('chat_messages').insert({
          session_id: sessionToUse, user_id: user.id, role: 'assistant', content,
          project_id: fixed.projectId, project_version_id: fixed.versionId,
        });
        if (saveErr) console.error('[chat] message not saved', saveErr);
      }
      setMessages((prev) => [...prev, { role: 'assistant', content }]);
      setShownProject({ id: fixed.projectId, versionId: fixed.versionId, files: fixed.files });
      if (out.html) {
        setHtml(out.html);
        setProjectFailure(null);
        if (isMobile) setMobileTab('preview');
      } else {
        setProjectFailure({ ...failure, errors: out.errors, repairError: null });
      }
    } catch (err) {
      if (err.status === 402) setLimitHit(true);
      setProjectFailure({ ...failure, repairError: err.status === 402 ? 'Not enough credits.' : (err.data?.detail || err.message) });
    } finally {
      setBusy(false);
      setProgress(null);
      refreshProfile();
    }
  }

  // action: undefined = the server decides edit vs build; 'edit' = Apply changes;
  // 'build' = Rebuild / BriefCard Build. estimate = the credit pre-flight for that action.
  // shown: the user's text is already in the thread as pending messages (BriefCard);
  // they are saved as one message only once the generation succeeds.
  // Returns true when a site came back.
  async function runGeneration(userContent, { action, estimate, clearInput = false, shown = false } = {}) {
    if (busy) return false;
    setError('');
    setProjectFailure(null);
    setLimitHit(false);
    // Project engine: with a project on screen anything but a build is an edit of it (the
    // server's classifier picks small, large or new; the small estimate is the pre-flight).
    const editProject = projectMode && action !== 'build' && shownProject ? shownProject : null;
    if (projectMode) {
      estimate = editProject
        ? estimateCredits('projectEditSmall', projectChars(editProject))
        : estimateCredits('projectBuild', historyFor(messages).reduce((n, m) => n + m.content.length, 0), imageCounts);
    }
    if (creditBalance < estimate) {
      setLimitHit(true);
      return false;
    }
    const userMsg = { role: 'user', content: userContent };
    const history = historyFor(messages);
    // optionsRef, not options: a chip draft reverted in this same event (openChip(null))
    // has not re-rendered yet.
    const sentOptions = optionsRef.current;
    if (!shown) setMessages((prev) => [...prev, userMsg]);
    if (clearInput) setInput('');
    setProgress(null);
    setBusy(true);

    // Persist the user message immediately (will get a session_id once function returns).
    // A failed history write does not stop the generation; the user is told afterwards.
    let historySaveFailed = false;
    const noteSave = ({ error: saveErr }) => {
      if (saveErr) {
        historySaveFailed = true;
        console.error('[chat] message not saved', saveErr);
      }
    };
    let userMsgRow = null;
    if (activeSessionId && !shown) {
      const res = await supabase
        .from('chat_messages')
        .insert({ session_id: activeSessionId, user_id: user.id, role: 'user', content: userContent })
        .select()
        .single();
      noteSave(res);
      userMsgRow = res.data;
    }

    try {
      const opts = optionsPayload(sentOptions);
      const business = opts?.business;
      const data = projectMode ? await (async () => {
        const res = await callFunction('generate-project', {
          prompt: userContent,
          options: opts,
          history,
          sessionId: activeSessionId,
          leadId,
          // The chat's uploaded images; the server keeps only the caller's own.
          assetIds: assets.map((a) => a.id),
          projectId: editProject?.id ?? null,
          action: editProject ? (action ?? null) : 'build',
        }, { onEvent: (ev) => setProgress((prev) => projectProgressReducer(prev, ev)) });
        const built = await compileWithRepair(res);
        return { sessionId: res.sessionId, site: null, edited: Boolean(res.edited), html: built.html ?? '', project: built.project, failure: built.failure };
      })() : await callFunction('generate-site', {
        prompt: userContent,
        options: opts,
        action: action ?? null,
        // The chat's uploaded images; the server keeps only the caller's own and caps them.
        assetIds: assets.map((a) => a.id),
        // Legacy fields, kept so an older deployed generate-site still gets the basics.
        businessName: business?.name ?? null,
        businessType: business?.type ?? null,
        clientLocation: business?.location ?? null,
        history,
        sessionId: activeSessionId,
        leadId,
        currentHtml: html || null,
      }, {
        // Only the first event carries `mode`; keep it for the later ones.
        // The server's pct is ignored: the bar shows perceived progress (GenerationProgress).
        // A `retry` step restarts the build list from `concept` and bumps `attempt`,
        // which remounts GenerationProgress so its bar starts over.
        onEvent: (ev) => setProgress((prev) => {
          const mode = ev.mode ?? prev?.mode;
          const attempt = prev?.attempt ?? 0;
          if (ev.step === 'retry') return { mode, step: 'concept', attempt: attempt + 1 };
          return { mode, step: ev.step, attempt };
        }),
      });

      // Let the bar rush to 100 % before the site replaces it.
      setProgress((prev) => (prev ? { ...prev, done: true } : prev));
      await new Promise((r) => setTimeout(r, 900));

      const newSessionId = data.sessionId;
      const site = data.site;
      const reviewedNote = data.reviewed ? ' (reviewed)' : '';
      const assistantContent = data.project
        ? data.edited
          ? data.failure ? 'Updated the site, but it does not compile yet.' : 'Updated the site.'
          : data.failure
          ? `Built "${data.project.title || 'your site'}", but it does not compile yet.`
          : `Built "${data.project.title || 'your site'}".`
        : data.edited
        ? `Updated the site${reviewedNote}.`
        : site?.business_name
          ? `Generated site for "${site.business_name}"${reviewedNote}.`
          : `Generated site${reviewedNote}.`;

      // Backfill session linkage if it was just created server-side.
      const sessionToUse = newSessionId ?? activeSessionId;
      if (newSessionId && newSessionId !== activeSessionId) setActiveSessionId(newSessionId);
      if (userMsgRow) {
        if (newSessionId && newSessionId !== activeSessionId) {
          noteSave(await supabase
            .from('chat_messages')
            .update({ session_id: newSessionId })
            .eq('id', userMsgRow.id));
        }
      } else if (sessionToUse) {
        // New chat, or a BriefCard build (its message is saved only now).
        noteSave(await supabase
          .from('chat_messages')
          .insert({ session_id: sessionToUse, user_id: user.id, role: 'user', content: userContent }));
      }
      if (shown) setMessages((prev) => prev.map((m) => (m.pending ? { ...m, pending: false } : m)));

      // Images added before the chat existed belong to it from now on.
      const unlinked = assets.filter((a) => !a.session_id).map((a) => a.id);
      if (sessionToUse && unlinked.length) {
        await linkAssetsToSession(unlinked, sessionToUse);
        setAssets((prev) => prev.map((a) => (a.session_id ? a : { ...a, session_id: sessionToUse })));
      }

      // A build from the card or an option change: remember the brief with the chat.
      if (action && sessionToUse) {
        const { error: optErr } = await supabase
          .from('chat_sessions')
          .update({ options: optionsPayload(sentOptions) })
          .eq('id', sessionToUse);
        if (optErr) console.error('[chat] options not saved', optErr);
      }

      if (sessionToUse) {
        noteSave(await supabase.from('chat_messages').insert({
          session_id: sessionToUse,
          user_id: user.id,
          role: 'assistant',
          content: assistantContent,
          site_id: site?.id ?? null,
          project_id: data.project?.projectId ?? null,
          project_version_id: data.project?.versionId ?? null,
        }));
      }
      if (historySaveFailed) {
        setError('The site was saved, but this exchange could not be added to the chat history.');
      }

      setHtml(data.html);
      setShownProject(data.project ? { id: data.project.projectId, versionId: data.project.versionId, files: data.project.files } : null);
      setProjectFailure(data.failure ?? null);
      setLatestSite(site);
      // A build uses every option; an edit (chip or typed) was sent with these options.
      // Without an action the server chose, and a server-side edit changes no option.
      if (!data.edited || action === 'edit') setBuiltOptions(sentOptions);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: assistantContent, siteId: site?.id },
      ]);
      await refreshProfile();
      loadSessions();

      // Show referral nudge once per session after first generation.
      setReferralNudge(true);

      // On mobile, jump to preview after generation completes.
      if (isMobile && data.html) setMobileTab('preview');
      return true;
    } catch (err) {
      // The server may have charged or refunded credits before the error; re-read the balance.
      refreshProfile();
      if (err.status === 402) {
        setLimitHit(true);
      } else {
        const detail = err.data?.detail;
        setError(detail ? `${err.message}: ${detail}` : (err.message || 'Generation failed.'));
      }
      return false;
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const businessForFile = latestSite?.business_name || options.business?.name || 'site';

  const hasSite = Boolean(html);
  const chipChanges = chipCard ? optionChanges(builtOptions ?? defaultOptions(null), options) : null;
  const rebuildEstimate = projectMode
    ? estimateCredits('projectBuild', historyFor(messages).reduce((n, m) => n + m.content.length, 0), imageCounts)
    : estimateCredits('generation', historyFor(messages).reduce((n, m) => n + m.content.length, 0), imageCounts);
  const applyEstimate = projectMode && shownProject
    ? estimateCredits('projectEditSmall', projectChars(shownProject))
    : estimateCredits('edit', html.length);

  // Divider drag: the chat column follows the pointer up to the preview's minimum width;
  // dragging on past that folds the preview into the strip at the side.
  function startChatResize() {
    dragWRef.current = chatColRef.current?.getBoundingClientRect().width ?? genW;
  }
  function dragChatResize(dx) {
    dragWRef.current += dx;
    const rowW = rowRef.current?.clientWidth ?? window.innerWidth;
    const max = rowW - PREVIEW_MIN_W - DIVIDER_W;
    if (dragWRef.current > max + COLLAPSE_OVERSHOOT) {
      setPreviewCollapsed(true);
      return;
    }
    setGenW(clamp(dragWRef.current, CHAT_MIN_W, Math.max(CHAT_MIN_W, max)));
  }
  function openPreview() {
    const rowW = rowRef.current?.clientWidth ?? window.innerWidth;
    // No room for both columns: show the site in the fullscreen overlay instead.
    if (rowW < CHAT_MIN_W + PREVIEW_MIN_W + DIVIDER_W) {
      openFullscreen();
      return;
    }
    setGenW((w) => clamp(w, CHAT_MIN_W, Math.max(CHAT_MIN_W, rowW - PREVIEW_MIN_W - DIVIDER_W)));
    setPreviewCollapsed(false);
  }

  // Too narrow for both columns (small window, wide sessions sidebar): fold the preview.
  useEffect(() => {
    const el = rowRef.current;
    if (!el || isMobile || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width < CHAT_MIN_W + PREVIEW_MIN_W + DIVIDER_W) setPreviewCollapsed(true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobile]);

  const ownImagesField = (
    <ImagesField
      kind="asset"
      title="your images"
      hint="Logo or photos of the business: drop here or click (JPG, PNG, WebP · max 10 MB)"
      assets={assets}
      uploads={uploads}
      onAdd={addImages}
      onUpdate={changeImage}
      onRemove={removeImage}
      disabled={busy}
    />
  );
  const inspirationField = (
    <ImagesField
      kind="reference"
      title="inspiration"
      hint="Screenshots or sites you like: used for layout and mood only, never shown on the site"
      assets={assets}
      uploads={uploads}
      onAdd={addImages}
      onUpdate={changeImage}
      onRemove={removeImage}
      disabled={busy}
    />
  );
  // The Attach button and Ctrl+V add inspiration (switchable on the thumbnail).
  const attachInputRef = useRef(null);
  function onPasteImages(e) {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    addImages(files, 'reference');
  }
  // Images are shown in the brief card or the Images chip card; otherwise a small strip
  // above the input says what is attached.
  const showAttachStrip = (assets.length > 0 || uploads.length > 0) && !brief && chipCard !== 'images';

  // Fullscreen shows the same sandboxed iframe in an overlay. It must not open the blob
  // URL in a new tab: a top-level blob: document runs in the app's origin without a
  // sandbox, so generated HTML could read the Supabase session from localStorage.
  function openFullscreen() {
    if (!html) return;
    setFullscreen(true);
  }

  useEffect(() => {
    if (!fullscreen) return;
    const el = fullscreenRef.current;
    // Browser fullscreen when allowed; the overlay alone still covers the viewport.
    el?.requestFullscreen?.().catch(() => {});
    const onKey = (e) => { if (e.key === 'Escape') setFullscreen(false); };
    const onChange = () => { if (!document.fullscreenElement) setFullscreen(false); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [fullscreen]);

  return (
    <div className="flex h-[calc(100vh-3.5rem)] md:h-screen">
      {/* Sessions panel: desktop only */}
      {!isMobile && (
        <>
          <SessionsPanel
            sessions={sessions}
            activeId={activeSessionId}
            loading={sessionsLoading}
            onSelect={selectSession}
            onNew={newSession}
            onDelete={deleteSession}
            width={sidebarW}
          />
          <Divider onDrag={(dx) => setSidebarW((w) => clamp(w + dx, 160, 420))} />
        </>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="border-b border-border h-14 px-4 flex items-center justify-between shrink-0 gap-3">
          {/* Desktop: label. Mobile: tab toggle */}
          {isMobile ? (
            <div className="flex border border-border" style={{ borderRadius: 2 }}>
              <button
                onClick={() => setMobileTab('chats')}
                className={`font-mono text-xs uppercase tracking-wider px-3 py-1.5 transition-colors border-r border-border ${
                  mobileTab === 'chats' ? 'bg-accent text-black' : 'text-muted'
                }`}
              >
                Chats
              </button>
              <button
                onClick={() => setMobileTab('chat')}
                className={`font-mono text-xs uppercase tracking-wider px-3 py-1.5 transition-colors ${
                  mobileTab === 'chat' ? 'bg-accent text-black' : 'text-muted'
                }`}
              >
                Chat
              </button>
              <button
                onClick={() => setMobileTab('preview')}
                className={`font-mono text-xs uppercase tracking-wider px-3 py-1.5 transition-colors border-l border-border ${
                  mobileTab === 'preview' ? 'bg-accent text-black' : 'text-muted'
                }`}
              >
                Preview
              </button>
            </div>
          ) : (
            <div className="font-mono uppercase tracking-widest text-xs text-muted">generator</div>
          )}

          <div className="flex items-center gap-3 shrink-0">
            {/* Mobile header holds three tabs; the plan is still shown in Settings. */}
            {!isMobile && <span className="badge border-border text-text">{planLabel}</span>}
            <button
              className="font-mono text-xs uppercase tracking-wider text-muted hover:text-accent"
              onClick={() => navigate('/app/settings')}
              title={`${formatCredits(creditBalance)} / ${formatCredits(monthlyAllowance)} credits remaining`}
            >
              {isMobile ? formatCreditsShort(creditBalance) : `Credits: ${formatCredits(creditBalance)}`}
            </button>
          </div>
        </header>

        <div ref={rowRef} className="flex-1 min-h-0 flex">
          {/* ── Mobile: chat list (the desktop sidebar is hidden on mobile) ── */}
          {isMobile && mobileTab === 'chats' && (
            <SessionsPanel
              sessions={sessions}
              activeId={activeSessionId}
              loading={sessionsLoading}
              onSelect={(id) => { selectSession(id); setMobileTab('chat'); }}
              onNew={() => { newSession(); setMobileTab('chat'); }}
              onDelete={deleteSession}
              width="100%"
            />
          )}
          {/* ── Chat panel ── */}
          <section
            ref={chatColRef}
            className={`flex flex-col min-h-0 min-w-0 ${isMobile ? 'flex-1' : ''} ${
              isMobile && mobileTab !== 'chat' ? 'hidden' : ''
            }`}
            style={isMobile ? {} : previewCollapsed
              ? { flex: '1 1 0%', minWidth: CHAT_MIN_W }
              : { flex: `0 1 ${genW}px`, minWidth: CHAT_MIN_W }}
          >
            <div ref={threadRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {messages.length === 0 && !busy && !brief && <EmptyState />}
              {hasSite && builtOptions && (
                <div className="font-mono text-[11px] text-muted border-b border-border pb-2 truncate" title="What this site was built with">
                  {briefSummary(builtOptions)}
                </div>
              )}
              {messages.map((m, i) => (
                <Message key={i} role={m.role} content={m.content} />
              ))}
              {/* A lead's card waits for the sessions: the lead may already have a chat. */}
              {brief && !brief.building && !(brief.fromLead && sessionsLoading) && (
                <BriefCard
                  folded={Boolean(brief.fromLead)}
                  options={options}
                  onChange={changeOptions}
                  reading={brief.reading}
                  upfront={brief.upfront}
                  estimate={rebuildEstimate}
                  onBuild={buildFromBrief}
                  images={ownImagesField}
                  inspiration={inspirationField}
                  onApplyAsEdit={brief.fresh && html ? applyBriefAsEdit : undefined}
                  editEstimate={applyEstimate}
                  disabled={busy}
                  showSiteTypes={projectMode && !leadId}
                />
              )}
              {busy && (progress?.mode === 'project'
                ? <ProjectProgress progress={progress} />
                : progress?.mode === 'build' || progress?.mode === 'edit'
                ? (
                  <GenerationProgress
                    key={progress.attempt}
                    mode={progress.mode}
                    step={progress.step}
                    retrying={progress.attempt > 0}
                    done={Boolean(progress.done)}
                  />
                )
                : <TypingIndicator />)}
              {classifying && <TypingIndicator label="reading" />}
              {hasSite && !busy && !brief && !classifying && (
                <div className="space-y-3">
                  <ResultChips open={chipCard} onOpen={openChip} />
                  {chipCard && (
                    <ChipCard
                      kind={chipCard}
                      options={options}
                      onChange={changeOptions}
                      changes={chipChanges}
                      onApply={applyChip}
                      onClose={() => openChip(null)}
                      applyEstimate={applyEstimate}
                      rebuildEstimate={rebuildEstimate}
                      images={<>{ownImagesField}{inspirationField}</>}
                      disabled={busy}
                    />
                  )}
                </div>
              )}
              {limitHit && (
                <div className="card border-accent p-4 font-mono text-sm">
                  Not enough credits. Balance: {formatCredits(creditBalance)}.{' '}
                  {!isPro && 'Upgrade to Pro for 10× more credits per month.'}
                  <div className="mt-3 flex gap-2">
                    <Link to="/app/settings" className="btn-primary">
                      {isPro ? 'View Usage' : 'Upgrade'}
                    </Link>
                  </div>
                </div>
              )}
              {referralNudge && !isPro && (
                <div className="card border-border p-4 font-mono text-sm flex items-start justify-between gap-4">
                  <span className="text-muted">Share your link — get Pro free when 5 friends join.</span>
                  <div className="flex gap-2 shrink-0">
                    <Link to="/app/settings" className="btn text-xs">Share</Link>
                    <button className="font-mono text-xs text-muted hover:text-accent" onClick={() => setReferralNudge(false)}>✕</button>
                  </div>
                </div>
              )}
              {assetError && (
                <div className="card p-3 font-mono text-xs text-accent border-accent flex items-start justify-between gap-3">
                  <span>{assetError}</span>
                  <button type="button" className="text-muted hover:text-accent" onClick={() => setAssetError('')} aria-label="Dismiss">✕</button>
                </div>
              )}
              {projectFailure && !busy && (
                <div className="card p-4 font-mono text-xs border-accent space-y-2" role="alert">
                  <div className="text-accent">The site was built, but it does not compile yet.</div>
                  <ul className="space-y-1 text-muted break-words">
                    {projectFailure.errors.slice(0, 5).map((e, i) => <li key={i}>{describeBuildError(e)}</li>)}
                  </ul>
                  {projectFailure.repairError && <div className="text-muted">Automatic fix failed: {projectFailure.repairError}</div>}
                  <button type="button" className="btn-primary" onClick={retryProjectRepair}>Try to fix it</button>
                </div>
              )}
              {error && (
                <div className="card p-4 font-mono text-xs text-accent border-accent">
                  {error}
                </div>
              )}
            </div>
            {showAttachStrip && (
              <div className="border-t border-border px-3 pt-2 flex items-center gap-2 font-mono text-[11px] text-muted overflow-x-auto">
                <span className="label shrink-0">attached</span>
                {assets.map((a) => (
                  <img
                    key={a.id}
                    src={a.url}
                    alt={a.kind === 'reference' ? 'inspiration' : (a.role ?? 'image')}
                    title={a.kind === 'reference' ? 'Inspiration' : a.role ?? ''}
                    className={`w-8 h-8 object-cover border shrink-0 ${a.kind === 'reference' ? 'border-dashed border-muted' : 'border-border'}`}
                  />
                ))}
                {uploads.length > 0 && <span className="label shrink-0">uploading {uploads.length}…</span>}
                {html && (
                  <button type="button" className="label shrink-0 hover:text-accent" onClick={() => openChip('images')}>
                    manage →
                  </button>
                )}
              </div>
            )}
            <form onSubmit={onSubmit} className="border-t border-border p-3 flex gap-2">
              <textarea
                className="input font-mono resize-none flex-1"
                rows={3}
                placeholder={
                  html
                    ? 'Tell it what to change…'
                    : brief
                      ? 'Add more details, or press Build above…'
                      : "Describe the website — e.g. a site for Maria's bakery in Lund"
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSubmit(e);
                }}
                onPaste={onPasteImages}
                disabled={busy || classifying}
              />
              <div className="flex flex-col gap-2 self-end">
                <button
                  type="button"
                  className="btn text-xs px-2 py-1"
                  title="Attach inspiration images (or paste with Ctrl+V)"
                  disabled={busy}
                  onClick={() => attachInputRef.current?.click()}
                >
                  Attach
                </button>
                <input
                  ref={attachInputRef}
                  type="file"
                  accept={ACCEPT_ATTR}
                  multiple
                  className="hidden"
                  onChange={(e) => { addImages([...e.target.files], 'reference'); e.target.value = ''; }}
                />
                <button className="btn-primary whitespace-nowrap" disabled={busy || classifying || !input.trim()}>
                  {busy ? '…' : 'Send'}
                </button>
              </div>
            </form>
          </section>

          {!isMobile && !previewCollapsed && (
            <Divider onStart={startChatResize} onDrag={dragChatResize} />
          )}

          {/* ── Preview folded to the side (desktop) ── */}
          {!isMobile && previewCollapsed && (
            <button
              type="button"
              onClick={openPreview}
              title="Show preview"
              className="shrink-0 w-10 border-l border-border flex flex-col items-center gap-3 py-4 font-mono text-xs uppercase tracking-widest text-muted hover:text-accent hover:bg-surface"
            >
              <span aria-hidden="true">←</span>
              <span style={{ writingMode: 'vertical-rl' }}>Preview</span>
              {html && <span className="w-1.5 h-1.5 bg-accent" aria-label="site ready" />}
            </button>
          )}

          {/* ── Preview panel ── */}
          <section
            className={`flex flex-col min-h-0 flex-1 ${
              isMobile && mobileTab !== 'preview' ? 'hidden' : ''
            } ${!isMobile && previewCollapsed ? 'hidden' : ''}`}
            style={isMobile ? {} : { minWidth: PREVIEW_MIN_W }}
          >
            <div className="px-4 py-2 min-h-[3rem] border-b border-border flex items-center justify-between shrink-0 flex-wrap gap-y-1">
              <div className="font-mono uppercase tracking-widest text-xs text-muted">preview</div>
              <div className="flex items-center gap-1 flex-wrap justify-end">
                {!isMobile && (
                  <button
                    className="btn text-xs px-2 py-1"
                    title="Fold the preview to the side"
                    onClick={() => setPreviewCollapsed(true)}
                  >
                    Hide →
                  </button>
                )}
                {shownProject && (
                  <ProjectHistory project={shownProject} onRestore={restoreVersion} disabled={busy} />
                )}
                <button
                  className="btn text-xs px-2 py-1"
                  disabled={!latestSite}
                  onClick={() => setSaleOpen(true)}
                >
                  Mark Sold
                </button>
                <button
                  className="btn text-xs px-2 py-1"
                  disabled={!latestSite}
                  onClick={() => navigate(`/app/editor/${latestSite.id}`)}
                >
                  Customize
                </button>
                <button className="btn text-xs px-2 py-1" disabled={!html} onClick={openFullscreen}>
                  Fullscreen
                </button>
                <button
                  className="btn text-xs px-2 py-1"
                  disabled={!html}
                  onClick={() => downloadHtml(businessForFile, html)}
                >
                  Download
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 bg-black">
              {previewUrl ? (
                <iframe
                  // New element per version so src changes don't add browser history
                  // entries that point at revoked blob: URLs.
                  key={previewUrl}
                  title="preview"
                  src={previewUrl}
                  className="w-full h-full bg-white"
                  // No allow-same-origin: preview runs in an opaque origin and cannot
                  // reach the parent window / localStorage / Supabase session token.
                  sandbox="allow-scripts allow-forms allow-popups allow-modals"
                />
              ) : (
                <div className="h-full flex items-center justify-center font-mono text-xs text-muted">
                  preview appears here after generation
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <SaleModal
        open={saleOpen}
        site={latestSite}
        onClose={() => setSaleOpen(false)}
        onSaved={(updated) => setLatestSite(updated)}
      />

      {fullscreen && previewUrl && (
        <div ref={fullscreenRef} className="fixed inset-0 z-50 flex flex-col bg-black">
          <div className="flex justify-end p-2">
            <button className="btn text-xs px-2 py-1" onClick={() => setFullscreen(false)}>
              Close (Esc)
            </button>
          </div>
          <iframe
            title="preview fullscreen"
            src={previewUrl}
            className="flex-1 w-full bg-white"
            // Same sandbox as the inline preview: opaque origin, no access to the session.
            sandbox="allow-scripts allow-forms allow-popups allow-modals"
          />
        </div>
      )}
    </div>
  );
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

function Divider({ onDrag, onStart }) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const move = (e) => onDrag(e.movementX);
    const up = () => setActive(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [active, onDrag]);
  return (
    <>
      <div
        onPointerDown={() => { onStart?.(); setActive(true); }}
        className={`w-1 shrink-0 cursor-col-resize ${
          active ? 'bg-accent' : 'bg-border hover:bg-accent'
        }`}
      />
      {active && (
        <div className="fixed inset-0 z-50 cursor-col-resize select-none" />
      )}
    </>
  );
}

function Message({ role, content }) {
  const isUser = role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] card p-3 font-mono text-sm whitespace-pre-wrap ${isUser ? 'border-accent' : ''}`}>
        <div className={`label mb-1 ${isUser ? 'text-accent' : ''}`}>{isUser ? 'you' : 'siteforge'}</div>
        <div>{content}</div>
      </div>
    </div>
  );
}

// Step ids come from generate-site; the wording lives here. `rushTo` marks the steps
// near the end: the bar then hurries to at least that percentage.
const STEPS_BY_MODE = {
  build: [
    { id: 'brief', label: 'Reading the brief' },
    { id: 'concept', label: 'Sketching the concept' },
    { id: 'styles', label: 'Choosing colors & typography' },
    { id: 'nav', label: 'Building the navigation' },
    { id: 'layout', label: 'Starting on the layout' },
    { id: 'copy', label: 'Writing the copy' },
    { id: 'footer', label: 'Adding the footer', rushTo: 88 },
    { id: 'final', label: 'Doing the final touches', rushTo: 96 },
  ],
  edit: [
    { id: 'edit_read', label: 'Reading your request' },
    { id: 'edit_apply', label: 'Applying changes' },
    { id: 'edit_check', label: 'Checking the result', rushTo: 96 },
  ],
};

// Perceived progress, not real progress: the bar runs fast at first, slows down through
// the long middle, then rushes to the end once the build nears completion. It only reads
// the real step to know when the end is close.
//   0–8 s:  0 → 35 % (ease-out, feels instant)
//   after:  creeps towards 87 % and never stops moving (exponential approach)
//   steps with rushTo (footer 88 %, final touches 96 %, edit check 96 %); done: 100 %
function perceivedBase(seconds) {
  if (seconds < 8) {
    const t = seconds / 8;
    return 35 * (1 - (1 - t) * (1 - t));
  }
  return 35 + 52 * (1 - Math.exp(-(seconds - 8) / 45));
}

function usePerceivedProgress(rushTo, done) {
  const startRef = useRef(performance.now());
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      const base = perceivedBase((performance.now() - startRef.current) / 1000);
      let target = base;
      let rush = false;
      if (done) { target = 100; rush = true; }
      else if (rushTo) { target = Math.max(base, rushTo); rush = true; }
      // Rushing closes 25 % of the gap per tick (~1 s to arrive); otherwise follow the curve.
      setPct((prev) => (target <= prev ? prev : rush ? prev + (target - prev) * 0.25 : target));
    }, 100);
    return () => clearInterval(id);
  }, [rushTo, done]);
  return pct;
}

// Live checklist for a project build, driven by generate-project's events: the plan,
// every planned file as it is written, assembling, the in-browser compile and (if
// needed) the automatic repair. The bar follows the server's percentage.
function ProjectProgress({ progress }) {
  const { kind, stage, files = [], written = [], repairFiles = [], pct = 0, done } = progress;
  const at = PROJECT_STAGES.indexOf(stage);
  const writtenSet = new Set(written);
  const rows = [
    ...(kind === 'edit'
      ? [{ key: 'edit', label: 'Changing the site', state: at > 1 ? 'done' : 'current' }]
      : [
        { key: 'plan', label: 'Planning the pages and design', state: at > 0 ? 'done' : 'current' },
        ...files.map((f) => ({
          key: f,
          label: `Writing ${f.replace(/^src\//, '')}`,
          state: writtenSet.has(f) ? 'done' : at >= 1 ? 'current' : 'todo',
        })),
      ]),
    { key: 'assemble', label: 'Putting the site together', state: at > 2 ? 'done' : at === 2 ? 'current' : 'todo' },
    { key: 'check', label: 'Checking that it runs', state: at > 3 ? 'done' : at === 3 ? 'current' : 'todo' },
  ];
  if (stage === 'repair') {
    rows.push({
      key: 'repair',
      label: repairFiles.length ? `Fixing ${repairFiles.map((f) => f.replace(/^src\//, '')).join(', ')}` : 'Fixing build errors',
      state: 'current',
    });
  }
  return (
    <div className="card p-4 font-mono text-xs w-full max-w-sm" role="status" aria-live="polite">
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li
            key={r.key}
            className={`flex items-center gap-2 transition-all duration-1000 ease-out ${
              r.state === 'done' ? 'text-text' : r.state === 'current' ? 'text-accent' : 'text-muted opacity-50'
            }`}
          >
            <span className="w-3 text-center" aria-hidden="true">
              {r.state === 'done' ? '✓' : r.state === 'current'
                ? <span className="inline-block w-1.5 h-1.5 bg-accent" style={{ animation: 'pulse 2.4s ease-in-out infinite' }} />
                : '·'}
            </span>
            <span className="truncate">{r.label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 h-0.5 bg-border overflow-hidden" aria-hidden="true">
        <div className="h-full bg-accent transition-[width] duration-700 ease-out" style={{ width: `${done ? 100 : pct}%` }} />
      </div>
    </div>
  );
}

function GenerationProgress({ mode, step, retrying, done }) {
  const steps = STEPS_BY_MODE[mode] ?? STEPS_BY_MODE.build;
  const stepIdx = Math.max(0, steps.findIndex((s) => s.id === step));
  const current = done ? steps.length : stepIdx;
  const pct = usePerceivedProgress(steps[stepIdx]?.rushTo, done);
  return (
    <div className="card p-4 font-mono text-xs w-full max-w-sm" role="status" aria-live="polite">
      {retrying && (
        <p className="mb-2 text-accent">Fixing a hiccup — rebuilding</p>
      )}
      <ul className="space-y-1.5">
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li
              key={s.id}
              className={`flex items-center gap-2 transition-all duration-1000 ease-out ${
                state === 'done' ? 'text-text' : state === 'current' ? 'text-accent' : 'text-muted opacity-50'
              }`}
            >
              <span className="w-3 text-center" aria-hidden="true">
                {state === 'done' ? '✓' : state === 'current'
                  ? <span className="inline-block w-1.5 h-1.5 bg-accent" style={{ animation: 'pulse 2.4s ease-in-out infinite' }} />
                  : '·'}
              </span>
              <span>{s.label}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 h-0.5 bg-border overflow-hidden" aria-hidden="true">
        {/* Short linear transition only smooths the 100 ms ticks; the curve sets the pace. */}
        <div className="h-full bg-accent transition-[width] duration-200 ease-linear" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function TypingIndicator({ label = 'generating' }) {
  return (
    <div className="card p-3 inline-flex items-center gap-2 font-mono text-xs text-muted">
      <span>{label}</span>
      <span className="inline-flex gap-1">
        <Dot delay={0} /><Dot delay={150} /><Dot delay={300} />
      </span>
    </div>
  );
}
function Dot({ delay }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 bg-accent"
      style={{ animation: 'pulse 1s ease-in-out infinite', animationDelay: `${delay}ms` }}
    />
  );
}

function EmptyState() {
  return (
    <div className="card p-5 font-mono text-sm text-muted">
      <div className="label mb-3">how to start</div>
      Describe the website in your own words below. You then get a short card to check the
      details and pick a style before anything is built. Example:
      <div className="mt-3 p-3 border border-border bg-bg text-text whitespace-pre-wrap text-xs">
{`A site for Blue Leaf Coffee in Lund, specialty lattes,
open Mon–Sat 7–20, phone 046-123 45`}
      </div>
    </div>
  );
}
