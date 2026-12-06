// Drop zone + thumbnails for the chat's uploaded images of one kind.
// kind 'asset' = the business's own images (each with a role); 'reference' = inspiration.
// The parent owns the list and does the uploads (see src/lib/siteAssets.js).
import { useRef, useState } from 'react';
import { ACCEPT_ATTR, ASSET_ROLES } from '../lib/siteAssets.js';

export default function ImagesField({
  kind = 'asset', assets, uploads, onAdd, onUpdate, onRemove, disabled, title, hint,
}) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const mine = assets.filter((a) => a.kind === kind);
  const pending = uploads.filter((u) => u.kind === kind);

  function pick(files) {
    if (!files?.length || disabled) return;
    onAdd([...files], kind);
  }

  return (
    <div className="min-w-0">
      {title && <div className="label mb-2">{title}</div>}
      <div
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !disabled) { e.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
        className={`border border-dashed px-3 py-3 font-mono text-xs text-center cursor-pointer transition-colors ${
          over ? 'border-accent text-accent' : 'border-border text-muted hover:text-text hover:border-muted'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        style={{ borderRadius: 2 }}
      >
        {hint ?? 'Drop images here or click to choose (JPG, PNG, WebP · max 10 MB)'}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          className="hidden"
          onChange={(e) => { pick(e.target.files); e.target.value = ''; }}
        />
      </div>

      {(mine.length > 0 || pending.length > 0) && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {mine.map((a) => (
            <li key={a.id} className="w-28 font-mono text-[11px]">
              <div className="relative">
                <img
                  src={a.url}
                  alt={kind === 'asset' ? `${a.role ?? 'image'}` : 'inspiration'}
                  className="w-28 h-[4.5rem] object-cover border border-border bg-bg"
                  loading="lazy"
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onRemove(a)}
                  title="Remove image"
                  aria-label="Remove image"
                  className="absolute top-0.5 right-0.5 w-5 h-5 leading-none bg-black/70 text-text hover:text-accent"
                >
                  ✕
                </button>
              </div>
              {/* One menu for both kinds: a role puts the image in the site, "Inspiration"
                  makes it a reference only. Switching moves it to the other field. */}
              <select
                className="input font-mono text-[11px] mt-1"
                // .input sets its own padding (not a Tailwind layer), so override inline.
                style={{ padding: '2px 4px' }}
                value={a.kind === 'reference' ? 'reference' : (a.role ?? 'other')}
                disabled={disabled}
                aria-label="How to use this image"
                onChange={(e) => onUpdate(a, e.target.value === 'reference'
                  ? { kind: 'reference', role: null }
                  : { kind: 'asset', role: e.target.value })}
              >
                {ASSET_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                <option value="reference">Inspiration</option>
              </select>
            </li>
          ))}
          {pending.map((u) => (
            <li key={u.tempId} className="w-28 font-mono text-[11px]">
              <div className="w-28 h-[4.5rem] border border-border bg-bg flex items-center justify-center text-muted" role="status">
                <span className="label">uploading…</span>
              </div>
              <div className="mt-1 text-muted truncate" title={u.name}>{u.name}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
