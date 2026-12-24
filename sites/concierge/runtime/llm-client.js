/**
 * Browser-side OpenAI-compatible client supporting Mozilla Otari (https://api.otari.ai/api/v1)
 * and BYOK endpoints, including multi-turn tool calling (website_read_profile, query_peer_network, render_cruse)
 * and a transparent deterministic local fallback when no API key is set.
 */
export function isLocalEndpoint(baseUrl = '') {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl.trim());
}

export function hasLlmCredentials(routerConfig) {
  return Boolean(routerConfig?.apiKey?.trim()) || isLocalEndpoint(routerConfig?.baseUrl);
}

export async function orchestrateWithLlm({
  routerConfig,
  query,
  allowedPeerKeys,
  executeTool,
  onTrace
}) {
  const { baseUrl, apiKey, model } = routerConfig;
  if (!hasLlmCredentials(routerConfig)) {
    return null;
  }

  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const started = performance.now();
  let totalTokens = 0;

  const tools = [
    {
      type: 'function',
      function: {
        name: 'website_read_profile',
        description: 'Read non-identifying student eligibility constraints stored locally in browser sly_data.',
        parameters: { type: 'object', properties: {}, additionalProperties: false }
      }
    },
    {
      type: 'function',
      function: {
        name: 'query_peer_network',
        description: 'Invoke a peer scholarship publisher network inside an isolated Web Worker after user Consent Card approval.',
        parameters: {
          type: 'object',
          properties: {
            peer_key: {
              type: 'string',
              enum: allowedPeerKeys,
              description: 'Symbolic peer network key from links.json'
            }
          },
          required: ['peer_key'],
          additionalProperties: false
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'render_cruse',
        description: 'Render structured comparison table and document readiness checklist widgets for matched schemes.',
        parameters: {
          type: 'object',
          properties: {
            widget_type: { type: 'string', enum: ['comparison_table', 'document_checklist'] },
            title: { type: 'string' }
          },
          required: ['widget_type', 'title'],
          additionalProperties: false
        }
      }
    }
  ];

  const messages = [
    {
      role: 'system',
      content: [
        'You are ScholarCommons India Student Concierge (front_man).',
        'First call website_read_profile to understand local constraints, then call query_peer_network for each relevant enabled publisher.',
        'Call render_cruse for both comparison_table and document_checklist automatically when matches are found; do not ask the user if they want you to render them.',
        'Keep your final reply concise and student-friendly: 1 short headline sentence + 3-5 short bullet takeaways highlighting top matches and key caveats (such as state domicile, merit cutoffs, or disability criteria).',
        'Do NOT print a Markdown table because the UI already renders interactive scheme cards and a comparison table right below.',
        'Never guarantee eligibility, never invent URLs or payouts, and remind the student to verify current rules and apply on the official portals.'
      ].join(' ')
    },
    {
      role: 'user',
      content: `${query}\nEnabled peer keys: ${allowedPeerKeys.join(', ') || 'none'}`
    }
  ];

  const MAX_TURNS = 6;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey?.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || 'alibaba/qwen3.8-flash',
        temperature: 0.2,
        messages,
        tools,
        tool_choice: 'auto'
      })
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`LLM Router error (${response.status}): ${errBody.slice(0, 220)}`);
    }

    const data = await response.json();
    totalTokens += Number(data?.usage?.total_tokens || 0);
    const msg = data?.choices?.[0]?.message;
    if (!msg) break;

    messages.push(msg);

    if (!Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
      return {
        mode: 'live',
        model: data?.model || model,
        latencyMs: Math.round(performance.now() - started),
        tokens: totalTokens || null,
        text: msg.content || ''
      };
    }

    for (const tc of msg.tool_calls) {
      const fnName = tc.function?.name;
      let args = {};
      try {
        args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        args = {};
      }
      onTrace?.(`LLM tool_call -> ${fnName}(${JSON.stringify(args)})`);
      const result = await executeTool(fnName, args);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result)
      });
    }
  }

  return {
    mode: 'live',
    model: model || 'alibaba/qwen3.8-flash',
    latencyMs: Math.round(performance.now() - started),
    tokens: totalTokens || null,
    text: 'Completed tool-calling orchestration across consented peers. Inspect the potential matches and widgets below.'
  };
}

export function buildDeterministicSummary(query, peerResults, blockedPeers) {
  const totalMatches = peerResults.reduce((acc, p) => acc + p.matches.length, 0);
  const breakdown = peerResults
    .map((p) => `${p.publisher.replace(/^ScholarCommons\s+/i, '').replace(/\s+Reference Index$/i, '')}: ${p.matches.length}`)
    .join(' · ');

  const lines = [
    `Found ${totalMatches} potential scholarship match(es) across ${peerResults.length} approved source(s)${breakdown ? ` (${breakdown})` : ''}.`
  ];
  if (blockedPeers.length > 0) {
    lines.push(`Privacy Notice: ${blockedPeers.length} unvetted source(s) were blocked and received none of your profile.`);
  }
  lines.push('Browse the cards and comparison table below, then open each official portal directly to verify current rules & apply.');
  return lines.join('\n');
}
