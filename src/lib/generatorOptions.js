// Same option lists the generate-site Edge Function validates against (one source of truth).
import data from '../../supabase/functions/_shared/generator-options.json';

export const TONES = data.tones;         // [{ id, label }]
export const SECTIONS = data.sections;   // [{ id, label }]
export const LANGUAGES = data.languages; // [{ code, name, nativeName }]
