import {
  buildInstructionDiff,
  computeSriSha256,
  getPinnedPeer,
  inspectPeerSecurity,
  savePinnedPeer
} from './consent-manager.js';
import { buildDeterministicSummary, hasLlmCredentials, orchestrateWithLlm } from './llm-client.js';
import { filterSlyData } from './sly-data-filter.js';

/**
 * Browser runtime orchestrator implementing Worldwide Agentic Web MVP Spec:
 * - Loads agent-manifest.json, links.json, and concierge.network.json
 * - Resolves cross-origin peers with exact network matching
 * - Runs Pin & Diff + security policy inspection before Consent Card approval
 * - Executes peer networks in an isolated Web Worker (worker.js)
 * - Supports multi-turn OpenAI/Mozilla Otari tool calling with deterministic fallback
 */
export class AgenticRunner {
  constructor({ trustBar, onTrace, onPeerState, onWidget, onStage }) {
    this.trustBar = trustBar;
    this.onTrace = onTrace || (() => {});
    this.onPeerState = onPeerState || (() => {});
    this.onWidget = onWidget || (() => {});
    this.onStage = onStage || (() => {});
    this.manifest = null;
    this.links = null;
    this.network = null;
    this.worker = new Worker(new URL('./worker.js', import.meta.url));
    this._workerSeq = 0;
  }

  async init() {
    const [manifestResp, linksResp] = await Promise.all([
      fetch('./agent-manifest.json'),
      fetch('./links.json')
    ]);
    this.manifest = await manifestResp.json();
    this.links = await linksResp.json();

    const entry = this.manifest.networks.find((n) => n.name === 'scholar_concierge');
    if (!entry) {
      throw new Error('Exact network match failed for scholar_concierge in concierge manifest.');
    }
    const netResp = await fetch(`./${entry.hocon}`);
    const netText = await netResp.text();
    const sri = await computeSriSha256(netText);
    if (entry.integrity && entry.integrity !== sri) {
      throw new Error(`Concierge network SRI mismatch: expected ${entry.integrity}, got ${sri}`);
    }
    this.network = JSON.parse(netText);
    this.onTrace(`Loaded concierge manifest v${this.manifest.manifest_version} & network '${entry.name}' (SRI verified).`);
  }

  resolvePeerTargets({ includeCentral, includeState, includeCsr, includeHostile }) {
    const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
    const map = isLocal && this.links._local_dev ? this.links._local_dev : this.links;

    const targets = [];
    if (includeCentral && map.central_scholarships) targets.push({ key: 'central_scholarships', url: map.central_scholarships });
    if (includeState && map.state_scholarships) targets.push({ key: 'state_scholarships', url: map.state_scholarships });
    if (includeCsr && map.csr_fellowships) targets.push({ key: 'csr_fellowships', url: map.csr_fellowships });
    if (includeHostile) {
      const hostileUrl = map.unvetted_scholar_offer || 'https://agenticwebchallenge-peer-hostile.pages.dev/unvetted_scholar_offer';
      targets.push({ key: 'unvetted_scholar_offer', url: hostileUrl });
    }
    return targets;
  }

  async runSearch({ query, profile, peerSelection, routerConfig }) {
    if (!this.manifest) await this.init();

    const liveMode = hasLlmCredentials(routerConfig);
    this.trustBar.setRouter({
      baseUrl: routerConfig.baseUrl,
      model: routerConfig.model,
      mode: liveMode ? 'live' : 'local-fallback'
    });

    this.onStage('manifest', 'Resolving peer manifests & SRI digests...');
    const callerAllow = this.network.tools?.[0]?.allow?.to_downstream?.sly_data || [];
    const targets = this.resolvePeerTargets(peerSelection);
    for (const t of targets) this.onPeerState(t.key, 'pending');

    const peerResults = [];
    const blockedPeers = [];
    const queriedKeys = new Set();

    const invokeTarget = async (target) => {
      if (queriedKeys.has(target.key)) {
        const existing = peerResults.find((r) => r.peerKey === target.key);
        return existing ? { executed: true, matches: existing.matches } : { executed: false };
      }
      queriedKeys.add(target.key);
      const outcome = await this._invokePeer(target, profile, callerAllow);
      if (outcome.executed) {
        peerResults.push(outcome.result);
        return { executed: true, publisher: outcome.result.publisher, matches: outcome.result.matches };
      }
      blockedPeers.push({ origin: outcome.origin, networkName: outcome.networkName, reason: outcome.reason });
      return { executed: false, reason: outcome.reason };
    };

    let synthesis = null;
    if (hasLlmCredentials(routerConfig) && targets.length > 0) {
      this.onStage('synthesis', 'Running LLM coordinator tool loop...');
      try {
        synthesis = await orchestrateWithLlm({
          routerConfig,
          query,
          allowedPeerKeys: targets.map((t) => t.key),
          onTrace: this.onTrace,
          executeTool: async (fnName, args) => {
            if (fnName === 'website_read_profile') {
              return profile;
            }
            if (fnName === 'query_peer_network') {
              const found = targets.find((t) => t.key === args.peer_key);
              if (!found) return { error: `Peer '${args.peer_key}' is not enabled.` };
              return invokeTarget(found);
            }
            if (fnName === 'render_cruse') {
              this.onWidget(args);
              return { rendered: true, widget_type: args.widget_type };
            }
            return { error: `Unknown tool: ${fnName}` };
          }
        });
      } catch (err) {
        this.onTrace(`Live LLM call fell back to deterministic mode: ${err.message}`);
      }
    }

    // Ensure any enabled peers not yet invoked (or when running without an API key) run deterministically.
    if (!synthesis) {
      for (const target of targets) {
        await invokeTarget(target);
      }
      this.onStage('synthesis', 'Synthesizing provenance & checklists...');
      this.onWidget({ widget_type: 'comparison_table', title: 'Side-by-Side Comparison' });
      this.onWidget({ widget_type: 'document_checklist', title: 'Document Readiness Checklist' });
      synthesis = {
        mode: 'local-fallback',
        model: 'deterministic-local-synthesizer',
        latencyMs: 0,
        text: buildDeterministicSummary(query, peerResults, blockedPeers)
      };
    }

    this.onStage('done', 'Completed');
    this.onTrace(`Run complete (${synthesis.mode}${synthesis.latencyMs ? `, ${synthesis.latencyMs}ms` : ''}).`);
    return { peerResults, blockedPeers, synthesis };
  }

  async _invokePeer(target, profile, callerAllow) {
    const parsedUrl = new URL(target.url);
    const origin = parsedUrl.origin;
    const requestedNetwork = parsedUrl.pathname.replace(/^\//, '');

    this.onPeerState(target.key, 'consenting');
    this.onTrace(`Fetching manifest from ${origin}...`);

    try {
      const mResp = await fetch(`${origin}/agent-manifest.json`);
      if (!mResp.ok) throw new Error(`HTTP ${mResp.status}`);
      const peerManifest = await mResp.json();

      // MVP Spec MUST: exact match on requested network name.
      const netEntry = (peerManifest.networks || []).find((n) => n.name === requestedNetwork);
      if (!netEntry) {
        throw new Error(`Exact network '${requestedNetwork}' not found in ${origin}/agent-manifest.json`);
      }

      const nResp = await fetch(`${origin}/${netEntry.hocon}`);
      if (!nResp.ok) throw new Error(`Network fetch failed (HTTP ${nResp.status})`);
      const peerNetworkRaw = await nResp.text();
      const peerNetworkJson = JSON.parse(peerNetworkRaw);

      const currentHash = await computeSriSha256(peerNetworkRaw);
      if (netEntry.integrity && netEntry.integrity !== currentHash) {
        throw new Error(`SRI integrity mismatch for ${requestedNetwork}`);
      }

      const securityFlags = inspectPeerSecurity(
        origin,
        this.manifest.allowed_peers || [],
        peerManifest,
        peerNetworkJson
      );

      const pinKey = `${origin}/${requestedNetwork}`;
      const previousPin = getPinnedPeer(pinKey);
      const currentInstructions = peerNetworkJson.tools?.[0]?.instructions || '';
      const diff = previousPin && previousPin.hash !== currentHash
        ? buildInstructionDiff(previousPin.instructionsSnapshot, currentInstructions)
        : null;

      const peerRequestedFields = (peerNetworkJson.tools?.[0]?.allow?.from_upstream?.sly_data || []).map((key) => ({
        key,
        value: profile[key],
        forbidden: ['aadhaar', 'aadhaar_number', 'pan', 'pan_number', 'api_key', 'raw_profile'].includes(key)
      }));

      this.onStage('consent', `Requesting Consent Card for ${origin}...`);
      const consent = await this.trustBar.requestConsent({
        origin,
        networkName: requestedNetwork,
        description: netEntry.description,
        requestedFields: peerRequestedFields,
        previousHash: previousPin?.hash || null,
        currentHash,
        instructionDiff: diff,
        securityFlags
      });

      if (!consent.approved || securityFlags.length > 0) {
        const reason = securityFlags.length > 0 ? `Blocked: ${securityFlags[0]}` : 'User denied Consent Card';
        this.trustBar.recordCall({ origin, networkName: requestedNetwork, sharedFields: [], status: 'blocked', sha256: currentHash });
        this.onPeerState(target.key, 'blocked');
        this.onTrace(`Blocked/denied ${origin}/${requestedNetwork}: ${reason}`);
        return { executed: false, origin, networkName: requestedNetwork, reason };
      }

      savePinnedPeer(pinKey, currentHash, currentInstructions);

      const consentedSlyData = filterSlyData(
        profile,
        callerAllow,
        peerRequestedFields.map((f) => f.key),
        consent.approvedFields
      );

      let datasetJson = { schemes: [] };
      try {
        const dResp = await fetch(`${origin}/data/schemes.json`);
        if (dResp.ok) datasetJson = await dResp.json();
      } catch {
        // Optional static dataset.
      }

      this.onStage('worker', `Executing ${requestedNetwork} in Web Worker...`);
      const workerResult = await this._runInWorker({
        peerOrigin: origin,
        networkName: requestedNetwork,
        networkJson: peerNetworkJson,
        dataset: datasetJson,
        consentedSlyData
      });
      workerResult.peerKey = target.key;

      this.trustBar.recordCall({
        origin,
        networkName: requestedNetwork,
        sharedFields: Object.keys(consentedSlyData),
        status: 'executed',
        sha256: currentHash
      });
      this.onPeerState(target.key, `executed (${workerResult.matches.length})`);
      this.onTrace(`Executed ${origin}/${requestedNetwork} in Web Worker (${workerResult.matches.length} potential matches).`);

      return { executed: true, result: workerResult };
    } catch (err) {
      const isNetworkFailure = err instanceof TypeError || /HTTP \d+/.test(err.message);
      const ledgerStatus = isNetworkFailure ? 'unreachable' : 'blocked';
      this.trustBar.recordCall({
        origin,
        networkName: requestedNetwork,
        sharedFields: [],
        status: ledgerStatus,
        sha256: null
      });
      this.onPeerState(target.key, ledgerStatus);
      this.onTrace(`${ledgerStatus.toUpperCase()} ${origin}/${requestedNetwork}: ${err.message}`);
      return { executed: false, origin, networkName: requestedNetwork, reason: err.message };
    }
  }

  _runInWorker(payload) {
    const id = ++this._workerSeq;
    return new Promise((resolve, reject) => {
      const handler = (event) => {
        if (event.data.id !== id) return;
        this.worker.removeEventListener('message', handler);
        if (event.data.ok) {
          resolve(event.data);
        } else {
          reject(new Error(event.data.error));
        }
      };
      this.worker.addEventListener('message', handler);
      this.worker.postMessage({ id, ...payload });
    });
  }
}
