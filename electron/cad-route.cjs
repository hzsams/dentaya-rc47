'use strict';

const designPaths = new Set(['/design', '/cad']);
const caseIdPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function requestedCadCase(params) {
  const ids = params.getAll('case');
  return ids.length === 1 && caseIdPattern.test(ids[0]) ? ids[0].toLowerCase() : null;
}

// This only classifies a URL. The Electron caller verifies its trusted origin.
function isCadDesignUrl(value) {
  try {
    const url = new URL(value);
    return designPaths.has(url.pathname) && requestedCadCase(url.searchParams) !== null;
  } catch {
    return false;
  }
}

module.exports = { requestedCadCase, isCadDesignUrl };
