import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, indexNowKey } from './src/db.js';
import { importBacklinks } from './src/importer.js';
import { checkBacklink, checkProject } from './src/checker.js';
import { buildDisavowFile } from './src/audit.js';
import { submitOwnUrls, verifyBacklinkUrls, listSubmissions } from './src/indexer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const RECHECK_HOURS = Number(process.env.RECHECK_HOURS || 24);

app.use(express.json({ limit: '5mb' }));
app.use(express.text({ type: 'text/csv', limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/fixtures', express.static(path.join(__dirname, 'fixtures')));

// IndexNow key file — serve it so a host proxying this app verifies ownership.
app.get(/^\/([0-9a-f]{32})\.txt$/, (req, res) => {
  const key = indexNowKey();
  if (req.params[0] === key) res.type('text/plain').send(key);
  else res.status(404).end();
});

/* ---------- projects ---------- */
app.get('/api/projects', (_req, res) => {
  res.json(db.prepare('SELECT * FROM projects ORDER BY id').all());
});

app.post('/api/projects', (req, res) => {
  const domain = String(req.body.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
  if (!domain || !domain.includes('.')) return res.status(400).json({ error: 'valid domain required' });
  try {
    const info = db.prepare('INSERT INTO projects (domain) VALUES (?)').run(domain);
    res.json(db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(409).json({ error: 'project already exists' });
  }
});

app.get('/api/projects/:id/summary', (req, res) => {
  const id = Number(req.params.id);
  const total = db.prepare('SELECT COUNT(*) c FROM backlinks WHERE project_id=?').get(id).c;
  const byStatus = Object.fromEntries(
    db.prepare('SELECT status, COUNT(*) c FROM backlinks WHERE project_id=? GROUP BY status').all(id).map((r) => [r.status, r.c])
  );
  const dofollow = db.prepare('SELECT COUNT(*) c FROM backlinks WHERE project_id=? AND dofollow=1').get(id).c;
  const reclaimQueue = db
    .prepare("SELECT COUNT(*) c FROM backlinks WHERE project_id=? AND outreach_status IN ('queued','contacted')")
    .get(id).c;
  const toxic = db.prepare('SELECT COUNT(*) c FROM backlinks WHERE project_id=? AND toxicity >= 50').get(id).c;
  res.json({ total, byStatus, dofollow, reclaimQueue, toxic });
});

/* ---------- backlinks: import / list / check / update ---------- */
app.post('/api/projects/:id/backlinks/import', (req, res) => {
  const text = typeof req.body === 'string' ? req.body : req.body.text;
  if (!text) return res.status(400).json({ error: 'paste CSV or URL list in "text"' });
  res.json(importBacklinks(Number(req.params.id), text));
});

app.get('/api/projects/:id/backlinks', (req, res) => {
  const clauses = ['project_id = ?'];
  const params = [Number(req.params.id)];
  if (req.query.status) {
    clauses.push('status = ?');
    params.push(req.query.status);
  }
  if (req.query.queue === 'reclaim') clauses.push("outreach_status IN ('queued','contacted')");
  const rows = db
    .prepare(`SELECT * FROM backlinks WHERE ${clauses.join(' AND ')} ORDER BY toxicity DESC NULLS LAST, id DESC LIMIT 500`)
    .all(...params);
  res.json(rows);
});

app.post('/api/backlinks/:id/check', async (req, res) => {
  try {
    res.json(await checkBacklink(Number(req.params.id)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/projects/:id/check-all', async (req, res) => {
  try {
    res.json(await checkProject(Number(req.params.id)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/backlinks/:id', (req, res) => {
  const { outreach_status, notes } = req.body;
  const allowed = ['none', 'queued', 'contacted', 'recovered', 'ignored'];
  if (outreach_status && !allowed.includes(outreach_status)) return res.status(400).json({ error: 'bad outreach_status' });
  db.prepare(
    'UPDATE backlinks SET outreach_status = COALESCE(?, outreach_status), notes = COALESCE(?, notes) WHERE id = ?'
  ).run(outreach_status ?? null, notes ?? null, Number(req.params.id));
  res.json(db.prepare('SELECT * FROM backlinks WHERE id = ?').get(Number(req.params.id)));
});

/* ---------- audit / disavow ---------- */
app.get('/api/projects/:id/disavow', (req, res) => {
  const threshold = Number(req.query.threshold || 50);
  const { content, count } = buildDisavowFile(Number(req.params.id), threshold);
  if (req.query.download) {
    res.setHeader('content-disposition', 'attachment; filename="disavow.txt"');
    return res.type('text/plain').send(content);
  }
  res.json({ count, threshold, content });
});

/* ---------- indexer ---------- */
app.post('/api/projects/:id/indexer/submit', async (req, res) => {
  const urls = (req.body.urls || []).map(String).filter((u) => /^https?:\/\//.test(u));
  if (!urls.length) return res.status(400).json({ error: 'urls[] required' });
  const projectId = Number(req.params.id);
  const base = `${req.protocol}://${req.get('host')}`;
  try {
    if (req.body.kind === 'backlink') res.json({ results: await verifyBacklinkUrls(projectId, urls) });
    else res.json(await submitOwnUrls(projectId, urls, base));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/projects/:id/indexer/submissions', (req, res) => {
  res.json(listSubmissions(Number(req.params.id)));
});

app.get('/api/settings/indexnow-key', (_req, res) => {
  res.json({ key: indexNowKey() });
});

/* ---------- scheduler: gentle daily re-check of stale links ---------- */
async function recheckStale() {
  const projects = db.prepare('SELECT id FROM projects').all();
  for (const { id } of projects) {
    try {
      await checkProject(id, { onlyStale: true });
    } catch {
      /* next cycle */
    }
  }
}
if (process.env.NODE_ENV !== 'test') {
  setInterval(recheckStale, RECHECK_HOURS * 3600 * 1000).unref();
}

app.listen(PORT, () => {
  console.log(`Backlink Console → http://localhost:${PORT}`);
});
