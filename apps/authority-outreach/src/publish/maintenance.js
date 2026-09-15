import { all, run } from '../db.js';
import { newId, nowIso } from '../util.js';

export function enqueueMaintenance({ projectId, publicationId = null, kind, reason, owner = 'content_editor', dueAt = null }) {
  const id = newId('mnt');
  run(
    `INSERT INTO maintenance_items (id, project_id, publication_id, kind, reason, owner, due_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    [id, projectId, publicationId, kind, reason, owner, dueAt, nowIso()],
  );
  return all('SELECT * FROM maintenance_items WHERE id = ?', [id])[0];
}

export function listMaintenance(projectId) {
  return projectId
    ? all('SELECT * FROM maintenance_items WHERE project_id = ? ORDER BY created_at DESC', [projectId])
    : all('SELECT * FROM maintenance_items ORDER BY created_at DESC');
}

export function factsChangeReview({ projectId, changeKind, detail }) {
  return enqueueMaintenance({
    projectId,
    kind: changeKind,
    reason: `Policy or fact change: ${detail}. Prepare corrections for authorized owned publications; queue external requests where the adapter cannot write.`,
    owner: 'content_editor',
  });
}
