// Hidden spike page for ticket 01 (project engine): bundles a sample project in the
// browser and previews it in the same sandboxed blob iframe as the Chat, with timings.
// Not linked from the UI; open /dev/bundler. Uses no data and calls no API.
import { useEffect, useRef, useState } from 'react';
import { getBrowserBundler } from '../lib/bundler/browser.js';
import { SAMPLE_PROJECT } from '../lib/bundler/sample-project.js';

const ms = (t0) => Math.round(performance.now() - t0);

export default function BundlerSpike() {
  const [timings, setTimings] = useState([]);
  const [errors, setErrors] = useState(null);
  const [url, setUrl] = useState(null);
  const [runtimeErrors, setRuntimeErrors] = useState([]);
  const urlRef = useRef(null);

  // Uncaught errors inside the preview, posted by the bundler's error reporter.
  useEffect(() => {
    const onMessage = (e) => {
      if (e.data?.type === 'siteforge:runtime-error') setRuntimeErrors((list) => [...list, e.data]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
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
        const blobUrl = URL.createObjectURL(new Blob([result.html], { type: 'text/html;charset=utf-8' }));
        urlRef.current = blobUrl;
        if (!cancelled) setUrl(blobUrl);
      } catch (e) {
        if (!cancelled) setErrors([{ message: e.message }]);
      }
    })();
    return () => {
      cancelled = true;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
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
        {errors && errors.map((e, i) => (
          <div key={i} className="text-accent">{e.file ? `${e.file}:${e.line} ` : ''}{e.message}</div>
        ))}
      </div>
      {url && (
        <iframe
          title="Bundler spike preview"
          src={url}
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          className="w-full h-[80vh] border border-border bg-white"
        />
      )}
    </div>
  );
}
