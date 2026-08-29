import * as cheerio from 'cheerio';
import { db } from './db.js';
import { scorePage } from './audit.js';

const UA = 'BacklinkConsole/0.1 (+self-hosted backlink monitor; checks links pointing to the operator own site)';
const FETCH_TIMEOUT_MS = 15000;

function normalizeHost(host) {
  return String(host || '').toLowerCase().replace(/^www\./, '');
}

/** True when an href points at the project domain (any page on it, www or not, http/https). */
function hrefTargetsDomain(href, domain, sourceUrl) {
  try {
    const u = new URL(href, sourceUrl);
    if (!/^https?:$/.test(u.protocol)) return false;
    const host = normalizeHost(u.hostname);
    const want = normalizeHost(domain);
    return host === want || host.endsWith('.' + want);
  } catch {
    return false;
  }
}

async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
    });
    const contentType = res.headers.get('content-type') || '';
    const body = contentType.includes('html') ? await res.text() : '';
    return { status: res.status, body, finalUrl: res.url };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Crawl one linking page and work out what happened to our link.
 * Returns { status, reason, dofollow, httpStatus, anchor, toxicity, toxicityReasons }.
 */
export async function inspectSource(sourceUrl, projectDomain, previous = {}) {
  let page;
  try {
    page = await fetchPage(sourceUrl);
  } catch {
    return { status: 'unreachable', reason: 'unreachable', dofollow: null, httpStatus: null, anchor: previous.anchor ?? null, toxicity: null, toxicityReasons: [] };
  }

  if (page.status >= 400) {
    return { status: 'lost', reason: 'page_404', dofollow: null, httpStatus: page.status, anchor: previous.anchor ?? null, toxicity: null, toxicityReasons: [] };
  }
  if (!page.body) {
    return { status: 'unreachable', reason: 'not_html', dofollow: null, httpStatus: page.status, anchor: previous.anchor ?? null, toxicity: null, toxicityReasons: [] };
  }

  const $ = cheerio.load(page.body);
  const matches = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (hrefTargetsDomain(href, projectDomain, page.finalUrl || sourceUrl)) {
      const rel = ($(el).attr('rel') || '').toLowerCase();
      matches.push({
        anchor: $(el).text().trim().slice(0, 300),
        dofollow: !/(^|\s)(nofollow|ugc|sponsored)(\s|$)/.test(rel),
      });
    }
  });

  const { toxicity, reasons: toxicityReasons } = scorePage($, sourceUrl);

  if (matches.length === 0) {
    return { status: 'lost', reason: 'link_removed', dofollow: null, httpStatus: page.status, anchor: previous.anchor ?? null, toxicity, toxicityReasons };
  }

  // Prefer a dofollow match when the page carries several links to us.
  const best = matches.find((m) => m.dofollow) || matches[0];
  let reason = null;
  if (previous.dofollow === 1 && !best.dofollow) reason = 'nofollow_flip';
  else if (previous.anchor && best.anchor && previous.anchor !== best.anchor) reason = 'anchor_changed';

  return {
    status: 'live',
    reason,
    dofollow: best.dofollow ? 1 : 0,
    httpStatus: page.status,
    anchor: best.anchor || previous.anchor || null,
    toxicity,
    toxicityReasons,
  };
}

/** Check one stored backlink row, persist the result + history, return the updated row. */
export async function checkBacklink(backlinkId) {
  const row = db
    .prepare('SELECT b.*, p.domain FROM backlinks b JOIN projects p ON p.id = b.project_id WHERE b.id = ?')
    .get(backlinkId);
  if (!row) throw new Error('backlink not found');

  const result = await inspectSource(row.source_url, row.domain, row);
  const changed = row.status !== result.status || row.dofollow !== result.dofollow;

  db.prepare(
    `UPDATE backlinks SET status=?, reason=?, dofollow=?, http_status=?, anchor=?,
       toxicity=COALESCE(?, toxicity), toxicity_reasons=COALESCE(?, toxicity_reasons),
       last_checked=datetime('now'), last_change=CASE WHEN ? THEN datetime('now') ELSE last_change END
     WHERE id=?`
  ).run(
    result.status,
    result.reason,
    result.dofollow,
    result.httpStatus,
    result.anchor,
    result.toxicity,
    result.toxicityReasons.length ? JSON.stringify(result.toxicityReasons) : null,
    changed ? 1 : 0,
    backlinkId
  );

  db.prepare(
    'INSERT INTO checks (backlink_id, status, reason, dofollow, http_status, anchor) VALUES (?,?,?,?,?,?)'
  ).run(backlinkId, result.status, result.reason, result.dofollow, result.httpStatus, result.anchor);

  // A newly lost or nofollow-flipped link goes straight to the reclaim queue.
  if ((result.status === 'lost' || result.reason === 'nofollow_flip') && row.outreach_status === 'none') {
    db.prepare("UPDATE backlinks SET outreach_status='queued' WHERE id=?").run(backlinkId);
  }

  return db.prepare('SELECT * FROM backlinks WHERE id = ?').get(backlinkId);
}

/** Sequentially check every backlink in a project (gentle on remote hosts). */
export async function checkProject(projectId, { onlyStale = false } = {}) {
  const rows = db
    .prepare(
      `SELECT id FROM backlinks WHERE project_id = ?
       ${onlyStale ? "AND (last_checked IS NULL OR last_checked < datetime('now','-20 hours'))" : ''}
       ORDER BY last_checked ASC NULLS FIRST`
    )
    .all(projectId);
  const results = { checked: 0, live: 0, lost: 0, unreachable: 0 };
  for (const { id } of rows) {
    try {
      const updated = await checkBacklink(id);
      results.checked++;
      if (updated.status in results) results[updated.status]++;
    } catch {
      results.unreachable++;
    }
  }
  return results;
}
