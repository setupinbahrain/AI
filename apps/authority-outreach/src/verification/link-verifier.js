import { fetchSafe } from '../security/ssrf.js';
import { newId, nowIso, hostOf } from '../util.js';
import { run } from '../db.js';
import { updateOpportunity } from '../discovery/engine.js';

const ANCHOR_RE = /<a\b([^>]+)>([\s\S]*?)<\/a>/gi;

function parseAttributes(raw) {
  const out = {};
  const re = /([:\w-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = re.exec(raw))) {
    out[match[1].toLowerCase()] = match[3] ?? match[4] ?? match[5] ?? '';
  }
  return out;
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseLinks(html, baseUrl) {
  const links = [];
  let match;
  while ((match = ANCHOR_RE.exec(html))) {
    const attrs = parseAttributes(match[1]);
    if (!attrs.href) continue;
    let href;
    try {
      href = new URL(attrs.href, baseUrl).toString();
    } catch {
      continue;
    }
    const rel = String(attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
    links.push({
      href,
      anchor: stripTags(match[2]).slice(0, 300),
      rel,
      nofollow: rel.includes('nofollow'),
      sponsored: rel.includes('sponsored'),
      ugc: rel.includes('ugc'),
    });
  }
  return links;
}

export function classifyVerification({ response, targetUrl, expectedHost }) {
  const flags = {
    LINK_OBSERVED: false,
    VISIBLE: false,
    TARGET_CORRECT: false,
    SOURCE_ACCESSIBLE: false,
    INDEXABILITY_OBSERVED: 'UNKNOWN',
    GOOGLE_INDEXING_UNKNOWN_OR_VERIFIED: 'GOOGLE_INDEXING_UNKNOWN',
    RELATIONSHIP_CLASS: 'unknown',
    FACTUAL_PARITY: 'UNKNOWN',
  };
  if (!response || response.status >= 500) {
    return { lifecycle: 'UNKNOWN', flags, note: 'Inaccessible source is UNKNOWN, not lost.' };
  }
  if (response.status === 404 || response.status === 410) {
    flags.SOURCE_ACCESSIBLE = false;
    return { lifecycle: 'LOST_OR_CHANGED', flags, note: 'Hard missing source.' };
  }
  if (response.status === 403 || response.status === 429) {
    return { lifecycle: 'UNKNOWN', flags, note: `Temporary or blocked HTTP ${response.status}` };
  }
  if (response.status !== 200) {
    return { lifecycle: 'UNKNOWN', flags, note: `HTTP ${response.status} is not successful verification.` };
  }

  flags.SOURCE_ACCESSIBLE = true;
  const robots = /<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)/i.exec(response.body);
  if (robots) flags.INDEXABILITY_OBSERVED = robots[1];
  const canonical = /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)/i.exec(response.body);
  const links = parseLinks(response.body, response.url);
  const targetHost = hostOf(targetUrl);
  const match = links.find((link) => {
    try {
      return hostOf(link.href) === targetHost || link.href.replace(/\/$/, '') === targetUrl.replace(/\/$/, '');
    } catch {
      return false;
    }
  });
  if (match) {
    flags.LINK_OBSERVED = true;
    flags.VISIBLE = Boolean(match.anchor || match.href);
    flags.TARGET_CORRECT = hostOf(match.href) === (expectedHost || targetHost);
    flags.RELATIONSHIP_CLASS = match.sponsored ? 'sponsored' : match.nofollow ? 'nofollow_earned_or_editorial' : 'followed_observed';
    return { lifecycle: 'VERIFIED_LIVE', flags, match, canonical: canonical?.[1] || null, note: 'Crawlable hyperlink observed. Not a Google-counting claim.' };
  }
  const mention = expectedHost && response.body.toLowerCase().includes(expectedHost.toLowerCase());
  if (mention) {
    flags.VISIBLE = true;
    flags.RELATIONSHIP_CLASS = 'unlinked_mention_or_schema';
    return { lifecycle: 'PUBLICATION_CLAIMED', flags, note: 'Mention or canonical/schema is not automatically a crawlable backlink.' };
  }
  return { lifecycle: 'PENDING_PUBLICATION', flags, note: 'Source accessible; no matching hyperlink.' };
}

export async function verifySource({ projectId, opportunityId, sourceUrl, targetUrl, allowLoopback = false, allowlistHosts = [] }) {
  let response;
  try {
    response = await fetchSafe(sourceUrl, { allowLoopback, allowlistHosts });
  } catch (error) {
    response = { status: 0, body: '', url: sourceUrl, error: error.message };
  }
  const classified = classifyVerification({
    response,
    targetUrl,
    expectedHost: hostOf(targetUrl),
  });
  const id = newId('ver');
  run(
    `INSERT INTO verifications (
      id, project_id, opportunity_id, source_url, target_url, http_status, flags_json, anchor, rel_json,
      placement, relationship_class, factual_parity, snapshot_excerpt, observed_at, lifecycle
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, projectId, opportunityId, sourceUrl, targetUrl, response.status,
      JSON.stringify(classified.flags), classified.match?.anchor || null,
      JSON.stringify(classified.match?.rel || []), 'in_body',
      classified.flags.RELATIONSHIP_CLASS, classified.flags.FACTUAL_PARITY,
      String(response.body || '').replace(/\s+/g, ' ').slice(0, 400),
      nowIso(), classified.lifecycle,
    ],
  );
  if (opportunityId) {
    if (classified.lifecycle === 'VERIFIED_LIVE') {
      const placeId = newId('plc');
      run(
        `INSERT INTO placements (id, project_id, verification_id, opportunity_id, source_url, target_url, relationship_class, acquisition_reason, test_label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'verified_hyperlink', ?, ?)`,
        [placeId, projectId, id, opportunityId, sourceUrl, targetUrl, classified.flags.RELATIONSHIP_CLASS, /127\.0\.0\.1|localhost|test-owned/.test(sourceUrl) ? 'TEST_OWNED_SOURCE' : null, nowIso()],
      );
      updateOpportunity(opportunityId, { status: 'VERIFIED_LIVE', next_action: 'monitor' });
    } else if (classified.lifecycle === 'UNKNOWN') {
      updateOpportunity(opportunityId, { status: 'PENDING_PUBLICATION', next_action: 'recheck_before_marking_lost' });
    } else if (classified.lifecycle === 'LOST_OR_CHANGED') {
      updateOpportunity(opportunityId, { status: 'LOST_OR_CHANGED', next_action: 'reclaim_if_valuable' });
    }
  }
  return { id, ...classified, httpStatus: response.status, testLabel: /test-owned/.test(sourceUrl) ? 'TEST_OWNED_SOURCE' : null };
}
