import { db, indexNowKey } from './db.js';

/**
 * Indexer module — deliberately honest about what's possible:
 *
 * - "own" URLs (pages on a host where you can serve our /<key>.txt file):
 *   submitted to IndexNow (api.indexnow.org → Bing, Yandex, Seznam, Naver…).
 *   IndexNow requires the key file on the SAME host as the submitted URLs,
 *   so this only works for domains you control. That is by design — it's
 *   the legitimate half of "indexing".
 *
 * - "backlink" URLs (other people's pages that link to you): no protocol
 *   lets you force-index someone else's page. We verify the page is
 *   crawlable (fetchable, 200, HTML) and track it as bot_verified — the
 *   equivalent of the "delivered / bot visited" stage honest tools expose.
 */

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

function groupByHost(urls) {
  const groups = new Map();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (!/^https?:$/.test(u.protocol)) continue;
      const key = u.host;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(u.href);
    } catch {
      /* skip malformed URLs */
    }
  }
  return groups;
}

export async function submitOwnUrls(projectId, urls, publicBaseUrl) {
  const key = indexNowKey();
  const insert = db.prepare(
    "INSERT INTO index_submissions (project_id, url, kind, state, detail) VALUES (?, ?, 'own', 'queued', NULL)"
  );
  const ids = urls.map((u) => insert.run(projectId, u).lastInsertRowid);

  const update = db.prepare(
    "UPDATE index_submissions SET state=?, detail=?, updated_at=datetime('now') WHERE id=?"
  );

  const groups = groupByHost(urls);
  const results = [];
  for (const [host, hostUrls] of groups) {
    const payload = {
      host,
      key,
      // The key file must be reachable on the submitted host, e.g. by
      // uploading /<key>.txt there. keyLocation lets one central file work
      // if you proxy it from your app's public URL on that same host.
      keyLocation: `https://${host}/${key}.txt`,
      urlList: hostUrls,
    };
    let state = 'submitted';
    let detail = null;
    try {
      const res = await fetch(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (res.status === 200 || res.status === 202) {
        state = 'delivered';
        detail = `IndexNow ${res.status}`;
      } else {
        state = 'failed';
        detail = `IndexNow ${res.status} — is /${key}.txt served on ${host}?`;
      }
    } catch (e) {
      state = 'failed';
      detail = `network error: ${e.message}`;
    }
    for (const u of hostUrls) {
      const id = ids[urls.indexOf(u)];
      if (id != null) update.run(state, detail, id);
    }
    results.push({ host, state, detail, count: hostUrls.length });
  }
  return { key, keyFileHint: publicBaseUrl ? `${publicBaseUrl}/${key}.txt` : `/${key}.txt`, results };
}

export async function verifyBacklinkUrls(projectId, urls) {
  const insert = db.prepare(
    "INSERT INTO index_submissions (project_id, url, kind, state, detail) VALUES (?, ?, 'backlink', 'queued', NULL)"
  );
  const update = db.prepare(
    "UPDATE index_submissions SET state=?, detail=?, updated_at=datetime('now') WHERE id=?"
  );
  const out = [];
  for (const url of urls) {
    const id = insert.run(projectId, url).lastInsertRowid;
    let state = 'failed';
    let detail = null;
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'BacklinkConsole/0.1 crawl-verify' } });
      if (res.ok && (res.headers.get('content-type') || '').includes('html')) {
        state = 'bot_verified';
        detail = `reachable, HTTP ${res.status} — crawlers can fetch this page`;
      } else {
        detail = `HTTP ${res.status} or non-HTML — crawlers may skip it`;
      }
    } catch (e) {
      detail = `unreachable: ${e.message}`;
    }
    update.run(state, detail, id);
    out.push({ url, state, detail });
  }
  return out;
}

export function listSubmissions(projectId) {
  return db
    .prepare('SELECT * FROM index_submissions WHERE project_id = ? ORDER BY id DESC LIMIT 200')
    .all(projectId);
}
