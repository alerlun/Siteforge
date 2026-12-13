import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { listProjectVersions } from '../lib/projectVersions.js';

// Version history of the project on screen (ticket 09): a button that opens a list of
// every version, newest first, with its label and time. Restoring is done by the parent
// (onRestore(versionId)), which adds a new version and shows it; nothing is deleted.
export default function ProjectHistory({ project, onRestore, disabled }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(null);
  const ref = useRef(null);

  // Reload the list each time it opens (an edit or restore may have added a version).
  useEffect(() => {
    if (!open || !project?.id) return undefined;
    let cancelled = false;
    setVersions(null);
    setError('');
    listProjectVersions(supabase, project.id)
      .then((list) => { if (!cancelled) setVersions(list); })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [open, project?.id, project?.versionId]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function restore(v) {
    setRestoring(v.id);
    setError('');
    try {
      await onRestore(v.id);
      setOpen(false);
    } catch (e) {
      setError(e.message || 'Could not restore this version.');
    } finally {
      setRestoring(null);
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        className="btn text-xs px-2 py-1"
        disabled={disabled || !project}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        History
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-80 max-h-96 overflow-y-auto card p-2 font-mono text-xs shadow-lg">
          {error && <div className="text-red-400 p-2">{error}</div>}
          {!versions && !error && <div className="text-muted p-2">Loading versions…</div>}
          {versions?.length === 0 && <div className="text-muted p-2">No versions yet.</div>}
          <ul>
            {versions?.map((v) => {
              const current = v.id === project.versionId;
              return (
                <li key={v.id} className="flex items-center gap-2 px-2 py-1.5 border-b border-border last:border-0">
                  <div className="flex-1 min-w-0">
                    <div className={`truncate ${current ? 'text-accent' : 'text-text'}`} title={v.label}>{v.label || 'Untitled change'}</div>
                    <div className="text-muted">{new Date(v.created_at).toLocaleString()}</div>
                  </div>
                  {current ? (
                    <span className="text-muted shrink-0">current</span>
                  ) : (
                    <button
                      className="btn text-xs px-2 py-0.5 shrink-0"
                      disabled={Boolean(restoring) || disabled}
                      onClick={() => restore(v)}
                    >
                      {restoring === v.id ? 'Restoring…' : 'Restore'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
