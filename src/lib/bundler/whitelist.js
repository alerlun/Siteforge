// The only libraries generated projects may import (phase-1 spec, "Library whitelist").
// Maps each import specifier to its prebuilt file in public/vendor/.
export const VENDOR_FILES = {
  'react': 'react.js',
  'react/jsx-runtime': 'react-jsx-runtime.js',
  'react-dom': 'react-dom.js',
  'react-dom/client': 'react-dom-client.js',
  'react-router-dom': 'react-router-dom.js',
  'framer-motion': 'framer-motion.js',
};

// React and React DOM are CommonJS and require each other, so they are prebuilt
// together into one internal module (one copy of React). The four React specifiers
// above are thin ESM re-exports of it. Only vendored files may import it.
export const REACT_CORE = 'siteforge:react-core';
export const REACT_CORE_FILE = 'react-core.js';

export function isWhitelisted(spec) {
  return Object.prototype.hasOwnProperty.call(VENDOR_FILES, spec);
}

export function vendorFile(spec) {
  return spec === REACT_CORE ? REACT_CORE_FILE : VENDOR_FILES[spec];
}
