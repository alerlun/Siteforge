import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, isProUser } from '../lib/auth.jsx';
import { supabase } from '../lib/supabase.js';
import { callFunction } from '../lib/api.js';
import { downloadHtml } from '../lib/utils.js';
import { estimateCredits, formatCredits, formatCreditsShort, MONTHLY_ALLOWANCE } from '../lib/credits.js';
import SaleModal from '../components/SaleModal.jsx';
import SessionsPanel from '../components/SessionsPanel.jsx';
import { editRequest, optionChanges } from '../lib/optionChanges.js';
import OptionsPanel, { defaultOptions, optionsFromSaved, optionsPayload } from '../components/OptionsPanel.jsx';

// generate-site accepts at most 40 history messages of up to 4000 chars each
// (_shared/validation.ts); longer chats send only the most recent ones.
const HISTORY_LIMIT = 40;
const HISTORY_MAX_CHARS = 4000;

function historyFor(messages) {
  return messages
    .slice(-HISTORY_LIMIT)
    .map((m) => ({ role: m.role, content: String(m.content ?? '').slice(0, HISTORY_MAX_CHARS) }));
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
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialPrompt = location.state?.prompt ?? '';
  const initialMeta = location.state?.meta ?? null;
  const initialLeadId = location.state?.leadId ?? null;

  const isMobile = useMobile();
  const [mobileTab, setMobileTab] = useState('chat');

  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState(null);

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState(initialPrompt);
  // Options panel state, see defaultOptions() in OptionsPanel.jsx.
  const [options, setOptions] = useState(() => defaultOptions(initialMeta));
  // Desktop: open in a new chat without a site, collapsed once a site exists.
  // Mobile: a bottom sheet, closed until the Options button is tapped.
  const [optionsOpen, setOptionsOpen] = useState(true);
  const [optionsSheet, setOptionsSheet] = useState(false);
  // The options the site on screen was built with (null without a site). After reopening
  // a chat this is the saved panel state, the closest record available.
  const [builtOptions, setBuiltOptions] = useState(null);
  const [leadId, setLeadId] = useState(initialLeadId);
  const [html, setHtml] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [latestSite, setLatestSite] = useState(null);
  const [busy, setBusy] = useState(false);
  // Latest generate-site progress ({ mode, step, done }); null when idle.
  const [progress, setProgress] = useState(null);
  const [limitHit, setLimitHit] = useState(false);
  const [error, setError] = useState('');
  const [saleOpen, setSaleOpen] = useState(false);
  const [referralNudge, setReferralNudge] = useState(false);
  const [sidebarW, setSidebarW] = useState(224);
  const [genW, setGenW] = useState(620);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(null);
  const threadRef = useRef(null);

  const creditBalance = profile?.credit_balance ?? 0;
  const isPro = isProUser(profile);
  const monthlyAllowance = MONTHLY_ALLOWANCE[isPro ? 'pro' : 'free'];
  // With a site on screen the message is usually an edit; the server classifies it and
  // answers 402 if it turns out to be a (more expensive) new build the balance can't cover.
  const genEstimate = html
    ? estimateCredits('edit', html.length)
    : estimateCredits('generation', historyFor(messages).reduce((n, m) => n + m.content.length, 0));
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

  async function selectSession(id) {
    selectingRef.current = id;
    clearTimeout(optionsSaveTimer.current);
    const sessionLeadId = sessions.find((s) => s.id === id)?.lead_id ?? null;
    setActiveSessionId(id);
    setLeadId(sessionLeadId);
    setMessages([]);
    setHtml('');
    setLatestSite(null);
    setError('');
    setLimitHit(false);
    // Start from defaults so one chat's options never show up in another; a lead's own
    // chat starts from the lead's details.
    setOptions(defaultOptions(sessionLeadId && sessionLeadId === initialLeadId ? initialMeta : null));
    setBuiltOptions(null);
    if (!id) return;
    const [{ data: msgs }, { data: sites }, { data: sessionRow }] = await Promise.all([
      supabase.from('chat_messages').select('*').eq('session_id', id).order('created_at'),
      supabase.from('generated_sites').select('*').eq('session_id', id).order('created_at', { ascending: false }).limit(1),
      supabase.from('chat_sessions').select('options').eq('id', id).maybeSingle(),
    ]);
    // Another chat was picked while this one loaded.
    if (selectingRef.current !== id) return;
    setMessages(
      (msgs ?? []).map((m) => ({ role: m.role, content: m.content, siteId: m.site_id })),
    );
    const site = sites?.[0];
    if (site) {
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
  }

  // Panel changes are saved to the chat (debounced). The chat id is captured at change
  // time, so a save can never land on a chat opened afterwards. A chat that does not
  // exist yet gets its options from generate-site when it is created.
  const optionsSaveTimer = useRef(null);
  const selectingRef = useRef(null);
  function changeOptions(next) {
    setOptions(next);
    const sid = activeSessionId;
    if (!sid) return;
    clearTimeout(optionsSaveTimer.current);
    optionsSaveTimer.current = setTimeout(async () => {
      const { error: saveErr } = await supabase
        .from('chat_sessions')
        .update({ options: optionsPayload(next) })
        .eq('id', sid);
      if (saveErr) console.error('[chat] options not saved', saveErr);
    }, 800);
  }

  function newSession() {
    setBuiltOptions(null);
    selectingRef.current = null;
    clearTimeout(optionsSaveTimer.current);
    setActiveSessionId(null);
    setLeadId(null);
    setMessages([]);
    setHtml('');
    setLatestSite(null);
    setError('');
    setLimitHit(false);
    setOptions(defaultOptions(initialMeta));
  }

  async function deleteSession(id) {
    const { error: delErr } = await supabase.from('chat_sessions').delete().eq('id', id);
    if (delErr) {
      setError(`Could not delete the chat: ${delErr.message}`);
      return;
    }
    if (id === activeSessionId) {
      setActiveSessionId(null);
      setMessages([]);
      setHtml('');
      setLatestSite(null);
    }
    loadSessions();
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    runGeneration(input.trim(), { estimate: genEstimate, clearInput: true });
  }

  // action: undefined = the server decides edit vs build; 'edit' = Apply changes;
  // 'build' = Rebuild with new style. estimate = the credit pre-flight for that action.
  async function runGeneration(userContent, { action, estimate, clearInput = false } = {}) {
    if (busy) return;
    setError('');
    setLimitHit(false);
    if (creditBalance < estimate) {
      setLimitHit(true);
      return;
    }
    const userMsg = { role: 'user', content: userContent };
    const history = historyFor(messages);
    const sentOptions = options;
    setMessages((prev) => [...prev, userMsg]);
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
    if (activeSessionId) {
      const res = await supabase
        .from('chat_messages')
        .insert({ session_id: activeSessionId, user_id: user.id, role: 'user', content: userContent })
        .select()
        .single();
      noteSave(res);
      userMsgRow = res.data;
    }

    try {
      const opts = optionsPayload(options);
      const business = opts?.business;
      const data = await callFunction('generate-site', {
        prompt: userContent,
        options: opts,
        action: action ?? null,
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
      const assistantContent = data.edited
        ? `Updated the site${reviewedNote}.`
        : site?.business_name
          ? `Generated site for "${site.business_name}"${reviewedNote}.`
          : `Generated site${reviewedNote}.`;

      // Backfill session linkage if it was just created server-side.
      if (newSessionId && newSessionId !== activeSessionId) {
        setActiveSessionId(newSessionId);
        if (userMsgRow) {
          noteSave(await supabase
            .from('chat_messages')
            .update({ session_id: newSessionId })
            .eq('id', userMsgRow.id));
        } else {
          noteSave(await supabase
            .from('chat_messages')
            .insert({ session_id: newSessionId, user_id: user.id, role: 'user', content: userContent }));
        }
      }

      const sessionToUse = newSessionId ?? activeSessionId;
      if (sessionToUse) {
        noteSave(await supabase.from('chat_messages').insert({
          session_id: sessionToUse,
          user_id: user.id,
          role: 'assistant',
          content: assistantContent,
          site_id: site?.id ?? null,
        }));
      }
      if (historySaveFailed) {
        setError('The site was saved, but this exchange could not be added to the chat history.');
      }

      setHtml(data.html);
      setLatestSite(site);
      // A build uses every option; Apply changes applied them as an edit. A free-text
      // edit leaves the panel's pending changes pending.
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
      if (isMobile) setMobileTab('preview');
    } catch (err) {
      // The server may have charged or refunded credits before the error; re-read the balance.
      refreshProfile();
      if (err.status === 402) {
        setLimitHit(true);
      } else {
        const detail = err.data?.detail;
        setError(detail ? `${err.message}: ${detail}` : (err.message || 'Generation failed.'));
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const businessForFile = latestSite?.business_name || options.business?.name || 'site';

  const hasSite = Boolean(html);
  const pending = hasSite ? optionChanges(builtOptions, options) : null;
  const rebuildEstimate = estimateCredits('generation', historyFor(messages).reduce((n, m) => n + m.content.length, 0));
  const applyEstimate = estimateCredits('edit', html.length);
  useEffect(() => { setOptionsOpen(!hasSite); }, [hasSite]);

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

        <div className="flex-1 min-h-0 flex">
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
            className={`flex flex-col min-h-0 ${isMobile ? 'flex-1' : 'shrink-0'} ${
              isMobile && mobileTab !== 'chat' ? 'hidden' : ''
            }`}
            style={isMobile ? {} : { width: genW }}
          >
            <div ref={threadRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {messages.length === 0 && !busy && <EmptyState />}
              {messages.map((m, i) => (
                <Message key={i} role={m.role} content={m.content} />
              ))}
              {busy && (progress?.mode === 'build' || progress?.mode === 'edit'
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
              {error && (
                <div className="card p-4 font-mono text-xs text-accent border-accent">
                  {error}
                </div>
              )}
            </div>
            {!isMobile && (
              <div className="border-t border-border shrink-0">
                <button
                  type="button"
                  className="w-full px-4 py-2 flex items-center justify-between font-mono text-xs uppercase tracking-wider text-muted hover:text-accent"
                  aria-expanded={optionsOpen}
                  onClick={() => setOptionsOpen((o) => !o)}
                >
                  <span>Options</span>
                  <span aria-hidden="true">{optionsOpen ? '▾' : '▸'}</span>
                </button>
                {optionsOpen && (
                  <div className="px-4 pb-3 max-h-[40vh] overflow-y-auto">
                    <OptionsPanel options={options} onChange={changeOptions} disabled={busy} />
                  </div>
                )}
              </div>
            )}
            {pending && (pending.rebuild || pending.edits.length > 0) && (
              <div className="border-t border-border px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs">
                <span className="text-muted">
                  {pending.rebuild ? 'Style or language changed' : `${pending.edits.length} option change${pending.edits.length === 1 ? '' : 's'}`}
                </span>
                {pending.rebuild ? (
                  <button
                    type="button"
                    className="btn-primary text-xs px-2 py-1 whitespace-nowrap"
                    disabled={busy}
                    title="A new build uses all current options"
                    onClick={() => runGeneration(pending.rebuildReason, { action: 'build', estimate: rebuildEstimate })}
                  >
                    Rebuild with new style · ~{formatCredits(rebuildEstimate)} credits
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary text-xs px-2 py-1 whitespace-nowrap"
                    disabled={busy}
                    onClick={() => runGeneration(editRequest(pending.edits), { action: 'edit', estimate: applyEstimate })}
                  >
                    Apply changes · ~{formatCredits(applyEstimate)} credits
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
                    : 'Paste business info — name, address, phone, hours, what they do…'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSubmit(e);
                }}
                disabled={busy}
              />
              <div className="flex flex-col gap-2 self-end">
                {isMobile && (
                  <button
                    type="button"
                    className="btn text-xs px-2 py-1 whitespace-nowrap"
                    onClick={() => setOptionsSheet(true)}
                  >
                    ⚙ Options
                  </button>
                )}
                <button className="btn-primary whitespace-nowrap" disabled={busy || !input.trim()}>
                  {busy ? '…' : 'Generate'}
                </button>
              </div>
            </form>
          </section>

          {!isMobile && (
            <Divider
              onDrag={(dx) =>
                setGenW((w) => clamp(w + dx, 320, window.innerWidth - 480))
              }
            />
          )}

          {/* ── Preview panel ── */}
          <section
            className={`flex flex-col min-h-0 flex-1 min-w-0 ${
              isMobile && mobileTab !== 'preview' ? 'hidden' : ''
            }`}
          >
            <div className="px-4 py-2 min-h-[3rem] border-b border-border flex items-center justify-between shrink-0 flex-wrap gap-y-1">
              <div className="font-mono uppercase tracking-widest text-xs text-muted">preview</div>
              <div className="flex items-center gap-1 flex-wrap justify-end">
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

      {isMobile && optionsSheet && (
        <div
          className="fixed inset-0 z-40 flex flex-col justify-end bg-black/60"
          onClick={() => setOptionsSheet(false)}
        >
          <div
            className="bg-bg border-t border-border max-h-[80vh] overflow-y-auto p-4"
            role="dialog"
            aria-label="Options"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-xs uppercase tracking-wider text-muted">Options</span>
              <button type="button" className="btn text-xs px-2 py-1" onClick={() => setOptionsSheet(false)}>
                Done
              </button>
            </div>
            <OptionsPanel options={options} onChange={changeOptions} disabled={busy} />
          </div>
        </div>
      )}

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

function Divider({ onDrag }) {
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
        onPointerDown={() => setActive(true)}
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

function TypingIndicator() {
  return (
    <div className="card p-3 inline-flex items-center gap-2 font-mono text-xs text-muted">
      <span>generating</span>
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
      Paste a business description into the input below. Example:
      <div className="mt-3 p-3 border border-border bg-bg text-text whitespace-pre-wrap text-xs">
{`Blue Leaf Coffee, 123 Main St
Specialty lattes, cozy atmosphere
Mon–Sat 7am–8pm, phone 555-1234`}
      </div>
    </div>
  );
}
