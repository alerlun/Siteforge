// Version history of a project-engine project (ticket 09). Every AI change is a row in
// project_versions; restoring never deletes anything: it adds a copy of the old files as
// a new version ("Restored: <label>") and makes it current through the
// set_project_current_version RPC, which checks that the caller owns both. The insert is
// allowed by RLS only into the caller's own projects.

// The project's versions, newest first, without their files (the list only shows labels).
export async function listProjectVersions(supabase, projectId) {
  const { data, error } = await supabase.from('project_versions')
    .select('id, label, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

// Restores a version; returns the new version ({ versionId, label, files }).
export async function restoreProjectVersion(supabase, { projectId, versionId, userId }) {
  const { data: old, error: readErr } = await supabase.from('project_versions')
    .select('label, files')
    .eq('id', versionId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!old) throw new Error('Version not found.');

  const label = `Restored: ${old.label ?? 'version'}`.slice(0, 200);
  const { data: added, error: insertErr } = await supabase.from('project_versions')
    .insert({ project_id: projectId, user_id: userId, files: old.files, label })
    .select('id')
    .single();
  if (insertErr) throw new Error(insertErr.message);

  const { error: rpcErr } = await supabase.rpc('set_project_current_version', {
    p_project_id: projectId, p_version_id: added.id,
  });
  if (rpcErr) throw new Error(rpcErr.message);
  return { versionId: added.id, label, files: old.files };
}
