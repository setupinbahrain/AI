const base = location.pathname.startsWith('/authority') ? '/authority' : '';

async function api(path, options) {
  const res = await fetch(`${base}/api${path}`, {
    headers: { 'content-type': 'application/json', 'x-authority-role': 'OWNER' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

const projectSel = document.getElementById('project');
const view = document.getElementById('view');
const askOut = document.getElementById('ask-out');
const params = new URLSearchParams(location.search);
let currentView = params.get('view') || 'command';
document.querySelectorAll('.nav button').forEach((item) => item.classList.toggle('on', item.dataset.view === currentView));

function tag(status) {
  const cls = /VERIFIED|ELIGIBLE|approved/.test(status) ? 'good' : /PAUSED|DRAFT|UNKNOWN|ASSET/.test(status) ? 'warn' : /REJECT|LOCK|LOST/.test(status) ? 'bad' : '';
  return `<span class="tag ${cls}">${status}</span>`;
}

function table(rows, cols) {
  if (!rows?.length) return `<p class="empty">No rows. Empty datasets are not scored as perfect.</p>`;
  return `<div class="card"><table><thead><tr>${cols.map((c) => `<th>${c.label}</th>`).join('')}</tr></thead><tbody>${
    rows.map((row) => `<tr>${cols.map((c) => `<td>${c.render(row)}</td>`).join('')}</tr>`).join('')
  }</tbody></table></div>`;
}

async function render() {
  const projectId = projectSel.value || undefined;
  if (currentView === 'command') {
    const data = await api(`/command-center${projectId ? `?projectId=${projectId}` : ''}`);
    view.innerHTML = `
      <div class="grid">
        <article class="card"><h2>Mode</h2><p>${tag(data.operating.global_mode)}</p><p class="muted">Outreach ${data.operating.outreach_mode} · Owned publish ${data.operating.owned_publish_mode}</p></article>
        <article class="card"><h2>Opportunities</h2><p>${data.counts.opportunities}</p><p class="muted">${JSON.stringify(data.counts.byStatus)}</p></article>
        <article class="card"><h2>Verified placements</h2><p>${data.counts.placements}</p><p class="muted">Not a ranking claim</p></article>
        <article class="card"><h2>Drafts (unsent)</h2><p>${data.counts.drafts}</p><p class="muted">Missing send permission</p></article>
      </div>
      <article class="card" style="margin-top:12px">
        <h2>Decisions needed</h2>
        <ul>${data.decisionsNeeded.map((item) => `<li>${item}</li>`).join('')}</ul>
        <p class="muted">DataForSEO: ${data.dataforseo.connectorStatus}. Live calls are off.</p>
      </article>
      ${table(data.connectors, [
        { label: 'Connector', render: (r) => r.name },
        { label: 'Status', render: (r) => tag(r.status) },
        { label: 'Notes', render: (r) => r.notes || '' },
      ])}
    `;
    return;
  }
  if (currentView === 'publishing') {
    const data = await api(`/publish/control${projectId ? `?projectId=${projectId}` : ''}`);
    view.innerHTML = `
      <div class="grid">
        <article class="card"><h2>Routes ready</h2><p>${data.routesReady.length}</p><p class="muted">${data.routesReady.map((r) => r.route).join(', ') || 'none'}</p></article>
        <article class="card"><h2>Routes blocked</h2><p>${data.routesBlocked.length}</p><p class="muted">Owner auth vs adapter gaps are labelled separately</p></article>
        <article class="card"><h2>Verified live</h2><p>${data.verifiedLiveCount}</p><p class="muted">TEST notices are not earned backlinks</p></article>
        <article class="card"><h2>Awaiting verification</h2><p>${data.awaitingVerification}</p><p class="muted">Corrections ${data.correctionsDue}</p></article>
      </div>
      <article class="card" style="margin-top:12px"><h2>Blocked items</h2>
        ${table(data.routesBlocked, [
          { label: 'Capability', render: (r) => r.capability },
          { label: 'Kind', render: (r) => tag(r.kind === 'adapter_not_implemented' ? 'ADAPTER_NOT_IMPLEMENTED' : r.kind === 'account_access' ? 'ACCOUNT_ACCESS' : 'OWNER_AUTHORIZATION') },
          { label: 'Missing', render: (r) => r.missing },
          { label: 'Owner', render: (r) => r.owner },
          { label: 'Next step', render: (r) => r.nextStep },
        ])}
      </article>
      ${table(data.accountsConnected, [
        { label: 'Adapter', render: (r) => r.adapter },
        { label: 'Implemented', render: (r) => r.implemented ? 'yes' : 'no' },
        { label: 'Status', render: (r) => tag(r.status) },
        { label: 'Reason', render: (r) => r.reason || '' },
      ])}
      <p class="muted">${data.note}</p>
      <p class="muted">Business outcomes: visits ${data.businessOutcomes.qualifiedVisits}; enquiries ${data.businessOutcomes.enquiries}.</p>
    `;
    return;
  }
  if (currentView === 'opportunities') {
    const data = await api(`/opportunities${projectId ? `?projectId=${projectId}` : ''}`);
    view.innerHTML = table(data.items, [
      { label: 'Publisher', render: (r) => r.publisher_org || r.source_domain },
      { label: 'Reason', render: (r) => r.acquisition_reason },
      { label: 'Cluster', render: (r) => r.cluster },
      { label: 'Status', render: (r) => tag(r.status) },
      { label: 'Value', render: (r) => r.strategic_value ?? '—' },
      { label: 'Priority', render: (r) => r.priority || '—' },
    ]);
    return;
  }
  if (currentView === 'assets') {
    const data = await api(`/assets${projectId ? `?projectId=${projectId}` : ''}`);
    view.innerHTML = table(data.items, [
      { label: 'Asset', render: (r) => `<a href="${r.canonical_url}">${r.title}</a>` },
      { label: 'Type', render: (r) => r.asset_type },
      { label: 'Ready', render: (r) => tag(r.readiness) },
      { label: 'Approved', render: (r) => r.approved ? 'yes' : 'no' },
    ]);
    return;
  }
  if (currentView === 'campaigns') {
    const data = await api('/authorizations');
    view.innerHTML = `<p class="muted">Campaigns stay draft-only until a permitted sending provider and live authorization exist.</p>` + table(data.items, [
      { label: 'ID', render: (r) => r.id },
      { label: 'Project', render: (r) => r.project_id },
      { label: 'Actions', render: (r) => r.permitted_actions_json },
      { label: 'Revoked', render: (r) => r.revoked ? 'yes' : 'no' },
    ]);
    return;
  }
  if (currentView === 'links') {
    const data = await api('/verified-links');
    view.innerHTML = table(data.items, [
      { label: 'Source', render: (r) => r.source_url },
      { label: 'HTTP', render: (r) => r.http_status },
      { label: 'Lifecycle', render: (r) => tag(r.lifecycle) },
      { label: 'Anchor', render: (r) => r.anchor || '—' },
    ]);
    return;
  }
  if (currentView === 'results') {
    const data = await api('/results');
    view.innerHTML = `<p class="muted">Referral/CRM joins: ${data.join_quality}. Organic queries are not assigned to individual payments.</p>`
      + table(data.placements, [
        { label: 'Source', render: (r) => r.source_url },
        { label: 'Target', render: (r) => r.target_url },
        { label: 'Class', render: (r) => r.relationship_class },
        { label: 'Label', render: (r) => r.test_label || '—' },
      ])
      + table(data.outcomes, [
        { label: 'Kind', render: (r) => r.kind },
        { label: 'Value', render: (r) => r.value },
        { label: 'Join', render: (r) => r.join_quality },
      ]);
    return;
  }
  const [policies, audit, costs] = await Promise.all([api('/policies'), api('/audit'), api('/costs')]);
  view.innerHTML = `
    <article class="card"><h2>Policies</h2><pre class="muted">${JSON.stringify(policies.operating, null, 2)}</pre></article>
    ${table(audit.items.slice(0, 20), [
      { label: 'When', render: (r) => r.at },
      { label: 'Action', render: (r) => r.action },
      { label: 'Actor', render: (r) => r.actor || '' },
    ])}
    <p class="muted">${costs.note}</p>
  `;
}

document.querySelectorAll('.nav button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.nav button').forEach((item) => item.classList.toggle('on', item === button));
    currentView = button.dataset.view;
    const next = new URL(location.href);
    next.searchParams.set('view', currentView);
    history.replaceState({}, '', next);
    render().catch((err) => { view.textContent = err.error || err.message || 'Failed'; });
  });
});

document.getElementById('ask-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = await api(`/ask?q=${encodeURIComponent(document.getElementById('ask').value)}&projectId=${projectSel.value}`);
  askOut.hidden = false;
  askOut.textContent = JSON.stringify(data, null, 2);
});

document.getElementById('pause').addEventListener('click', async () => {
  const data = await api('/kill-switches/pause-outgoing', { method: 'POST', body: '{}' });
  askOut.hidden = false;
  askOut.textContent = JSON.stringify(data, null, 2);
  render();
});

const projects = await api('/projects');
projectSel.innerHTML = `<option value="">All projects</option>` + projects.projects.map((project) => `<option value="${project.id}">${project.name}</option>`).join('');
projectSel.addEventListener('change', () => render());
render();
