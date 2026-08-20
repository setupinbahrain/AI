const BANNED_DEFAULT = ["delve", "seamless", "robust", "leverage", "unlock", "game-changer", "guaranteed", "100% approval"];
const SUPERLATIVES = /\b(guaranteed|always|never|#1|number one|best|100%|fastest|cheapest|risk[- ]free)\b/i;
const PROMISE = /\b(approve|approval|promise|definitely|surely)\b/i;
const ARABIC = /[\u0600-\u06FF]/;

function tokenizeFacts(facts) {
  const tokens = [];
  for (const fact of facts) {
    tokens.push(String(fact.value || "").toLowerCase());
    if (fact.unit) tokens.push(`${fact.value} ${fact.unit}`.toLowerCase());
    for (const alias of String(fact.aliases || "").split(",")) {
      if (alias.trim()) tokens.push(alias.trim().toLowerCase());
    }
  }
  return tokens.filter(Boolean);
}

function factExpired(fact, at = new Date()) {
  if (!fact.effective_to && !fact.effectiveTo) return false;
  return new Date(fact.effective_to || fact.effectiveTo) < at;
}

function classify(message, { facts = [], safetyProfile } = {}) {
  const text = String(message || "");
  const lower = text.toLowerCase();
  const safety = safetyProfile || {};
  const banned = safety.bannedWords || BANNED_DEFAULT;
  let score = 12;
  const reasons = [];

  for (const word of banned) {
    if (word && lower.includes(String(word).toLowerCase())) {
      score += 28;
      reasons.push(`banned:${word}`);
    }
  }
  if (SUPERLATIVES.test(text) || PROMISE.test(text)) {
    score += 24;
    reasons.push("promise");
  }
  if (ARABIC.test(text)) {
    score += 30;
    reasons.push("arabic");
  }

  const numbers = text.match(/\d+(?:[.,]\d+)?/g) || [];
  if (numbers.length) {
    const liveFacts = facts.filter((f) => !factExpired(f));
    const tokens = tokenizeFacts(liveFacts);
    const verified = numbers.every((n) => tokens.some((t) => t.includes(n.replace(",", "")) || lower.includes(t)));
    if (!verified) {
      score += 36;
      reasons.push("unverified-figure");
    }
  }

  if (safety.calibrationMode) {
    score = Math.max(score, 80);
    reasons.push("calibration");
  }

  score = Math.max(0, Math.min(100, score));
  const risk_class = score >= 70 ? "C" : score >= 35 ? "B" : "A";
  return { risk_class, risk_score: score, reasons };
}

function gatePost(post, { facts = [], safetyProfile } = {}) {
  const classed = classify(post.message, { facts, safetyProfile });
  if (classed.risk_class === "C" || safetyProfile?.calibrationMode) {
    return { ok: false, status: "in_review", error: null, ...classed };
  }
  const expired = facts.filter(factExpired);
  if (expired.length && /\d/.test(post.message || "")) {
    return {
      ok: false,
      status: "blocked",
      error: "A cited figure is tied to an expired fact. Update the ledger before auto-publish.",
      ...classed,
    };
  }
  return { ok: true, status: post.status, error: null, ...classed };
}

module.exports = { classify, gatePost, factExpired };
