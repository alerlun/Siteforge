// Typed access to the style presets. The data lives in style-presets.json so the
// frontend (Vite) can import the same file for the style picker.
import presets from './style-presets.json' with { type: 'json' };

export interface StylePreset {
  id: string;
  name: string;
  palette: string;
  typography: string;
  layout: string;
  swatches: [string, string, string];
}

export const STYLE_PRESETS = presets as unknown as readonly StylePreset[];
