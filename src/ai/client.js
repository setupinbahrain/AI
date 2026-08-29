// src/ai/client.js
// Shared LLM client (ARCHITECTURE.md "LLM client") — API frugality core.
//
//   createLlmClient({apiKey, model, cacheDir, maxCallsPerAudit}) -> client | null
//   client.complete({system, prompt, maxTokens, json}) -> string | object
//   client.judgeBatch(items, rubric) -> array (<= 20 items judged in ONE call)
//   client.stats() -> {calls, cacheHits, tokensIn, tokensOut}
//
// - Disk cache keyed by sha256(model+system+prompt); identical requests never
//   re-bill (data/cache/llm/<key>.json holding {response, tokensIn, tokensOut, at}).
// - Hard budget: after maxCallsPerAudit LIVE calls, complete() throws
//   LlmBudgetExceeded — callers catch it and degrade gracefully.
// - No apiKey -> returns null (everything downstream must handle null).
// - No network calls at import time.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

export class LlmBudgetExceeded extends Error {
  constructor(maxCallsPerAudit) {
    super(`LLM budget reached (${maxCallsPerAudit} live calls); re-run with a higher budget`);
    this.name = 'LlmBudgetExceeded';
    this.maxCallsPerAudit = maxCallsPerAudit;
  }
}

const JSON_INSTRUCTION = 'Respond with ONLY valid JSON — no prose, no markdown fences, no commentary before or after the JSON.';

function sha256(s) {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

// Parse JSON strictly, then leniently (strip fences, extract the first
// balanced {...} or [...] block). Throws when nothing parseable remains.
export function parseJsonLoose(text) {
  const raw = String(text || '').trim();
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  try { return JSON.parse(unfenced); } catch { /* fall through */ }
  const start = unfenced.search(/[[{]/);
  if (start >= 0) {
    const open = unfenced[start];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < unfenced.length; i++) {
      const ch = unfenced[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(unfenced.slice(start, i + 1)); } catch { break; }
        }
      }
    }
  }
  throw new Error('LLM did not return valid JSON');
}

export function createLlmClient({
  apiKey,
  model = 'claude-sonnet-5',
  cacheDir = 'data/cache/llm',
  maxCallsPerAudit = 10,
} = {}) {
  if (!apiKey) return null;

  const anthropic = new Anthropic({ apiKey });
  let calls = 0;
  let cacheHits = 0;
  let tokensIn = 0;
  let tokensOut = 0;

  async function readCache(file) {
    try {
      const raw = await readFile(file, 'utf8');
      const entry = JSON.parse(raw);
      if (entry && typeof entry.response === 'string') return entry;
    } catch { /* miss */ }
    return null;
  }

  async function writeCache(file, entry) {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(entry, null, 2), 'utf8');
    } catch { /* cache write failure is non-fatal */ }
  }

  async function complete({ system = '', prompt, maxTokens = 2000, json = false } = {}) {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('complete() requires a prompt string');
    const effSystem = json ? (system ? `${system}\n\n${JSON_INSTRUCTION}` : JSON_INSTRUCTION) : system;
    const key = sha256(`${model}\n${effSystem}\n${prompt}`);
    const file = path.join(cacheDir, `${key}.json`);

    const cached = await readCache(file);
    if (cached) {
      cacheHits += 1;
      return json ? parseJsonLoose(cached.response) : cached.response;
    }

    if (calls >= maxCallsPerAudit) throw new LlmBudgetExceeded(maxCallsPerAudit);

    const resp = await anthropic.messages.create({
      model,
      max_tokens: maxTokens,
      ...(effSystem ? { system: effSystem } : {}),
      messages: [{ role: 'user', content: prompt }],
    });
    calls += 1;
    const text = (resp.content || [])
      .filter((blk) => blk.type === 'text')
      .map((blk) => blk.text)
      .join('');
    const inTok = (resp.usage && resp.usage.input_tokens) || 0;
    const outTok = (resp.usage && resp.usage.output_tokens) || 0;
    tokensIn += inTok;
    tokensOut += outTok;
    await writeCache(file, { response: text, tokensIn: inTok, tokensOut: outTok, at: new Date().toISOString() });
    return json ? parseJsonLoose(text) : text;
  }

  // Judge up to 20 items against a rubric in ONE completion (API frugality).
  async function judgeBatch(items, rubric) {
    const batch = (Array.isArray(items) ? items : [items]).slice(0, 20);
    if (!batch.length) return [];
    const system = [
      'You are a strict, consistent evaluator. Judge each item against the rubric.',
      'Return a JSON array with EXACTLY one result object per item, in the same order as the input.',
      'Each object: {"index": <input index>, "pass": <boolean>, "note": "<one short factual sentence>"}.',
    ].join('\n');
    const prompt = [
      `Rubric:\n${String(rubric || '').trim()}`,
      '',
      `Items (JSON array, judge each):\n${JSON.stringify(batch.map((item, index) => ({ index, item })))}`,
    ].join('\n');
    const out = await complete({ system, prompt, maxTokens: 2000, json: true });
    if (Array.isArray(out)) return out;
    if (out && Array.isArray(out.results)) return out.results;
    throw new Error('judgeBatch: expected a JSON array back from the model');
  }

  function stats() {
    return { calls, cacheHits, tokensIn, tokensOut };
  }

  return { complete, judgeBatch, stats, model, maxCallsPerAudit };
}
