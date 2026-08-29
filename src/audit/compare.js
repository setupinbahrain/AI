// src/audit/compare.js — before/after audit comparison per ARCHITECTURE.md.
//
// Transitions:
//   fixed          fail/warn -> pass
//   regressed      pass      -> fail/warn
//   unchanged_fail fail/warn in both
//   unverified     pass      -> needs_data
//   newly_checked  needs_data -> pass/fail/warn
//
// perCheck rows only where the status changed OR the status is fail in either
// audit. topWins: the 10 highest-priority fixed checks (P0 first) with titles.

import { registryById } from '../registry/index.js';

const EVALUATED = new Set(['pass', 'fail', 'warn']);
const BAD = new Set(['fail', 'warn']);
const PRIORITY_ORDER = { P0: 0, P1: 1, P2: 2 };

function round1(x) {
  return Math.round(x * 10) / 10;
}

function indexResults(audit) {
  const map = new Map();
  const rows = audit && Array.isArray(audit.results) ? audit.results : [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const res = row.result && typeof row.result === 'object' ? row.result : row;
    const id = Number.isInteger(row.id) ? row.id : (Number.isInteger(res.id) ? res.id : null);
    if (id === null) continue;
    map.set(id, {
      status: typeof res.status === 'string' ? res.status : 'needs_data',
      title: typeof row.title === 'string' ? row.title : '',
      priority: typeof row.priority === 'string' ? row.priority : '',
    });
  }
  return map;
}

function metaFor(id, afterRow, beforeRow) {
  const reg = registryById.get(id);
  const title = (afterRow && afterRow.title) || (beforeRow && beforeRow.title) || (reg && reg.title) || '';
  const priority = (afterRow && afterRow.priority) || (beforeRow && beforeRow.priority) || (reg && reg.priority) || '';
  return { title, priority };
}

/**
 * @param {object} before Audit
 * @param {object} after Audit
 * @returns {object} comparison per ARCHITECTURE.md
 */
export function compareAudits(before, after) {
  const beforeMap = indexResults(before);
  const afterMap = indexResults(after);

  const ids = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort((a, b) => a - b);

  const transitions = {
    fixed: [],
    regressed: [],
    unchanged_fail: [],
    unverified: [],
    newly_checked: [],
  };
  const perCheck = [];
  const fixedMeta = [];

  for (const id of ids) {
    const bRow = beforeMap.get(id) || null;
    const aRow = afterMap.get(id) || null;
    const bs = bRow ? bRow.status : 'needs_data';
    const as = aRow ? aRow.status : 'needs_data';

    if (BAD.has(bs) && as === 'pass') {
      transitions.fixed.push(id);
      const { title, priority } = metaFor(id, aRow, bRow);
      fixedMeta.push({ id, title, priority });
    } else if (bs === 'pass' && BAD.has(as)) {
      transitions.regressed.push(id);
    } else if (BAD.has(bs) && BAD.has(as)) {
      transitions.unchanged_fail.push(id);
    } else if (bs === 'pass' && as === 'needs_data') {
      transitions.unverified.push(id);
    } else if (bs === 'needs_data' && EVALUATED.has(as)) {
      transitions.newly_checked.push(id);
    }

    if (bs !== as || bs === 'fail' || as === 'fail') {
      const { title, priority } = metaFor(id, aRow, bRow);
      perCheck.push({ id, title, priority, before: bs, after: as });
    }
  }

  const topWins = fixedMeta
    .slice()
    .sort((a, b) => {
      const pa = PRIORITY_ORDER[a.priority] ?? 3;
      const pb = PRIORITY_ORDER[b.priority] ?? 3;
      return pa !== pb ? pa - pb : a.id - b.id;
    })
    .slice(0, 10);

  const scoreBefore = before && before.score && typeof before.score.total === 'number' ? before.score.total : 0;
  const scoreAfter = after && after.score && typeof after.score.total === 'number' ? after.score.total : 0;

  return {
    beforeId: before && before.id !== undefined ? before.id : null,
    afterId: after && after.id !== undefined ? after.id : null,
    scoreBefore,
    scoreAfter,
    delta: round1(scoreAfter - scoreBefore),
    transitions,
    perCheck,
    topWins,
  };
}
