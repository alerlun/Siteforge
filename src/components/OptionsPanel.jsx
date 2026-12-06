// Generation options shown in the chat column (desktop: collapsible, mobile: bottom sheet).
// Every field is optional; untouched options mean "generate as before".
// Field limits mirror generateOptionsSchema in supabase/functions/_shared/validation.ts.
import { STYLE_PRESETS } from '../lib/stylePresets.js';
import { LANGUAGES, SECTIONS, TONES } from '../lib/generatorOptions.js';

const BUSINESS_FIELDS = [
  { key: 'name', label: 'Name', max: 120, placeholder: 'Blue Leaf Coffee' },
  { key: 'type', label: 'Business type', max: 80, placeholder: 'Coffee shop' },
  { key: 'location', label: 'Location', max: 120, placeholder: 'Stockholm' },
  { key: 'phone', label: 'Phone', max: 40, placeholder: '08-123 45 67' },
  { key: 'address', label: 'Address', max: 200, placeholder: 'Main St 12' },
  { key: 'hours', label: 'Opening hours', max: 300, placeholder: 'Mon–Fri 7–18, Sat 9–15' },
];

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

// A fresh panel: business info from the lead (if any), everything else on its default.
export function defaultOptions(meta) {
  return { business: businessFromMeta(meta), styleId: null, brandColor: null, tone: null, sections: [], language: null };
}

// chat_sessions.options (saved optionsPayload) → full panel state. Unknown or missing
// fields fall back to the defaults.
export function optionsFromSaved(saved) {
  const base = defaultOptions(null);
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    business: { ...base.business, ...(saved.business ?? {}) },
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

// The `options` body for generate-site: only what the user set; null when nothing is.
export function optionsPayload(options) {
  const out = {};
  const business = compactBusiness(options?.business);
  if (business) out.business = business;
  if (options?.styleId) out.styleId = options.styleId;
  if (options?.brandColor) out.brandColor = options.brandColor;
  if (options?.tone) out.tone = options.tone;
  if (options?.sections?.length) out.sections = options.sections;
  if (options?.language) out.language = options.language;
  return Object.keys(out).length ? out : null;
}

export default function OptionsPanel({ options, onChange, disabled }) {
  const business = options.business ?? EMPTY_BUSINESS;
  const setBusiness = (key, value) => onChange({ ...options, business: { ...business, [key]: value } });
  const styleId = options.styleId ?? null;
  const selectedPreset = STYLE_PRESETS.find((p) => p.id === styleId);
  const sections = options.sections ?? [];

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div>
        <div className="label mb-2">business info</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {BUSINESS_FIELDS.map((f) => (
            <label key={f.key} className={`block ${f.key === 'hours' ? 'sm:col-span-2' : ''}`}>
              <span className="block font-mono text-[11px] uppercase tracking-wider text-muted mb-1">{f.label}</span>
              <input
                className="input font-mono text-xs w-full"
                value={business[f.key] ?? ''}
                maxLength={f.max}
                placeholder={f.placeholder}
                onChange={(e) => setBusiness(f.key, e.target.value)}
              />
            </label>
          ))}
        </div>
      </div>
      <div>
        <div className="label mb-2">style</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Style">
          <StyleCard
            name="Surprise me"
            selected={styleId === null}
            onSelect={() => onChange({ ...options, styleId: null })}
          />
          {STYLE_PRESETS.map((p) => (
            <StyleCard
              key={p.id}
              name={p.name}
              swatches={p.swatches}
              selected={styleId === p.id}
              onSelect={() => onChange({ ...options, styleId: p.id })}
            />
          ))}
        </div>
      </div>
      <div>
        <div className="label mb-2">brand color</div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <input
            type="color"
            aria-label="Brand color"
            className="w-8 h-8 p-0 border border-border bg-transparent cursor-pointer"
            value={options.brandColor ?? selectedPreset?.swatches[2] ?? '#c9a84c'}
            onChange={(e) => onChange({ ...options, brandColor: e.target.value })}
          />
          {options.brandColor ? (
            <>
              <span>{options.brandColor}</span>
              <button type="button" className="text-muted hover:text-accent" onClick={() => onChange({ ...options, brandColor: null })}>
                reset
              </button>
            </>
          ) : (
            <span className="text-muted">style's accent</span>
          )}
        </div>
      </div>
      <div>
        <div className="label mb-2">tone</div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tone">
          {[{ id: null, label: 'Auto' }, ...TONES].map((t) => (
            <Chip
              key={t.id ?? 'auto'}
              role="radio"
              selected={(options.tone ?? null) === t.id}
              onClick={() => onChange({ ...options, tone: t.id })}
            >
              {t.label}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <div className="label mb-2">extra sections</div>
        <div className="flex flex-wrap gap-2">
          {SECTIONS.map((sec) => {
            const on = sections.includes(sec.id);
            return (
              <Chip
                key={sec.id}
                role="checkbox"
                selected={on}
                onClick={() => onChange({
                  ...options,
                  sections: on ? sections.filter((x) => x !== sec.id) : [...sections, sec.id],
                })}
              >
                {on ? '✓ ' : '+ '}{sec.label}
              </Chip>
            );
          })}
        </div>
      </div>
      <div>
        <label className="block">
          <span className="label mb-2 block">language</span>
          <select
            className="input font-mono text-xs w-full"
            value={options.language ?? ''}
            onChange={(e) => onChange({ ...options, language: e.target.value || null })}
          >
            <option value="">Auto (from location)</option>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.name} — {l.nativeName}</option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

function StyleCard({ name, swatches, selected, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`card p-2 text-left font-mono text-[11px] leading-tight transition-colors ${
        selected ? 'border-accent text-accent' : 'text-text hover:border-accent'
      }`}
    >
      <span className="flex gap-1 mb-1.5" aria-hidden="true">
        {swatches
          ? swatches.map((c, i) => (
            <span key={i} className="inline-block w-3 h-3 border border-border" style={{ background: c }} />
          ))
          : <span className="inline-block h-3 text-muted">?</span>}
      </span>
      <span className="block">{name}</span>
    </button>
  );
}

function Chip({ role, selected, onClick, children }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onClick}
      className={`border px-2 py-1 font-mono text-[11px] transition-colors ${
        selected ? 'border-accent text-accent' : 'border-border text-muted hover:text-text'
      }`}
      style={{ borderRadius: 2 }}
    >
      {children}
    </button>
  );
}
