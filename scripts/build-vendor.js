// Prebuilds the libraries generated projects may import into CommonJS files under
// public/vendor/, plus the Tailwind browser runtime. The in-browser bundler
// (src/lib/bundler) reads them from SiteForge's own origin, so previews never fetch
// from an npm CDN. Runs before `npm run dev`, `build` and `test`.
//
// Each file keeps the other whitelisted libraries as require() calls, which the
// bundler's module loader resolves, so a project contains exactly one React.
// esbuild-wasm only runs here, in Node, at build time.
import { build } from 'esbuild-wasm';
import { createRequire } from 'node:module';
import { mkdir, copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { VENDOR_FILES } from '../src/lib/bundler/whitelist.js';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'vendor');

// esbuild's `external` option also matches subpaths ('react-dom' would swallow
// 'react-dom/client'), so whitelisted libraries are marked external by exact name.
function exactExternals(names) {
  const set = new Set(names);
  return {
    name: 'exact-externals',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => (set.has(args.path) ? { path: args.path, external: true } : undefined));
    },
  };
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const specs = Object.keys(VENDOR_FILES);
for (const spec of specs) {
  await build({
    stdin: { contents: `module.exports = require('${spec}');\n`, resolveDir: root, loader: 'js' },
    bundle: true,
    format: 'cjs',
    minify: true,
    target: 'es2020', // runs in older mobile browsers (Safari 14+)
    define: { 'process.env.NODE_ENV': '"production"' },
    outfile: path.join(outDir, VENDOR_FILES[spec]),
    plugins: [exactExternals(specs.filter((s) => s !== spec))],
    logLevel: 'warning',
  });
}

await copyFile(require.resolve('@tailwindcss/browser'), path.join(outDir, 'tailwind.js'));

console.log(`vendor: ${specs.length} libraries and tailwind.js written to public/vendor/`);
