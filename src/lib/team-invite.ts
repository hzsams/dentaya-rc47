/** The database issues 24 random bytes encoded as a 48-character hex token. */
export function teamInviteToken(value: string): string | null {
  let token = value.trim();
  if (!/^[a-f0-9]{48}$/i.test(token)) {
    try { token = new URL(token).searchParams.get("token")?.trim() ?? ""; }
    catch { return null; }
  }
  return /^[a-f0-9]{48}$/i.test(token) ? token.toLowerCase() : null;
}

const pendingInviteKey = 'dentaya:pending-team-invite';

export function readPendingTeamInvite() {
  try { return teamInviteToken(sessionStorage.getItem(pendingInviteKey) ?? ''); }
  catch { return null; }
}

export function rememberPendingTeamInvite(token: string | null) {
  try {
    if (token) sessionStorage.setItem(pendingInviteKey, token);
    else sessionStorage.removeItem(pendingInviteKey);
    return true;
  } catch { return false; }
}
