const posts = document.querySelector('#posts');
const notice = document.querySelector('#notice');
const form = document.querySelector('#post-form');
const template = document.querySelector('#post-template');
const loginCard = document.querySelector('#login-card');
const app = document.querySelector('#app');
let csrfToken = null;

function tell(message, tone = 'success') { notice.textContent = message; notice.className = message ? tone : ''; }
function localTime(value) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }

async function request(url, options) {
  const requestOptions = { ...options, headers: { ...(options?.headers || {}) } };
  if (csrfToken && requestOptions.method && requestOptions.method !== 'GET') requestOptions.headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch(url, requestOptions);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

async function establishSession() {
  const session = await request('/api/session');
  csrfToken = session.csrfToken;
  loginCard.hidden = Boolean(session.user);
  app.hidden = !session.user;
  if (!session.user && !session.setupReady) tell('Configure ADMIN_EMAIL, ADMIN_PASSWORD, and APP_SESSION_SECRET on the server first.', 'error');
  return Boolean(session.user);
}

function renderPost(post) {
  const fragment = template.content.cloneNode(true);
  const card = fragment.querySelector('.post');
  card.querySelector('.status').textContent = post.status;
  card.querySelector('.status').classList.add(post.status);
  card.querySelector('time').textContent = post.status === 'published' ? `Published ${localTime(post.publishedAt)}` : `Scheduled ${localTime(post.scheduledFor)}`;
  card.querySelector('.post-meta').textContent = [post.category, post.campaign, post.risk_class ? `Risk ${post.risk_class}` : ''].filter(Boolean).join(' · ');
  card.querySelector('.message').textContent = post.message;
  if (post.mediaUrl) { const image = document.createElement('img'); image.src = post.mediaUrl; image.alt = 'Generated post visual'; image.loading = 'lazy'; image.className = 'post-image'; card.querySelector('.message').before(image); }
  const link = card.querySelector('.link');
  if (post.link) { link.href = post.link; link.textContent = post.link; } else link.remove();
  const actions = card.querySelector('.post-actions');
  if (post.status === 'draft') actions.append(button('Send for review', () => act(post.id, 'submit')));
  if (post.status === 'in_review') actions.append(button('Approve & schedule', () => act(post.id, 'approve')));
  if (post.status === 'in_review') actions.append(button('Request changes', () => act(post.id, 'request_changes'), 'secondary'));
  if (post.status === 'scheduled') actions.append(button('Publish now', () => act(post.id, 'publish'), 'secondary'));
  if (post.status === 'failed') actions.append(button('Retry', () => act(post.id, 'retry'), 'secondary'));
  if (post.error) card.querySelector('.error').textContent = post.error;
  return fragment;
}

async function generateCaption() {
  const values = Object.fromEntries(new FormData(form));
  const status = document.querySelector('#ai-status');
  try {
    status.textContent = 'Generating a caption…';
    const result = await request('/api/ai/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brief: values.aiBrief, category: values.category, campaign: values.campaign, existingCaption: values.message }) });
    form.elements.message.value = result.caption;
    status.textContent = 'AI draft added. Review it before submitting for approval.';
  } catch (error) { status.textContent = error.message; }
}

function button(label, handler, style = 'primary') { const el = document.createElement('button'); el.className = `button ${style}`; el.textContent = label; el.onclick = handler; return el; }
async function act(id, action) { try { await request(`/api/posts/${id}/${action}`, { method: 'POST' }); tell(action === 'approve' ? 'Scheduled and approved.' : action === 'request_changes' ? 'Returned to draft for revision.' : 'Post published to Facebook.'); load(); } catch (error) { tell(error.message, 'error'); } }

async function togglePause(paused) { try { await request('/api/settings/pause', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused }) }); tell(paused ? 'All automatic publishing is paused.' : 'Automatic publishing resumed.'); load(); } catch (error) { tell(error.message, 'error'); } }
function agentValues() { return Object.fromEntries(new FormData(document.querySelector('#agent-form'))); }
async function saveAgent() { const status = document.querySelector('#agent-status'); try { status.textContent = 'Saving agent settings…'; const values = agentValues(); values.includeTrends = document.querySelector('#agent-form [name="includeTrends"]').checked; await request('/api/agent/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); status.textContent = values.mode === 'automatic' ? 'Autopilot enabled. One AI image post will be scheduled each day at the selected time.' : 'Manual mode saved. Generate drafts when you are ready.'; load(); } catch (error) { status.textContent = error.message; } }
async function runAgent() { const status = document.querySelector('#agent-status'); try { status.textContent = 'Researching trends, writing the caption, and generating a 1024px image…'; const result = await request('/api/agent/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scheduledFor: new Date(Date.now() + 3600_000).toISOString(), createImage: true }) }); status.textContent = `Draft ready. ${result.trend ? `Trend used: ${result.trend}` : 'Review it before approval.'}`; load(); } catch (error) { status.textContent = error.message; } }
function renderCalendar(posts) { const root = document.querySelector('#calendar-days'); const days = Array.from({ length: 7 }, (_, index) => { const d = new Date(); d.setDate(d.getDate() + index); return d; }); root.replaceChildren(...days.map(day => { const cell = document.createElement('div'); cell.className = 'calendar-day'; const title = document.createElement('strong'); title.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(day); cell.append(title); posts.filter(post => new Date(post.scheduledFor).toDateString() === day.toDateString() && !['published', 'failed'].includes(post.status)).forEach(post => { const item = document.createElement('p'); item.textContent = `${new Date(post.scheduledFor).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${post.message.slice(0, 50)}`; cell.append(item); }); return cell; })); }
function renderTemplates(templates) { const picker = document.querySelector('#template-picker'); const current = picker.value; picker.replaceChildren(new Option('Choose a saved template', ''), ...templates.map(template => new Option(template.name, template.id))); picker.value = current; picker.onchange = () => { const template = templates.find(item => item.id === picker.value); if (!template) return; form.elements.message.value = template.message; form.elements.category.value = template.category; form.elements.firstComment.value = template.first_comment || ''; }; }
async function saveTemplate() { const name = window.prompt('Template name'); if (!name) return; try { const values = Object.fromEntries(new FormData(form)); await request('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, message: values.message, category: values.category, firstComment: values.firstComment }) }); tell('Template saved.'); load(); } catch (error) { tell(error.message, 'error'); } }

async function load() {
  try {
    const data = await request('/api/status');
    const title = document.querySelector('#connection-title');
    const copy = document.querySelector('#connection-copy');
    const connect = document.querySelector('#connect');
    title.textContent = data.page ? `Connected to ${data.page.name}` : data.configured ? 'Connect your Facebook Page' : 'Add Meta credentials first';
    copy.textContent = data.page ? `Connected ${localTime(data.page.connectedAt)}. Your Page token is encrypted at rest.` : data.configured ? 'Use the official Meta login window to choose a Page you manage.' : 'Copy .env.example to .env, then add your Meta App ID, App Secret, session secret, and encryption key.';
    connect.style.display = data.page ? 'none' : '';
    document.querySelector('#ai-draft').disabled = !data.aiConfigured;
    document.querySelector('#ai-status').textContent = data.aiConfigured ? '' : 'Add OPENAI_API_KEY on the server to enable AI drafting.';
    const agentForm = document.querySelector('#agent-form'); if (data.agentProfile && !agentForm.dataset.dirty) { for (const [key, value] of Object.entries(data.agentProfile)) { const field = agentForm.elements[key]; if (!field) continue; if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = value || ''; } }
    const pause = document.querySelector('#pause');
    pause.textContent = data.settings.publishingPaused ? 'Resume publishing' : 'Pause publishing';
    pause.className = `button ${data.settings.publishingPaused ? 'primary' : 'secondary'}`;
    pause.onclick = () => togglePause(!data.settings.publishingPaused);
    const labels = { drafts: 'Drafts', awaitingApproval: 'In review', scheduled: 'Scheduled', published: 'Published', failed: 'Failed' };
    document.querySelector('#metrics').replaceChildren(...Object.entries(labels).map(([key, label]) => { const el = document.createElement('div'); el.className = 'metric card'; el.innerHTML = `<strong>${data.analytics[key]}</strong><span>${label}</span>`; return el; }));
    posts.replaceChildren();
    if (!data.posts.length) posts.innerHTML = '<p class="empty">Nothing queued yet. Create a draft above.</p>';
    else data.posts.forEach(post => posts.append(renderPost(post)));
    renderCalendar(data.posts); renderTemplates(data.templates || []);
    const audit = document.querySelector('#audit-events');
    audit.replaceChildren();
    if (!data.auditEvents.length) audit.innerHTML = '<p class="muted">No activity recorded yet.</p>';
    else data.auditEvents.forEach(event => { const item = document.createElement('p'); item.className = 'audit-event'; item.innerHTML = `<strong>${event.event.replaceAll('_', ' ')}</strong><span>${localTime(event.createdAt)}</span>`; audit.append(item); });
  } catch (error) { tell(error.message, 'error'); }
}

form.addEventListener('submit', async event => { event.preventDefault(); try { const values = Object.fromEntries(new FormData(form)); if (values.link && values.utmSource) { const link = new URL(values.link); link.searchParams.set('utm_source', values.utmSource); if (values.utmCampaign) link.searchParams.set('utm_campaign', values.utmCampaign); link.searchParams.set('utm_medium', 'social'); values.link = link.toString(); } await request('/api/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); form.reset(); tell('Draft added to your approval queue.'); load(); } catch (error) { tell(error.message, 'error'); } });
document.querySelector('#login-form').addEventListener('submit', async event => { event.preventDefault(); try { const values = Object.fromEntries(new FormData(event.currentTarget)); const session = await request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); csrfToken = session.csrfToken; loginCard.hidden = true; app.hidden = false; tell(`Signed in as ${session.user.email}.`); load(); } catch (error) { tell(error.message, 'error'); } });
document.querySelector('#refresh').onclick = load;
document.querySelector('#ai-draft').onclick = generateCaption;
document.querySelector('#save-agent').onclick = saveAgent;
document.querySelector('#run-agent').onclick = runAgent;
document.querySelector('#save-template').onclick = saveTemplate;
document.querySelector('#agent-form').addEventListener('input', event => { event.currentTarget.dataset.dirty = 'true'; });
const result = new URLSearchParams(location.search);
if (result.get('meta') === 'connected') tell('Facebook Page connected successfully.');
if (result.get('meta') === 'error') tell(result.get('message') || 'Facebook connection failed.', 'error');
establishSession().then((signedIn) => { if (signedIn) load(); }).catch((error) => tell(error.message, 'error'));
