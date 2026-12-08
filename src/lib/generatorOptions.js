// Same option lists the generate-site Edge Function validates against (one source of truth).
import data from '../../supabase/functions/_shared/generator-options.json';

export const TONES = data.tones;         // [{ id, label }]
export const SECTIONS = data.sections;   // [{ id, label }]
export const LANGUAGES = data.languages; // [{ code, name, nativeName }]
// Kinds of site the brief card offers; business uses the business fields, the others
// their own fields (stored in options.details). [{ id, label, fields: [{ key, label, max, placeholder }] }]
export const SITE_TYPES = data.siteTypes;
