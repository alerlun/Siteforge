// Typed access to the generator option lists. The data lives in generator-options.json
// so the frontend's Options panel shows exactly the ids the server accepts.
import data from './generator-options.json' with { type: 'json' };

export interface LangInfo { code: string; name: string; nativeName: string; }

export const TONE_IDS = data.tones.map((t) => t.id) as [string, ...string[]];
export const SECTION_IDS = data.sections.map((s) => s.id) as [string, ...string[]];
export const LANGUAGES = data.languages as readonly LangInfo[];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [string, ...string[]];

// Kinds of site the brief card offers (ticket 05). 'business' uses the business fields;
// the others have their own fields, stored in options.details.
export interface SiteTypeField { key: string; label: string; max: number; placeholder: string; }
export interface SiteType { id: string; label: string; fields: SiteTypeField[]; }
export const SITE_TYPES = data.siteTypes as readonly SiteType[];
export const SITE_TYPE_IDS = SITE_TYPES.map((t) => t.id) as [string, ...string[]];
// Every detail key any site type uses, with the largest length any type allows.
export const DETAIL_MAX: Record<string, number> = {};
for (const t of SITE_TYPES) for (const f of t.fields) DETAIL_MAX[f.key] = Math.max(DETAIL_MAX[f.key] ?? 0, f.max);
