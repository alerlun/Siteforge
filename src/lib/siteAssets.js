// Images uploaded in the generator chat (spec 2026-12-05, Part 3).
// Files: public bucket site-assets, two per image: <user_id>/<uuid>.webp (max 1920 px,
// embedded in generated sites) and <user_id>/<uuid>_512.webp (what Claude looks at;
// the project has no Storage image transformations, so the browser makes the small one).
// See migration 20261206130000. Rows: public.site_assets (20261206130100), owner-only RLS.
import { supabase } from './supabase.js';

export const BUCKET = 'site-assets';
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ACCEPT_ATTR = ACCEPTED_TYPES.join(',');
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
// The bucket refuses files over 3 MB; the browser re-encodes until it fits.
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_SIDE = 1920;
const SMALL_SIDE = 512;

// Same rule as smallPath() in supabase/functions/_shared/site-assets.ts.
export function smallPath(storagePath) {
  return storagePath.replace(/.webp$/i, '_512.webp');
}

export const ASSET_ROLES = [
  { id: 'logo', label: 'Logo' },
  { id: 'hero', label: 'Hero' },
  { id: 'gallery', label: 'Gallery' },
  { id: 'team', label: 'Team' },
  { id: 'interior', label: 'Interior' },
  { id: 'other', label: 'Other' },
];

export function publicUrl(storagePath) {
  return supabase.storage.from(BUCKET).getPublicUrl(storagePath).data.publicUrl;
}

const withUrl = (row) => ({ ...row, url: publicUrl(row.storage_path) });

// A user-facing reason a file cannot be used, or null when it can.
export function rejectReason(file) {
  if (!ACCEPTED_TYPES.includes(file.type)) return `${file.name}: only JPG, PNG or WebP images.`;
  if (file.size > MAX_INPUT_BYTES) return `${file.name}: larger than 10 MB.`;
  return null;
}

// Downscale to maxSide on the long side and encode as webp.
async function toWebp(bitmap, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob) throw new Error('This browser cannot convert images.');
    if (blob.size <= MAX_UPLOAD_BYTES) return { blob, width, height };
  }
  throw new Error('The image is still too large after compressing.');
}

// Uploads one image and records it. kind: 'asset' | 'reference'; role only for assets.
// sessionId may be null (a chat that does not exist yet; see linkAssetsToSession).
export async function uploadAsset({ file, userId, sessionId = null, kind = 'asset', role = 'other' }) {
  const bitmap = await createImageBitmap(file);
  let full;
  let small;
  try {
    full = await toWebp(bitmap, MAX_SIDE);
    small = await toWebp(bitmap, SMALL_SIDE);
  } finally {
    bitmap.close?.();
  }
  const { blob, width, height } = full;
  const path = `${userId}/${crypto.randomUUID()}.webp`;
  const bucket = supabase.storage.from(BUCKET);
  for (const [p, b] of [[path, blob], [smallPath(path), small.blob]]) {
    const { error: upErr } = await bucket.upload(p, b, { contentType: 'image/webp', upsert: false });
    if (upErr) {
      if (p !== path) await bucket.remove([path]);
      // The insert policy refuses files past 300 per user (150 images: two files each).
      if (/row-level security/i.test(upErr.message)) throw new Error('Image limit reached (150 images). Remove some images first.');
      throw new Error(`Upload failed: ${upErr.message}`);
    }
  }
  const { data, error } = await supabase
    .from('site_assets')
    .insert({
      user_id: userId,
      session_id: sessionId,
      storage_path: path,
      kind,
      role: kind === 'asset' ? role : null,
      width,
      height,
    })
    .select()
    .single();
  if (error) {
    await bucket.remove([path, smallPath(path)]);
    throw new Error(`Upload failed: ${error.message}`);
  }
  return withUrl(data);
}

export async function listAssets(sessionId) {
  if (!sessionId) return [];
  const { data, error } = await supabase
    .from('site_assets')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at');
  if (error) {
    console.error('[assets] list failed', error);
    return [];
  }
  return (data ?? []).map(withUrl);
}

export async function updateAsset(id, patch) {
  const { data, error } = await supabase.from('site_assets').update(patch).eq('id', id).select().single();
  if (error) throw new Error(`Could not update the image: ${error.message}`);
  return withUrl(data);
}

// Removes the file and the row. A site that already uses the image loses it.
export async function deleteAsset(asset) {
  const { error: fileErr } = await supabase.storage.from(BUCKET).remove([asset.storage_path, smallPath(asset.storage_path)]);
  if (fileErr) throw new Error(`Could not remove the image: ${fileErr.message}`);
  const { error } = await supabase.from('site_assets').delete().eq('id', asset.id);
  if (error) throw new Error(`Could not remove the image: ${error.message}`);
}

// Images added before the chat existed get the chat once the first build created it.
export async function linkAssetsToSession(ids, sessionId) {
  if (!ids.length || !sessionId) return;
  const { error } = await supabase
    .from('site_assets')
    .update({ session_id: sessionId })
    .in('id', ids)
    .is('session_id', null);
  if (error) console.error('[assets] link to chat failed', error);
}
