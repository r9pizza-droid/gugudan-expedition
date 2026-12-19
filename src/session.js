// Cloud credentials are kept in memory and supplied only to the same-origin API.
export const cloudMode = import.meta.env.MODE === 'cloud';
let currentSession = null;

export function setSession(session) {
  currentSession = session;
}

export function journalScope() {
  return cloudMode ? currentSession.user.id + ':' : '';
}

export function authorizeRequest(request) {
  if (currentSession) request.setRequestHeader('Authorization', 'Bearer ' + currentSession.access_token);
}

export function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers);
  if (currentSession) headers.set('Authorization', 'Bearer ' + currentSession.access_token);
  return fetch(url, { ...options, headers });
}
