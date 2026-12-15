/**
 * <agentic-trust-bar> — Reusable Open-Source Web Component for the Worldwide Agentic Web.
 * Provides:
 *  - Live Privacy Ledger (active router, contacted origins, shared sly_data fields, token/latency totals)
 *  - Cross-Origin Consent Card modal with field-level toggles & Pin-and-Diff instruction change warnings
 *  - Human-in-the-loop onActionConfirm modal with JSON payload preview
 */
export class AgenticTrustBar extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._router = { baseUrl: 'https://api.otari.ai/api/v1', model: 'gpt-4o-mini', mode: 'local-fallback' };
    this._calls = [];
    this._drawerOpen = false;
  }

  connectedCallback() {
    this.render();
  }

  setRouter(router) {
    this._router = { ...this._router, ...router };
    this.render();
  }

  recordCall(entry) {
    this._calls.unshift({
      timestamp: new Date().toLocaleTimeString(),
      ...entry
    });
    this.render();
  }

  clearCalls() {
    this._calls = [];
    this.render();
  }

  /**
   * Shows a native <dialog> Consent Card for a cross-origin peer network invocation.
   * Returns Promise<{ approved: boolean, approvedFields: string[] }>.
   */
  requestConsent({
    origin,
    networkName,
    description,
    requestedFields = [],
    previousHash = null,
    currentHash = null,
    instructionDiff = null,
    securityFlags = []
  }) {
    const dialog = this.shadowRoot.querySelector('#consent-dialog');
    const titleEl = this.shadowRoot.querySelector('#consent-title');
    const originEl = this.shadowRoot.querySelector('#consent-origin');
    const descEl = this.shadowRoot.querySelector('#consent-desc');
    const fieldsBox = this.shadowRoot.querySelector('#consent-fields');
    const alertBox = this.shadowRoot.querySelector('#consent-alerts');
    const approveBtn = this.shadowRoot.querySelector('#consent-approve');
    const rejectBtn = this.shadowRoot.querySelector('#consent-reject');

    titleEl.textContent = `Consent Request: ${networkName}`;
    originEl.textContent = origin;
    descEl.textContent = description || 'External agent network invocation.';

    alertBox.replaceChildren();
    if (securityFlags.length > 0) {
      const warn = document.createElement('div');
      warn.className = 'alert alert-danger';
      const heading = document.createElement('strong');
      heading.textContent = 'Security Policy Flags Detected:';
      warn.appendChild(heading);
      const ul = document.createElement('ul');
      for (const flag of securityFlags) {
        const li = document.createElement('li');
        li.textContent = flag;
        ul.appendChild(li);
      }
      warn.appendChild(ul);
      alertBox.appendChild(warn);
    }

    if (previousHash && currentHash && previousHash !== currentHash) {
      const diffWarn = document.createElement('div');
      diffWarn.className = 'alert alert-warn';
      diffWarn.textContent = `Pin & Diff Alert: Peer instructions changed since last consent (${previousHash.slice(0, 14)}... -> ${currentHash.slice(0, 14)}...).`;
      if (instructionDiff) {
        const pre = document.createElement('pre');
        pre.textContent = instructionDiff;
        diffWarn.appendChild(pre);
      }
      alertBox.appendChild(diffWarn);
    }

    fieldsBox.replaceChildren();
    if (requestedFields.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'No private context (sly_data) fields requested. Default: share nothing.';
      fieldsBox.appendChild(p);
    } else {
      for (const field of requestedFields) {
        const label = document.createElement('label');
        label.className = 'field-check';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = field.key;
        cb.checked = !field.forbidden && securityFlags.length === 0;
        cb.disabled = Boolean(field.forbidden);
        const span = document.createElement('span');
        span.textContent = field.forbidden
          ? `${field.key} (BLOCKED — forbidden PII)`
          : `${field.key}: ${String(field.value ?? 'unset')}`;
        label.append(cb, span);
        fieldsBox.appendChild(label);
      }
    }

    return new Promise((resolve) => {
      const cleanup = () => {
        approveBtn.removeEventListener('click', onApprove);
        rejectBtn.removeEventListener('click', onReject);
        dialog.removeEventListener('cancel', onReject);
      };
      const onApprove = () => {
        const approvedFields = Array.from(fieldsBox.querySelectorAll('input[type="checkbox"]:checked'))
          .map((el) => el.value);
        cleanup();
        dialog.close();
        resolve({ approved: true, approvedFields });
      };
      const onReject = () => {
        cleanup();
        if (dialog.open) dialog.close();
        resolve({ approved: false, approvedFields: [] });
      };
      approveBtn.addEventListener('click', onApprove);
      rejectBtn.addEventListener('click', onReject);
      dialog.addEventListener('cancel', onReject);
      dialog.showModal();
    });
  }

  /**
   * Shows a native <dialog> confirmation prompt before executing a state-mutating website_* tool.
   */
  requestActionConfirm({ actionName, summary, payload }) {
    const dialog = this.shadowRoot.querySelector('#action-dialog');
    this.shadowRoot.querySelector('#action-name').textContent = actionName;
    this.shadowRoot.querySelector('#action-summary').textContent = summary;
    this.shadowRoot.querySelector('#action-payload').textContent = JSON.stringify(payload, null, 2);

    const confirmBtn = this.shadowRoot.querySelector('#action-confirm');
    const cancelBtn = this.shadowRoot.querySelector('#action-cancel');

    return new Promise((resolve) => {
      const cleanup = () => {
        confirmBtn.removeEventListener('click', onConfirm);
        cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('cancel', onCancel);
      };
      const onConfirm = () => {
        cleanup();
        dialog.close();
        resolve(true);
      };
      const onCancel = () => {
        cleanup();
        if (dialog.open) dialog.close();
        resolve(false);
      };
      confirmBtn.addEventListener('click', onConfirm);
      cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('cancel', onCancel);
      dialog.showModal();
    });
  }

  render() {
    const approvedOrigins = new Set(this._calls.filter((c) => c.status === 'executed').map((c) => c.origin)).size;
    const blockedCount = this._calls.filter((c) => c.status === 'blocked' || c.status === 'rejected').length;

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; }
        .bar {
          display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem;
          background: #0f172a; color: #f8fafc; padding: 0.65rem 1rem; border-radius: 10px; font-size: 0.85rem;
        }
        .pills { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
        .pill { background: #1e293b; border: 1px solid #334155; padding: 0.25rem 0.6rem; border-radius: 999px; }
        .pill.ok { border-color: #10b981; color: #6ee7b7; }
        .pill.warn { border-color: #f59e0b; color: #fcd34d; }
        .toggle-btn {
          background: #2563eb; color: #fff; border: none; padding: 0.35rem 0.75rem;
          border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 0.8rem;
        }
        .drawer {
          margin-top: 0.5rem; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px;
          padding: 0.75rem 1rem; display: ${this._drawerOpen ? 'block' : 'none'};
        }
        table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
        th, td { text-align: left; padding: 0.45rem 0.5rem; border-bottom: 1px solid #e2e8f0; }
        th { color: #475569; font-weight: 600; }
        .badge { display: inline-block; padding: 0.1rem 0.45rem; border-radius: 4px; font-weight: 600; font-size: 0.72rem; }
        .badge-executed { background: #d1fae5; color: #065f46; }
        .badge-blocked, .badge-rejected { background: #fee2e2; color: #991b1b; }
        dialog {
          border: 1px solid #cbd5e1; border-radius: 12px; max-width: 540px; width: calc(100% - 2rem);
          padding: 1.25rem; box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
        }
        dialog::backdrop { background: rgba(15, 23, 42, 0.55); }
        .origin-tag { background: #eff6ff; color: #1d4ed8; padding: 0.2rem 0.5rem; border-radius: 6px; font-family: monospace; font-size: 0.82rem; }
        .field-check { display: flex; gap: 0.5rem; align-items: center; margin: 0.35rem 0; font-size: 0.88rem; }
        .alert { padding: 0.65rem 0.75rem; border-radius: 8px; margin: 0.65rem 0; font-size: 0.84rem; }
        .alert-danger { background: #fef2f2; border: 1px solid #ef4444; color: #991b1b; }
        .alert-warn { background: #fffbeb; border: 1px solid #f59e0b; color: #92400e; }
        pre { background: #f8fafc; border: 1px solid #e2e8f0; padding: 0.6rem; border-radius: 6px; overflow-x: auto; font-size: 0.78rem; }
        .actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1rem; }
        .btn { padding: 0.45rem 0.9rem; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; font-weight: 600; }
        .btn-primary { background: #2563eb; color: #fff; border-color: #2563eb; }
        .muted { color: #64748b; font-size: 0.84rem; }
      </style>

      <div class="bar">
        <div class="pills">
          <strong>Privacy Ledger</strong>
          <span class="pill">Router: ${this._escape(this._router.mode === 'live' ? this._router.baseUrl : 'Local Sandbox (No Key Needed)')}</span>
          <span class="pill ok">Origins Executed: ${approvedOrigins}</span>
          <span class="pill ${blockedCount > 0 ? 'warn' : ''}">Blocked/Rejected: ${blockedCount}</span>
        </div>
        <button class="toggle-btn" id="toggle-ledger" type="button">
          ${this._drawerOpen ? 'Hide Ledger' : 'Inspect Privacy Ledger'}
        </button>
      </div>

      <div class="drawer" id="ledger-drawer">
        ${this._calls.length === 0
          ? '<p class="muted">No cross-origin agent calls recorded yet. Run a scholarship search to see live origin, consent, and sly_data provenance.</p>'
          : `<table>
              <thead>
                <tr><th>Time</th><th>Origin</th><th>Network</th><th>Shared sly_data</th><th>Status</th><th>SHA-256 Pin</th></tr>
              </thead>
              <tbody>
                ${this._calls.map((c) => `
                  <tr>
                    <td>${this._escape(c.timestamp)}</td>
                    <td><code>${this._escape(c.origin)}</code></td>
                    <td>${this._escape(c.networkName)}</td>
                    <td>${c.sharedFields?.length ? this._escape(c.sharedFields.join(', ')) : '<em>none</em>'}</td>
                    <td><span class="badge badge-${this._escape(c.status)}">${this._escape(c.status.toUpperCase())}</span></td>
                    <td><code>${c.sha256 ? this._escape(c.sha256.slice(0, 14) + '...') : '—'}</code></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>`}
      </div>

      <dialog id="consent-dialog">
        <h3 id="consent-title" style="margin-top:0">Consent Request</h3>
        <div>Origin: <span class="origin-tag" id="consent-origin"></span></div>
        <p id="consent-desc" class="muted"></p>
        <div id="consent-alerts"></div>
        <h4 style="margin-bottom:0.35rem">Select sly_data fields to share (default-deny):</h4>
        <div id="consent-fields"></div>
        <div class="actions">
          <button class="btn" id="consent-reject" type="button">Deny</button>
          <button class="btn btn-primary" id="consent-approve" type="button">Approve &amp; Run in Worker</button>
        </div>
      </dialog>

      <dialog id="action-dialog">
        <h3 style="margin-top:0">Confirm Local Action: <code id="action-name"></code></h3>
        <p id="action-summary" class="muted"></p>
        <pre id="action-payload"></pre>
        <div class="actions">
          <button class="btn" id="action-cancel" type="button">Cancel</button>
          <button class="btn btn-primary" id="action-confirm" type="button">Confirm Action</button>
        </div>
      </dialog>
    `;

    this.shadowRoot.querySelector('#toggle-ledger').addEventListener('click', () => {
      this._drawerOpen = !this._drawerOpen;
      this.render();
    });
  }

  _escape(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}

if (!customElements.get('agentic-trust-bar')) {
  customElements.define('agentic-trust-bar', AgenticTrustBar);
}

