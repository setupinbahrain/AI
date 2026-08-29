// src/audit/scoring.js — weighted audit scoring per ARCHITECTURE.md.
//
// total = weighted pass / weighted (pass+fail+warn), over evaluated checks
// only. Weights: P0=5, P1=2, P2=1. A warn earns half of its weight as passed.
// needs_data and not_applicable never enter the percentage; they are counted
// separately (assistedPending / manualPending split by registry detection).

const WEIGHTS = { P0: 5, P1: 2, P2: 1 };
const VALID_STATUSES = new Set(['pass', 'fail', 'warn', 'needs_data', 'not_applicable']);

function round1(x) {
  return Math.round(x * 10) / 10;
}

function newBucket() {
  return { weightedPass: 0, weightedTotal: 0, pass: 0, fail: 0, warn: 0, needsData: 0, na: 0 };
}

function finalizeBucket(b) {
  return {
    score: b.weightedTotal > 0 ? round1((b.weightedPass / b.weightedTotal) * 100) : 0,
    pass: b.pass,
    fail: b.fail,
    warn: b.warn,
    needsData: b.needsData,
    na: b.na,
  };
}

function tally(bucket, status, weight) {
  if (status === 'pass') {
    bucket.pass += 1;
    bucket.weightedPass += weight;
    bucket.weightedTotal += weight;
  } else if (status === 'fail') {
    bucket.fail += 1;
    bucket.weightedTotal += weight;
  } else if (status === 'warn') {
    bucket.warn += 1;
    bucket.weightedPass += weight * 0.5;
    bucket.weightedTotal += weight;
  } else if (status === 'not_applicable') {
    bucket.na += 1;
  } else {
    bucket.needsData += 1;
  }
}

/**
 * @param {Array<object>} results audit results: [{...registryEntry, result: CheckResult}]
 *   (rows that are bare CheckResults with registry fields inline are tolerated)
 * @returns {object} Score
 */
export function scoreAudit(results) {
  const overall = newBucket();
  const byEngineer = { 1: newBucket(), 2: newBucket(), 3: newBucket(), 4: newBucket(), 5: newBucket(), 6: newBucket() };
  const byPriority = { P0: newBucket(), P1: newBucket(), P2: newBucket() };

  let autoChecked = 0;
  let assistedPending = 0;
  let manualPending = 0;

  for (const row of Array.isArray(results) ? results : []) {
    if (!row || typeof row !== 'object') continue;
    const res = row.result && typeof row.result === 'object' ? row.result : row;
    const status = VALID_STATUSES.has(res.status) ? res.status : 'needs_data';
    const weight = WEIGHTS[row.priority] || 1;

    tally(overall, status, weight);
    if (byEngineer[row.engineer]) tally(byEngineer[row.engineer], status, weight);
    if (byPriority[row.priority]) tally(byPriority[row.priority], status, weight);

    if (status === 'pass' || status === 'fail' || status === 'warn') {
      autoChecked += 1;
    } else if (status === 'needs_data') {
      if (row.detection === 'assisted') assistedPending += 1;
      else if (row.detection === 'manual') manualPending += 1;
    }
  }

  const finalized = finalizeBucket(overall);
  return {
    total: finalized.score,
    byEngineer: {
      1: finalizeBucket(byEngineer[1]),
      2: finalizeBucket(byEngineer[2]),
      3: finalizeBucket(byEngineer[3]),
      4: finalizeBucket(byEngineer[4]),
      5: finalizeBucket(byEngineer[5]),
      6: finalizeBucket(byEngineer[6]),
    },
    byPriority: {
      P0: finalizeBucket(byPriority.P0),
      P1: finalizeBucket(byPriority.P1),
      P2: finalizeBucket(byPriority.P2),
    },
    autoChecked,
    assistedPending,
    manualPending,
    weights: { ...WEIGHTS },
  };
}
