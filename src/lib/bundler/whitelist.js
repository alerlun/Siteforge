// The only libraries generated projects may import (phase-1 spec, "Library whitelist").
// Maps each import specifier to its prebuilt CommonJS file in public/vendor/.
// The list lives in supabase/functions/_shared/project-libraries.json, so generate-project
// rejects exactly the imports the bundler cannot resolve.
import libraries from '../../../supabase/functions/_shared/project-libraries.json' with { type: 'json' };

export const VENDOR_FILES = libraries;

export function isWhitelisted(spec) {
  return Object.prototype.hasOwnProperty.call(VENDOR_FILES, spec);
}
