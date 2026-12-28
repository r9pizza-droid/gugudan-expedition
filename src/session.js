// Cloud user session is kept in memory for Firebase uid-scoped local storage and Firestore sync.
export const cloudMode = import.meta.env.MODE === 'cloud';
let currentSession = null;

export function setSession(session) {
  currentSession = session;
}

export function getCurrentUserId() {
  return currentSession?.uid || currentSession?.user?.id || '';
}

export function journalScope() {
  if (!cloudMode) return '';
  const uid = getCurrentUserId();
  return uid ? uid + ':' : '';
}

export function authorizeRequest(request) {
  if (currentSession?.access_token) {
    request.setRequestHeader('Authorization', 'Bearer ' + currentSession.access_token);
  }
}

export function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers);
  if (currentSession?.access_token) {
    headers.set('Authorization', 'Bearer ' + currentSession.access_token);
  }
  return fetch(url, { ...options, headers });
}
