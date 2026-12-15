/**
 * Isolated Web Worker sandbox (MVP Spec MUST requirement).
 * Evaluates peer network datasets against consented sly_data without DOM or localStorage access.
 */
self.addEventListener('message', (event) => {
  const { id, peerOrigin, networkName, networkJson, dataset, consentedSlyData } = event.data;

  try {
    const frontAgentName = networkJson?.tools?.[0]?.name || networkName;
    const schemes = Array.isArray(dataset?.schemes) ? dataset.schemes : [];

    const matches = schemes.filter((scheme) => matchesConstraints(scheme, consentedSlyData));

    self.postMessage({
      id,
      ok: true,
      peerOrigin,
      networkName,
      frontAgentName,
      publisher: dataset?.publisher || networkName,
      disclaimer: dataset?.disclaimer || '',
      matches
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    });
  }
});

function matchesConstraints(scheme, sly) {
  if (!sly || Object.keys(sly).length === 0) {
    return true;
  }

  if (sly.education_level && Array.isArray(scheme.education_levels)) {
    if (!scheme.education_levels.includes('all') && !scheme.education_levels.includes(sly.education_level)) {
      return false;
    }
  }

  if (sly.stream && Array.isArray(scheme.streams)) {
    if (!scheme.streams.includes('all') && !scheme.streams.includes(sly.stream)) {
      return false;
    }
  }

  if (sly.state && Array.isArray(scheme.states)) {
    if (!scheme.states.includes('all') && !scheme.states.includes(sly.state)) {
      return false;
    }
  }

  if (sly.annual_income_inr !== undefined && typeof scheme.income_max_inr === 'number') {
    if (Number(sly.annual_income_inr) > scheme.income_max_inr) {
      return false;
    }
  }

  if (sly.gender && Array.isArray(scheme.gender)) {
    if (!scheme.gender.includes('all') && !scheme.gender.includes(sly.gender)) {
      return false;
    }
  }

  if (scheme.disability_required && sly.disability_status !== 'yes') {
    return false;
  }

  if (sly.category && Array.isArray(scheme.categories)) {
    if (!scheme.categories.includes('all') && !scheme.categories.includes(sly.category)) {
      return false;
    }
  }

  return true;
}

