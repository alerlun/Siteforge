// Generation options ("the brief"): the state behind the chat's BriefCard.
// Every field is optional; untouched options mean "generate as before".
// Field limits mirror generateOptionsSchema in supabase/functions/_shared/validation.ts.
import { STYLE_PRESETS } from './stylePresets.js';
import { LANGUAGES, SECTIONS, SITE_TYPES, TONES } from './generatorOptions.js';

export const BUSINESS_FIELDS = [
  { key: 'name', label: 'Name', max: 120, placeholder: 'Blue Leaf Coffee' },
  { key: 'type', label: 'Business type', max: 80, placeholder: 'Coffee shop' },
  { key: 'location', label: 'Location', max: 120, placeholder: 'Stockholm' },
  { key: 'phone', label: 'Phone', max: 40, placeholder: '08-123 45 67' },
  { key: 'address', label: 'Address', max: 200, placeholder: 'Main St 12' },
  { key: 'hours', label: 'Opening hours', max: 300, placeholder: 'Mon–Fri 7–18, Sat 9–15' },
];

// Shown in the card from the start; the others only when they have a value.
export const MAIN_BUSINESS_KEYS = ['name', 'type', 'location'];
export const EXTRA_BUSINESS_KEYS = ['phone', 'address', 'hours'];

export const EMPTY_BUSINESS = { name: '', type: '', location: '', phone: '', address: '', hours: '' };

// Lead hand-off (location.state.meta) or a saved site row → business fields.
export function businessFromMeta(meta) {
  return {
    ...EMPTY_BUSINESS,
    name: meta?.businessName ?? '',
    type: meta?.businessType ?? '',
    location: meta?.clientLocation ?? '',
    phone: meta?.phone ?? '',
    address: meta?.address ?? '',
    hours: meta?.hours ?? '',
  };
}

// The fields of a site type other than business ([] for business or no type).
export function siteTypeFields(siteType) {
  return SITE_TYPES.find((t) => t.id === siteType)?.fields ?? [];
}

// A fresh brief: business info from the lead (if any), everything else on its default.
// siteType null = business (today's card); details = the other types' own fields;
// styleText = a style the user described in words (used when no preset is chosen).
export function defaultOptions(meta) {
  return {
    siteType: null, business: businessFromMeta(meta), details: {}, styleId: null, styleText: '',
    brandColor: null, tone: null, sections: [], language: null,
  };
}

// chat_sessions.options (saved optionsPayload) → full brief state. Unknown or missing
// fields fall back to the defaults.
export function optionsFromSaved(saved) {
  const base = defaultOptions(null);
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    siteType: SITE_TYPES.some((t) => t.id === saved.siteType) ? saved.siteType : null,
    business: { ...base.business, ...(saved.business ?? {}) },
    details: saved.details && typeof saved.details === 'object' ? { ...saved.details } : {},
    styleText: typeof saved.styleText === 'string' ? saved.styleText : '',
    // Ids no longer offered are dropped, so an old chat never sends an invalid option.
    styleId: STYLE_PRESETS.some((p) => p.id === saved.styleId) ? saved.styleId : null,
    brandColor: /^#[0-9a-f]{6}$/i.test(saved.brandColor ?? '') ? saved.brandColor : null,
    tone: TONES.some((t) => t.id === saved.tone) ? saved.tone : null,
    sections: Array.isArray(saved.sections) ? saved.sections.filter((id) => SECTIONS.some((x) => x.id === id)) : [],
    language: LANGUAGES.some((l) => l.code === saved.language) ? saved.language : null,
  };
}

// Only the filled-in fields, trimmed; null when nothing is set.
export function compactBusiness(business) {
  const out = {};
  for (const { key } of BUSINESS_FIELDS) {
    const v = String(business?.[key] ?? '').trim();
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

// The `options` body for generate-site (and chat_sessions.options): only what the user
// set; null when nothing is.
export function optionsPayload(options) {
  const out = {};
  const fields = siteTypeFields(options?.siteType);
  if (options?.siteType) out.siteType = options.siteType;
  // Business details for a business site (or no type, as before); the type's own fields
  // otherwise. Only the current type's fields are sent.
  if (!fields.length) {
    const business = compactBusiness(options?.business);
    if (business) out.business = business;
  } else {
    const details = {};
    for (const f of fields) {
      const v = String(options?.details?.[f.key] ?? '').trim().slice(0, f.max);
      if (v) details[f.key] = v;
    }
    if (Object.keys(details).length) out.details = details;
  }
  if (options?.styleId) out.styleId = options.styleId;
  const styleText = String(options?.styleText ?? '').trim().slice(0, 300);
  if (styleText) out.styleText = styleText;
  if (options?.brandColor) out.brandColor = options.brandColor;
  if (options?.tone) out.tone = options.tone;
  if (options?.sections?.length) out.sections = options.sections;
  if (options?.language) out.language = options.language;
  return Object.keys(out).length ? out : null;
}

// Fold an extract-brief answer into the brief. A field is filled when it is empty, or
// when it still holds what the previous extract put there (the user has not edited it),
// so a follow-up like "actually it's in Malmö" updates the location but never overwrites
// something the user typed or a lead's own details.
export function mergeExtracted(options, answer, previous) {
  if (!answer) return options;
  const business = { ...options.business };
  for (const { key } of BUSINESS_FIELDS) {
    const next = answer.business?.[key];
    const cur = String(business[key] ?? '');
    if (next && (!cur || cur === (previous?.business?.[key] ?? null))) business[key] = next;
  }
  // The site type, the type's fields and a described style follow the same rule: filled
  // when empty or still what the previous extract put there.
  const siteType = answer.siteType && SITE_TYPES.some((t) => t.id === answer.siteType)
    && (!options.siteType || options.siteType === (previous?.siteType ?? null))
    ? answer.siteType
    : options.siteType;
  const details = { ...(options.details ?? {}) };
  for (const [key, next] of Object.entries(answer.details ?? {})) {
    const cur = String(details[key] ?? '');
    if (next && (!cur || cur === (previous?.details?.[key] ?? null))) details[key] = next;
  }
  const styleText = answer.style && (!options.styleText || options.styleText === (previous?.style ?? null))
    ? answer.style
    : options.styleText;
  const language = answer.language
    && LANGUAGES.some((l) => l.code === answer.language)
    && (!options.language || options.language === (previous?.language ?? null))
    ? answer.language
    : options.language;
  return { ...options, siteType, business, details, styleText, language };
}

// "Maria's bakery · Bakery · Lund · Editorial Boutique" for the line above the thread.
export function briefSummary(options) {
  const b = options?.business ?? {};
  const style = STYLE_PRESETS.find((p) => p.id === options?.styleId)?.name
    ?? (String(options?.styleText ?? '').trim() ? 'Your style' : 'Surprise style');
  const fields = siteTypeFields(options?.siteType);
  const what = fields.length
    ? [options.details?.name, SITE_TYPES.find((t) => t.id === options.siteType)?.label, options.details?.profession]
    : [b.name, b.type, b.location];
  return [...what, style].map((v) => String(v ?? '').trim()).filter(Boolean).join(' · ');
}
