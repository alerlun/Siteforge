// Browser adapter for the bundler: the prebuilt libraries and the Tailwind runtime
// are served from SiteForge's own origin under /vendor/ (scripts/build-vendor.js).
// Set up once per page load, on first use.
import { createBundler } from './bundle.js';
import { VENDOR_FILES } from './whitelist.js';

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return res.text();
}

let ready;

export function getBrowserBundler() {
  ready ??= (async () => {
    const tailwindRuntime = await fetchText('/vendor/tailwind.js');
    const cache = new Map();
    const loadVendor = (spec) => {
      if (!cache.has(spec)) cache.set(spec, fetchText(`/vendor/${VENDOR_FILES[spec]}`));
      return cache.get(spec);
    };
    return createBundler({ loadVendor, tailwindRuntime });
  })();
  // A failed start (e.g. network) may be retried on the next call.
  ready.catch(() => { ready = undefined; });
  return ready;
}
