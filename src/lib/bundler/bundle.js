// In-browser bundler for project-engine sites: files -> one self-contained HTML
// document, or a list of build errors. The same document is the preview (blob URL)
// and the single-file download.
//
// Plain JavaScript, no WebAssembly: Sucrase turns each file's JSX/TypeScript and
// imports into CommonJS, and a tiny module loader in the document wires the files
// and the prebuilt whitelisted libraries together. (esbuild-wasm crashed inside
// Safari's WebAssembly engine; see ticket 01.)
//
// Environment-specific pieces are injected so the same code runs in the browser and
// under Node in tests:
//   loadVendor      async (specifier) => CommonJS source of a whitelisted library
//   tailwindRuntime source of the Tailwind browser runtime
import { transform } from 'sucrase';
import { isWhitelisted } from './whitelist.js';

const ENTRY = 'siteforge/entry.jsx';
const SOURCE_EXTENSIONS = ['', '.jsx', '.js', '.tsx', '.ts', '/index.jsx', '/index.js'];
const ALLOWED = 'react, react-dom, react-router-dom, framer-motion';

// Fixed scaffold: mounts the AI-written App inside a hash router.
const ENTRY_SOURCE = `
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from '../src/App.jsx';
createRoot(document.getElementById('root')).render(<HashRouter><App /></HashRouter>);
`;

// Runs first in the document, written in ES5 so it works even where the app's own
// code cannot parse: forwards uncaught errors to the page that hosts the preview
// (shown to the user, and the input for the automatic repair step).
const ERROR_REPORTER = `(function(){function send(m,s){try{parent.postMessage({type:'siteforge:runtime-error',message:String(m),stack:s?String(s):null},'*')}catch(e){}}
addEventListener('error',function(e){send(e.message||(e.error&&e.error.message)||'Script error',e.error&&e.error.stack)});
addEventListener('unhandledrejection',function(e){var r=e.reason;send((r&&r.message)||r,r&&r.stack)});})();`;

// CommonJS loader. Each module is defined with its own specifier -> module-id table,
// resolved at bundle time, so nothing is resolved at run time.
const LOADER = `var defs={},cache={};
function def(id,deps,fn){defs[id]={deps:deps,fn:fn};}
function req(id){var c=cache[id];if(c)return c.exports;var d=defs[id];if(!d)throw new Error('Module not found: '+id);
var m={exports:{}};cache[id]=m;d.fn.call(m.exports,m,m.exports,function(s){var t=d.deps[s];if(t===undefined)throw new Error('Cannot resolve "'+s+'" from '+id);return req(t);});return m.exports;}`;

const REQUIRE_RE = /\brequire\((['"])([^'"\n]+)\1\)/g;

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

function extension(p) {
  const i = p.lastIndexOf('.');
  return i < 0 ? '' : p.slice(i + 1);
}

function requiresIn(code) {
  return [...new Set([...code.matchAll(REQUIRE_RE)].map((m) => m[2]))];
}

// Inline <script> content must not close the tag early.
function inlineScript(src) {
  return src.replace(/<\/script/gi, '<\\/script');
}

function compile(id, source) {
  const ext = extension(id);
  if (ext === 'json') return `module.exports = ${source};`;
  const transforms = ext === 'ts' || ext === 'tsx' ? ['typescript', 'jsx', 'imports'] : ['jsx', 'imports'];
  return transform(source, { transforms, jsxRuntime: 'automatic', production: true, filePath: id }).code;
}

export function createBundler({ loadVendor, tailwindRuntime }) {
  async function bundle(files) {
    const sources = { [ENTRY]: ENTRY_SOURCE };
    for (const [p, content] of Object.entries(files)) sources[normalize(p)] = content;

    const resolveProject = (spec, fromId) => {
      const base = normalize(`${dirname(fromId)}/${spec}`);
      return SOURCE_EXTENSIONS.map((ext) => base + ext).find((c) => c in sources);
    };

    // 1. Compile the project's module graph from the entry, collecting all errors.
    const modules = new Map();
    const styles = [];
    const vendorNeeded = new Set();
    const errors = [];
    const queue = [ENTRY];
    while (queue.length) {
      const id = queue.shift();
      if (modules.has(id)) continue;
      if (extension(id) === 'css') {
        styles.push(sources[id]);
        modules.set(id, { code: '', deps: {} });
        continue;
      }
      let code;
      try {
        code = compile(id, sources[id]);
      } catch (e) {
        errors.push({
          file: id,
          line: e.loc?.line ?? null,
          column: e.loc?.column ?? null,
          message: String(e.message).replace(/^Error transforming [^:]+: /, ''),
        });
        modules.set(id, { code: '', deps: {} });
        continue;
      }
      const deps = {};
      for (const spec of requiresIn(code)) {
        if (isWhitelisted(spec)) {
          deps[spec] = spec;
          vendorNeeded.add(spec);
        } else if (spec.startsWith('.')) {
          const found = resolveProject(spec, id);
          if (found) {
            deps[spec] = found;
            queue.push(found);
          } else {
            errors.push({ file: id, line: null, column: null, message: `File not found: "${spec}"` });
          }
        } else {
          errors.push({ file: id, line: null, column: null, message: `Import "${spec}" is not allowed. Allowed libraries: ${ALLOWED}.` });
        }
      }
      modules.set(id, { code, deps });
    }
    if (errors.length) return { errors };

    // 2. Load the whitelisted libraries, including the ones they require themselves.
    const vendorQueue = [...vendorNeeded];
    while (vendorQueue.length) {
      const spec = vendorQueue.shift();
      if (modules.has(spec)) continue;
      const code = await loadVendor(spec);
      const deps = {};
      for (const dep of requiresIn(code).filter(isWhitelisted)) {
        deps[dep] = dep;
        vendorQueue.push(dep);
      }
      modules.set(spec, { code, deps });
    }

    // 3. One script: the loader, every module, then the entry.
    const defs = [...modules].map(([id, m]) =>
      `def(${JSON.stringify(id)},${JSON.stringify(m.deps)},function(module,exports,require){\n${m.code}\n});`,
    );
    const js = `(function(){var process={env:{NODE_ENV:'production'}};\n${LOADER}\n${defs.join('\n')}\nreq(${JSON.stringify(ENTRY)});})();`;
    const css = layeredCss(styles.join('\n'));

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${ERROR_REPORTER}</script>
<script>${inlineScript(tailwindRuntime)}</script>
${css ? `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>` : ''}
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

// Tailwind v4 puts its utilities in cascade layers, and CSS outside a layer beats every
// layer whatever its specificity. A project's own reset (* { margin: 0; padding: 0 })
// would then cancel mx-auto, px-4 and the like, so the project's CSS goes in the base
// layer. @import rules must come before everything else to load, so they stay on top.
const IMPORT_RE = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/g;
function layeredCss(css) {
  const imports = css.match(IMPORT_RE) ?? [];
  const rest = css.replace(IMPORT_RE, '').trim();
  return [...imports, rest ? `@layer base {\n${rest}\n}` : ''].filter(Boolean).join('\n');
}
