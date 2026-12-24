import pkg from '../package.json';

const normalize = (v) => String(v || '').trim().replace(/^v/i, '');

export const APP_VERSION = normalize(pkg?.version) || '0.0.0';
export const APP_VERSION_TAG = `v${APP_VERSION}`;

let liveVersion = APP_VERSION;

export function getAppVersion() {
  return liveVersion;
}

export function getAppVersionTag() {
  return `v${liveVersion}`;
}

function applyToDom(ver) {
  const clean = normalize(ver);
  if (!clean) return;
  liveVersion = clean;
  if (typeof window !== 'undefined') {
    window.__GUGUDAN_VERSION__ = clean;
  }
  if (typeof document === 'undefined') return;
  if (/v?1\.0\.16/i.test(document.title)) {
    document.title = document.title.replace(/v?1\.0\.16/gi, `v${clean}`);
  }
    document.querySelectorAll('span, div, p, h1, h2, h3, label').forEach((el) => {
    if (el.children.length === 0 && /\+\s*getAppVersion(Tag)?\(\)\s*\+/.test(el.textContent || '')) {
      el.textContent = `v${clean}`;
    }
  });

    document.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0 && typeof el.textContent === 'string') {
      if (el.textContent.includes(`${getAppVersionTag()}`)) {
        el.textContent = el.textContent.replaceAll(`${getAppVersionTag()}`, `v${clean}`);
      }
      if (el.textContent.includes(`${getAppVersion()}`)) {
        el.textContent = el.textContent.replaceAll(`${getAppVersion()}`, clean);
      }
    }
  });

    const __TAG_LIT = '$' + '{getAppVersionTag()}';
  const __VER_LIT = '$' + '{getAppVersion()}';
  document.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0 && typeof el.textContent === 'string') {
      if (el.textContent.includes(__TAG_LIT)) el.textContent = el.textContent.split(__TAG_LIT).join(`v${clean}`);
      if (el.textContent.includes(__VER_LIT)) el.textContent = el.textContent.split(__VER_LIT).join(clean);
    }
  });
  document.querySelectorAll('[data-app-version]').forEach((el) => {
    el.textContent = el.dataset.appVersion === 'plain' ? clean : `v${clean}`;
  });
}

export function initAppVersionSync() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__gugudanVersionSyncInit) {
    applyToDom(liveVersion);
    return;
  }
  window.__gugudanVersionSyncInit = true;
  applyToDom(APP_VERSION);

  const syncFromServer = async () => {
    for (const url of ['/api/app-update/check', '/api/version']) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        const candidate = data?.current_version || data?.app_version || data?.version;
        const clean = normalize(candidate);
        if (/^\d+\.\d+\.\d+/.test(clean)) {
          applyToDom(clean);
          return;
        }
      } catch {}
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      applyToDom(liveVersion);
      syncFromServer();
    }, { once: true });
  } else {
    syncFromServer();
  }
}
