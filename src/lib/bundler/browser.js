// Browser adapter for the bundler: esbuild-wasm, the prebuilt libraries and the
// Tailwind runtime, all served from SiteForge's own origin under /vendor/
// (scripts/build-vendor.js). Initialised once per page load, on first use.
import * as esbuild from 'esbuild-wasm';
import { createBundler } from './bundle.js';
import { vendorFile } from './whitelist.js';

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return res.text();
}

let ready;

export function getBrowserBundler() {
  ready ??= (async () => {
    const [, tailwindRuntime] = await Promise.all([
      esbuild.initialize({ wasmURL: '/vendor/esbuild.wasm', worker: true }),
      fetchText('/vendor/tailwind.js'),
    ]);
    const cache = new Map();
    const loadVendor = (spec) => {
      if (!cache.has(spec)) cache.set(spec, fetchText(`/vendor/${vendorFile(spec)}`));
      return cache.get(spec);
    };
    return createBundler({ esbuild, loadVendor, tailwindRuntime });
  })();
  // A failed start (e.g. network) may be retried on the next call.
  ready.catch(() => { ready = undefined; });
  return ready;
}
