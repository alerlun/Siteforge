// The card that appears in the chat thread after the user describes a new site:
// what was understood (editable), a style row with Surprise me pre-selected, the rest
// behind "More options", and one Build button. Nothing is required: Build with nothing
// touched generates exactly as before (random style).
import { useState } from 'react';
import { formatCredits } from '../lib/credits.js';
import { EXTRA_BUSINESS_KEYS, MAIN_BUSINESS_KEYS, siteTypeFields } from '../lib/briefOptions.js';
import { SITE_TYPES } from '../lib/generatorOptions.js';
import {
  BusinessFields, ColorField, LanguageField, SectionsField, StyleRow, ToneField,
} from './OptionFields.jsx';

// reading: extract-brief is still running (fields may still fill in).
// upfront: extra business keys (phone/address/hours) found in the text or the lead,
// shown with name/type/location instead of under More options.
// folded: start with the business info as one line ("Name · Type · Place  EDIT"), for leads.
// images: the "Your images" field (an ImagesField), rendered after the style row.
// showSiteTypes: the project engine's card (ticket 05): a kind-of-site row, the type's
// own fields and a described style. The HTML engine's card stays business-only.
// onApplyAsEdit: set when a site is on screen and this card was opened for a "new site";
// offers to send the text as an edit of the current site instead.
export default function BriefCard({
  options, onChange, reading, upfront = [], estimate, onBuild, disabled, folded = false,
  onApplyAsEdit, editEstimate, images, inspiration, showSiteTypes = false,
}) {
  const [more, setMore] = useState(false);
  const [businessFolded, setBusinessFolded] = useState(folded);
  const b = options.business ?? {};
  const businessLine = [b.name, b.type, b.location].map((v) => String(v ?? '').trim()).filter(Boolean).join(' · ');
  const mainKeys = [...MAIN_BUSINESS_KEYS, ...EXTRA_BUSINESS_KEYS.filter((k) => upfront.includes(k))];
  const moreKeys = EXTRA_BUSINESS_KEYS.filter((k) => !upfront.includes(k));
  // A site type other than business has its own fields instead of the business ones.
  const typeFields = siteTypeFields(options.siteType);
  const isBusiness = typeFields.length === 0;

  return (
    <div className="card border-accent p-4 font-mono text-sm w-full min-w-0 max-w-full" role="group" aria-label="Website brief">
      {/* min-w-0: a fieldset defaults to min-width: min-content, which would stretch the card
          to the full width of the style row instead of letting the row scroll. */}
      <fieldset disabled={disabled} className="space-y-4 min-w-0 m-0 p-0 border-0">
        {showSiteTypes && (
          <div>
            <div className="label mb-2">kind of site</div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kind of site">
              {SITE_TYPES.map((t) => {
                const selected = (options.siteType ?? 'business') === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`px-3 py-1 border font-mono text-xs ${selected ? 'border-accent text-accent' : 'border-border text-muted hover:text-text'}`}
                    onClick={() => onChange({ ...options, siteType: t.id })}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!isBusiness ? (
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="label">about the site</span>
              {reading && <span className="label" role="status">reading your message…</span>}
            </div>
            <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${reading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
              {typeFields.map((f) => {
                const long = f.max > 300;
                const value = options.details?.[f.key] ?? '';
                const set = (v) => onChange({ ...options, details: { ...(options.details ?? {}), [f.key]: v } });
                return (
                  <label key={f.key} className={`block ${long ? 'sm:col-span-2' : ''}`}>
                    <span className="block font-mono text-[11px] uppercase tracking-wider text-muted mb-1">{f.label}</span>
                    {long ? (
                      <textarea className="input font-mono text-xs w-full" rows={2} value={value} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <input className="input font-mono text-xs w-full" value={value} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} />
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        ) : (
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="label">business</span>
            {reading && (
              <span className="label" role="status">reading your message…</span>
            )}
          </div>
          {businessFolded ? (
            <button
              type="button"
              className="w-full text-left font-mono text-sm text-text hover:text-accent flex items-center justify-between gap-3"
              title="Edit business info"
              onClick={() => setBusinessFolded(false)}
            >
              <span className="truncate">{businessLine || 'No business info'}</span>
              <span className="label shrink-0">edit</span>
            </button>
          ) : (
            <div className={reading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <BusinessFields options={options} onChange={onChange} keys={mainKeys} recommend={reading ? [] : ['name', 'type']} />
            </div>
          )}
        </div>
        )}

        <div className="min-w-0">
          <div className="label mb-2">style</div>
          {showSiteTypes && (
            <label className="block mb-2">
              <span className="block font-mono text-[11px] uppercase tracking-wider text-muted mb-1">
                Describe a style {options.styleId ? '(a chosen preset below wins)' : '(or pick a preset below)'}
              </span>
              <input
                className="input font-mono text-xs w-full"
                value={options.styleText ?? ''}
                maxLength={300}
                placeholder="Dark and moody, neon accents"
                onChange={(e) => onChange({ ...options, styleText: e.target.value })}
              />
            </label>
          )}
          <StyleRow options={options} onChange={onChange} />
        </div>

        {images}

        <div>
          <button
            type="button"
            className="font-mono text-xs uppercase tracking-wider text-muted hover:text-accent"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
          >
            <span className="text-[10px] mr-1.5" aria-hidden="true">{more ? '▼' : '▶'}</span>More options
          </button>
          {more && (
            <div className="mt-3 space-y-4">
              {inspiration}
              {isBusiness && moreKeys.length > 0 && (
                <BusinessFields options={options} onChange={onChange} keys={moreKeys} />
              )}
              <ColorField options={options} onChange={onChange} />
              <ToneField options={options} onChange={onChange} />
              <SectionsField options={options} onChange={onChange} />
              <LanguageField options={options} onChange={onChange} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {onApplyAsEdit && (
            <button
              type="button"
              className="btn text-xs px-3 py-1.5 whitespace-nowrap"
              title="Not a new site? Send the message as an edit of the current site instead"
              onClick={onApplyAsEdit}
            >
              Apply as edit · ~{formatCredits(editEstimate)} credits
            </button>
          )}
          <button type="button" className="btn-primary whitespace-nowrap" onClick={onBuild}>
            Build · ~{formatCredits(estimate)} credits
          </button>
        </div>
      </fieldset>
    </div>
  );
}
