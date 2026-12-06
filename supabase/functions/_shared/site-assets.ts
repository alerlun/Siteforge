// Images uploaded in the generator chat, as used by generate-site
// (spec 2026-12-05, Part 3; tables in migrations 20261206130000 / 20261206130100).
//
// Each upload is two files in the public site-assets bucket: <uuid>.webp (max 1920 px,
// embedded in the site) and <uuid>_512.webp (what Claude looks at, ~350 tokens).
// Claude never sees or writes real URLs: it gets placeholders like {{IMG:hero}} and the
// server swaps them for public URLs after generation.

export const BUCKET = 'site-assets';
export const MAX_ASSETS = 8;
export const MAX_REFERENCES = 3;
// Credit estimate allowances (Claude vision ≈ width × height / 750 tokens). Keep in sync
// with src/lib/credits.js.
export const ASSET_IMAGE_TOKENS = 350;
export const REFERENCE_IMAGE_TOKENS = 1600;

export interface AssetRow {
  id: string;
  kind: 'asset' | 'reference';
  role: string | null;
  storage_path: string;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface PlacedAsset {
  key: string;       // placeholder key: {{IMG:<key>}}
  role: string;
  url: string;       // full-size public URL, embedded in the site
  smallUrl: string;  // 512 px variant, shown to Claude
  width: number | null;
  height: number | null;
}

export function smallPath(path: string): string {
  return path.replace(/\.webp$/i, '_512.webp');
}

// Logo and hero first (they have fixed places), then the rest in upload order.
const ROLE_ORDER = ['logo', 'hero', 'gallery', 'team', 'interior', 'other'];

// deno-lint-ignore no-explicit-any
export async function loadAssets(supabase: any, userId: string, ids: string[] | null | undefined): Promise<{
  assets: AssetRow[];
  references: AssetRow[];
}> {
  if (!ids?.length) return { assets: [], references: [] };
  const { data, error } = await supabase
    .from('site_assets')
    .select('id, kind, role, storage_path, width, height, created_at')
    .in('id', ids)
    .eq('user_id', userId) // only the caller's own images, whatever ids were sent
    .order('created_at');
  if (error) throw new Error(`site_assets: ${error.message}`);
  const rows = (data ?? []) as AssetRow[];
  const assets = rows
    .filter((r) => r.kind === 'asset')
    .sort((a, b) => ROLE_ORDER.indexOf(a.role ?? 'other') - ROLE_ORDER.indexOf(b.role ?? 'other'))
    .slice(0, MAX_ASSETS);
  const references = rows.filter((r) => r.kind === 'reference').slice(0, MAX_REFERENCES);
  return { assets, references };
}

// Gives each asset its placeholder key: the role alone when it is the only one of its
// role ({{IMG:hero}}), numbered when there are several ({{IMG:gallery-1}}, {{IMG:gallery-2}}).
// deno-lint-ignore no-explicit-any
export function placeAssets(supabase: any, rows: AssetRow[]): PlacedAsset[] {
  const perRole = new Map<string, number>();
  for (const r of rows) perRole.set(r.role ?? 'other', (perRole.get(r.role ?? 'other') ?? 0) + 1);
  const seen = new Map<string, number>();
  const publicUrl = (path: string) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string;
  return rows.map((r) => {
    const role = r.role ?? 'other';
    const n = (seen.get(role) ?? 0) + 1;
    seen.set(role, n);
    return {
      key: (perRole.get(role) ?? 0) > 1 ? `${role}-${n}` : role,
      role,
      url: publicUrl(r.storage_path),
      smallUrl: publicUrl(smallPath(r.storage_path)),
      width: r.width,
      height: r.height,
    };
  });
}

// deno-lint-ignore no-explicit-any
export function referenceUrls(supabase: any, rows: AssetRow[]): string[] {
  // The 1920 px original: the API scales it down to its own vision limit (~1 600 tokens).
  return rows.map((r) => supabase.storage.from(BUCKET).getPublicUrl(r.storage_path).data.publicUrl as string);
}

// Instructions for the dynamic system block (never the cached static block).
export function assetsPrompt(placed: PlacedAsset[]): string {
  const list = placed.map((p) => `- {{IMG:${p.key}}} — ${p.role}${p.width && p.height ? ` (${p.width}×${p.height})` : ''}`).join('\n');
  return `THE BUSINESS'S OWN IMAGES (shown to you in the user message):
${list}
- Use these exact placeholders as image sources: <img src="{{IMG:key}}" alt="…"> or CSS url('{{IMG:key}}'). They are replaced with real image URLs afterwards; the rule against external resources does not apply to them.
- Never invent other image URLs or placeholders. Place each image where its role says: the logo in the navigation and footer, the hero image in the hero, gallery/team/interior images in fitting sections. Write a short, specific alt text for each.
- Use every image at least once. Where no image fits, keep the styled placeholder approach.`;
}

// Chat edits: a text-only list of the chat's own images (no vision, so an edit stays
// cheap), so "add the team photo to the about section" works, also for images uploaded
// after the site was built. Empty string when the chat has none.
export function editAssetsText(placed: PlacedAsset[]): string {
  if (!placed.length) return '';
  const list = placed.map((p) => `- {{IMG:${p.key}}} — ${p.role} — ${p.url}`).join('\n');
  return `THE BUSINESS'S OWN IMAGES (placeholder — role — URL):
${list}
To add one of these images, write its placeholder as the source, e.g. <img src="{{IMG:${placed[0].key}}}" alt="…"> or url('{{IMG:${placed[0].key}}}'); it becomes the URL afterwards. An image already in the site appears by its URL. Never invent other image URLs or placeholders.

`;
}

export function referencesPrompt(count: number): string {
  return `INSPIRATION (${count} image${count === 1 ? '' : 's'} at the end of the user message): use ${count === 1 ? 'it' : 'them'} only as a reference for layout, composition and mood. Do not copy text, logos, branding or images from ${count === 1 ? 'it' : 'them'}, and never embed ${count === 1 ? 'it' : 'them'} in the site.`;
}

// Content blocks for the final user message: each own image labelled with its placeholder,
// then the inspiration images, then the text.
export function imageBlocks(placed: PlacedAsset[], refUrls: string[]): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  for (const p of placed) {
    blocks.push({ type: 'text', text: `Image {{IMG:${p.key}}} (${p.role}):` });
    blocks.push({ type: 'image', source: { type: 'url', url: p.smallUrl } });
  }
  refUrls.forEach((url, i) => {
    blocks.push({ type: 'text', text: `Inspiration image ${i + 1} (reference only, never embed):` });
    blocks.push({ type: 'image', source: { type: 'url', url } });
  });
  return blocks;
}

const PLACEHOLDER_RE = /\{\{\s*IMG:\s*([a-z0-9-]+)\s*\}\}/gi;

// Swaps {{IMG:key}} for public URLs. An <img> pointing at an unknown placeholder is
// removed; any other unknown placeholder becomes an empty string. No "{{IMG:" survives.
export function replaceImagePlaceholders(html: string, placed: PlacedAsset[]): string {
  const urls = new Map(placed.map((p) => [p.key.toLowerCase(), p.url]));
  const withoutBrokenImgs = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const m = [...tag.matchAll(PLACEHOLDER_RE)];
    return m.some((x) => !urls.has(x[1].toLowerCase())) ? '' : tag;
  });
  return withoutBrokenImgs.replace(PLACEHOLDER_RE, (_m, key: string) => urls.get(key.toLowerCase()) ?? '');
}
