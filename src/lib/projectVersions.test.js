import { describe, it, expect } from 'vitest';
import { restoreProjectVersion, listProjectVersions } from './projectVersions.js';

// In-memory stand-in for the two tables and the RPC the module uses, with the same
// ownership rule as RLS and set_project_current_version (the caller is user-1).
function fakeSupabase() {
  const db = {
    projects: [{ id: 'p1', user_id: 'user-1', current_version_id: 'v2' }],
    project_versions: [
      { id: 'v1', project_id: 'p1', user_id: 'user-1', label: 'Original', files: { 'src/App.jsx': 'old' }, created_at: '2026-12-13T10:00:00Z' },
      { id: 'v2', project_id: 'p1', user_id: 'user-1', label: 'Make it blue', files: { 'src/App.jsx': 'blue' }, created_at: '2026-12-13T11:00:00Z' },
    ],
  };
  const rpcCalls = [];
  let seq = 0;
  function from(table) {
    const filters = [];
    let order = null;
    let insertRow = null;
    const run = () => {
      if (insertRow) {
        const row = { id: `new-${++seq}`, created_at: '2026-12-13T12:00:00Z', ...insertRow };
        db[table].push(row);
        return [row];
      }
      let rows = db[table].filter((r) => filters.every((f) => f(r)));
      if (order) rows = [...rows].sort((a, b) => (a[order.col] < b[order.col] ? 1 : -1) * (order.ascending ? -1 : 1));
      return rows;
    };
    const q = {
      select: () => q,
      insert: (row) => { insertRow = row; return q; },
      eq: (col, val) => { filters.push((r) => r[col] === val); return q; },
      order: (col, { ascending = true } = {}) => { order = { col, ascending }; return q; },
      single: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      then: (res, rej) => Promise.resolve({ data: run(), error: null }).then(res, rej),
    };
    return q;
  }
  const rpc = (name, args) => {
    rpcCalls.push({ name, args });
    const project = db.projects.find((p) => p.id === args.p_project_id);
    project.current_version_id = args.p_version_id;
    return Promise.resolve({ data: null, error: null });
  };
  return { db, rpcCalls, client: { from, rpc } };
}

describe('project versions', () => {
  it('restoring a version adds a new version with its files and makes it current, deleting nothing', async () => {
    const { db, rpcCalls, client } = fakeSupabase();

    const restored = await restoreProjectVersion(client, { projectId: 'p1', versionId: 'v1', userId: 'user-1' });

    expect(restored.files).toEqual({ 'src/App.jsx': 'old' });
    expect(restored.label).toBe('Restored: Original');
    expect(db.project_versions).toHaveLength(3);
    const added = db.project_versions.find((v) => v.id === restored.versionId);
    expect(added).toMatchObject({ project_id: 'p1', user_id: 'user-1', label: 'Restored: Original', files: { 'src/App.jsx': 'old' } });
    expect(rpcCalls).toEqual([{ name: 'set_project_current_version', args: { p_project_id: 'p1', p_version_id: restored.versionId } }]);
    expect(db.projects[0].current_version_id).toBe(restored.versionId);
  });

  it('lists every version with its label and time, newest first, including restores', async () => {
    const { client } = fakeSupabase();
    await restoreProjectVersion(client, { projectId: 'p1', versionId: 'v1', userId: 'user-1' });

    const list = await listProjectVersions(client, 'p1');

    expect(list.map((v) => v.label)).toEqual(['Restored: Original', 'Make it blue', 'Original']);
    expect(list.every((v) => v.id && v.created_at)).toBe(true);
  });
});
