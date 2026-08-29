// server.js — Local Pack Auditor entry point.
// Express app: static UI + JSON REST API under /api.
// Heavy modules are loaded dynamically inside route handlers so the server
// always boots and serves the UI + registry even if one module has a bug.

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import auditsRouter from './src/routes/audits.js';
import fixerRouter from './src/routes/fixer.js';
import contentRouter from './src/routes/content.js';
import miscRouter from './src/routes/misc.js';
import projectsRouter from './src/routes/projects.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', auditsRouter);
app.use('/api/fixer', fixerRouter);
app.use('/api/content', contentRouter);
app.use('/api', miscRouter);
app.use('/api', projectsRouter);

// JSON 404 for unknown API paths
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
});

// Central JSON error handler.
// - no stack traces to the client
// - NEVER echoes request bodies (they can contain private keys)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = Number(err && (err.status || err.statusCode)) || 500;
  if (!(status >= 400 && status < 600)) status = 500;
  let message = err && err.message ? String(err.message).slice(0, 500) : 'Internal server error';
  if (err && err.type === 'entity.parse.failed') { status = 400; message = 'Invalid JSON request body'; }
  if (err && err.type === 'entity.too.large') { status = 413; message = 'Request body too large (limit 2MB)'; }
  res.status(status).json({ error: message });
});

const PORT = Number(process.env.PORT) || 4700;

// Validate the check registry on boot — log a warning count only, never crash.
try {
  const { registry, validateRegistry } = await import('./src/registry/index.js');
  let warningCount = 0;
  try {
    const warnings = validateRegistry(registry);
    warningCount = Array.isArray(warnings) ? warnings.length : 0;
  } catch (e) {
    console.warn(`[registry] validation could not run: ${(e && e.message) || e}`);
  }
  console.log(`[registry] ${registry.length} checks loaded, ${warningCount} validation warning(s)`);
} catch (e) {
  console.warn(`[registry] registry failed to load (UI still served): ${(e && e.message) || e}`);
}

app.listen(PORT, () => {
  console.log('');
  console.log('  ┌──────────────────────────────────────────────────┐');
  console.log('  │  Local Pack Auditor                              │');
  console.log('  │  752-check SEO audit · SSH fix bot · re-audit    │');
  console.log('  │  compare · checklist-compliant content creator   │');
  console.log('  └──────────────────────────────────────────────────┘');
  console.log(`  Listening on http://localhost:${PORT}`);
  console.log('');
});
