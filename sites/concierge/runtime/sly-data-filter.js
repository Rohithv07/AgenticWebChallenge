/**
 * Default-deny private context (sly_data) filter per Worldwide Agentic Web MVP Spec.
 * Forbidden PII keys can never cross origins regardless of manifest requests.
 */
export const FORBIDDEN_SLY_KEYS = new Set([
  'aadhaar',
  'aadhaar_number',
  'pan',
  'pan_number',
  'bank_account',
  'ifsc',
  'api_key',
  'token',
  'secret',
  'password',
  'raw_profile'
]);

/**
 * Filters caller sly_data down to the intersection of:
 * (1) caller network allow.to_downstream.sly_data,
 * (2) peer network allow.from_upstream.sly_data, and
 * (3) explicit user-consented fields.
 */
export function filterSlyData(profile, callerAllowed = [], peerRequested = [], userConsented = []) {
  const callerSet = new Set(callerAllowed);
  const peerSet = new Set(peerRequested);
  const consentedSet = new Set(userConsented);

  const filtered = {};
  for (const key of consentedSet) {
    if (FORBIDDEN_SLY_KEYS.has(key.toLowerCase())) continue;
    if (!callerSet.has(key) || !peerSet.has(key)) continue;
    if (profile[key] !== undefined && profile[key] !== '') {
      filtered[key] = profile[key];
    }
  }
  return filtered;
}

