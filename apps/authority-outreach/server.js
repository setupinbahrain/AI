import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { attachApi } from './src/routes/api.js';
import { getOperatingState } from './src/security/authorization.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4720);
const BASE_PATH = (process.env.BASE_PATH || '/authority').replace(/\/$/, '') || '';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'Setup Authority & Outreach OS',
    basePath: BASE_PATH || '/',
    mode: getOperatingState().global_mode,
    existingAppsUntouched: true,
  });
});

const ui = express.Router();
ui.use(express.static(path.join(__dirname, 'public')));
attachApi(ui);
ui.use((req, res, next) => {
  if (req.path.startsWith('/api/') || req.method !== 'GET') return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use(BASE_PATH || '/', ui);

export function startServer() {
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(PORT, HOST, () => {
      console.log(`Authority & Outreach OS on http://${HOST}:${PORT}${BASE_PATH || '/'}`);
      console.log('Existing Ranker, blog writer, and public websites are not modified.');
      resolve(server);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}

export { app, BASE_PATH, PORT, HOST };
