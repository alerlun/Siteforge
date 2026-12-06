// Same preset list the generate-site Edge Function uses (one source of truth).
// Each preset: { id, name, palette, typography, layout, swatches: [bg, text, accent] }.
import presets from '../../supabase/functions/_shared/style-presets.json';

export const STYLE_PRESETS = presets;
