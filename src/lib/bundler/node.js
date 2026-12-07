// Node adapter for the bundler, used by tests: the prebuilt libraries and Tailwind
// runtime are read from public/vendor/ (written by scripts/build-vendor.js).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createBundler } from './bundle.js';
import { VENDOR_FILES } from './whitelist.js';

const vendorDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/vendor');

export async function createNodeBundler() {
  const tailwindRuntime = await readFile(path.join(vendorDir, 'tailwind.js'), 'utf8');
  const loadVendor = (spec) => readFile(path.join(vendorDir, VENDOR_FILES[spec]), 'utf8');
  return createBundler({ loadVendor, tailwindRuntime });
}
