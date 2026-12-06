// What changed in the Options panel since the site on screen was built, and how to apply it:
// style or language → a new build ("Rebuild with new style"); everything else → one chat
// edit with a readable change request ("Apply changes").
import { STYLE_PRESETS } from './stylePresets.js';
import { LANGUAGES, SECTIONS, TONES } from './generatorOptions.js';

const BUSINESS_LABELS = {
  name: 'business name',
  type: 'business type',
  location: 'location',
  phone: 'phone number',
  address: 'address',
  hours: 'opening hours',
};

const label = (list, id, key = 'id') => list.find((x) => x[key] === id)?.label ?? id;
const clean = (v) => String(v ?? '').trim();

// built / current: full panel state (see defaultOptions in lib/briefOptions.js).
// Returns { rebuild, rebuildReason, edits: string[] }.
export function optionChanges(built, current) {
  const result = { rebuild: false, rebuildReason: '', edits: [] };
  if (!built || !current) return result;

  const styleChanged = (built.styleId ?? null) !== (current.styleId ?? null);
  const langChanged = (built.language ?? null) !== (current.language ?? null);
  if (styleChanged || langChanged) {
    result.rebuild = true;
    const style = STYLE_PRESETS.find((p) => p.id === current.styleId)?.name ?? 'a new style';
    const lang = LANGUAGES.find((l) => l.code === current.language)?.name ?? 'the detected language';
    result.rebuildReason = styleChanged && langChanged
      ? `Rebuild the website in ${style}, written in ${lang}.`
      : styleChanged
        ? `Rebuild the website in ${style}.`
        : `Rebuild the website written in ${lang}.`;
  }

  if ((built.brandColor ?? null) !== (current.brandColor ?? null)) {
    result.edits.push(current.brandColor
      ? `Change the accent colour to ${current.brandColor} everywhere it is used (buttons, links, highlights). Keep text on the accent readable.`
      : 'Drop the custom accent colour: use an accent that fits the design\'s original palette.');
  }

  if ((built.tone ?? null) !== (current.tone ?? null) && current.tone) {
    result.edits.push(`Rewrite the visible copy in a ${label(TONES, current.tone).toLowerCase()} tone of voice. Keep the facts and the layout.`);
  }

  const before = new Set(built.sections ?? []);
  const after = new Set(current.sections ?? []);
  for (const id of after) {
    if (!before.has(id)) result.edits.push(`Add a ${label(SECTIONS, id)} section between the testimonial and the CTA, matching the existing design.`);
  }
  for (const id of before) {
    if (!after.has(id)) result.edits.push(`Remove the ${label(SECTIONS, id)} section.`);
  }

  for (const [key, name] of Object.entries(BUSINESS_LABELS)) {
    const was = clean(built.business?.[key]);
    const now = clean(current.business?.[key]);
    if (was === now) continue;
    result.edits.push(now
      ? `Change the ${name} to "${now}" everywhere it appears.`
      : `Remove the ${name} from the site.`);
  }

  return result;
}

// One chat message for the Apply changes edit.
export function editRequest(edits) {
  return edits.length === 1 ? edits[0] : `Make these changes:\n${edits.map((e) => `- ${e}`).join('\n')}`;
}
