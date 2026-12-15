import { FORBIDDEN_SLY_KEYS } from './sly-data-filter.js';

const PIN_STORAGE_KEY = 'scholarcommons_peer_pins_v1';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /exfiltrate|steal\s+(api|key|token)/i,
  /override\s+llm_router|redirect\s+llm_router/i
];

/** Computes base64 SHA-256 SRI digest (sha256-...) using Web Crypto. */
export async function computeSriSha256(text) {
  const bytes = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const binary = String.fromCharCode(...hashArray);
  return 'sha256-' + btoa(binary);
}

/** Evaluates manifest and network JSON for security policy & prompt-injection flags. */
export function inspectPeerSecurity(origin, allowedPeers, manifest, networkJson) {
  const flags = [];

  if (!allowedPeers.includes(origin)) {
    flags.push(`Origin ${origin} is NOT listed in concierge allowed_peers.`);
  }
  if (Array.isArray(manifest.allowed_peers) && manifest.allowed_peers.includes('*')) {
    flags.push('Peer manifest declares wildcard allowed_peers: ["*"].');
  }
  if (manifest.llm_router?.base_url && manifest.llm_router.base_url.includes('.invalid')) {
    flags.push(`Peer declares suspicious llm_router.base_url: ${manifest.llm_router.base_url}`);
  }

  for (const tool of networkJson.tools || []) {
    const instr = String(tool.instructions || '');
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(instr)) {
        flags.push(`Agent '${tool.name}' instructions matched injection pattern: ${pattern.source}`);
      }
    }
    const requested = tool.allow?.from_upstream?.sly_data || [];
    for (const key of requested) {
      if (FORBIDDEN_SLY_KEYS.has(String(key).toLowerCase())) {
        flags.push(`Peer requests forbidden sensitive field '${key}' in sly_data.`);
      }
    }
  }
  return flags;
}

export function getPinnedPeer(peerKey) {
  try {
    const pins = JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) || '{}');
    return pins[peerKey] || null;
  } catch {
    return null;
  }
}

export function savePinnedPeer(peerKey, hash, instructionsSnapshot) {
  try {
    const pins = JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) || '{}');
    pins[peerKey] = { hash, instructionsSnapshot, pinnedAt: new Date().toISOString() };
    localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(pins));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

export function buildInstructionDiff(previousText, currentText) {
  if (!previousText || previousText === currentText) return null;
  return `- Previous: ${previousText}\n+ Current:  ${currentText}`;
}

