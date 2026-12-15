import './runtime/agentic-trust-bar.js';
import { savePinnedPeer } from './runtime/consent-manager.js';
import { AgenticRunner } from './runtime/runner.js';
import { createToolsBridge } from './runtime/tools-bridge.js';

const trustBar = document.querySelector('#trust-bar');
const traceLog = document.querySelector('#trace-log');
const resultsGrid = document.querySelector('#results-grid');
const synthesisBox = document.querySelector('#synthesis-output');
const shortlistBox = document.querySelector('#shortlist-box');
const shortlistCount = document.querySelector('#shortlist-count');
const comparisonBox = document.querySelector('#comparison-box');
const checklistBox = document.querySelector('#checklist-box');
const meshGraph = document.querySelector('#mesh-graph');
const settingsDialog = document.querySelector('#settings-dialog');

const SHORTLIST_KEY = 'scholarcommons_shortlist_v1';
const CHECKLIST_KEY = 'scholarcommons_docs_checklist_v1';

let routerConfig = {
  baseUrl: 'https://api.otari.ai/api/v1',
  model: 'gpt-4o-mini',
  apiKey: ''
};

function appendTrace(message) {
  const line = document.createElement('div');
  line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  traceLog.prepend(line);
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
  onPeerState: (peerKey, statusText) => {
    const node = meshGraph?.querySelector(`[data-peer="${peerKey}"] .mesh-status`);
    if (!node) return;
    node.textContent = statusText;
    const base = statusText.split(' ')[0];
    node.className = `mesh-status ${base}`;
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
      badge.textContent = `Source: ${peer.peerOrigin}`;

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
          origin: peer.peerOrigin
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
  btn.disabled = true;
  synthesisBox.textContent = 'Running concierge coordinator and requesting peer consent...';

  try {
    const { peerResults, synthesis } = await runner.runSearch({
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
    synthesisBox.textContent = synthesis.text;
    renderResults(peerResults);
  } catch (err) {
    synthesisBox.textContent = `Error: ${err.message}`;
    appendTrace(`Run error: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('#export-shortlist').addEventListener('click', () => {
  toolsBridge.website_export_shortlist.execute();
});

document.querySelector('#open-settings').addEventListener('click', () => settingsDialog.showModal());
document.querySelector('#close-settings').addEventListener('click', () => settingsDialog.close());

document.querySelector('#router-preset').addEventListener('change', (e) => {
  const presets = {
    otari: { baseUrl: 'https://api.otari.ai/api/v1', model: 'gpt-4o-mini' },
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
  trustBar.setRouter({
    baseUrl: routerConfig.baseUrl,
    model: routerConfig.model,
    mode: routerConfig.apiKey.trim() ? 'live' : 'local-fallback'
  });
  appendTrace(`Router updated: ${routerConfig.baseUrl} (${routerConfig.apiKey ? 'BYOK active' : 'local fallback'})`);
  settingsDialog.close();
});

document.querySelector('#simulate-pin-diff').addEventListener('click', () => {
  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const origin = isLocal ? 'http://127.0.0.1:8001' : 'https://scholarcommons-central.pages.dev';
  savePinnedPeer(
    `${origin}/central_scholarships`,
    'sha256-OLD_PINNED_DIGEST_DEMO',
    'Previous instructions: Only check undergraduate engineering schemes.'
  );
  appendTrace(`Simulated older pin for ${origin}/central_scholarships. Click "Run Agent Network" to trigger Pin & Diff!`);
});

renderShortlist();
renderChecklist(readProfile());
runner.init().catch((err) => appendTrace(`Init failed: ${err.message}`));

