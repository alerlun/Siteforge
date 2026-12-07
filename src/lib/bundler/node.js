// Node adapter for the bundler, used by tests: esbuild-wasm's Node build, vendored
// libraries read from public/vendor/ (written by scripts/build-vendor.js).
import * as esbuild from 'esbuild-wasm';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createBundler } from './bundle.js';
import { vendorFile } from './whitelist.js';

const vendorDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/vendor');

export async function createNodeBundler() {
  const tailwindRuntime = await readFile(path.join(vendorDir, 'tailwind.js'), 'utf8');
  const loadVendor = (spec) => readFile(path.join(vendorDir, vendorFile(spec)), 'utf8');
  return createBundler({ esbuild, loadVendor, tailwindRuntime });
}
