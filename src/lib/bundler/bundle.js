// In-browser bundler for project-engine sites: files -> one self-contained HTML
// document, or a list of build errors. The same document is the preview (blob URL)
// and the single-file download.
//
// Environment-specific pieces are injected so the same code runs in the browser and
// under Node in tests:
//   esbuild         an esbuild(-wasm) API object with build()
//   loadVendor      async (specifier) => source of the prebuilt whitelisted library
//   tailwindRuntime source of the Tailwind browser runtime
import { isWhitelisted, REACT_CORE } from './whitelist.js';

const ENTRY = 'siteforge:entry';
const SOURCE_EXTENSIONS = ['', '.jsx', '.js', '.tsx', '.ts', '/index.jsx', '/index.js'];
const LOADERS = { jsx: 'jsx', js: 'jsx', tsx: 'tsx', ts: 'ts', css: 'css', json: 'json' };

// Fixed scaffold: mounts the AI-written App inside a hash router.
const ENTRY_SOURCE = `
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './src/App.jsx';
createRoot(document.getElementById('root')).render(<HashRouter><App /></HashRouter>);
`;

// Output syntax level, so the site runs in older mobile browsers (Safari 14+).
// The vendored libraries are built to the same level (scripts/build-vendor.js).
export const TARGET = 'es2020';

// Runs first in the document, written in ES5 so it works even where the app's own
// code cannot parse: forwards uncaught errors to the page that hosts the preview
// (shown to the user, and the input for the automatic repair step).
const ERROR_REPORTER = `(function(){function send(m,s){try{parent.postMessage({type:'siteforge:runtime-error',message:String(m),stack:s?String(s):null},'*')}catch(e){}}
addEventListener('error',function(e){send(e.message||(e.error&&e.error.message)||'Script error',e.error&&e.error.stack)});
addEventListener('unhandledrejection',function(e){var r=e.reason;send((r&&r.message)||r,r&&r.stack)});})();`;

function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function dirname(p) {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function loaderFor(p) {
  const ext = p.slice(p.lastIndexOf('.') + 1);
  return LOADERS[ext] ?? 'jsx';
}

// Inline <script> content must not close the tag early.
function inlineScript(src) {
  return src.replace(/<\/script/gi, '<\\/script');
}

function toErrors(failure) {
  const list = failure?.errors?.length ? failure.errors : [{ text: String(failure?.message ?? failure) }];
  return list.map((e) => ({
    file: e.location?.file?.replace(/^project:/, '') ?? null,
    line: e.location?.line ?? null,
    column: e.location?.column ?? null,
    message: e.text,
  }));
}

export function createBundler({ esbuild, loadVendor, tailwindRuntime }) {
  async function bundle(files) {
    const sources = {};
    for (const [p, content] of Object.entries(files)) sources[normalize(p)] = content;

    const resolveProject = (spec, importerDir) => {
      const base = normalize(`${importerDir}/${spec}`);
      return SOURCE_EXTENSIONS.map((ext) => base + ext).find((c) => c in sources);
    };

    const plugin = {
      name: 'siteforge-project',
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (args.path === ENTRY) return { path: ENTRY, namespace: 'entry' };
          if (isWhitelisted(args.path)) return { path: args.path, namespace: 'vendor' };
          if (args.path === REACT_CORE && args.namespace === 'vendor') return { path: args.path, namespace: 'vendor' };
          if (args.path.startsWith('.') && args.namespace !== 'vendor') {
            const importerDir = args.namespace === 'project' ? dirname(args.importer) : '';
            const found = resolveProject(args.path, importerDir);
            if (found) return { path: found, namespace: 'project' };
            return { errors: [{ text: `File not found: "${args.path}"` }] };
          }
          return { errors: [{ text: `Import "${args.path}" is not allowed. Allowed libraries: react, react-dom, react-router-dom, framer-motion.` }] };
        });
        build.onLoad({ filter: /.*/, namespace: 'entry' }, () => ({ contents: ENTRY_SOURCE, loader: 'jsx' }));
        build.onLoad({ filter: /.*/, namespace: 'project' }, (args) => ({
          contents: sources[args.path],
          loader: loaderFor(args.path),
        }));
        build.onLoad({ filter: /.*/, namespace: 'vendor' }, async (args) => ({
          contents: await loadVendor(args.path),
          loader: 'js',
        }));
      },
    };

    let result;
    try {
      result = await esbuild.build({
        entryPoints: [ENTRY],
        bundle: true,
        write: false,
        format: 'iife',
        jsx: 'automatic',
        minify: true,
        target: TARGET,
        logLevel: 'silent',
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [plugin],
      });
    } catch (failure) {
      return { errors: toErrors(failure) };
    }

    const js = result.outputFiles.find((f) => f.path.endsWith('.js') || !f.path.endsWith('.css'))?.text ?? '';
    const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${ERROR_REPORTER}</script>
<script>${inlineScript(tailwindRuntime)}</script>
${css ? `<style>${css}</style>` : ''}
</head>
<body>
<div id="root"></div>
<script>${inlineScript(js)}</script>
</body>
</html>
`;
    return { html };
  }

  return { bundle };
}
