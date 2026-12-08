// Hidden spike page for ticket 01 (project engine): bundles a sample project in the
// browser and previews it in the same sandboxed blob iframe as the Chat, with timings.
// Not linked from the UI; open /dev/bundler. Uses no data and calls no API.
import { useEffect, useRef, useState } from 'react';
import { getBrowserBundler } from '../lib/bundler/browser.js';
import { SAMPLE_PROJECT } from '../lib/bundler/sample-project.js';

const ms = (t0) => Math.round(performance.now() - t0);

// Diagnostics for the blank preview on iPhone: each variant reports whether its
// document started (boot) and whether React rendered into #root (done).
function instrument(html, id) {
  const post = (body) => `<script>try{parent.postMessage({type:'spike:probe',id:${JSON.stringify(id)},${body}},'*')}catch(e){}</script>`;
  return html
    .replace('<head>', `<head>${post("step:'boot'")}`)
    .replace(/<\/body>(?![\s\S]*<\/body>)/, `<script>setTimeout(function(){var r=document.getElementById('root');try{parent.postMessage({type:'spike:probe',id:${JSON.stringify(id)},step:'done',root:r?r.innerHTML.length:-1},'*')}catch(e){}},1500)</script></body>`);
}
const TINY = '<!DOCTYPE html><html><head></head><body><p>tiny ok</p></body></html>';
const SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals';

export default function BundlerSpike() {
  const [timings, setTimings] = useState([]);
  const [errors, setErrors] = useState(null);
  const [url, setUrl] = useState(null);
  const [runtimeErrors, setRuntimeErrors] = useState([]);
  const [variants, setVariants] = useState(null);
  const [probes, setProbes] = useState({});
  const [cspViolations, setCspViolations] = useState([]);
  const urlRef = useRef(null);
  const extraUrls = useRef([]);

  // Uncaught errors inside the preview, posted by the bundler's error reporter.
  useEffect(() => {
    const onMessage = (e) => {
      if (e.data?.type === 'siteforge:runtime-error') setRuntimeErrors((list) => [...list, e.data]);
      if (e.data?.type === 'spike:probe') {
        const { id, step, root } = e.data;
        setProbes((p) => ({ ...p, [id]: { ...p[id], [step]: step === 'done' ? `root ${root} chars` : 'yes' } }));
      }
    };
    const onCsp = (e) => setCspViolations((list) => [...list, `${e.violatedDirective} blocked ${e.blockedURI || '(inline)'}`]);
    window.addEventListener('message', onMessage);
    document.addEventListener('securitypolicyviolation', onCsp);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('securitypolicyviolation', onCsp);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const log = (label, value) => !cancelled && setTimings((t) => [...t, [label, value]]);
      try {
        let t0 = performance.now();
        const bundler = await getBrowserBundler();
        log('esbuild + vendor init', `${ms(t0)} ms`);

        t0 = performance.now();
        const first = await bundler.bundle(SAMPLE_PROJECT);
        log('first build', `${ms(t0)} ms`);

        t0 = performance.now();
        const edited = { ...SAMPLE_PROJECT, 'src/data/projects.js': SAMPLE_PROJECT['src/data/projects.js'].replace('Morning light', 'Morning light (edited)') };
        const second = await bundler.bundle(edited);
        log('rebuild after an edit', `${ms(t0)} ms`);

        const result = second.html ? second : first;
        if (result.errors) { if (!cancelled) setErrors(result.errors); return; }
        log('document size', `${Math.round(result.html.length / 1024)} KB`);
        const blobOf = (html) => {
          const u = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
          extraUrls.current.push(u);
          return u;
        };
        const blobUrl = blobOf(instrument(result.html, 'A'));
        urlRef.current = blobUrl;
        if (!cancelled) {
          setUrl(blobUrl);
          setVariants([
            { id: 'B', label: 'B: srcdoc + sandbox', srcDoc: instrument(result.html, 'B'), sandbox: SANDBOX },
            { id: 'C', label: 'C: blob, no sandbox', src: blobOf(instrument(result.html, 'C')) },
            { id: 'D', label: 'D: tiny blob + sandbox', src: blobOf(instrument(TINY, 'D')), sandbox: SANDBOX },
          ]);
        }
      } catch (e) {
        if (!cancelled) setErrors([{ message: e.message }]);
      }
    })();
    return () => {
      cancelled = true;
      extraUrls.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  return (
    <div className="p-4 space-y-4">
      <div className="font-mono text-xs space-y-1">
        <div className="font-bold">Bundler spike (ticket 01)</div>
        {timings.map(([k, v]) => <div key={k}>{k}: {v}</div>)}
        <div className="text-muted break-all">{navigator.userAgent}</div>
        {runtimeErrors.map((e, i) => (
          <div key={`r${i}`} className="text-accent break-all">runtime: {e.message}{e.stack ? ` | ${e.stack.split('\n').slice(0, 3).join(' | ')}` : ''}</div>
        ))}
        {['A', 'B', 'C', 'D'].map((id) => (
          <div key={`p${id}`}>{id}: boot {probes[id]?.boot ?? 'no'}, done {probes[id]?.done ?? 'no'}</div>
        ))}
        {cspViolations.map((v, i) => <div key={`c${i}`} className="text-accent break-all">csp: {v}</div>)}
        {errors && errors.map((e, i) => (
          <div key={i} className="text-accent">{e.file ? `${e.file}:${e.line} ` : ''}{e.message}</div>
        ))}
      </div>
      {url && (
        <>
          <div className="font-mono text-xs">A: blob + sandbox (as in the app)</div>
          <iframe
            title="Bundler spike preview"
            src={url}
            sandbox={SANDBOX}
            className="w-full h-[60vh] border border-border bg-white"
          />
        </>
      )}
      {variants && variants.map((v) => (
        <div key={v.id} className="space-y-1">
          <div className="font-mono text-xs">{v.label}</div>
          <iframe title={v.label} src={v.src} srcDoc={v.srcDoc} sandbox={v.sandbox} className="w-full h-64 border border-border bg-white" />
        </div>
      ))}
    </div>
  );
}
