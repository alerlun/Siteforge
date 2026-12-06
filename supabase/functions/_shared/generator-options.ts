// Typed access to the generator option lists. The data lives in generator-options.json
// so the frontend's Options panel shows exactly the ids the server accepts.
import data from './generator-options.json' with { type: 'json' };

export interface LangInfo { code: string; name: string; nativeName: string; }

export const TONE_IDS = data.tones.map((t) => t.id) as [string, ...string[]];
export const SECTION_IDS = data.sections.map((s) => s.id) as [string, ...string[]];
export const LANGUAGES = data.languages as readonly LangInfo[];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [string, ...string[]];
