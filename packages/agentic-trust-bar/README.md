# `<agentic-trust-bar>`

Zero-dependency Web Component providing a **Privacy Ledger**, **Cross-Origin Consent Card** (with field-level `sly_data` toggles and **Pin & Diff** instruction-change warnings), and **Human-in-the-Loop `onActionConfirm`** modal for Open Agentic Web (WWAW) sites.

## Usage

```html
<script type="module" src="./agentic-trust-bar.js"></script>
<agentic-trust-bar id="trust-bar"></agentic-trust-bar>
<script type="module">
  const trustBar = document.querySelector('#trust-bar');
  trustBar.setRouter({ baseUrl: 'https://api.otari.ai/api/v1', model: 'gpt-4o-mini', mode: 'live' });

  const { approved, approvedFields } = await trustBar.requestConsent({
    origin: 'https://scholarcommons-central.pages.dev',
    networkName: 'central_scholarships',
    description: 'Central & AICTE scholarship reference index',
    requestedFields: [{ key: 'education_level', value: 'undergraduate' }]
  });
</script>
```

