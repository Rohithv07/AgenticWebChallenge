/**
 * Local website_* tools bridge + optional WebMCP (navigator.modelContext) registration.
 * State-mutating actions require explicit user confirmation via onActionConfirm.
 */
export function createToolsBridge({ getProfile, getShortlist, setShortlist, onActionConfirm, onTrace }) {
  const tools = {
    website_read_profile: {
      description: 'Read the non-identifying student eligibility profile stored locally in the browser.',
      mutating: false,
      execute: async () => getProfile()
    },
    website_add_to_shortlist: {
      description: 'Add a matched scholarship with provenance and official source_url to the student shortlist.',
      mutating: true,
      execute: async (scheme) => {
        const ok = await onActionConfirm({
          actionName: 'website_add_to_shortlist',
          summary: `Save "${scheme.name}" to your browser shortlist.`,
          payload: { id: scheme.id, name: scheme.name, origin: scheme.origin, source_url: scheme.source_url }
        });
        if (!ok) return { saved: false, reason: 'User cancelled action' };

        const current = getShortlist();
        if (!current.some((item) => item.id === scheme.id)) {
          setShortlist([...current, scheme]);
        }
        onTrace(`website_add_to_shortlist saved ${scheme.id}`);
        return { saved: true, count: getShortlist().length };
      }
    },
    website_remove_from_shortlist: {
      description: 'Remove a scholarship from the local shortlist.',
      mutating: true,
      execute: async ({ id, name }) => {
        const ok = await onActionConfirm({
          actionName: 'website_remove_from_shortlist',
          summary: `Remove "${name || id}" from your shortlist.`,
          payload: { id }
        });
        if (!ok) return { removed: false };
        setShortlist(getShortlist().filter((item) => item.id !== id));
        onTrace(`website_remove_from_shortlist removed ${id}`);
        return { removed: true };
      }
    },
    website_export_shortlist: {
      description: 'Export the shortlisted scholarships and official portal checklist as a local JSON file.',
      mutating: true,
      execute: async () => {
        const list = getShortlist();
        const ok = await onActionConfirm({
          actionName: 'website_export_shortlist',
          summary: `Download your ${list.length} shortlisted scholarship(s) as JSON.`,
          payload: { count: list.length }
        });
        if (!ok) return { exported: false };

        const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), shortlist: list }, null, 2)], {
          type: 'application/json'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'scholarcommons-shortlist.json';
        a.click();
        URL.revokeObjectURL(url);
        onTrace('website_export_shortlist downloaded JSON');
        return { exported: true };
      }
    }
  };

  // Forward-compatible WebMCP registration when supported by the browser.
  if (typeof navigator !== 'undefined' && navigator.modelContext?.provideContext) {
    try {
      navigator.modelContext.provideContext({
        tools: Object.entries(tools).map(([name, def]) => ({
          name,
          description: def.description,
          execute: def.execute
        }))
      });
      onTrace('WebMCP navigator.modelContext tools registered');
    } catch {
      // Ignore if experimental browser API rejects shape.
    }
  }

  return tools;
}

