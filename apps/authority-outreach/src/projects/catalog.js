import { all, one, run } from '../db.js';
import { newId, nowIso } from '../util.js';

export const PROJECTS = [
  {
    id: 'proj_bahrain',
    slug: 'bahrain',
    name: 'Setup in Bahrain',
    website: 'https://setupinbahrain.com/',
    market: 'BH',
    language: 'en',
    brand: {
      brand: 'Setup in Bahrain',
      legal_entity: 'LEGAL_ENTITY_UNVERIFIED',
      legal_entity_status: 'DO_NOT_INFER_FROM_BRAND',
      contacts: {
        public_phone_call: '+973 3373 3381',
        public_whatsapp: '+973 1700 3381',
        public_email: 'info@setupinbahrain.com',
      },
      spokesperson: 'UNVERIFIED',
      services: ['Bahrain company formation', 'investor visa support', 'bank account introduction'],
      exclusions: ['Do not invent CR numbers, prices, or government endorsements'],
      geographic_scope: 'Kingdom of Bahrain',
      approved_claims: [
        'Public marketing copy must use current approved commercial records only.',
      ],
      approved_profiles: [],
      logo_assets: ['Use official logo files only; never generate a fake seal.'],
      notes: 'Legal entity is not inferred from the brand name.',
    },
  },
  {
    id: 'proj_oman',
    slug: 'oman',
    name: 'Setup in Oman',
    website: 'https://setupinoman.com/',
    market: 'OM',
    language: 'en',
    brand: {
      brand: 'Setup in Oman',
      legal_entity: 'LEGAL_ENTITY_UNVERIFIED',
      legal_entity_status: 'DO_NOT_INFER_FROM_BRAND',
      contacts: {
        public_email: 'info@setupinoman.com',
      },
      spokesperson: 'UNVERIFIED',
      services: ['Oman mainland company formation', 'investor visa guidance'],
      exclusions: [
        'Mainland-service boundary preserved unless management changes it',
        'Do not invent Golden Residency investment thresholds',
      ],
      geographic_scope: 'Sultanate of Oman — mainland company formation as previously defined',
      approved_claims: [
        'Packages from OMR 980 are an approved commercial starting point only if still current on the live site.',
        '100% foreign ownership is discussed only with reference to Royal Decree 50/2019, not as legal advice.',
      ],
      approved_profiles: [],
      logo_assets: ['Use official Oman logo files only.'],
      notes: 'Confidential customer material must never be sent to publishers.',
    },
  },
];

export function seedProjects() {
  for (const project of PROJECTS) {
    if (!one('SELECT id FROM projects WHERE id = ?', [project.id])) {
      run(
        `INSERT INTO projects (id, slug, name, website, market, language, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
        [project.id, project.slug, project.name, project.website, project.market, project.language, nowIso()],
      );
    }
    const b = project.brand;
    run(
      `INSERT INTO brand_truth (
        project_id, brand, legal_entity, legal_entity_status, website, contacts_json, spokesperson,
        services_json, exclusions_json, geographic_scope, approved_claims_json, approved_profiles_json, logo_assets_json, notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        brand=excluded.brand, legal_entity=excluded.legal_entity, contacts_json=excluded.contacts_json,
        services_json=excluded.services_json, exclusions_json=excluded.exclusions_json,
        approved_claims_json=excluded.approved_claims_json, notes=excluded.notes, updated_at=excluded.updated_at`,
      [
        project.id, b.brand, b.legal_entity, b.legal_entity_status, project.website, JSON.stringify(b.contacts),
        b.spokesperson, JSON.stringify(b.services), JSON.stringify(b.exclusions), b.geographic_scope,
        JSON.stringify(b.approved_claims), JSON.stringify(b.approved_profiles), JSON.stringify(b.logo_assets),
        b.notes, nowIso(),
      ],
    );
  }
  if (!one('SELECT id FROM users WHERE email = ?', ['owner@setupinbahrain.com'])) {
    run(
      `INSERT INTO users (id, email, role, project_ids_json, created_at) VALUES (?, ?, 'OWNER', ?, ?)`,
      [newId('usr'), 'owner@setupinbahrain.com', JSON.stringify(['proj_bahrain', 'proj_oman']), nowIso()],
    );
  }
}

export function listProjects() {
  return all('SELECT * FROM projects').map((project) => ({
    ...project,
    brand: one('SELECT * FROM brand_truth WHERE project_id = ?', [project.id]),
  }));
}

export function getProject(idOrSlug) {
  const project = one('SELECT * FROM projects WHERE id = ? OR slug = ?', [idOrSlug, idOrSlug]);
  if (!project) return null;
  return { ...project, brand: one('SELECT * FROM brand_truth WHERE project_id = ?', [project.id]) };
}

export function assertProjectIsolation(userProjectIds, projectId) {
  if (!userProjectIds.includes(projectId)) {
    const error = new Error('PROJECT_ISOLATED');
    error.status = 403;
    throw error;
  }
}
