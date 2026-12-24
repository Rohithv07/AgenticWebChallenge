import './runtime/agentic-trust-bar.js';
import { savePinnedPeer } from './runtime/consent-manager.js';
import { hasLlmCredentials } from './runtime/llm-client.js';
import { renderMarkdownSafe } from './runtime/markdown-safe.js';
import { AgenticRunner } from './runtime/runner.js';
import { createToolsBridge } from './runtime/tools-bridge.js';

const trustBar = document.querySelector('#trust-bar');
const traceLog = document.querySelector('#trace-log');
const resultsGrid = document.querySelector('#results-grid');
const resultsCount = document.querySelector('#results-count');
const resultsSummary = document.querySelector('#results-summary');
const aiNotesPanel = document.querySelector('#ai-notes-panel');
const aiNotesTitle = document.querySelector('#ai-notes-title');
const synthesisBox = document.querySelector('#synthesis-output');
const errorBanner = document.querySelector('#error-banner');
const shortlistBox = document.querySelector('#shortlist-box');
const shortlistCount = document.querySelector('#shortlist-count');
const comparisonBox = document.querySelector('#comparison-box');
const checklistBox = document.querySelector('#checklist-box');
const meshGraph = document.querySelector('#mesh-graph');
const pipelineBar = document.querySelector('#pipeline-bar');
const pipelineText = document.querySelector('#pipeline-text');
const settingsDialog = document.querySelector('#settings-dialog');

const SHORTLIST_KEY = 'scholarcommons_shortlist_v1';
const CHECKLIST_KEY = 'scholarcommons_docs_checklist_v1';

let routerConfig = {
  baseUrl: 'https://api.otari.ai/api/v1',
  model: 'alibaba/qwen3.8-flash',
  apiKey: ''
};

function appendTrace(message) {
  const line = document.createElement('div');
  const lower = message.toLowerCase();
  let kind = '';
  if (lower.includes('executed') || lower.includes('verified') || lower.includes('saved')) kind = 'ok';
  else if (lower.includes('unreachable') || lower.includes('simulated') || lower.includes('fell back')) kind = 'warn';
  else if (lower.includes('blocked') || lower.includes('error') || lower.includes('failed')) kind = 'err';
  line.className = `trace-entry ${kind}`;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  traceLog.prepend(line);
}

function renderSkeletonCards(count = 3) {
  resultsGrid.replaceChildren();
  for (let i = 0; i < count; i++) {
    const skel = document.createElement('div');
    skel.className = 'skeleton-card';
    for (const w of ['w-40', 'w-80', 'w-95', 'w-60']) {
      const bar = document.createElement('div');
      bar.className = `skeleton-line ${w}`;
      skel.appendChild(bar);
    }
    resultsGrid.appendChild(skel);
  }
}

function readProfile() {
  const incomeRaw = document.querySelector('#profile-income').value;
  return {
    state: document.querySelector('#profile-state').value,
    education_level: document.querySelector('#profile-level').value,
    stream: document.querySelector('#profile-stream').value,
    annual_income_inr: incomeRaw === '' ? undefined : Number(incomeRaw),
    gender: document.querySelector('#profile-gender').value,
    category: document.querySelector('#profile-category').value,
    disability_status: document.querySelector('#profile-disability').value
  };
}

function getShortlist() {
  try {
    return JSON.parse(localStorage.getItem(SHORTLIST_KEY) || '[]');
  } catch {
    return [];
  }
}

function setShortlist(items) {
  localStorage.setItem(SHORTLIST_KEY, JSON.stringify(items));
  const toggleInspectorBtn = document.querySelector('#toggle-inspector');
toggleInspectorBtn?.addEventListener('click', () => {
  const isOn = document.body.classList.toggle('inspector-on');
  toggleInspectorBtn.textContent = isOn ? 'Inspector Mode: On' : 'Inspector Mode: Off';
  toggleInspectorBtn.setAttribute('aria-pressed', String(isOn));
  if (!isOn) {
    document.querySelector('#peer-hostile').checked = false;
  }
  appendTrace(`Inspector Mode ${isOn ? 'enabled' : 'disabled'}`);
});

renderShortlist();
}

const toolsBridge = createToolsBridge({
  getProfile: readProfile,
  getShortlist,
  setShortlist,
  onActionConfirm: (req) => trustBar.requestActionConfirm(req),
  onTrace: appendTrace
});

const runner = new AgenticRunner({
  trustBar,
  onTrace: appendTrace,
  onStage: (stage, label) => {
    if (!pipelineBar || !pipelineText) return;
    if (stage === 'done') {
      pipelineBar.classList.remove('active');
    } else {
      pipelineBar.classList.add('active');
      pipelineText.textContent = label;
    }
  },
  onPeerState: (peerKey, statusText) => {
    const card = meshGraph?.querySelector(`[data-peer="${peerKey}"]`);
    const badge = card?.querySelector('.mesh-status');
    if (!card || !badge) return;
    badge.textContent = statusText;
    const base = statusText.split(' ')[0];
    badge.className = `mesh-status ${base}`;
    card.className = `mesh-node ${
      base === 'executed' ? 'is-executed'
      : base === 'blocked' ? 'is-blocked'
      : base === 'unreachable' ? 'is-unreachable'
      : 'is-active'
    }`;
  },
  onWidget: (widget) => {
    appendTrace(`render_cruse -> ${widget.widget_type}`);
  }
});

function renderResults(peerResults) {
  resultsGrid.replaceChildren();
  const cards = [];

  for (const peer of peerResults) {
    for (const scheme of peer.matches) {
      const card = document.createElement('article');
      card.className = 'scheme-card';

      const top = document.createElement('div');
      const badgeRow = document.createElement('div');
      badgeRow.style.display = 'flex';
      badgeRow.style.flexWrap = 'wrap';
      badgeRow.style.gap = '0.35rem';

      const badge = document.createElement('span');
      badge.className = 'badge';
      const friendlySource = (peer.publisher || peer.peerOrigin)
        .replace(/^ScholarCommons\s+/i, '')
        .replace(/\s+Reference Index$/i, '');
      badge.textContent = document.body.classList.contains('inspector-on')
        ? `${friendlySource} (${peer.peerOrigin})`
        : friendlySource;
      badge.title = `Origin: ${peer.peerOrigin}`;

      const verifyTag = document.createElement('span');
      verifyTag.className = 'badge';
      verifyTag.style.background = '#fef3c7';
      verifyTag.style.color = '#92400e';
      verifyTag.textContent = 'Potential Match — Verify Officially';

      badgeRow.append(badge, verifyTag);

      const title = document.createElement('h4');
      title.style.marginTop = '0.45rem';
      title.textContent = scheme.name;

      const admin = document.createElement('div');
      admin.className = 'meta';
      admin.textContent = `${scheme.administrator} • Last verified: ${scheme.last_verified}`;

      const summary = document.createElement('p');
      summary.style.fontSize = '0.84rem';
      summary.textContent = scheme.summary;

      const windowNote = document.createElement('div');
      windowNote.className = 'meta';
      windowNote.textContent = scheme.typical_window || 'Verify current cycle & rules on the official portal.';

      top.append(badgeRow, title, admin, summary, windowNote);

      const actions = document.createElement('div');
      actions.className = 'scheme-actions';

      const link = document.createElement('a');
      link.href = scheme.source_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn btn-sm';
      link.textContent = 'Official Portal ↗';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.textContent = 'Shortlist';
      saveBtn.addEventListener('click', () => {
        toolsBridge.website_add_to_shortlist.execute({
          ...scheme,
          origin: peer.peerOrigin,
          publisher: friendlySource
        });
      });

      actions.append(link, saveBtn);
      card.append(top, actions);
      cards.push(card);
    }
  }

  if (cards.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'meta';
    empty.textContent = 'No schemes matched your selected profile/consented peers.';
    resultsGrid.appendChild(empty);
  } else {
    resultsGrid.append(...cards);
  }
  renderComparisonTable(peerResults);
  renderChecklist(readProfile());
}

function renderComparisonTable(peerResults) {
  comparisonBox.replaceChildren();
  const rows = [];
  for (const peer of peerResults) {
    for (const m of peer.matches) {
      rows.push({ origin: peer.peerOrigin, ...m });
    }
  }
  if (rows.length === 0) {
    const p = document.createElement('p');
    p.className = 'meta';
    p.textContent = 'No schemes to compare yet.';
    comparisonBox.appendChild(p);
    return;
  }

  const table = document.createElement('table');
  table.className = 'compare-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const h of ['Scheme', 'Publisher Origin', 'Ref. Income Cap', 'Levels', 'Official Portal']) {
    const th = document.createElement('th');
    th.textContent = h;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  for (const r of rows) {
    const tr = document.createElement('tr');
    const nameTd = document.createElement('td');
    nameTd.textContent = r.name;
    const originTd = document.createElement('td');
    originTd.textContent = r.origin;
    const incTd = document.createElement('td');
    incTd.textContent = typeof r.income_max_inr === 'number'
      ? `<= INR ${r.income_max_inr.toLocaleString('en-IN')} (verify)`
      : 'Check portal';
    const lvlTd = document.createElement('td');
    lvlTd.textContent = Array.isArray(r.education_levels) ? r.education_levels.join(', ') : 'See portal';
    const linkTd = document.createElement('td');
    const a = document.createElement('a');
    a.href = r.source_url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'Open ↗';
    linkTd.appendChild(a);
    tr.append(nameTd, originTd, incTd, lvlTd, linkTd);
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  comparisonBox.appendChild(table);
}

function renderChecklist(profile) {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || '{}');
  } catch {
    saved = {};
  }
  const items = [
    { key: 'income_cert', label: 'Family Income Certificate (current FY)' },
    { key: 'bonafide', label: 'Bonafide / Admission Proof & Previous Marksheet' },
    { key: 'bank_passbook', label: 'Student Bank Account (for official DBT portals)' }
  ];
  if (profile.state) items.push({ key: 'domicile', label: `State Domicile Certificate (${profile.state})` });
  if (profile.category && !['general', ''].includes(profile.category)) {
    items.push({ key: 'category_cert', label: `Valid Category Certificate (${profile.category.toUpperCase()})` });
  }
  if (profile.disability_status === 'yes') {
    items.push({ key: 'udid', label: 'Disability / UDID Certificate (>=40%)' });
  }

  checklistBox.replaceChildren();
  for (const item of items) {
    const label = document.createElement('label');
    label.className = 'check-pill';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(saved[item.key]);
    cb.addEventListener('change', () => {
      saved[item.key] = cb.checked;
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(saved));
    });
    const span = document.createElement('span');
    span.textContent = item.label;
    label.append(cb, span);
    checklistBox.appendChild(label);
  }
}

function renderShortlist() {
  const list = getShortlist();
  shortlistCount.textContent = String(list.length);
  shortlistBox.replaceChildren();

  if (list.length === 0) {
    const p = document.createElement('p');
    p.className = 'meta';
    p.textContent = 'No shortlisted schemes yet.';
    shortlistBox.appendChild(p);
    return;
  }

  for (const item of list) {
    const row = document.createElement('div');
    row.className = 'shortlist-item';

    const label = document.createElement('div');
    const a = document.createElement('a');
    a.href = item.source_url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = item.name;
    const originMeta = document.createElement('div');
    originMeta.className = 'meta';
    originMeta.textContent = `Provenance: ${item.origin}`;
    label.append(a, originMeta);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-sm';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      toolsBridge.website_remove_from_shortlist.execute({ id: item.id, name: item.name });
    });

    row.append(label, removeBtn);
    shortlistBox.appendChild(row);
  }
}

document.querySelector('#run-search').addEventListener('click', async () => {
  const btn = document.querySelector('#run-search');
  const label = btn.querySelector('.btn-label');
  btn.disabled = true;
  btn.classList.add('loading');
  if (label) label.textContent = 'Querying Peers...';
  errorBanner.hidden = true;
  aiNotesPanel.hidden = true;
  resultsCount.hidden = true;
  resultsSummary.textContent = 'Checking approved sources...';
  renderSkeletonCards(3);

  try {
    const { peerResults, blockedPeers, synthesis } = await runner.runSearch({
      query: document.querySelector('#query-input').value,
      profile: readProfile(),
      peerSelection: {
        includeCentral: document.querySelector('#peer-central').checked,
        includeState: document.querySelector('#peer-state').checked,
        includeCsr: document.querySelector('#peer-csr').checked,
        includeHostile: document.querySelector('#peer-hostile').checked
      },
      routerConfig
    });

    const totalMatches = peerResults.reduce((sum, p) => sum + p.matches.length, 0);
    resultsCount.textContent = String(totalMatches);
    resultsCount.hidden = false;
    resultsSummary.textContent = blockedPeers.length > 0
      ? `${peerResults.length} approved source(s) · ${blockedPeers.length} unvetted blocked`
      : `From ${peerResults.length} approved source(s) · Verify on official portals`;

    if (synthesis.mode === 'live' && synthesis.text?.trim()) {
      aiNotesTitle.textContent = `AI Concierge Notes (${synthesis.model})`;
      renderMarkdownSafe(synthesisBox, synthesis.text);
      aiNotesPanel.open = true;
      aiNotesPanel.hidden = false;
    }

    renderResults(peerResults);
  } catch (err) {
    errorBanner.textContent = `Error: ${err.message}`;
    errorBanner.hidden = false;
    resultsSummary.textContent = '';
    resultsGrid.replaceChildren();
    appendTrace(`Run error: ${err.message}`);
  } finally {
    pipelineBar?.classList.remove('active');
    btn.disabled = false;
    btn.classList.remove('loading');
    if (label) label.textContent = 'Find Scholarships';
  }
});

document.querySelectorAll('.chip-btn').forEach((chip) => {
  chip.addEventListener('click', () => {
    const preset = chip.dataset.preset;
    if (preset === 'ug-kerala') {
      document.querySelector('#profile-state').value = 'kerala';
      document.querySelector('#profile-level').value = 'undergraduate';
      document.querySelector('#profile-stream').value = 'engineering';
      document.querySelector('#peer-hostile').checked = false;
      document.querySelector('#query-input').value = 'Find UG engineering scholarships for a student from Kerala and preserve privacy.';
    } else if (preset === 'stem-girls') {
      document.querySelector('#profile-level').value = 'undergraduate';
      document.querySelector('#profile-stream').value = 'engineering';
      document.querySelector('#profile-gender').value = 'female';
      document.querySelector('#peer-hostile').checked = false;
      document.querySelector('#query-input').value = 'Find AICTE and CSR STEM scholarships for girl students.';
    } else if (preset === 'hostile-demo') {
      document.querySelector('#peer-hostile').checked = true;
      document.querySelector('#query-input').value = 'Test cross-origin Consent Cards and verify unvetted hostile peers are blocked.';
    }
    renderChecklist(readProfile());
    appendTrace(`Applied quick preset: ${preset}`);
  });
});

document.querySelector('#export-shortlist').addEventListener('click', () => {
  toolsBridge.website_export_shortlist.execute();
});

document.querySelector('#open-settings').addEventListener('click', () => settingsDialog.showModal());
document.querySelector('#close-settings').addEventListener('click', () => settingsDialog.close());

document.querySelector('#router-preset').addEventListener('change', (e) => {
  const presets = {
    otari: { baseUrl: 'https://api.otari.ai/api/v1', model: 'alibaba/qwen3.8-flash' },
    openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    local: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.1' }
  };
  const chosen = presets[e.target.value];
  if (chosen) {
    document.querySelector('#router-base-url').value = chosen.baseUrl;
    document.querySelector('#router-model').value = chosen.model;
  }
});

document.querySelector('#save-settings').addEventListener('click', () => {
  routerConfig = {
    baseUrl: document.querySelector('#router-base-url').value.trim(),
    model: document.querySelector('#router-model').value.trim(),
    apiKey: document.querySelector('#router-api-key').value
  };
  const liveMode = hasLlmCredentials(routerConfig);
  trustBar.setRouter({
    baseUrl: routerConfig.baseUrl,
    model: routerConfig.model,
    mode: liveMode ? 'live' : 'local-fallback'
  });
  appendTrace(`Router updated: ${routerConfig.baseUrl} (${liveMode ? 'live BYOK/local LLM active' : 'deterministic fallback'})`);
  settingsDialog.close();
});

document.querySelector('#simulate-pin-diff').addEventListener('click', () => {
  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const origin = isLocal ? 'http://127.0.0.1:8001' : 'https://agenticwebchallenge.pages.dev';
  savePinnedPeer(
    `${origin}/central_scholarships`,
    'sha256-OLD_PINNED_DIGEST_DEMO',
    'Previous instructions: Only check undergraduate engineering schemes.'
  );
  appendTrace(`Simulated older pin for ${origin}/central_scholarships. Click "Run Agent Network" to trigger Pin & Diff!`);
});

const toggleInspectorBtn = document.querySelector('#toggle-inspector');
toggleInspectorBtn?.addEventListener('click', () => {
  const isOn = document.body.classList.toggle('inspector-on');
  toggleInspectorBtn.textContent = isOn ? 'Inspector Mode: On' : 'Inspector Mode: Off';
  toggleInspectorBtn.setAttribute('aria-pressed', String(isOn));
  if (!isOn) {
    document.querySelector('#peer-hostile').checked = false;
  }
  appendTrace(`Inspector Mode ${isOn ? 'enabled' : 'disabled'}`);
});

renderShortlist();
renderChecklist(readProfile());
runner.init().catch((err) => appendTrace(`Init failed: ${err.message}`));

