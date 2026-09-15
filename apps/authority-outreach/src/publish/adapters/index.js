import { ownedNoticeboardAdapter } from './owned-noticeboard.js';
import { notSupported } from '../capabilities.js';

export const postlyAdapter = {
  name: 'postly',
  evidence: 'DOCUMENTED_CAPABILITY',
  async checkAccount() {
    if (!process.env.POSTLY_API_KEY) {
      return {
        status: 'ACCOUNT_ACCESS_UNVERIFIED',
        reason: 'POSTLY_API_KEY missing. A Postly UI on the VPS is not proof this app may publish.',
      };
    }
    return {
      status: 'ACCOUNT_ACCESS_UNVERIFIED',
      reason: 'Token present but live Postly /api/public/v1 has not been verified in this app. No Facebook publish from here.',
    };
  },
  async checkPermissions() { return { status: 'NOT_SUPPORTED', reason: 'ACCOUNT_ACCESS_UNVERIFIED' }; },
  async validatePayload() { return notSupported('validatePayload'); },
  async createDraft() { return notSupported('createDraft'); },
  async publish() { return notSupported('publish'); },
  async getPublication() { return notSupported('getPublication'); },
  async updatePublication() { return notSupported('updatePublication'); },
  async unpublishOrDeleteWherePermitted() { return notSupported('unpublishOrDeleteWherePermitted'); },
  async getMetricsWhereAvailable() { return notSupported('getMetricsWhereAvailable'); },
};

export const wordpressAdapter = {
  name: 'wordpress_rest',
  evidence: 'DOCUMENTED_CAPABILITY',
  async checkAccount() {
    return {
      status: 'NOT_RELEVANT',
      reason: 'setupinbahrain.com and setupinoman.com are static HTML. wp-json is not an available publishing method. Do not migrate to WordPress only for an API.',
    };
  },
  async checkPermissions() { return notSupported('checkPermissions'); },
  async validatePayload() { return notSupported('validatePayload'); },
  async createDraft() { return notSupported('createDraft'); },
  async publish() { return notSupported('publish'); },
  async getPublication() { return notSupported('getPublication'); },
  async updatePublication() { return notSupported('updatePublication'); },
  async unpublishOrDeleteWherePermitted() { return notSupported('unpublishOrDeleteWherePermitted'); },
  async getMetricsWhereAvailable() { return notSupported('getMetricsWhereAvailable'); },
};

export const ghostAdapter = {
  name: 'ghost',
  evidence: 'DOCUMENTED_CAPABILITY',
  async checkAccount() {
    return { status: 'NOT_RELEVANT', reason: 'Neither public site is a Ghost installation.' };
  },
  async checkPermissions() { return notSupported('checkPermissions'); },
  async validatePayload() { return notSupported('validatePayload'); },
  async createDraft() { return notSupported('createDraft'); },
  async publish() { return notSupported('publish'); },
  async getPublication() { return notSupported('getPublication'); },
  async updatePublication() { return notSupported('updatePublication'); },
  async unpublishOrDeleteWherePermitted() { return notSupported('unpublishOrDeleteWherePermitted'); },
  async getMetricsWhereAvailable() { return notSupported('getMetricsWhereAvailable'); },
};

export const mediumAdapter = {
  name: 'medium',
  evidence: 'DOCUMENTED_CAPABILITY',
  async checkAccount() {
    return {
      status: 'NOT_CURRENTLY_SUPPORTED',
      reason: 'Medium is not issuing new API integration tokens. Browser automation is rejected.',
    };
  },
  async checkPermissions() { return notSupported('checkPermissions'); },
  async validatePayload() { return notSupported('validatePayload'); },
  async createDraft() { return notSupported('createDraft'); },
  async publish() { return notSupported('publish'); },
  async getPublication() { return notSupported('getPublication'); },
  async updatePublication() { return notSupported('updatePublication'); },
  async unpublishOrDeleteWherePermitted() { return notSupported('unpublishOrDeleteWherePermitted'); },
  async getMetricsWhereAvailable() { return notSupported('getMetricsWhereAvailable'); },
};

const ADAPTERS = {
  owned_noticeboard: ownedNoticeboardAdapter,
  postly: postlyAdapter,
  wordpress_rest: wordpressAdapter,
  ghost: ghostAdapter,
  medium: mediumAdapter,
};

export function getAdapter(name) {
  return ADAPTERS[name] || null;
}

export function listAdapters() {
  return Object.keys(ADAPTERS);
}
