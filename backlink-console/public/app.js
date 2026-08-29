/* Backlink Console dashboard */
const $ = (sel) => document.querySelector(sel);
const state = { projectId: null };

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pill = (v) => `<span class="pill p-${esc(v)}">${esc(v).replace('_', ' ')}</span>`;
const REASONS = {
  page_404: 'linking page now 404s',
  link_removed: 'link removed from page',
  nofollow_flip: 'link flipped to nofollow',
  anchor_changed: 'anchor text changed',
  unreachable: 'site unreachable',
  not_html: 'page is not HTML',
};

/* ---------- projects ---------- */
async function loadProjects() {
  const projects = await api('/api/projects');
  const sel = $('#projectSel');
  sel.innerHTML = projects.map((p) => `<option value="${p.id}">${esc(p.domain)}</option>`).join('') || '<option value="">— add a site →</option>';
  if (projects.length) {
    if (!state.projectId || !projects.some((p) => p.id === state.projectId)) state.projectId = projects[0].id;
    sel.value = state.projectId;
  } else state.projectId = null;
  await refresh();
}

$('#projectSel').addEventListener('change', (e) => { state.projectId = Number(e.target.value) || null; refresh(); });

$('#addProject').addEventListener('click', async () => {
  const domain = $('#newDomain').value.trim();
  if (!domain) return;
  try {
    const p = await api('/api/projects', { method: 'POST', body: { domain } });
    $('#newDomain').value = '';
    state.projectId = p.id;
    await loadProjects();
  } catch (e) { alert(e.message); }
});

/* ---------- tabs ---------- */
$('#tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tab]');
  if (!btn) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b === btn));
  ['monitor', 'reclaim', 'indexer', 'audit'].forEach((t) => $(`#tab-${t}`).classList.toggle('hidden', t !== btn.dataset.tab));
});

/* ---------- summary + tables ---------- */
async function refresh() {
  if (!state.projectId) {
    $('#cards').innerHTML = '<div class="card"><div class="k">Get started</div><div class="v" style="font-size:15px;font-weight:500">Add your site above, then import backlinks.</div></div>';
    ['#linksTable', '#reclaimTable', '#subsTable'].forEach((t) => { $(t + ' tbody').innerHTML = ''; });
    return;
  }
  const id = state.projectId;
  const [s, links, queue, subs] = await Promise.all([
    api(`/api/projects/${id}/summary`),
    api(`/api/projects/${id}/backlinks`),
    api(`/api/projects/${id}/backlinks?queue=reclaim`),
    api(`/api/projects/${id}/indexer/submissions`),
  ]);

  $('#cards').innerHTML = [
    ['Total links', s.total],
    ['Live', s.byStatus.live || 0],
    ['Lost', s.byStatus.lost || 0],
    ['Dofollow', s.dofollow],
    ['Reclaim queue', s.reclaimQueue],
    ['Toxic ≥50', s.toxic],
  ].map(([k, v]) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');

  $('#linksTable tbody').innerHTML = links.map((b) => {
    const tox = b.toxicity == null ? '—' : `<span class="tox ${b.toxicity >= 50 ? 'hi' : b.toxicity >= 25 ? 'mid' : 'lo'}" title="${esc(b.toxicity_reasons ? JSON.parse(b.toxicity_reasons).join('; ') : '')}">${b.toxicity}</span>`;
    return `<tr>
      <td><a class="url" href="${esc(b.source_url)}" target="_blank" rel="noopener noreferrer">${esc(b.source_url)}</a></td>
      <td>${pill(b.status)}${b.reason ? `<div class="mono" style="font-size:10.5px;color:var(--ink-3);margin-top:3px">${esc(REASONS[b.reason] || b.reason)}</div>` : ''}</td>
      <td>${b.dofollow == null ? '—' : b.dofollow ? 'dofollow' : 'nofollow'}</td>
      <td>${esc(b.anchor || '—')}</td>
      <td>${tox}</td>
      <td class="mono" style="font-size:11.5px">${esc(b.last_checked || 'never')}</td>
      <td><button class="small ghost" data-check="${b.id}">Check</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">No backlinks yet — import above.</td></tr>';

  $('#reclaimTable tbody').innerHTML = queue.map((b) => `<tr>
      <td><a class="url" href="${esc(b.source_url)}" target="_blank" rel="noopener noreferrer">${esc(b.source_url)}</a></td>
      <td>${pill(b.status)} <span class="mono" style="font-size:11px">${esc(REASONS[b.reason] || b.reason || '')}</span></td>
      <td>${pill(b.outreach_status)}</td>
      <td class="row">
        <button class="small ghost" data-copy="${b.id}">Copy note</button>
        <button class="small ghost" data-mark="${b.id}:contacted">Contacted</button>
        <button class="small" data-mark="${b.id}:recovered">Recovered ✓</button>
        <button class="small ghost" data-mark="${b.id}:ignored">Ignore</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="4" class="empty">Queue is clear — nothing lost right now. 🎉</td></tr>';

  $('#subsTable tbody').innerHTML = subs.map((r) => `<tr>
      <td class="mono" style="font-size:12px; word-break:break-all">${esc(r.url)}</td>
      <td>${esc(r.kind)}</td>
      <td>${pill(r.state)}</td>
      <td style="font-size:12.5px; color:var(--ink-2)">${esc(r.detail || '')}</td>
      <td class="mono" style="font-size:11.5px">${esc(r.updated_at || r.created_at)}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty">No submissions yet.</td></tr>';

  state.links = links.concat(queue);
}

/* row actions (event delegation) */
document.addEventListener('click', async (e) => {
  const check = e.target.closest('[data-check]');
  if (check) {
    check.textContent = '…';
    try { await api(`/api/backlinks/${check.dataset.check}/check`, { method: 'POST' }); } catch (err) { alert(err.message); }
    return refresh();
  }
  const mark = e.target.closest('[data-mark]');
  if (mark) {
    const [id, status] = mark.dataset.mark.split(':');
    await api(`/api/backlinks/${id}`, { method: 'PATCH', body: { outreach_status: status } });
    return refresh();
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    const b = (state.links || []).find((x) => x.id === Number(copy.dataset.copy));
    const txt = $('#template').textContent
      .replace('{{target}}', b?.target_url || 'our site')
      .replace('{{source}}', b?.source_url || 'your page')
      .replace('{{reason}}', REASONS[b?.reason] || 'went missing');
    try { await navigator.clipboard.writeText(txt); copy.textContent = 'Copied ✓'; setTimeout(() => (copy.textContent = 'Copy note'), 1500); }
    catch { alert(txt); }
  }
});

/* ---------- import ---------- */
$('#importBtn').addEventListener('click', async () => {
  if (!state.projectId) return alert('Add a site first.');
  const text = $('#importText').value;
  if (!text.trim()) return;
  const r = await api(`/api/projects/${state.projectId}/backlinks/import`, { method: 'POST', body: { text } });
  $('#importMsg').textContent = `${r.added} added, ${r.skipped} skipped`;
  $('#importText').value = '';
  refresh();
});

$('#checkAll').addEventListener('click', async () => {
  if (!state.projectId) return;
  $('#checkAll').textContent = 'Checking…';
  try { await api(`/api/projects/${state.projectId}/check-all`, { method: 'POST' }); }
  catch (e) { alert(e.message); }
  $('#checkAll').textContent = 'Re-check all links';
  refresh();
});

/* ---------- indexer ---------- */
async function loadKey() {
  const { key } = await api('/api/settings/indexnow-key');
  $('#inKey').textContent = key;
  $('#inKeyFile').textContent = `/${key}.txt`;
}
async function submitUrls(kind) {
  if (!state.projectId) return alert('Add a site first.');
  const urls = $('#ownUrls').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return;
  await api(`/api/projects/${state.projectId}/indexer/submit`, { method: 'POST', body: { urls, kind } });
  $('#ownUrls').value = '';
  refresh();
}
$('#submitOwn').addEventListener('click', () => submitUrls('own'));
$('#verifyBacklinks').addEventListener('click', () => submitUrls('backlink'));

/* ---------- audit ---------- */
$('#thresh').addEventListener('input', () => { $('#threshVal').textContent = `≥ ${$('#thresh').value} / 100`; });
$('#previewDisavow').addEventListener('click', async () => {
  if (!state.projectId) return;
  const r = await api(`/api/projects/${state.projectId}/disavow?threshold=${$('#thresh').value}`);
  $('#disavowPreview').textContent = r.count ? r.content : 'No links at or above this threshold — nothing to disavow. That is a good sign.';
});
$('#downloadDisavow').addEventListener('click', () => {
  if (!state.projectId) return;
  window.location = `/api/projects/${state.projectId}/disavow?threshold=${$('#thresh').value}&download=1`;
});

loadProjects().then(loadKey);
