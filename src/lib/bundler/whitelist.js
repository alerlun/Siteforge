// The only libraries generated projects may import (phase-1 spec, "Library whitelist").
// Maps each import specifier to its prebuilt CommonJS file in public/vendor/.
export const VENDOR_FILES = {
  'react': 'react.js',
  'react/jsx-runtime': 'react-jsx-runtime.js',
  'react-dom': 'react-dom.js',
  'react-dom/client': 'react-dom-client.js',
  'react-router-dom': 'react-router-dom.js',
  'framer-motion': 'framer-motion.js',
};

export function isWhitelisted(spec) {
  return Object.prototype.hasOwnProperty.call(VENDOR_FILES, spec);
}
