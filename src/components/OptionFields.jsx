// The pieces the BriefCard (and the result chips' small cards) are built from.
// State and helpers live in src/lib/briefOptions.js.
import { STYLE_PRESETS } from '../lib/stylePresets.js';
import { LANGUAGES, SECTIONS, TONES } from '../lib/generatorOptions.js';
import { BUSINESS_FIELDS, EMPTY_BUSINESS } from '../lib/briefOptions.js';

// keys: which business fields to show. `recommend`: keys marked when empty.
export function BusinessFields({ options, onChange, keys, recommend = [] }) {
  const business = options.business ?? EMPTY_BUSINESS;
  const setBusiness = (key, value) => onChange({ ...options, business: { ...business, [key]: value } });
  const fields = BUSINESS_FIELDS.filter((f) => keys.includes(f.key));
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {fields.map((f) => {
        const missing = recommend.includes(f.key) && !String(business[f.key] ?? '').trim();
        return (
          <label key={f.key} className={`block ${f.key === 'hours' || f.key === 'address' ? 'sm:col-span-2' : ''}`}>
            <span className="flex items-baseline justify-between gap-2 font-mono text-[11px] uppercase tracking-wider text-muted mb-1">
              <span>{f.label}</span>
              {missing && <span className="text-accent">missing · recommended</span>}
            </span>
            <input
              className={`input font-mono text-xs w-full ${missing ? 'border-accent/60' : ''}`}
              value={business[f.key] ?? ''}
              maxLength={f.max}
              placeholder={f.placeholder}
              onChange={(e) => setBusiness(f.key, e.target.value)}
            />
          </label>
        );
      })}
    </div>
  );
}

// One horizontally scrolling row: Surprise me first, then every preset.
export function StyleRow({ options, onChange }) {
  const styleId = options.styleId ?? null;
  return (
    <div
      className="flex flex-nowrap gap-2 overflow-x-auto p-0.5 pb-2 w-full min-w-0"
      role="radiogroup"
      aria-label="Style"
    >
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
  );
}

export function ColorField({ options, onChange }) {
  const selectedPreset = STYLE_PRESETS.find((p) => p.id === options.styleId);
  return (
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
  );
}

export function ToneField({ options, onChange }) {
  return (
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
  );
}

export function SectionsField({ options, onChange }) {
  const sections = options.sections ?? [];
  return (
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
              {sec.label}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}

export function LanguageField({ options, onChange }) {
  return (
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
  );
}

function StyleCard({ name, swatches, selected, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`card shrink-0 w-28 p-2 text-left font-mono text-[11px] leading-tight transition-colors ${
        selected ? 'ring-1 ring-accent text-accent' : 'text-text hover:ring-1 hover:ring-accent/50'
      }`}
    >
      <span className="flex gap-1 mb-1.5" aria-hidden="true">
        {swatches
          ? swatches.map((c, i) => (
            <span key={i} className="inline-block w-3 h-3 border border-border" style={{ background: c }} />
          ))
          : [0, 1, 2].map((i) => <span key={i} className="inline-block w-3 h-3 border border-dashed border-muted" />)}
      </span>
      <span className="block">{name}</span>
    </button>
  );
}

export function Chip({ role, selected, onClick, children }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onClick}
      className={`border px-2 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors ${
        selected ? 'bg-accent border-accent text-black' : 'border-border text-muted hover:text-accent hover:border-accent'
      }`}
      style={{ borderRadius: 2 }}
    >
      {children}
    </button>
  );
}
