import fs from 'node:fs';
import path from 'node:path';
import { dataDir, run } from '../../db.js';
import { newId, nowIso } from '../../util.js';
import { notSupported } from '../capabilities.js';

function pubDir(projectId) {
  const dir = path.join(dataDir(), 'published', projectId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function publishedFilePath(projectId, slug) {
  return path.join(pubDir(projectId), `${slug}.html`);
}

export function readPublishedHtml(projectId, slug) {
  const file = publishedFilePath(projectId, slug);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function sanitizeSlug(slug) {
  const clean = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!clean) throw new Error('INVALID_SLUG');
  return clean.slice(0, 80);
}

function recordVersion(publicationId, kind, bodyHtml) {
  run(
    'INSERT INTO publication_versions (id, publication_id, kind, body_html, recorded_at) VALUES (?, ?, ?, ?, ?)',
    [newId('pver'), publicationId, kind, bodyHtml, nowIso()],
  );
}

function publicBase() {
  const base = process.env.AUTHORITY_PUBLIC_BASE || '';
  return base.replace(/\/$/, '');
}

export const ownedNoticeboardAdapter = {
  name: 'owned_noticeboard',
  evidence: 'ADAPTER_VERIFIED',

  async checkAccount() {
    return {
      status: 'ok',
      account: 'local-noticeboard',
      access: 'ACCOUNT_ACCESS_VERIFIED',
      note: 'This adapter publishes inside Authority OS. It does not write setupinbahrain.com or setupinoman.com.',
    };
  },

  async checkPermissions({ destinationAccount, projectId }) {
    if (destinationAccount !== `noticeboard:${projectId}`) {
      return { status: 'denied', reason: 'DESTINATION_ACCOUNT_MISMATCH' };
    }
    return { status: 'ok' };
  },

  async validatePayload(payload) {
    const missing = ['title', 'body_html', 'slug'].filter((key) => !payload?.[key]);
    if (missing.length) return { status: 'invalid', missing };
    if (/<(script|iframe|object)/i.test(payload.body_html)) return { status: 'invalid', reason: 'UNTRUSTED_MARKUP' };
    return { status: 'ok' };
  },

  async createDraft(payload) {
    return { status: 'ok', draft: { ...payload, provider_id: null, public_url: null } };
  },

  async publish(payload) {
    const slug = sanitizeSlug(payload.slug);
    const projectId = payload.projectId;
    const file = publishedFilePath(projectId, slug);
    fs.writeFileSync(file, payload.body_html);
    const providerId = `noticeboard:${projectId}:${slug}`;
    const pathUrl = `/published/${projectId}/${slug}`;
    const publicUrl = `${publicBase()}${process.env.BASE_PATH || '/authority'}${pathUrl}`.replace(/([^:]\/)\/+/g, '$1');
    return {
      status: 'ok',
      provider_id: providerId,
      public_url: publicUrl,
      newsletter_delivery: false,
      file,
    };
  },

  async getPublication({ projectId, slug, provider_id }) {
    const resolvedSlug = slug || String(provider_id || '').split(':').pop();
    const html = readPublishedHtml(projectId, resolvedSlug);
    if (!html) return { status: 'missing' };
    return {
      status: 'ok',
      provider_id: `noticeboard:${projectId}:${resolvedSlug}`,
      body_html: html,
      file: publishedFilePath(projectId, resolvedSlug),
    };
  },

  async updatePublication(payload) {
    const current = await this.getPublication(payload);
    if (current.status === 'missing') return { status: 'missing' };
    if (payload.expectedHtml && current.body_html !== payload.expectedHtml) {
      return { status: 'conflict', reason: 'CURRENT_DIFFERS_FROM_EXPECTED', current: current.body_html };
    }
    return this.publish(payload);
  },

  async unpublishOrDeleteWherePermitted({ projectId, slug, provider_id }) {
    const resolvedSlug = slug || String(provider_id || '').split(':').pop();
    const file = publishedFilePath(projectId, resolvedSlug);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return { status: 'ok', removed: true };
  },

  async getMetricsWhereAvailable() {
    return notSupported('getMetricsWhereAvailable');
  },
};

export { recordVersion, sanitizeSlug };
