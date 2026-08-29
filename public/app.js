/* Local Pack Auditor — vanilla JS single-page dashboard.
 * Tabs: #audit #fixer #compare #content #settings (hash routing).
 * No frameworks, no CDN, no external assets. All dynamic strings are either
 * inserted as text nodes (via el()) or escaped with esc(). */

'use strict';

/* =========================================================================
 * 1. Tiny DOM helpers
 * ========================================================================= */

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** el('div', {class:'x', onclick:fn}, child, [children…]) — strings become TEXT nodes (XSS-safe). */
function el(tag, attrs, ...children) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, String(v));
    }
  }
  appendChildren(n, children);
  return n;
}

function appendChildren(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

function svgEl(tag, attrs) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  return n;
}

function view() { return $('#view'); }

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
}

function csv(s) {
  return String(s || '').split(',').map((t) => t.trim()).filter(Boolean);
}

function shortId(id) {
  const s = String(id || '');
  return s.length > 14 ? s.slice(0, 8) + '…' + s.slice(-4) : s;
}

/* =========================================================================
 * 2. API + toasts
 * ========================================================================= */

async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    throw new Error('Network error: ' + (e && e.message ? e.message : 'fetch failed'));
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error((data && data.error) || (res.status + ' ' + res.statusText));
  return data;
}

function toast(msg, kind) {
  const t = el('div', { class: 'toast' + (kind === 'error' ? ' toast-error' : kind === 'ok' ? ' toast-ok' : '') }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 4000);
}

function setBusy(btn, busy, busyText) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = busyText || 'Working…';
    btn.disabled = true;
  } else {
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
    btn.disabled = false;
  }
}

/* =========================================================================
 * 3. State + constants
 * ========================================================================= */

const ENGINEER_FALLBACK = {
  1: 'Classic Organic SEO',
  2: 'Local, International, E-commerce, Enterprise',
  3: 'The AI Answer Layer (AEO / GEO)',
  4: 'Non-Google Surfaces',
  5: 'Measurement and Infrastructure',
  6: 'Digital PR, Entity, Brand, CRO, Reputation',
};

const STATUSES = ['pass', 'fail', 'warn', 'needs_data', 'not_applicable'];
const STATUS_LABELS = {
  pass: 'pass', fail: 'fail', warn: 'warn', needs_data: 'needs data', not_applicable: 'n/a',
};

const state = {
  booted: false,
  settings: null,
  audits: [],
  registry: null,
  regById: new Map(),
  engineerNames: ENGINEER_FALLBACK,
  currentAudit: null,
  job: null, // {jobId, auditId, kind:'audit'|'reaudit', progress, state, error}
  filters: {
    status: { pass: true, fail: true, warn: true, needs_data: true, not_applicable: true },
    priority: 'all', engineer: 'all', flag: 'all', detection: 'all', q: '',
  },
  formAudit: { url: '', maxPages: 150, business: null },
  fixer: { auditId: null, session: null, stack: null, plan: null, selected: new Set(), reports: [] },
  compare: { before: null, after: null, result: null, p0: null, loading: false, error: null },
  content: { list: null, listLoading: false, last: null, lastBrief: null },
  frugality: undefined, // undefined = not loaded, null = nothing, object = llmStats + audit meta
  projects: { list: null, current: null, loading: false },
};

async function loadAudits() {
  try { state.audits = (await api('/api/audits')) || []; } catch { state.audits = []; }
  state.frugality = undefined; // re-derive the API-frugality card from the newest audit
}

async function loadSettings() {
  try { state.settings = await api('/api/settings'); } catch { state.settings = null; }
}

async function loadRegistry() {
  try {
    const r = await api('/api/registry');
    state.registry = r.registry || [];
    state.engineerNames = (r.engineerNames && Object.keys(r.engineerNames).length ? r.engineerNames : ENGINEER_FALLBACK);
    state.regById = new Map(state.registry.map((c) => [c.id, c]));
  } catch {
    state.registry = null;
    state.engineerNames = ENGINEER_FALLBACK;
  }
}

function regTitle(id) {
  const c = state.regById.get(Number(id));
  return c ? c.title : '';
}

/* =========================================================================
 * 4. Hash router
 * ========================================================================= */

const TABS = {
  audit: renderAuditTab,
  projects: renderProjectsTab,
  fixer: renderFixerTab,
  compare: renderCompareTab,
  content: renderContentTab,
  settings: renderSettingsTab,
};

function currentTab() {
  const h = (location.hash || '#audit').replace(/^#/, '');
  return TABS[h] ? h : 'audit';
}

function route() {
  const tab = currentTab();
  document.querySelectorAll('#nav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.tab === tab);
  });
  const v = view();
  v.innerHTML = '';
  if (!state.booted) {
    v.append(el('div', { class: 'empty' }, el('div', { class: 'empty-title' }, 'Loading…')));
    return;
  }
  try {
    TABS[tab]();
  } catch (e) {
    v.append(el('div', { class: 'empty' },
      el('div', { class: 'empty-title' }, 'Something went wrong rendering this view'),
      el('div', { class: 'small muted' }, String(e && e.message ? e.message : e))));
  }
}

function rerender() { route(); }
window.addEventListener('hashchange', route);

/* =========================================================================
 * 5. Shared components
 * ========================================================================= */

function card(title, ...children) {
  const c = el('div', { class: 'card' });
  if (title) c.append(el('h2', null, title));
  appendChildren(c, children);
  return c;
}

function emptyState(title, hint) {
  return el('div', { class: 'empty' },
    el('div', { class: 'empty-title' }, title),
    hint ? el('div', { class: 'small' }, hint) : null);
}

function pill(status) {
  const s = STATUSES.includes(status) ? status : 'needs_data';
  return el('span', { class: 'pill pill-' + s }, STATUS_LABELS[s] || String(status));
}

function prioBadge(p) {
  const v = p === 'P0' || p === 'P1' || p === 'P2' ? p : 'P2';
  return el('span', { class: 'badge badge-' + v }, v);
}

function flagBadges(flags) {
  return (Array.isArray(flags) ? flags : []).map((f) => el('span', { class: 'badge badge-flag' }, f));
}

function riskBadge(risk) {
  const r = ['low', 'medium', 'high'].includes(risk) ? risk : 'medium';
  return el('span', { class: 'badge badge-risk-' + r }, r.toUpperCase());
}

function scoreDial(total, size, label) {
  const has = Number.isFinite(Number(total));
  const val = has ? Math.max(0, Math.min(100, Math.round(Number(total)))) : 0;
  const r = 62;
  const c = 2 * Math.PI * r;
  const cls = !has ? 'dial-bad' : val >= 80 ? 'dial-good' : val >= 50 ? 'dial-mid' : 'dial-bad';
  const svg = svgEl('svg', {
    viewBox: '0 0 160 160', width: size || 170, height: size || 170,
    class: 'dial ' + cls, role: 'img', 'aria-label': 'Score ' + (has ? val : '—') + ' of 100',
  });
  svg.append(svgEl('circle', { cx: 80, cy: 80, r, class: 'dial-bg', 'stroke-width': 13, fill: 'none' }));
  svg.append(svgEl('circle', {
    cx: 80, cy: 80, r, class: 'dial-fg', 'stroke-width': 13, fill: 'none', 'stroke-linecap': 'round',
    'stroke-dasharray': (c * val / 100).toFixed(1) + ' ' + c.toFixed(1), transform: 'rotate(-90 80 80)',
  }));
  const t1 = svgEl('text', { x: 80, y: 86, class: 'dial-num', 'text-anchor': 'middle' });
  t1.textContent = has ? String(val) : '—';
  svg.append(t1);
  const t2 = svgEl('text', { x: 80, y: 108, class: 'dial-cap', 'text-anchor': 'middle' });
  t2.textContent = '/ 100';
  svg.append(t2);
  const wrap = el('div', { class: 'dial-wrap' }, svg);
  if (label) wrap.append(el('div', { class: 'dial-label' }, label));
  return wrap;
}

function stackedBarRow(label, stats) {
  const s = stats || {};
  const pass = Number(s.pass) || 0, warn = Number(s.warn) || 0, fail = Number(s.fail) || 0;
  const nd = Number(s.needsData) || 0;
  const total = pass + warn + fail;
  const bar = el('div', { class: 'bar' });
  if (total === 0) {
    bar.append(el('div', { class: 'bar-seg seg-empty', style: { width: '100%' } }));
  } else {
    if (pass) bar.append(el('div', { class: 'bar-seg seg-pass', style: { width: (pass / total * 100) + '%' }, title: pass + ' pass' }));
    if (warn) bar.append(el('div', { class: 'bar-seg seg-warn', style: { width: (warn / total * 100) + '%' }, title: warn + ' warn' }));
    if (fail) bar.append(el('div', { class: 'bar-seg seg-fail', style: { width: (fail / total * 100) + '%' }, title: fail + ' fail' }));
  }
  return el('div', { class: 'bar-row' },
    el('div', { class: 'bar-label', title: label }, label),
    bar,
    el('div', { class: 'bar-stats' }, `${pass}✓ ${warn}~ ${fail}✗ · ${nd} pending`));
}

function kv(label, value) {
  return el('div', { class: 'kv' },
    el('div', { class: 'kv-label' }, label),
    el('div', { class: 'kv-value' }, value == null || value === '' ? '—' : String(value)));
}

function auditOptionLabel(a) {
  const score = Number.isFinite(a.scoreTotal) ? ` · score ${Math.round(a.scoreTotal)}` : '';
  const re = a.reauditOf ? ' · re-audit' : '';
  return `${a.url || a.id} — ${fmtDate(a.startedAt)}${score}${re}`;
}

function auditSelect(id, selectedId, onchange) {
  const sel = el('select', { id, onchange });
  for (const a of state.audits) {
    sel.append(el('option', { value: a.id, selected: a.id === selectedId }, auditOptionLabel(a)));
  }
  return sel;
}

/* ---------- job progress (shared by audit + fixer tabs) ---------- */

let pollTimer = null;
function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

function pollJob(jobId, { onTick, onDone, onError } = {}) {
  stopPoll();
  const tick = async () => {
    let job;
    try {
      job = await api('/api/jobs/' + encodeURIComponent(jobId));
    } catch (e) {
      stopPoll();
      if (onError) onError(e.message);
      return;
    }
    if (onTick) onTick(job);
    if (job.state === 'done') { stopPoll(); if (onDone) onDone(job); }
    else if (job.state === 'error') { stopPoll(); if (onError) onError(job.error || 'Job failed', job); }
  };
  pollTimer = setInterval(tick, 900);
  tick();
}

function jobCard() {
  const j = state.job;
  if (!j) return null;
  const c = card(j.kind === 'reaudit' ? 'Re-audit in progress' : 'Audit in progress',
    el('div', { class: 'progress-wrap' },
      el('div', { class: 'progress-track' },
        el('div', { class: 'progress-fill indet', id: 'job-fill', style: { width: '4%' } })),
      el('div', { class: 'progress-msg', id: 'job-msg' }, (j.progress && j.progress.message) || 'Starting…')),
    el('div', { class: 'small muted', id: 'job-meta' }, ''));
  if (j.state === 'error') {
    c.append(el('div', { class: 'mt', style: { color: 'var(--fail)' } }, j.error || 'Job failed'));
  }
  return c;
}

function updateJobCard() {
  const j = state.job;
  if (!j) return;
  const fill = $('#job-fill');
  const msg = $('#job-msg');
  const meta = $('#job-meta');
  const p = j.progress || {};
  if (fill) {
    if (p.total > 0) {
      fill.classList.remove('indet');
      fill.style.width = Math.max(2, Math.min(100, (p.done / p.total) * 100)) + '%';
    } else {
      fill.classList.add('indet');
    }
  }
  if (msg) msg.textContent = p.message || '…';
  if (meta) meta.textContent = p.total > 0 ? `${p.done} / ${p.total}` : '';
  if (j.state === 'error') rerender();
}

/* =========================================================================
 * 6. Audit tab
 * ========================================================================= */

function renderAuditTab() {
  const v = view();
  v.append(el('h1', null, 'Audit'));
  v.append(auditRunCard());
  if (state.job && state.job.kind === 'audit') v.append(jobCard());
  if (state.currentAudit) {
    const parts = auditResultsView(state.currentAudit);
    for (const p of parts) v.append(p);
  } else if (!state.job) {
    v.append(emptyState('No audit open',
      'Run an audit above, or open a past audit below. Every one of the 752 checks is reported with what the issue is and how to fix it.'));
  }
  v.append(pastAuditsCard());
}

function auditRunCard() {
  const fa = state.formAudit;
  const biz = fa.business || (state.settings && state.settings.business) || {};
  const urlInput = el('input', { type: 'url', id: 'audit-url', placeholder: 'https://example.com', value: fa.url || '', required: true });
  const maxInput = el('input', { type: 'number', id: 'audit-maxpages', min: 1, max: 2000, value: fa.maxPages || 150 });
  const bizFields = {};
  for (const f of ['name', 'phone', 'address', 'city', 'category']) {
    bizFields[f] = el('input', { type: 'text', id: 'audit-biz-' + f, value: biz[f] || '' });
  }
  const runBtn = el('button', { class: 'btn btn-primary btn-big', type: 'submit' }, 'Run audit');

  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const url = urlInput.value.trim();
      if (!url) { toast('Enter a URL to audit', 'error'); return; }
      const maxPages = Math.max(1, Number(maxInput.value) || 150);
      const business = {};
      let hasBiz = false;
      for (const [f, input] of Object.entries(bizFields)) {
        const val = input.value.trim();
        business[f] = val;
        if (val) hasBiz = true;
      }
      state.formAudit = { url, maxPages, business: hasBiz ? business : null };
      setBusy(runBtn, true, 'Starting…');
      try {
        const r = await api('/api/audits', { method: 'POST', body: { url, options: { maxPages, business: hasBiz ? business : null } } });
        state.job = { jobId: r.jobId, auditId: r.auditId, kind: 'audit', progress: { done: 0, total: 0, message: 'Starting crawl…' }, state: 'running', error: null };
        rerender();
        pollJob(r.jobId, {
          onTick: (job) => { state.job && Object.assign(state.job, { progress: job.progress || {}, state: job.state }); updateJobCard(); },
          onDone: async (job) => {
            state.job = null;
            toast('Audit complete', 'ok');
            await loadAudits();
            const id = (job.result && job.result.auditId) || r.auditId;
            await openAudit(id);
          },
          onError: (msgText) => {
            if (state.job) { state.job.state = 'error'; state.job.error = msgText; }
            toast(msgText, 'error');
            rerender();
          },
        });
      } catch (e2) {
        setBusy(runBtn, false);
        toast(e2.message, 'error');
      }
    },
  },
    el('div', { class: 'row' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Website URL', urlInput)),
      el('div', null, el('label', { class: 'field' }, 'Max pages', maxInput)),
      el('div', null, runBtn)),
    el('details', { open: !!(fa.business) },
      el('summary', { class: 'muted small', style: { cursor: 'pointer', marginTop: '10px' } }, 'Business details (optional — powers NAP checks)'),
      el('fieldset', null,
        el('legend', null, 'Declared business NAP'),
        el('div', { class: 'row' },
          el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Business name', bizFields.name)),
          el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Phone', bizFields.phone)),
          el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Category', bizFields.category))),
        el('div', { class: 'row' },
          el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Address', bizFields.address)),
          el('div', { class: 'grow' }, el('label', { class: 'field' }, 'City', bizFields.city))),
        el('p', { class: 'hint' },
          'These values power the NAP byte-compare checks: the audit compares your declared Name / Phone / Address byte-for-byte against what every crawled page displays. Leave blank to fall back to the defaults in Settings.'))));

  return card('Run an audit', form);
}

async function openAudit(id) {
  if (!id) return;
  try {
    const audit = await api('/api/audits/' + encodeURIComponent(id));
    state.currentAudit = audit;
    if (currentTab() === 'audit') rerender();
  } catch (e) {
    toast(e.message, 'error');
  }
}

function auditResultsView(a) {
  const parts = [];
  const score = a.score || {};

  // --- summary card ---
  const bars = el('div', { class: 'bars' });
  const byP = score.byPriority || {};
  bars.append(stackedBarRow('P0 — launch blockers', byP.P0 || {}));
  bars.append(stackedBarRow('P1 — first 90 days', byP.P1 || {}));
  bars.append(stackedBarRow('P2 — maturity', byP.P2 || {}));
  const byE = score.byEngineer || {};
  for (const n of [1, 2, 3, 4, 5, 6]) {
    bars.append(stackedBarRow(`E${n} · ${state.engineerNames[n] || 'Engineer ' + n}`, byE[n] || {}));
  }

  const tiles = el('div', { class: 'stat-tiles' },
    statTile(score.autoChecked, 'auto-checked'),
    statTile(score.assistedPending, 'assisted · pending data'),
    statTile(score.manualPending, 'manual · pending review'),
    statTile(a.pagesAudited, 'pages audited'));

  const head = el('div', null,
    el('div', { class: 'row', style: { alignItems: 'baseline' } },
      el('h2', { style: { marginBottom: '2px' } }, a.url || '(unknown URL)'),
      el('span', { class: 'small muted' }, fmtDate(a.startedAt)),
      a.reauditOf ? el('span', { class: 'badge badge-mod', title: 'Re-audit of ' + a.reauditOf }, 're-audit of ' + shortId(a.reauditOf)) : null),
    el('div', { class: 'summary-grid mt' },
      scoreDial(score.total, 170, 'weighted score'),
      bars),
    tiles);
  parts.push(card(null, head));

  // --- filter bar + check list ---
  const listWrap = el('div', null);
  parts.push(buildFilterBar(a, listWrap));
  parts.push(listWrap);
  renderCheckList(listWrap, a);
  return parts;
}

function statTile(value, label) {
  let text = '—';
  if (typeof value === 'string' && value !== '') text = value;
  else if (value != null && Number.isFinite(Number(value))) text = String(value);
  return el('div', { class: 'stat-tile' },
    el('div', { class: 'stat-num' }, text),
    el('div', { class: 'stat-label' }, label));
}

function buildFilterBar(a, listWrap) {
  const f = state.filters;
  const refresh = () => renderCheckList(listWrap, a);

  const bar = el('div', { class: 'filterbar' });
  for (const s of STATUSES) {
    bar.append(el('button', {
      type: 'button',
      class: 'toggle t-' + s,
      'aria-pressed': String(f.status[s] !== false),
      onclick: (e) => {
        f.status[s] = !(f.status[s] !== false);
        e.currentTarget.setAttribute('aria-pressed', String(f.status[s]));
        refresh();
      },
    }, STATUS_LABELS[s]));
  }

  const prioSel = el('select', { 'aria-label': 'Priority filter', onchange: (e) => { f.priority = e.target.value; refresh(); } },
    el('option', { value: 'all', selected: f.priority === 'all' }, 'All priorities'),
    ['P0', 'P1', 'P2'].map((p) => el('option', { value: p, selected: f.priority === p }, p)));

  const engSel = el('select', { 'aria-label': 'Engineer filter', onchange: (e) => { f.engineer = e.target.value; refresh(); } },
    el('option', { value: 'all', selected: f.engineer === 'all' }, 'All engineers'),
    [1, 2, 3, 4, 5, 6].map((n) => el('option', { value: String(n), selected: f.engineer === String(n) },
      `E${n} · ${state.engineerNames[n] || n}`)));

  const flagSel = el('select', { 'aria-label': 'Flag filter', onchange: (e) => { f.flag = e.target.value; refresh(); } },
    el('option', { value: 'all', selected: f.flag === 'all' }, 'All flags'),
    el('option', { value: 'LP', selected: f.flag === 'LP' }, 'LP — local pack'),
    el('option', { value: 'AI', selected: f.flag === 'AI' }, 'AI — answer layer'));

  const detSel = el('select', { 'aria-label': 'Detection filter', onchange: (e) => { f.detection = e.target.value; refresh(); } },
    el('option', { value: 'all', selected: f.detection === 'all' }, 'All detection'),
    el('option', { value: 'auto', selected: f.detection === 'auto' }, 'auto'),
    el('option', { value: 'assisted', selected: f.detection === 'assisted' }, 'assisted'),
    el('option', { value: 'manual', selected: f.detection === 'manual' }, 'manual'));

  const search = el('input', {
    type: 'text', class: 'search', placeholder: 'Search checks… (id, title, evidence)',
    value: f.q, 'aria-label': 'Search checks',
    oninput: (e) => { f.q = e.target.value; refresh(); },
  });

  bar.append(prioSel, engSel, flagSel, detSel, search, el('span', { class: 'filter-count', id: 'filter-count' }, ''));
  return bar;
}

function filterResults(results) {
  const f = state.filters;
  const q = (f.q || '').trim().toLowerCase();
  return (results || []).filter((it) => {
    if (!it) return false;
    const st = (it.result && it.result.status) || 'needs_data';
    if (f.status[st] === false) return false;
    if (f.priority !== 'all' && it.priority !== f.priority) return false;
    if (f.engineer !== 'all' && String(it.engineer) !== f.engineer) return false;
    if (f.flag !== 'all' && !(Array.isArray(it.flags) && it.flags.includes(f.flag))) return false;
    if (f.detection !== 'all' && it.detection !== f.detection) return false;
    if (q) {
      const hay = (it.id + ' ' + (it.title || '') + ' ' + (it.section || '') + ' '
        + (it.requirement || '') + ' ' + ((it.result && it.result.evidence) || '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderCheckList(container, a) {
  container.innerHTML = '';
  const items = filterResults(a.results);
  const countEl = $('#filter-count');
  if (countEl) countEl.textContent = `${items.length} / ${(a.results || []).length} checks`;
  if (!items.length) {
    container.append(emptyState('No checks match the current filters', 'Loosen a status toggle or clear the search box.'));
    return;
  }
  let lastEng = null;
  let lastSec = null;
  const frag = document.createDocumentFragment();
  for (const it of items) {
    if (it.engineer !== lastEng) {
      frag.append(el('div', { class: 'eng-header' },
        el('span', { class: 'eng-num' }, 'ENGINEER ' + it.engineer),
        el('span', { class: 'eng-name' }, state.engineerNames[it.engineer] || '')));
      lastEng = it.engineer;
      lastSec = null;
    }
    if (it.section !== lastSec) {
      frag.append(el('div', { class: 'sec-header' }, it.section || 'General'));
      lastSec = it.section;
    }
    frag.append(checkRow(it));
  }
  container.append(frag);
}

function checkRow(it) {
  const res = it.result || {};
  const status = res.status || 'needs_data';
  const row = el('div', { class: 'check' });
  let body = null;
  const head = el('button', { class: 'check-head', type: 'button', 'aria-expanded': 'false' },
    el('span', { class: 'check-id' }, '#' + it.id),
    prioBadge(it.priority),
    flagBadges(it.flags),
    el('span', { class: 'check-title' }, it.title || ''),
    pill(status));
  head.addEventListener('click', () => {
    if (!body) {
      body = checkBody(it, res);
      row.append(body);
      head.setAttribute('aria-expanded', 'true');
    } else {
      const show = body.style.display === 'none';
      body.style.display = show ? '' : 'none';
      head.setAttribute('aria-expanded', String(show));
    }
  });
  row.append(head);
  return row;
}

function checkBody(it, res) {
  const body = el('div', { class: 'check-body' });
  body.append(kv('Requirement', it.requirement));
  body.append(kv('How to check', it.howToCheck));
  body.append(kv('Evidence', res.evidence || 'No evidence recorded (check not yet evaluated).'));

  const affected = Array.isArray(res.affected) ? res.affected : [];
  if (affected.length) {
    body.append(el('div', { class: 'affected' },
      el('details', null,
        el('summary', null, `Affected URLs (${affected.length})`),
        el('ul', null, affected.map((x) => el('li', null,
          (x && x.url) || String(x),
          x && x.note ? el('span', { class: 'muted' }, ' — ' + x.note) : null))))));
  }

  body.append(el('div', { class: 'issue-fix' },
    el('div', { class: 'issue-block' },
      el('div', { class: 'kv-label' }, 'What is the issue'),
      el('div', null, it.issue || '—')),
    el('div', { class: 'fix-block' },
      el('div', { class: 'kv-label' }, 'How to fix it'),
      el('div', null, it.fix || '—'))));

  const metaBits = [
    `Engineer ${it.engineer} · ${state.engineerNames[it.engineer] || ''}`,
    `detection: ${it.detection || '—'}`,
    `scope: ${it.scope || '—'}`,
  ];
  if (it.autoFix) metaBits.push(`auto-fixable: ${it.autoFix}`);
  if (res.metrics && typeof res.metrics === 'object') {
    try { metaBits.push('metrics: ' + JSON.stringify(res.metrics)); } catch { /* ignore */ }
  }
  body.append(el('div', { class: 'check-meta' }, metaBits.map((t) => el('span', null, t))));

  // Project memory: override controls + "remembered" badge.
  const slug = projectSlugForAudit(state.currentAudit);
  if (res.overridden) {
    body.append(el('div', { class: 'memory-row' },
      el('span', { class: 'badge badge-mod' }, 'remembered'),
      el('span', { class: 'muted small' }, ' This check is overridden in project memory — manage it in the Projects tab.')));
  } else if (slug) {
    const naBtn = el('button', { class: 'btn btn-sm', type: 'button' }, 'Mark not applicable');
    const arBtn = el('button', { class: 'btn btn-sm', type: 'button' }, 'Accept risk');
    naBtn.addEventListener('click', () => addOverride(slug, it.id, 'not_applicable'));
    arBtn.addEventListener('click', () => addOverride(slug, it.id, 'accepted_risk'));
    body.append(el('div', { class: 'memory-row' },
      naBtn, arBtn,
      el('span', { class: 'muted small' }, 'Teaches the project memory — future audits of this site skip this check and keep your reason.')));
  }
  return body;
}

function pastAuditsCard() {
  if (!state.audits.length) {
    return card('Past audits', el('div', { class: 'muted small' }, 'No audits yet — your history will appear here.'));
  }
  const tbody = el('tbody', null, state.audits.map((a) => el('tr', null,
    el('td', { class: 'mono' }, a.url || a.id),
    el('td', null, fmtDate(a.startedAt)),
    el('td', { class: 'num' }, Number.isFinite(a.scoreTotal) ? String(Math.round(a.scoreTotal)) : '—'),
    el('td', { class: 'num' }, a.pages != null ? String(a.pages) : '—'),
    el('td', null, a.reauditOf
      ? el('span', { class: 'badge badge-mod', title: 'Re-audit of ' + a.reauditOf }, 're-audit')
      : el('span', { class: 'muted small' }, 'full')),
    el('td', null, el('button', { class: 'btn btn-sm', onclick: () => openAudit(a.id) }, 'Open')))));
  return card('Past audits',
    el('div', { class: 'tbl-wrap' },
      el('table', { class: 'tbl' },
        el('thead', null, el('tr', null,
          el('th', null, 'URL'), el('th', null, 'Started'), el('th', null, 'Score'),
          el('th', null, 'Pages'), el('th', null, 'Type'), el('th', null, ''))),
        tbody)));
}

/* =========================================================================
 * 6b. Projects tab — per-site persistent memory
 * ========================================================================= */

function projectSlugFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase().replace(/[^a-z0-9.-]/g, '-');
  } catch {
    return null;
  }
}

function projectSlugForAudit(a) {
  if (!a) return null;
  return a.projectId || projectSlugFromUrl(a.url);
}

function sparkline(trend) {
  const pts = (trend || []).filter((t) => Number.isFinite(t.total));
  const w = 120, hgt = 28, pad = 2;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(hgt));
  svg.setAttribute('class', 'spark');
  if (pts.length < 2) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', '0'); t.setAttribute('y', '18');
    t.setAttribute('class', 'spark-empty');
    t.textContent = pts.length === 1 ? `score ${Math.round(pts[0].total)}` : 'no history';
    svg.append(t);
    return svg;
  }
  const min = Math.min(...pts.map((p) => p.total));
  const max = Math.max(...pts.map((p) => p.total));
  const span = Math.max(1, max - min);
  const coords = pts.map((p, i) => {
    const x = pad + (i * (w - 2 * pad)) / (pts.length - 1);
    const y = hgt - pad - ((p.total - min) / span) * (hgt - 2 * pad);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', coords.join(' '));
  line.setAttribute('class', pts[pts.length - 1].total >= pts[0].total ? 'spark-up' : 'spark-down');
  svg.append(line);
  return svg;
}

async function loadProjects() {
  state.projects.loading = true;
  try { state.projects.list = (await api('/api/projects')) || []; }
  catch { state.projects.list = []; }
  state.projects.loading = false;
}

async function openProject(slug) {
  try {
    state.projects.current = await api('/api/projects/' + encodeURIComponent(slug));
    rerender();
  } catch (e) {
    toast('Could not open project: ' + e.message, 'error');
  }
}

function renderProjectsTab() {
  const v = view();
  const wrap = el('div', { class: 'stack' });
  v.append(wrap);
  if (state.projects.current) {
    wrap.append(projectDetail(state.projects.current));
    return;
  }
  if (state.projects.list === null) {
    wrap.append(emptyState('Loading projects…', ''));
    loadProjects().then(rerender);
    return;
  }
  if (!state.projects.list.length) {
    wrap.append(card('Projects',
      el('div', { class: 'muted' },
        'No projects yet. Run an audit — every audited site automatically becomes a project the app memorises: ',
        'business NAP, audit history and score trend, fix runs, remembered server stack, your per-check decisions, and content-brief details.')));
    return;
  }
  const tbody = el('tbody', null, state.projects.list.map((p) => el('tr', null,
    el('td', null, el('strong', null, p.name || p.slug), el('div', { class: 'muted small mono' }, p.origin || '')),
    el('td', null, sparkline(p.trend)),
    el('td', { class: 'num' }, String(p.audits || 0)),
    el('td', { class: 'num' }, String(p.overrides || 0)),
    el('td', null, fmtDate(p.lastCrawlAt)),
    el('td', null, el('button', { class: 'btn btn-sm', onclick: () => openProject(p.slug) }, 'Open')))));
  wrap.append(card('Projects — what the app has memorised',
    el('div', { class: 'muted small' },
      'One project per audited site. Business details prefill audits and content briefs; overrides teach the auditor which checks to skip here.'),
    el('div', { class: 'tbl-wrap' },
      el('table', { class: 'tbl' },
        el('thead', null, el('tr', null,
          el('th', null, 'Site'), el('th', null, 'Score trend'), el('th', null, 'Audits'),
          el('th', null, 'Overrides'), el('th', null, 'Last crawl'), el('th', null, ''))),
        tbody))));
}

function projectDetail(p) {
  const box = el('div', { class: 'stack' });
  box.append(el('div', null,
    el('button', { class: 'btn btn-sm', onclick: () => { state.projects.current = null; loadProjects().then(rerender); } }, '← All projects')));

  // Header + trend
  box.append(card(null,
    el('div', { class: 'proj-head' },
      el('div', null,
        el('h2', null, p.name || p.slug),
        el('div', { class: 'muted mono small' }, p.origin || ''),
        el('div', { class: 'muted small' }, `Created ${fmtDate(p.createdAt)} · ${(p.auditIds || []).length} audit(s) · ${(p.fixReportIds || []).length} fix run(s) · ${(p.contentIds || []).length} content piece(s)`)),
      sparkline((p.memory && p.memory.scoreHistory) || []))));

  // Business memory (editable)
  const biz = p.business || {};
  const fields = ['name', 'category', 'phone', 'address', 'city', 'region', 'country'];
  const inputs = {};
  const grid = el('div', { class: 'form-grid' }, fields.map((f) => {
    inputs[f] = el('input', { value: biz[f] || '', placeholder: f });
    return el('label', null, el('span', null, f[0].toUpperCase() + f.slice(1)), inputs[f]);
  }));
  const saveBtn = el('button', { class: 'btn btn-primary btn-sm' }, 'Save business details');
  saveBtn.addEventListener('click', async () => {
    setBusy(saveBtn, true);
    try {
      const business = {};
      for (const f of fields) business[f] = inputs[f].value.trim();
      state.projects.current = await api('/api/projects/' + encodeURIComponent(p.slug), { method: 'PUT', body: { business } });
      toast('Business details remembered', 'ok');
      rerender();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(saveBtn, false);
  });
  box.append(card('Business ground truth (prefills NAP checks + content briefs)', grid, saveBtn));

  // Server memory
  const srv = p.server || {};
  const stack = srv.stack || {};
  box.append(card('Remembered server (credentials are never stored)',
    srv.host
      ? el('div', { class: 'kv-list' },
          kv('Host', `${srv.host}:${srv.port || 22} as ${srv.username || '?'}`),
          kv('Stack', [stack.webserver, stack.cms, stack.wpCli ? 'wp-cli' : null].filter(Boolean).join(' · ') || 'unknown'),
          el('div', { class: 'muted small' }, 'The Fix bot form prefills from this — only the private key needs pasting each session.'))
      : el('div', { class: 'muted small' }, 'No server connected yet. Connect in the Fix bot tab and the coordinates + detected stack are remembered here.')));

  // Overrides
  const ov = p.checkOverrides || {};
  const ovIds = Object.keys(ov);
  box.append(card('Check overrides — what you taught the auditor',
    ovIds.length
      ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
          el('thead', null, el('tr', null, el('th', null, 'Check'), el('th', null, 'Status'), el('th', null, 'Why'), el('th', null, 'Since'), el('th', null, ''))),
          el('tbody', null, ovIds.map((id) => {
            const o = ov[id];
            const clearBtn = el('button', { class: 'btn btn-sm' }, 'Re-enable');
            clearBtn.addEventListener('click', async () => {
              setBusy(clearBtn, true);
              try {
                state.projects.current = await api(`/api/projects/${encodeURIComponent(p.slug)}/overrides/${id}`, { method: 'DELETE' });
                toast(`Check #${id} re-enabled`, 'ok');
                rerender();
              } catch (e) { toast(e.message, 'error'); setBusy(clearBtn, false); }
            });
            return el('tr', null,
              el('td', null, `#${id} `, el('span', { class: 'muted small' }, regTitle(id))),
              el('td', null, el('span', { class: 'badge badge-mod' }, (o.status || '').replace('_', ' '))),
              el('td', { class: 'small' }, o.note || ''),
              el('td', { class: 'small' }, (o.at || '').slice(0, 10)),
              el('td', null, clearBtn));
          }))))
      : el('div', { class: 'muted small' },
          'None yet. Expand any check in an audit and use "Mark not applicable" or "Accept risk" — the auditor skips it on every future audit of this site (saving probes and API calls) and remembers your reason.')));

  // Observations + notes
  const mem = p.memory || {};
  const noteInput = el('input', { placeholder: 'Add a note the project should remember…' });
  const noteBtn = el('button', { class: 'btn btn-sm' }, 'Add note');
  noteBtn.addEventListener('click', async () => {
    const text = noteInput.value.trim();
    if (!text) return;
    setBusy(noteBtn, true);
    try {
      state.projects.current = await api('/api/projects/' + encodeURIComponent(p.slug), { method: 'PUT', body: { memory: { notes: [{ text }] } } });
      toast('Noted', 'ok');
      rerender();
    } catch (e) { toast(e.message, 'error'); setBusy(noteBtn, false); }
  });
  const timeline = [
    ...((mem.observations || []).map((o) => ({ at: o.at, text: o.text, src: 'auditor' }))),
    ...((mem.notes || []).map((n) => ({ at: n.at, text: n.text, src: n.source || 'user' }))),
  ].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  box.append(card('Memory timeline',
    el('div', { class: 'row-inline' }, noteInput, noteBtn),
    timeline.length
      ? el('ul', { class: 'timeline' }, timeline.slice(0, 30).map((t) => el('li', null,
          el('span', { class: 'muted small mono' }, (t.at || '').slice(0, 16).replace('T', ' ')),
          el('span', { class: 'badge ' + (t.src === 'user' ? 'badge-mod' : 'badge-flag') }, t.src),
          ' ', t.text)))
      : el('div', { class: 'muted small' }, 'Learnings appear here: score transitions, fix runs, server detections, your notes.')));

  return box;
}

async function addOverride(slug, checkId, status) {
  const label = status === 'not_applicable' ? 'not applicable' : 'accepted risk';
  const note = prompt(`Why is check #${checkId} ${label} for this site?\n(The project memory stores this reason and skips the check on future audits.)`);
  if (note === null) return false;
  if (!note.trim()) { toast('A reason is required — it becomes part of the project memory.', 'error'); return false; }
  try {
    await api(`/api/projects/${encodeURIComponent(slug)}/overrides`, { method: 'POST', body: { checkId, status, note: note.trim() } });
    toast(`Check #${checkId} remembered as ${label}. Future audits of this site skip it.`, 'ok');
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

/* =========================================================================
 * 7. Fix bot tab
 * ========================================================================= */

function renderFixerTab() {
  const v = view();
  v.append(el('h1', null, 'Fix bot'));
  if (!state.audits.length) {
    v.append(emptyState('No audits yet',
      'Run an audit first — the fix bot builds its dry-run plan from failing checks that have a whitelisted SSH fix module.'));
    return;
  }
  if (!state.fixer.auditId || !state.audits.some((a) => a.id === state.fixer.auditId)) {
    state.fixer.auditId = state.audits[0].id;
  }
  v.append(fixerAuditPicker());
  v.append(state.fixer.session ? fixerConnectedCard() : sshFormCard());
  if (state.fixer.session) v.append(planSection());
  if (state.fixer.reports.length) {
    v.append(reauditCtaCard());
    for (let i = state.fixer.reports.length - 1; i >= 0; i--) v.append(reportCard(state.fixer.reports[i]));
  }
  if (state.job && state.job.kind === 'reaudit') v.append(jobCard());
}

function fixerAuditPicker() {
  return card('Audit to fix',
    el('div', { class: 'row' },
      el('div', { class: 'grow' },
        el('label', { class: 'field' }, 'Findings source (defaults to the latest audit)',
          auditSelect('fixer-audit', state.fixer.auditId, (e) => {
            state.fixer.auditId = e.target.value;
            state.fixer.plan = null;
            state.fixer.selected = new Set();
            rerender();
          })))));
}

function sshFormCard() {
  const host = el('input', { type: 'text', id: 'ssh-host', placeholder: 'server.example.com' });
  const port = el('input', { type: 'number', id: 'ssh-port', value: 22, min: 1, max: 65535 });
  const user = el('input', { type: 'text', id: 'ssh-user', placeholder: 'root / deploy / www-data' });
  const key = el('textarea', { id: 'ssh-key', rows: 7, placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----\n…\n-----END OPENSSH PRIVATE KEY-----' });
  const pass = el('input', { type: 'password', id: 'ssh-pass', placeholder: 'Key passphrase (optional)', autocomplete: 'off' });
  const consent = el('input', { type: 'checkbox', id: 'ssh-consent' });
  const btn = el('button', { class: 'btn btn-primary', type: 'submit' }, 'Connect & detect stack');

  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (!consent.checked) {
        toast('You must confirm you are authorized to modify this server.', 'error');
        consent.focus();
        return;
      }
      if (!host.value.trim() || !user.value.trim() || !key.value.trim()) {
        toast('Host, username and private key are required.', 'error');
        return;
      }
      setBusy(btn, true, 'Connecting…');
      try {
        const r = await api('/api/fixer/sessions', {
          method: 'POST',
          body: {
            host: host.value.trim(),
            port: Number(port.value) || 22,
            username: user.value.trim(),
            privateKey: key.value,
            passphrase: pass.value || undefined,
          },
        });
        state.fixer.session = { sessionId: r.sessionId, host: host.value.trim(), username: user.value.trim() };
        state.fixer.stack = r.stack || null;
        toast('Connected to ' + host.value.trim(), 'ok');
        rerender();
      } catch (e2) {
        setBusy(btn, false);
        toast(e2.message, 'error');
      }
    },
  },
    el('div', { class: 'row' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Host', host)),
      el('div', { style: { width: '90px' } }, el('label', { class: 'field' }, 'Port', port)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Username', user))),
    el('div', { class: 'mt' }, el('label', { class: 'field' }, 'Private key (never stored, never logged — kept in memory only)', key)),
    el('div', { class: 'mt' }, el('label', { class: 'field' }, 'Passphrase', pass)),
    el('label', { class: 'consent' }, consent,
      el('span', null, 'I own this server or am explicitly authorized to modify it; every changed file is backed up on the server first (~/.seo-audit-backups) and can be rolled back.')),
    el('div', { class: 'mt' }, btn));

  // Project memory: prefill remembered server coordinates (never the key).
  (async () => {
    try {
      const auditId = state.fixer.auditId || (state.audits[0] && state.audits[0].id);
      if (!auditId) return;
      const audit = state.audits.find((a) => a.id === auditId);
      const slug = audit ? projectSlugFromUrl(audit.url) : null;
      if (!slug) return;
      const p = await api('/api/projects/' + encodeURIComponent(slug));
      if (p && p.server && p.server.host && !host.value) {
        host.value = p.server.host;
        port.value = p.server.port || 22;
        user.value = p.server.username || '';
        form.prepend(el('div', { class: 'muted small mb' },
          el('span', { class: 'badge badge-mod' }, 'remembered'),
          ` Server details recalled from project memory (${p.slug}) — paste the private key to reconnect.`));
      }
    } catch { /* no project yet — nothing to prefill */ }
  })();

  return card('SSH connection', form);
}

function fixerConnectedCard() {
  const s = state.fixer.session;
  const st = state.fixer.stack || {};
  const docroots = Array.isArray(st.docroots)
    ? st.docroots.map((d) => (d && d.path ? d.path + (d.domain ? ` (${d.domain})` : '') : String(d))).join(', ')
    : '—';
  const dl = el('dl', null,
    el('dt', null, 'Server'), el('dd', null, `${s.username}@${s.host}`),
    el('dt', null, 'Webserver'), el('dd', null, st.webserver || 'unknown'),
    el('dt', null, 'CMS'), el('dd', null, st.cms || 'unknown'),
    el('dt', null, 'Docroot(s)'), el('dd', null, docroots || '—'),
    el('dt', null, 'WP-CLI'), el('dd', null, st.wpCli ? 'available' + (st.wpPath ? ' · ' + st.wpPath : '') : 'not available'),
    el('dt', null, 'sudo'), el('dd', null, st.sudo ? 'yes' : 'no'),
    el('dt', null, 'PHP'), el('dd', null, st.phpVersion || '—'));
  const c = card('Connected — detected stack', el('div', { class: 'stack-card' }, dl));
  if (st.error) c.append(el('p', { class: 'hint', style: { color: 'var(--warn)' } }, st.error));
  c.append(el('div', { class: 'mt' },
    el('button', {
      class: 'btn btn-danger btn-sm',
      onclick: async () => {
        try { await api('/api/fixer/sessions/' + encodeURIComponent(s.sessionId), { method: 'DELETE' }); } catch { /* fine */ }
        state.fixer.session = null;
        state.fixer.stack = null;
        state.fixer.plan = null;
        state.fixer.selected = new Set();
        toast('Disconnected');
        rerender();
      },
    }, 'Disconnect')));
  return c;
}

function planSection() {
  const fx = state.fixer;
  const c = card('Dry-run fix plan');
  if (!fx.plan) {
    const btn = el('button', {
      class: 'btn btn-primary',
      onclick: async (e) => {
        setBusy(e.currentTarget, true, 'Building plan…');
        try {
          const plan = await api('/api/fixer/plan', { method: 'POST', body: { sessionId: fx.session.sessionId, auditId: fx.auditId } });
          fx.plan = plan;
          fx.selected = new Set((plan.items || []).map((i) => i.actionId));
          rerender();
        } catch (e2) {
          setBusy(e.target, false);
          toast(e2.message, 'error');
        }
      },
    }, 'Build dry-run plan');
    c.append(
      el('p', { class: 'card-sub' },
        'Groups the audit’s failing auto-fixable checks into whitelisted fix modules and shows the exact change each one would make. Nothing is applied until you choose to.'),
      btn);
    return c;
  }

  const plan = fx.plan;
  const items = plan.items || [];
  if (!items.length) {
    c.append(emptyState('Nothing to fix automatically',
      'No failing check in this audit maps to a whitelisted SSH fix module. Manual and assisted findings still list their fixes in the Audit tab.'));
  } else {
    const groups = new Map();
    for (const item of items) {
      const key = item.moduleId || item.module || 'other';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    for (const [moduleId, groupItems] of groups) {
      const g = el('div', { class: 'plan-group' },
        el('div', { class: 'plan-group-head' },
          el('span', { class: 'badge badge-mod' }, moduleId),
          el('span', { class: 'small muted' }, groupItems.length + ' action(s)')));
      for (const item of groupItems) g.append(planItemRow(item));
      c.append(g);
    }
  }

  if (Array.isArray(plan.skipped) && plan.skipped.length) {
    c.append(el('details', { class: 'mt' },
      el('summary', { class: 'muted small', style: { cursor: 'pointer' } }, `Skipped (${plan.skipped.length})`),
      el('ul', { class: 'small muted' }, plan.skipped.map((s) =>
        el('li', null, `#${s.checkId} — ${s.reason || 'skipped'}`)))));
  }

  const applyBtn = el('button', {
    class: 'btn btn-primary btn-big mt',
    onclick: async (e) => {
      const only = [...state.fixer.selected];
      if (!only.length) { toast('Select at least one fix to apply.', 'error'); return; }
      if (!window.confirm(`Apply ${only.length} fix(es) to ${state.fixer.session.host}? Every touched file is backed up on the server first.`)) return;
      setBusy(e.currentTarget, true, 'Applying fixes…');
      try {
        const report = await api('/api/fixer/apply', {
          method: 'POST',
          body: { sessionId: state.fixer.session.sessionId, planId: plan.id, only },
        });
        state.fixer.reports.push(report);
        toast('Fixes applied — see the report below, then re-audit.', 'ok');
        rerender();
      } catch (e2) {
        setBusy(e.target, false);
        toast(e2.message, 'error');
      }
    },
  }, 'Apply selected fixes');
  if (items.length) {
    c.append(el('div', { class: 'row mt' }, applyBtn,
      el('button', {
        class: 'btn', onclick: () => { state.fixer.plan = null; state.fixer.selected = new Set(); rerender(); },
      }, 'Rebuild plan')));
  } else {
    c.append(el('div', { class: 'mt' },
      el('button', { class: 'btn', onclick: () => { state.fixer.plan = null; rerender(); } }, 'Rebuild plan')));
  }
  return c;
}

function planItemRow(item) {
  const fx = state.fixer;
  const checkbox = el('input', {
    type: 'checkbox',
    checked: fx.selected.has(item.actionId),
    'aria-label': 'Include ' + (item.actionId || 'action'),
    onchange: (e) => {
      if (e.target.checked) fx.selected.add(item.actionId);
      else fx.selected.delete(item.actionId);
    },
  });
  const row = el('div', { class: 'plan-item' });
  let previewEl = null;
  const previewBtn = el('button', {
    class: 'btn btn-sm', type: 'button', 'aria-expanded': 'false',
    onclick: () => {
      if (!previewEl) {
        previewEl = planPreview(item);
        row.append(previewEl);
        previewBtn.setAttribute('aria-expanded', 'true');
        previewBtn.textContent = 'Hide preview';
      } else {
        const show = previewEl.style.display === 'none';
        previewEl.style.display = show ? '' : 'none';
        previewBtn.setAttribute('aria-expanded', String(show));
        previewBtn.textContent = show ? 'Hide preview' : 'Preview';
      }
    },
  }, 'Preview');
  row.append(el('div', { class: 'plan-item-head' },
    checkbox,
    riskBadge(item.risk),
    el('span', { class: 'desc' }, item.description || item.actionId || '(no description)'),
    el('span', { class: 'ids' }, (item.checkIds || []).length ? 'checks ' + (item.checkIds || []).join(', ') : ''),
    previewBtn));
  return row;
}

function planPreview(item) {
  const wrap = el('div', { class: 'plan-preview' });
  const p = item.preview;
  if (p && (p.before != null || p.after != null || p.file)) {
    if (p.file) wrap.append(el('div', { class: 'small mono muted mb' }, p.file));
    wrap.append(renderDiff(p.before, p.after));
  } else if (p && p.command) {
    wrap.append(el('div', { class: 'small muted mb' }, 'Command to run:'),
      el('pre', { class: 'source' }, p.command));
  } else {
    wrap.append(el('div', { class: 'small muted' }, 'No preview available for this action.'));
  }
  return wrap;
}

function reportCard(report) {
  const c = card('Fix report ' + shortId(report.id || report.planId),
    el('div', { class: 'small muted mb' }, 'Applied ' + fmtDate(report.appliedAt)));
  const results = Array.isArray(report.results) ? report.results : [];
  if (!results.length) {
    c.append(el('div', { class: 'muted small' }, 'No per-action results reported.'));
  } else {
    const box = el('div', null);
    for (const r of results) {
      box.append(el('div', { class: 'result-line' },
        el('span', { class: r.ok ? 'ok-mark' : 'err-mark' }, r.ok ? '✓' : '✗'),
        el('span', { class: 'mono small' }, r.actionId || ''),
        el('span', { class: 'grow small' },
          r.output ? el('details', null,
            el('summary', { style: { cursor: 'pointer' } }, r.ok ? 'applied' : 'failed'),
            el('pre', { class: 'source', style: { marginTop: '6px' } }, String(r.output).slice(0, 4000)))
            : (r.ok ? 'applied' : 'failed')),
        r.backupPath ? el('span', { class: 'small muted mono', title: 'Server-side backup' }, '↩ ' + r.backupPath) : null));
    }
    c.append(box);
  }
  if (Array.isArray(report.errors) && report.errors.length) {
    c.append(el('div', { class: 'mt small', style: { color: 'var(--fail)' } },
      report.errors.map((e) => el('div', null, typeof e === 'string' ? e : JSON.stringify(e)))));
  }
  const rollbackBtn = el('button', {
    class: 'btn btn-danger btn-sm mt',
    disabled: !!report.rolledBack,
    onclick: async (e) => {
      if (!state.fixer.session) { toast('Reconnect over SSH first to roll back.', 'error'); return; }
      if (!window.confirm('Restore every file this report backed up?')) return;
      setBusy(e.currentTarget, true, 'Rolling back…');
      try {
        await api('/api/fixer/rollback', {
          method: 'POST',
          body: { sessionId: state.fixer.session.sessionId, reportId: report.id },
        });
        report.rolledBack = true;
        toast('Rollback complete', 'ok');
        rerender();
      } catch (e2) {
        setBusy(e.target, false);
        toast(e2.message, 'error');
      }
    },
  }, report.rolledBack ? 'Rolled back' : 'Rollback this report');
  c.append(el('div', null, rollbackBtn));
  return c;
}

function reauditCtaCard() {
  return card(null,
    el('div', { class: 'row', style: { alignItems: 'center' } },
      el('div', { class: 'grow' },
        el('h2', { style: { margin: 0 } }, 'Fixes applied — verify them'),
        el('div', { class: 'small muted' },
          'Runs an incremental re-audit: unchanged pages revalidate from the disk cache and only the checks your fixes touched are re-run. Opens the Before / After view when done.')),
      el('button', {
        class: 'btn btn-primary btn-big',
        onclick: () => reauditNow(state.fixer.auditId, 'incremental'),
      }, 'Re-audit now (incremental)')));
}

async function reauditNow(baseId, mode) {
  if (!baseId) { toast('Pick an audit first', 'error'); return; }
  try {
    const r = await api('/api/audits/' + encodeURIComponent(baseId) + '/reaudit', { method: 'POST', body: { mode } });
    state.job = { jobId: r.jobId, auditId: r.auditId, kind: 'reaudit', progress: { done: 0, total: 0, message: 'Starting re-crawl…' }, state: 'running', error: null };
    rerender();
    pollJob(r.jobId, {
      onTick: (job) => { state.job && Object.assign(state.job, { progress: job.progress || {}, state: job.state }); updateJobCard(); },
      onDone: async (job) => {
        state.job = null;
        toast('Re-audit complete — opening comparison', 'ok');
        await loadAudits();
        const result = job.result || {};
        state.compare = {
          before: result.reauditOf || baseId,
          after: result.auditId || r.auditId,
          result: null, p0: null, loading: false, error: null,
        };
        if (currentTab() === 'compare') rerender();
        else location.hash = '#compare';
      },
      onError: (msgText) => {
        if (state.job) { state.job.state = 'error'; state.job.error = msgText; }
        toast(msgText, 'error');
        rerender();
      },
    });
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* =========================================================================
 * 8. Line-diff renderer (before/after previews)
 * ========================================================================= */

function diffLines(before, after) {
  const a = before == null || before === '' ? [] : String(before).split('\n');
  const b = after == null || after === '' ? [] : String(after).split('\n');
  const n = a.length;
  const m = b.length;
  const out = [];
  if (n * m > 2000000) {
    // too big for LCS — show as full replace
    for (const text of a) out.push({ type: 'del', text });
    for (const text of b) out.push({ type: 'add', text });
    return out;
  }
  // LCS lengths, then walk
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ type: 'same', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', text: a[i] }); i++; }
    else { out.push({ type: 'add', text: b[j] }); j++; }
  }
  while (i < n) { out.push({ type: 'del', text: a[i] }); i++; }
  while (j < m) { out.push({ type: 'add', text: b[j] }); j++; }
  return out;
}

function renderDiff(before, after) {
  const box = el('div', { class: 'diff', role: 'figure', 'aria-label': 'Before/after diff' });
  const lines = diffLines(before, after);
  if (!lines.length) {
    box.append(el('div', { class: 'diff-line diff-same' },
      el('span', { class: 'diff-sign' }, ' '),
      el('span', { class: 'diff-text' }, '(empty)')));
    return box;
  }
  for (const line of lines) {
    box.append(el('div', { class: 'diff-line diff-' + line.type },
      el('span', { class: 'diff-sign' }, line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '),
      el('span', { class: 'diff-text' }, line.text === '' ? ' ' : line.text)));
  }
  return box;
}

/* =========================================================================
 * 9. Before / After (compare) tab
 * ========================================================================= */

function renderCompareTab() {
  const v = view();
  v.append(el('h1', null, 'Before / After'));
  if (state.audits.length < 2) {
    v.append(emptyState('You need two audits to compare',
      'Run an audit, apply fixes with the Fix bot, then re-audit — this view fills itself in automatically.'));
    if (state.audits.length < 2) return;
  }
  const cmp = state.compare;
  if (!cmp.before) cmp.before = (state.audits[1] || state.audits[0] || {}).id || null;
  if (!cmp.after) cmp.after = (state.audits[0] || {}).id || null;

  v.append(card('Pick two audits',
    el('div', { class: 'row' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Before',
        auditSelect('cmp-before', cmp.before, (e) => {
          cmp.before = e.target.value; cmp.result = null; cmp.error = null; cmp.p0 = null; rerender();
        }))),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'After',
        auditSelect('cmp-after', cmp.after, (e) => {
          cmp.after = e.target.value; cmp.result = null; cmp.error = null; cmp.p0 = null; rerender();
        }))),
      el('div', null, el('button', {
        class: 'btn btn-primary',
        onclick: () => { cmp.result = null; cmp.error = null; runCompare(); },
      }, 'Compare')))));

  if (cmp.loading) {
    v.append(card(null, el('div', { class: 'muted' }, 'Comparing audits…')));
    return;
  }
  if (cmp.error) {
    v.append(card(null, el('div', { style: { color: 'var(--fail)' } }, cmp.error)));
    return;
  }
  if (!cmp.result) {
    if (cmp.before && cmp.after && cmp.before !== cmp.after) runCompare();
    else v.append(emptyState('Pick two different audits', 'Select a before and an after audit above.'));
    return;
  }
  renderCompareResults(v, cmp.result);
}

async function runCompare() {
  const cmp = state.compare;
  if (!cmp.before || !cmp.after || cmp.loading) return;
  if (cmp.before === cmp.after) { cmp.error = 'Pick two different audits.'; rerender(); return; }
  cmp.loading = true;
  cmp.error = null;
  rerender();
  try {
    const [result, beforeAudit, afterAudit] = await Promise.all([
      api('/api/compare?before=' + encodeURIComponent(cmp.before) + '&after=' + encodeURIComponent(cmp.after)),
      api('/api/audits/' + encodeURIComponent(cmp.before)),
      api('/api/audits/' + encodeURIComponent(cmp.after)),
    ]);
    cmp.result = result;
    cmp.p0 = { before: countP0Fails(beforeAudit), after: countP0Fails(afterAudit) };
  } catch (e) {
    cmp.error = e.message;
  }
  cmp.loading = false;
  rerender();
}

function countP0Fails(audit) {
  let n = 0;
  for (const r of (audit && audit.results) || []) {
    if (r && r.priority === 'P0' && r.result && r.result.status === 'fail') n++;
  }
  return n;
}

function scoreNum(x) {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (x && typeof x.total === 'number') return x.total;
  return null;
}

function renderCompareResults(v, result) {
  const before = scoreNum(result.scoreBefore);
  const after = scoreNum(result.scoreAfter);
  let delta = typeof result.delta === 'number' ? result.delta : null;
  if (delta == null && before != null && after != null) delta = after - before;
  const deltaCls = delta > 0 ? 'delta-pos' : delta < 0 ? 'delta-neg' : 'delta-zero';
  const p0 = state.compare.p0;

  v.append(el('div', { class: 'delta-cards' },
    deltaCard('Score before', before != null ? String(Math.round(before)) : '—', ''),
    deltaCard('Score after', after != null ? String(Math.round(after)) : '—', ''),
    deltaCard('Delta', delta != null ? (delta > 0 ? '+' : '') + Math.round(delta * 10) / 10 : '—', deltaCls),
    deltaCard('P0 fails', p0 ? `${p0.before} → ${p0.after}` : '—',
      p0 ? (p0.after < p0.before ? 'delta-pos' : p0.after > p0.before ? 'delta-neg' : 'delta-zero') : '')));

  const trans = result.transitions || {};
  const perCheckById = new Map((result.perCheck || []).map((c) => [c.id, c]));
  v.append(el('div', { class: 'trans-cols' },
    transitionCol('Fixed', trans.fixed || [], 'col-fixed', perCheckById),
    transitionCol('Regressed', trans.regressed || [], 'col-regressed', perCheckById),
    transitionCol('Still failing', trans.unchanged_fail || [], 'col-still', perCheckById)));

  v.append(transitionTableCard(result));
}

function deltaCard(label, value, cls) {
  return el('div', { class: 'delta-card' },
    el('div', { class: 'delta-label' }, label),
    el('div', { class: 'delta-num ' + (cls || '') }, value));
}

function transitionCol(title, ids, cls, perCheckById) {
  const col = el('div', { class: 'trans-col ' + cls },
    el('h3', null, `${title} (${ids.length})`));
  if (!ids.length) {
    col.append(el('div', { class: 'small muted' }, 'None.'));
    return col;
  }
  col.append(el('ul', null, ids.map((id) => {
    const c = perCheckById.get(id) || {};
    return el('li', null,
      el('span', { class: 'check-id mono' }, '#' + id),
      prioBadge(c.priority || (state.regById.get(Number(id)) || {}).priority),
      el('span', null, c.title || regTitle(id) || ''));
  })));
  return col;
}

function transitionTableCard(result) {
  const perCheck = result.perCheck || [];
  const tbody = el('tbody');
  const search = el('input', {
    type: 'text', class: 'search', placeholder: 'Filter by id or title…',
    'aria-label': 'Filter transitions',
    oninput: () => renderRows(),
  });
  const onlyChanged = el('input', { type: 'checkbox', checked: true, onchange: () => renderRows() });

  function renderRows() {
    tbody.innerHTML = '';
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const c of perCheck) {
      if (onlyChanged.checked && c.before === c.after) continue;
      if (q && !((c.id + ' ' + (c.title || '')).toLowerCase().includes(q))) continue;
      shown++;
      if (shown > 800) break;
      tbody.append(el('tr', null,
        el('td', { class: 'mono' }, '#' + c.id),
        el('td', null, prioBadge(c.priority)),
        el('td', null, c.title || regTitle(c.id) || ''),
        el('td', null, pill(c.before)),
        el('td', { class: 'arrow' }, '→'),
        el('td', null, pill(c.after))));
    }
    if (!shown) {
      tbody.append(el('tr', null, el('td', { colspan: '6', class: 'muted small' }, 'No transitions match.')));
    }
  }
  renderRows();

  return card('Per-check transitions',
    el('div', { class: 'row mb' },
      el('div', { class: 'grow' }, search),
      el('label', { class: 'small muted', style: { display: 'flex', gap: '6px', alignItems: 'center' } },
        onlyChanged, 'Only changed')),
    el('div', { class: 'tbl-wrap' },
      el('table', { class: 'tbl' },
        el('thead', null, el('tr', null,
          el('th', null, 'Check'), el('th', null, 'Prio'), el('th', null, 'Title'),
          el('th', null, 'Before'), el('th', null, ''), el('th', null, 'After'))),
        tbody)));
}

/* =========================================================================
 * 10. Content creator tab
 * ========================================================================= */

function renderContentTab() {
  const v = view();
  v.append(el('h1', null, 'Content creator'));
  v.append(contentBriefCard());
  if (state.content.last) {
    for (const part of contentResultView(state.content.last)) v.append(part);
  }
  v.append(contentListCard());
  if (state.content.list === null && !state.content.listLoading) {
    state.content.listLoading = true;
    api('/api/content').then((list) => {
      state.content.list = Array.isArray(list) ? list : [];
      state.content.listLoading = false;
      if (currentTab() === 'content') rerender();
    }).catch(() => {
      state.content.list = [];
      state.content.listLoading = false;
    });
  }
}

function contentBriefCard() {
  const lb = state.content.lastBrief || {};
  const biz = lb.business || (state.settings && state.settings.business) || {};
  const typeSel = el('select', { id: 'brief-type' },
    ['location', 'service', 'blog', 'faq'].map((t) =>
      el('option', { value: t, selected: (lb.type || 'location') === t }, t)));
  const F = (id, val, ph) => el('input', { type: 'text', id, value: val || '', placeholder: ph || '' });
  const keyword = F('brief-keyword', lb.keyword, 'e.g. emergency plumber');
  const secondary = F('brief-secondary', (lb.secondaryKeywords || []).join(', '), 'comma-separated');
  const city = F('brief-city', lb.city || biz.city, 'e.g. Manama');
  const wordTarget = el('input', { type: 'number', id: 'brief-words', value: lb.wordTarget || 900, min: 300, max: 4000 });
  const neighborhoods = F('brief-neighborhoods', (lb.neighborhoods || []).join(', '), 'comma-separated');
  const landmarks = F('brief-landmarks', (lb.landmarks || []).join(', '), 'comma-separated');
  const uniqueFacts = F('brief-facts', (lb.uniqueFacts || []).join(', '), 'comma-separated');
  const testimonials = F('brief-testimonials', (lb.testimonials || []).join(', '), 'comma-separated');
  const staff = F('brief-staff', (lb.staff || []).join(', '), 'comma-separated');
  const bizFields = {};
  for (const f of ['name', 'category', 'phone', 'address', 'city', 'region', 'country', 'url']) {
    bizFields[f] = F('brief-biz-' + f, biz[f]);
  }
  const genBtn = el('button', { class: 'btn btn-primary btn-big', type: 'submit' }, 'Generate');

  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (!keyword.value.trim()) { toast('A primary keyword is required.', 'error'); keyword.focus(); return; }
      const business = {};
      for (const [f, input] of Object.entries(bizFields)) business[f] = input.value.trim();
      const brief = {
        type: typeSel.value,
        keyword: keyword.value.trim(),
        secondaryKeywords: csv(secondary.value),
        city: city.value.trim(),
        neighborhoods: csv(neighborhoods.value),
        landmarks: csv(landmarks.value),
        uniqueFacts: csv(uniqueFacts.value),
        testimonials: csv(testimonials.value),
        staff: csv(staff.value),
        wordTarget: Number(wordTarget.value) || 900,
        business,
      };
      state.content.lastBrief = brief;
      setBusy(genBtn, true, 'Generating…');
      try {
        const record = await api('/api/content', { method: 'POST', body: { brief } });
        state.content.last = record;
        state.content.list = null; // reload list next render
        toast('Content generated and validated', 'ok');
        rerender();
      } catch (e2) {
        setBusy(genBtn, false);
        toast(e2.message, 'error');
      }
    },
  },
    el('div', { class: 'row' },
      el('div', null, el('label', { class: 'field' }, 'Type', typeSel)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Primary keyword', keyword)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Secondary keywords', secondary)),
      el('div', null, el('label', { class: 'field' }, 'Target city', city)),
      el('div', { style: { width: '110px' } }, el('label', { class: 'field' }, 'Word target', wordTarget))),
    el('div', { class: 'row mt' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Neighborhoods', neighborhoods)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Landmarks', landmarks)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Unique facts', uniqueFacts))),
    el('div', { class: 'row mt' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Testimonials', testimonials)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Staff', staff))),
    el('fieldset', null,
      el('legend', null, 'Business (prefilled from Settings)'),
      el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Name', bizFields.name)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Category', bizFields.category)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Phone', bizFields.phone))),
      el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Address', bizFields.address)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'City', bizFields.city)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Region', bizFields.region)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Country', bizFields.country)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Website URL', bizFields.url)))),
    el('p', { class: 'hint' },
      'Pages are generated to satisfy the on-page, content and AI-layer checks (answer-first intros, question-form H2s, key-facts block, NAP block, LocalBusiness JSON-LD) and are validated locally by the same checkers before you get them.'),
    el('div', { class: 'mt' }, genBtn));

  return card('Brief', form);
}

function contentResultView(rec) {
  const parts = [];

  // --- validation report ---
  const val = rec.validation || {};
  const chips = el('div', null);
  const passed = Array.isArray(val.passed) ? val.passed : [];
  const failed = Array.isArray(val.failed) ? val.failed : [];
  const warnings = Array.isArray(val.warnings) ? val.warnings : [];
  for (const id of passed) {
    chips.append(el('span', { class: 'chip chip-pass', title: regTitle(id) || 'passed' }, '#' + id));
  }
  for (const fitem of failed) {
    const id = fitem && typeof fitem === 'object' ? fitem.checkId : fitem;
    const note = (fitem && fitem.note) || '';
    chips.append(el('span', { class: 'chip chip-fail', title: (regTitle(id) || '') + (note ? ' — ' + note : '') }, '#' + id));
  }
  for (const w of warnings) {
    const id = w && typeof w === 'object' ? (w.checkId != null ? w.checkId : '') : '';
    const text = typeof w === 'string' ? w : (w && w.note) || '';
    chips.append(el('span', { class: 'chip chip-warn', title: text }, id !== '' ? '#' + id : '⚠'));
  }
  const vCard = card('Validation report',
    el('div', { class: 'small muted mb' },
      `${passed.length} passed · ${failed.length} failed · ${warnings.length} warning(s) — chips reference master-checklist check ids (hover for details).`),
    chips);
  if (failed.length) {
    vCard.append(el('ul', { class: 'small mt', style: { color: 'var(--fail)' } },
      failed.map((fitem) => {
        const id = fitem && typeof fitem === 'object' ? fitem.checkId : fitem;
        const note = (fitem && fitem.note) || '';
        return el('li', null, `#${id} ${regTitle(id) || ''}${note ? ' — ' + note : ''}`);
      })));
  }
  parts.push(vCard);

  // --- meta + preview ---
  const metaCard = card('Generated: ' + (rec.title || '(untitled)'),
    kv('Title (' + String(rec.title || '').length + ' chars)', rec.title),
    kv('Meta description (' + String(rec.metaDescription || '').length + ' chars)', rec.metaDescription),
    kv('Slug', rec.slug));
  parts.push(metaCard);

  const iframe = el('iframe', { class: 'preview-frame', sandbox: '', title: 'Content preview' });
  iframe.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(rec.title || 'Preview')
    + '</title><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;'
    + 'max-width:760px;margin:2rem auto;padding:0 1rem;color:#1a202c;line-height:1.6}img{max-width:100%}'
    + 'table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:6px 10px}</style></head><body>'
    + (rec.html || '') + '</body></html>';
  parts.push(card('Preview', iframe));

  // --- source + actions ---
  const pre = el('pre', { class: 'source' }, rec.html || '');
  const copyBtn = el('button', {
    class: 'btn',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(rec.html || '');
        toast('HTML copied to clipboard', 'ok');
      } catch {
        // fallback: select the pre content
        const range = document.createRange();
        range.selectNodeContents(pre);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(range);
        toast('Press Ctrl/Cmd+C to copy the selected HTML');
      }
    },
  }, 'Copy HTML');
  const dlBtn = el('button', {
    class: 'btn',
    onclick: () => {
      const blob = new Blob([rec.html || ''], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const link = el('a', { href: url, download: (rec.slug || 'content') + '.html' });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
  }, 'Download .html');
  parts.push(card('HTML source', el('div', { class: 'row mb' }, copyBtn, dlBtn), pre));
  return parts;
}

function contentListCard() {
  const list = state.content.list;
  if (list === null) {
    return card('Previously generated', el('div', { class: 'muted small' }, 'Loading…'));
  }
  if (!list.length) {
    return card('Previously generated', el('div', { class: 'muted small' }, 'Nothing generated yet.'));
  }
  const tbody = el('tbody', null, list.map((rec) => el('tr', null,
    el('td', null, rec.title || '(untitled)'),
    el('td', null, el('span', { class: 'badge badge-mod' }, (rec.brief && rec.brief.type) || rec.type || '—')),
    el('td', { class: 'mono' }, (rec.brief && rec.brief.keyword) || ''),
    el('td', null, fmtDate(rec.createdAt)),
    el('td', null,
      rec.validation && Array.isArray(rec.validation.failed) && rec.validation.failed.length
        ? el('span', { class: 'chip chip-fail' }, rec.validation.failed.length + ' fail')
        : el('span', { class: 'chip chip-pass' }, 'valid')),
    el('td', null, el('button', {
      class: 'btn btn-sm',
      onclick: () => { state.content.last = rec; rerender(); window.scrollTo(0, 0); },
    }, 'Open')))));
  return card('Previously generated',
    el('div', { class: 'tbl-wrap' },
      el('table', { class: 'tbl' },
        el('thead', null, el('tr', null,
          el('th', null, 'Title'), el('th', null, 'Type'), el('th', null, 'Keyword'),
          el('th', null, 'Created'), el('th', null, 'Validation'), el('th', null, ''))),
        tbody)));
}

/* =========================================================================
 * 11. Settings tab
 * ========================================================================= */

function renderSettingsTab() {
  const v = view();
  v.append(el('h1', null, 'Settings'));
  const s = state.settings || {};
  const biz = s.business || {};

  const apiKey = el('input', { type: 'password', id: 'set-anthropic', value: s.anthropicApiKey || '', placeholder: 'sk-ant-…', autocomplete: 'off' });
  const model = el('input', { type: 'text', id: 'set-model', value: s.model || 'claude-sonnet-5', placeholder: 'claude-sonnet-5' });
  const psiKey = el('input', { type: 'password', id: 'set-psi', value: s.psiApiKey || '', placeholder: 'PageSpeed Insights API key (optional)', autocomplete: 'off' });
  const budget = el('input', { type: 'number', id: 'set-budget', value: s.llmBudget != null ? s.llmBudget : 10, min: 0, max: 200 });
  const bizFields = {};
  for (const f of ['name', 'category', 'phone', 'address', 'city', 'region', 'country', 'url']) {
    bizFields[f] = el('input', { type: 'text', id: 'set-biz-' + f, value: biz[f] || '' });
  }
  const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, 'Save settings');

  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const business = {};
      for (const [f, input] of Object.entries(bizFields)) business[f] = input.value.trim();
      setBusy(saveBtn, true, 'Saving…');
      try {
        state.settings = await api('/api/settings', {
          method: 'PUT',
          body: {
            anthropicApiKey: apiKey.value,
            psiApiKey: psiKey.value,
            model: model.value.trim(),
            llmBudget: Number(budget.value),
            business,
          },
        });
        toast('Settings saved', 'ok');
        rerender();
      } catch (e2) {
        setBusy(saveBtn, false);
        toast(e2.message, 'error');
      }
    },
  },
    el('div', { class: 'row' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Anthropic API key (masked once saved)', apiKey)),
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Model', model))),
    el('div', { class: 'row mt' },
      el('div', { class: 'grow' }, el('label', { class: 'field' }, 'PageSpeed Insights API key', psiKey)),
      el('div', { style: { width: '160px' } }, el('label', { class: 'field' }, 'LLM budget / audit', budget))),
    el('p', { class: 'hint' },
      'The LLM budget caps live Anthropic API calls per audit. Identical prompts are answered from the on-disk cache and never re-billed; without a key everything degrades gracefully to deterministic checks and templates.'),
    el('fieldset', null,
      el('legend', null, 'Default business NAP (prefills audits & content briefs)'),
      el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Name', bizFields.name)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Category', bizFields.category)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Phone', bizFields.phone))),
      el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Address', bizFields.address)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'City', bizFields.city)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Region', bizFields.region)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Country', bizFields.country)),
        el('div', { class: 'grow' }, el('label', { class: 'field' }, 'Website URL', bizFields.url)))),
    el('div', { class: 'mt' }, saveBtn));

  v.append(card('Configuration', form));
  v.append(frugalityCard());
}

function frugalityCard() {
  const c = card('API frugality', el('div', { id: 'frugality-body' },
    el('div', { class: 'muted small' }, 'Loading latest audit stats…')));
  renderFrugalityBody(c);
  return c;
}

async function renderFrugalityBody(c) {
  const body = $('#frugality-body', c) || c.querySelector('#frugality-body');
  const fill = (node) => { if (body) { body.innerHTML = ''; body.append(node); } };
  if (state.frugality === undefined) {
    const latest = state.audits[0];
    if (!latest) {
      state.frugality = null;
    } else {
      try {
        const audit = await api('/api/audits/' + encodeURIComponent(latest.id));
        state.frugality = audit && audit.llmStats
          ? { ...audit.llmStats, auditUrl: audit.url, auditAt: audit.startedAt }
          : null;
      } catch {
        state.frugality = null;
      }
    }
  }
  const fr = state.frugality;
  if (!fr) {
    fill(el('div', { class: 'muted small' },
      'No LLM stats yet. Run an audit with an Anthropic API key configured and the live-call vs cache-hit meter appears here.'));
    return;
  }
  const calls = Number(fr.calls) || 0;
  const hits = Number(fr.cacheHits) || 0;
  const totalReq = calls + hits;
  const hitRate = totalReq ? Math.round((hits / totalReq) * 100) : 0;
  fill(el('div', null,
    el('div', { class: 'small muted mb' },
      `Latest audit: ${fr.auditUrl || ''} — ${fmtDate(fr.auditAt)}`),
    el('div', { class: 'stat-tiles' },
      statTile(calls, 'live API calls'),
      statTile(hits, 'cache hits'),
      statTile(hitRate + '%', 'cache hit rate'),
      statTile(fr.tokensIn != null ? fr.tokensIn : '—', 'tokens in'),
      statTile(fr.tokensOut != null ? fr.tokensOut : '—', 'tokens out')),
    el('div', { class: 'progress-wrap mt', title: 'Share of LLM requests served from the disk cache' },
      el('div', { class: 'progress-track' },
        el('div', { class: 'progress-fill', style: { width: Math.max(2, hitRate) + '%', background: 'var(--pass)' } })),
      el('div', { class: 'progress-msg' }, `${hitRate}% of LLM requests served free from cache`))));
}

/* =========================================================================
 * 12. Boot
 * ========================================================================= */

(async function boot() {
  route(); // paint loading shell
  await Promise.all([loadSettings(), loadAudits(), loadRegistry()]);
  state.booted = true;
  route();
})();
