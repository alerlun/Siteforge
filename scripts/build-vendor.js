// Prebuilds the libraries generated projects may import into self-contained ESM files
// under public/vendor/, plus the esbuild wasm binary and the Tailwind browser runtime.
// The in-browser bundler (src/lib/bundler) reads them from SiteForge's own origin, so
// previews never fetch from an npm CDN. Runs before `npm run dev`, `build` and `test`.
//
// React and React DOM (CommonJS, requiring each other) go into one internal core
// module; the four React specifiers re-export from it by name. The ESM libraries keep
// React as a bare import. Either way a project bundle contains exactly one React.
import { build } from 'esbuild-wasm';
import { createRequire } from 'node:module';
import { mkdir, copyFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { VENDOR_FILES, REACT_CORE, REACT_CORE_FILE } from '../src/lib/bundler/whitelist.js';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'vendor');

// Specifier -> export name inside the core module.
const CORE_PARTS = {
  'react': 'React',
  'react/jsx-runtime': 'JsxRuntime',
  'react-dom': 'ReactDOM',
  'react-dom/client': 'ReactDOMClient',
};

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

const common = {
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2020', // keep in step with TARGET in src/lib/bundler/bundle.js
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
};

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

// 1. The React core.
const coreEntry = Object.entries(CORE_PARTS)
  .map(([spec, name]) => `import ${name} from '${spec}';`)
  .join('\n') + `\nexport { ${Object.values(CORE_PARTS).join(', ')} };\n`;
await build({
  ...common,
  stdin: { contents: coreEntry, resolveDir: root, loader: 'js' },
  outfile: path.join(outDir, REACT_CORE_FILE),
});

// 2. The React specifiers: named re-exports of the core's CommonJS objects.
for (const [spec, name] of Object.entries(CORE_PARTS)) {
  const keys = Object.keys(require(spec)).filter((k) => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k));
  const source = `import { ${name} as m } from '${REACT_CORE}';\nexport const { ${keys.join(', ')} } = m;\nexport default m;\n`;
  await writeFile(path.join(outDir, VENDOR_FILES[spec]), source);
}

// 3. The ESM libraries, with every whitelisted library left as a bare import.
const specs = Object.keys(VENDOR_FILES);
for (const spec of specs.filter((s) => !(s in CORE_PARTS))) {
  await build({
    ...common,
    stdin: { contents: `export * from '${spec}';\n`, resolveDir: root, loader: 'js' },
    outfile: path.join(outDir, VENDOR_FILES[spec]),
    plugins: [exactExternals(specs.filter((s) => s !== spec))],
  });
}

await copyFile(require.resolve('esbuild-wasm/esbuild.wasm'), path.join(outDir, 'esbuild.wasm'));
await copyFile(require.resolve('@tailwindcss/browser'), path.join(outDir, 'tailwind.js'));

console.log(`vendor: ${specs.length} libraries, esbuild.wasm and tailwind.js written to public/vendor/`);
