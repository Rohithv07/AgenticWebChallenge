# ScholarCommons India — Open Agentic Web Challenge Plan

> **Hackathon:** [Open Agentic Web Challenge (Cognizant / MIT NANDA / Mozilla Otari / AWS)](https://cognizant-agenticweb.devpost.com/)  
> **Specification:** [`cognizant-ai-labs/agentic-web`](https://github.com/cognizant-ai-labs/agentic-web) · [Worldwide Agentic Web MVP Spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)  
> **Submission Deadline:** **January 11, 2027 at 16:00 UTC**

---

## 1. Project Concept: **ScholarCommons India** (*"Many Publishers, One Answer"*)

In India, a student searching for scholarships and fellowships has to check multiple disconnected portals—Central schemes (NSP / AICTE), State portals (e.g., MahaDBT, Karnataka SSP, Kerala e-Grantz), and Institutional/CSR fellowships—often exposing sensitive personal constraints (`state`, `income_band`, `category`, `disability_status`, `gender`, `degree`) across every site they visit.

**ScholarCommons India** flips that model using the **Worldwide Agentic Web MVP Spec**:
- **The user's own browser origin is the caller.** It keeps the student's profile locally in private context (`sly_data`) and never sends it to a backend server.
- **Independent publisher sites** on separate HTTPS origins publish declarative agent networks (`agent-manifest.json`, `*.network.json`, `links.json`).
- **Consent Cards & `sly_data` `allow` rules** ensure each publisher peer runs locally in an isolated **Web Worker** and sees **only** the exact profile fields the student explicitly consents to share—default: **nothing**.
- **Privacy Ledger & Pin/Diff** give complete transparency: which LLM router (e.g., Mozilla Otari) ran, which origins were contacted, which `sly_data` fields were shared, whether any peer's `.network.json` changed since first consent, and a **Hostile Peer toggle** demonstrating real-time rejection of unvetted/malicious peers.

---

## 2. Legal, Privacy & Open-Source Safety Guardrails (Mandatory)

This is a strictly **legal, public-interest, open-source informational project**. Every contributor and file must follow these hard boundaries:

1. **No Government Impersonation:**
   - Never use official government emblems, `.gov.in` branding, or claim official endorsement.
   - Label every site clearly as an **independent, open-source community reference project**.
2. **No Unauthorized Scraping or Copyright Violations:**
   - Do **not** scrape external websites or bypass logins/bot-protections.
   - Maintain clean, transparent, manually curated factual metadata in JSON (scheme name, public eligibility rules, benefit summary, deadline window, `source_url` pointing directly to the official portal, and `last_verified` date).
   - Display a persistent notice: *"Informational aid only — always verify current eligibility and apply directly on the official portal."*
3. **Zero Server-Side PII & No Sensitive IDs:**
   - **Never** ask for Aadhaar, PAN, phone numbers, email addresses, or bank details.
   - Only use non-identifying eligibility attributes (`state`, `education_level`, `stream`, `annual_income_band`, `gender`, `disability_status`, `first_gen`) stored strictly in-browser (`localStorage` / `IndexedDB` / `sly_data`).

---

## 3. Multi-Origin Architecture & Hosting Plan

To satisfy **MVP Spec §6 cross-origin interoperability** (browsers treat `user.github.io/site-a` and `user.github.io/site-b` as the *same* origin), we use a **single GitHub monorepo** deployed to **distinct free HTTPS origins**:

| Origin Role | Monorepo Folder | Hosting Platform | Example Origin |
| :--- | :--- | :--- | :--- |
| **User Concierge (Caller)** | `sites/concierge/` | **GitHub Pages** | `https://rohithv07.github.io/AgenticWebChallenge/` |
| **Publisher 1: Central & AICTE Index** | `sites/peer-central/` | **Cloudflare Pages** | `https://agenticwebchallenge.pages.dev/` |
| **Publisher 2: State Schemes Index** | `sites/peer-state/` | **Cloudflare Pages** | `https://agenticwebchallenge-peerstate.pages.dev/` |
| **Publisher 3: Open CSR & Fellowships** | `sites/peer-csr/` | **Cloudflare Pages** | `https://agenticwebchallenge-peer-csr.pages.dev/` |
| **Hostile Test Peer (Demo/QA)** | `sites/peer-hostile/` | **Cloudflare Pages** | `https://agenticwebchallenge-peer-hostile.pages.dev/` |

- **Local Development:** Run static servers on separate ports (`127.0.0.1:8000` through `:8004`) so browsers enforce real cross-origin CORS and Consent Cards locally.
- **CORS Headers:** GitHub Pages serves `Access-Control-Allow-Origin: *` automatically; Cloudflare Pages sites include a `_headers` file explicitly enabling CORS on `agent-manifest.json`, `links.json`, `networks/*.json`, and `data/*.json`.

---

## 4. Technical Stack & Spec Conformance

### A. Browser Runtime & Sites (Standard HTML / CSS / Vanilla JS ES Modules)
Required by the challenge spec so everything executes inside the visitor's browser with zero server runtime:

```text
/
├── sites/
│   ├── concierge/                  # GitHub Pages — User-owned caller & UI
│   │   ├── index.html              # <link rel="agent-manifest" href="./agent-manifest.json">
│   │   ├── agent-manifest.json     # Concierge network, llm_router (Otari), peer_policy, allowed_peers
│   │   ├── links.json              # Symbolic peer-name -> cross-origin network URL mappings
│   │   ├── networks/
│   │   │   └── concierge.network.json
│   │   └── runtime/
│   │       ├── runner.js           # Orchestrator + Web Worker host
│   │       ├── worker.js           # Isolated Web Worker execution sandbox (MUST per MVP spec)
│   │       ├── consent-manager.js  # Cross-origin Consent Cards, Pin & Diff (SRI/SHA-256), onActionConfirm
│   │       ├── sly-data-filter.js  # Default-deny private context filtering (allow: to_downstream, etc.)
│   │       ├── tools-bridge.js     # Local website_* actions + WebMCP bridge + render_cruse widgets
│   │       └── llm-client.js       # Mozilla Otari (https://api.otari.ai/api/v1) + BYOK OpenAI-compat
│   ├── peer-central/               # Cloudflare Pages — Origin 2
│   ├── peer-state/                 # Cloudflare Pages — Origin 3
│   ├── peer-csr/                   # Cloudflare Pages — Origin 4
│   └── peer-hostile/               # Cloudflare Pages — Origin 5 (Hostile peer test fixture)
├── packages/
│   └── agentic-trust-bar/          # Reusable open-source <agentic-trust-bar> Web Component
└── tooling/                        # Java CLI Spec Validator & Security Linter (Maven/Gradle)
```

### B. MVP Spec Requirements We Will Explicitly Implement
1. **Exact Network Matching:** Fail cleanly if the requested network name does not exactly match an entry in the target `agent-manifest.json`.
2. **Isolated Web Worker Execution:** Execute loaded peer network bundles inside a dedicated Web Worker (`worker.js`), never in the main UI DOM scope.
3. **SRI Digest Verification & Pin-and-Diff:** Verify Subresource Integrity digests when present in `agent-manifest.json`, pin a SHA-256 hash of each peer's `.network.json` at first consent, and force re-consent with an instruction diff if the peer changes.
4. **`sly_data` Isolation:** Default-deny all private context across origins; pass only explicitly consented fields matching `allow` rules (`to_downstream`, `from_downstream`, `to_upstream`).
5. **Typed `website_*` Tools + `onActionConfirm`:** The concierge agent updates the student's shortlist, comparison table, and checklist via typed local actions and pauses for confirmation before saving/exporting or calling external peers.

---

## 5. Reusable Community Building Blocks (Boosting *Potential Impact*)

Per the Devpost rules, sharing reusable tools with the community directly contributes to **Potential Impact**:

1. **`<agentic-trust-bar>` Web Component (`packages/agentic-trust-bar/`):**
   - Drop-in open-source UI component for any WWAW site providing:
     - **Privacy Ledger:** Shows router endpoint, origins contacted, `sly_data` fields shared per origin, and token/latency telemetry.
     - **Consent Card + Pin & Diff Modal:** Displays origin, requested network, proposed `sly_data` fields, and highlights instruction changes since last approval.
2. **Java Spec & Security Validator (`tooling/`):**
   - A standalone **Java CLI** (runnable locally and in GitHub Actions CI) that validates:
     - `agent-manifest.json`, `*.network.json`, and `links.json` schema completeness.
     - Exact `front_man` & network references, cycle detection, and duplicate tool/agent IDs.
     - HTTPS origin rules, `allowed_peers` hygiene, SRI digest integrity, and prompt-injection / exfiltration heuristics.
     - Live remote CORS & `200 OK` reachability checks against deployed GitHub Pages / Cloudflare Pages origins.

---

## 6. Execution Roadmap (Dec 15, 2026 → Jan 11, 2027)

### Phase 1: Spec Alignment & Curated Dataset (Dec 15 – Dec 19, 2026)
- [ ] Review exact JSON schemas and `runtime/` patterns in `cognizant-ai-labs/agentic-web`.
- [ ] Set up Mozilla Otari account (`otari.ai`), test `https://api.otari.ai/api/v1` CORS from browser, and start an Otari developer log (for the required 1–2 sentence submission feedback).
- [ ] Curate verified public metadata (with `source_url` & `last_verified`) for ~8–12 well-known Indian scholarships per publisher (*Central/AICTE*, *State*, *CSR/Fellowships*).

### Phase 2: Core Runtime, Java Validator & Multi-Origin Peers (Dec 20 – Dec 27, 2026)
- [ ] Build `tooling/` **Java Spec & Security Validator** + GitHub Actions CI check.
- [ ] Author `agent-manifest.json`, `links.json`, and `*.network.json` across `concierge`, `peer-central`, `peer-state`, `peer-csr`, and `peer-hostile`.
- [ ] Implement `runner.js`, Web Worker sandbox (`worker.js`), `sly-data-filter.js`, SRI / Pin & Diff checks, and Mozilla Otari / BYOK client.

### Phase 3: Product UI, `<agentic-trust-bar>` & Live Deployment (Dec 28, 2026 – Jan 4, 2027)
- [ ] Build the ScholarCommons India UI: Student Profile Drawer (`sly_data` never sent unconsented), Match Shortlist with Official Portal Links & Provenance Badges, `render_cruse` comparison cards, and the Privacy Ledger.
- [ ] Package `<agentic-trust-bar>` with standalone docs & copy-paste example for other hackathon teams.
- [ ] Deploy `sites/concierge` to **GitHub Pages** and `peer-*` sites to **Cloudflare Pages**; verify true cross-origin Consent Cards and CORS end-to-end.

### Phase 4: QA, Screenshots, Video & Submission (Jan 5 – Jan 10, 2027)
- [ ] Test fresh browser profiles (Otari key, custom OpenAI-compat key, Consent reject/approve, Pin & Diff alert, Hostile Peer block).
- [ ] Capture crisp screenshots (Profile + Shortlist, Consent Card, Privacy Ledger, Hostile Peer Block, Java Validator CLI output).
- [ ] Record & upload the **< 2-minute public YouTube video** (live browser footage + human narrator, no copyrighted music/3P trademarks):
  - *0:00–0:20*: The fragmented Indian scholarship problem + privacy risk.
  - *0:20–0:55*: Student enters local constraints (`sly_data`), configures Mozilla Otari / BYOK, and triggers search.
  - *0:55–1:30*: Live Consent Cards across Central, State & CSR origins → Privacy Ledger + Provenance results + Hostile Peer blocked.
  - *1:30–1:55*: Quick look at the open-source `<agentic-trust-bar>` component & Java Spec Validator for the community.
- [ ] Submit on Devpost **before Jan 11, 2027 at 16:00 UTC** (include Otari email, 1–2 sentence Otari feedback, and links to community tools).

---

## 7. Pre-Submission Checklist

- [ ] Public GitHub Pages URL + Cloudflare Pages peer URLs live over HTTPS with valid CORS.
- [ ] Every scholarship item includes official `source_url`, `last_verified` date, and non-official disclaimer.
- [ ] Zero Aadhaar/PAN/email/phone fields and zero server-side storage.
- [ ] Runtime executes peer networks inside an isolated Web Worker (`worker.js`) with SRI / Pin & Diff verification.
- [ ] `sly_data` defaults to deny-all across origins unless explicitly approved via Consent Card.
- [ ] `<agentic-trust-bar>` and Java Spec Validator documented & linked for community reuse.
- [ ] `< 2:00` public YouTube video (human voice, live browser demo, no copyrighted music).
- [ ] Screenshots + Mozilla Otari email & feedback submitted on Devpost.
