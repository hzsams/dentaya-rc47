'use strict';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

// A blank studio and links from either a patient or a case are valid.
// The caller also checks the application origin and current membership.
function isScanStudioUrl(value) {
  try {
    const url = new URL(value);
    if (url.pathname !== '/scan-studio' || url.username || url.password) return false;
    const seen = new Set();
    for (const [key, id] of url.searchParams) {
      if ((key !== 'patient' && key !== 'case') || seen.has(key) || !uuid.test(id)) return false;
      seen.add(key);
    }
    return true;
  } catch {
    return false;
  }
}

module.exports = {isScanStudioUrl};
