// Chips under the latest result: each opens a small card with one part of the brief.
// The card's button comes from optionChanges(built, current): style or language → Rebuild,
// anything else → Apply changes (one chat edit), nothing changed → disabled.
import { formatCredits } from '../lib/credits.js';
import { BUSINESS_FIELDS } from '../lib/briefOptions.js';
import {
  BusinessFields, ColorField, LanguageField, SectionsField, StyleRow, ToneField,
} from './OptionFields.jsx';

export const CHIPS = [
  { id: 'style', label: 'Style', title: 'Style' },
  { id: 'business', label: 'Business info', title: 'Business info' },
  { id: 'sections', label: 'Sections', title: 'Sections' },
  { id: 'images', label: 'Images', title: 'Images' },
  { id: 'more', label: 'More', title: 'Colour, tone & language' },
];

const ALL_BUSINESS_KEYS = BUSINESS_FIELDS.map((f) => f.key);

export function ResultChips({ open, onOpen }) {
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Change the site">
      <span className="label mr-1">change</span>
      {CHIPS.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={open === c.id}
          onClick={() => onOpen(open === c.id ? null : c.id)}
          className={`border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors ${
            open === c.id ? 'bg-accent border-accent text-black' : 'border-border text-muted hover:text-accent hover:border-accent'
          }`}
          style={{ borderRadius: 2 }}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

// changes: optionChanges(built, options). onApply(changes) runs the right action.
// images: the ImagesField for the 'images' chip. Images are saved as they are added or
// removed; the next build or edit uses them.
export function ChipCard({
  kind, options, onChange, changes, onApply, onClose, applyEstimate, rebuildEstimate, disabled, images,
}) {
  const chip = CHIPS.find((c) => c.id === kind);
  if (!chip) return null;
  const hasEdits = changes.edits.length > 0;
  const changed = changes.rebuild || hasEdits;

  return (
    <div className="card p-4 font-mono text-sm w-full min-w-0" role="group" aria-label={chip.title}>
      <fieldset disabled={disabled} className="space-y-4 min-w-0 m-0 p-0 border-0">
        <div className="flex items-center justify-between">
          <span className="label">{chip.title}</span>
          <button type="button" className="text-muted hover:text-accent text-xs" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {kind === 'style' && <StyleRow options={options} onChange={onChange} />}
        {kind === 'business' && <BusinessFields options={options} onChange={onChange} keys={ALL_BUSINESS_KEYS} />}
        {kind === 'sections' && <SectionsField options={options} onChange={onChange} />}
        {kind === 'images' && images}
        {kind === 'more' && (
          <>
            <ColorField options={options} onChange={onChange} />
            <ToneField options={options} onChange={onChange} />
            <LanguageField options={options} onChange={onChange} />
          </>
        )}

        {kind === 'images' ? (
          <p className="text-[11px] text-muted">
            Saved with this chat. Ask for them in a message, e.g. "add the team photo to the about section".
          </p>
        ) : (
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {changes.rebuild && hasEdits && (
            <span className="text-[11px] text-muted">A rebuild also applies the other changes.</span>
          )}
          <button
            type="button"
            className="btn-primary whitespace-nowrap"
            disabled={!changed}
            title={changes.rebuild ? 'Style and language need a new build' : undefined}
            onClick={() => onApply(changes)}
          >
            {!changed
              ? 'No changes'
              : changes.rebuild
                ? `Rebuild · ~${formatCredits(rebuildEstimate)} credits`
                : `Apply changes · ~${formatCredits(applyEstimate)} credits`}
          </button>
        </div>
        )}
      </fieldset>
    </div>
  );
}
