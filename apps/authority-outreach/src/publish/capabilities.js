export const ADAPTER_METHODS = [
  'checkAccount',
  'checkPermissions',
  'validatePayload',
  'createDraft',
  'publish',
  'getPublication',
  'updatePublication',
  'unpublishOrDeleteWherePermitted',
  'getMetricsWhereAvailable',
];

export function notSupported(method) {
  return { status: 'NOT_SUPPORTED', method };
}

export function capabilityRow(adapter, implemented = {}) {
  const row = { adapter, evidence: implemented.evidence || 'DOCUMENTED_CAPABILITY' };
  for (const method of ADAPTER_METHODS) {
    row[method] = implemented[method] || 'NOT_SUPPORTED';
  }
  return row;
}
