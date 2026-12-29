import { getFirebaseAuth, googleProvider, isFirebaseConfigured } from './firebase.ts';
import { syncDesktopProgress } from './gugudanSync.ts';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/cancelled-popup-request',
]);

function metaKey(uid, suffix) {
  return `gugudan-desktop-sync:${uid || 'anon'}:${suffix}`;
}

function readNum(key) {
  try {
    const raw = localStorage.getItem(key);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function writeVal(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {}
}

function formatSyncTime(ms) {
  if (!ms) return '기록 없음';
  try {
    return new Date(ms).toLocaleString('ko-KR');
  } catch {
    return '기록 없음';
  }
}

/**
 * Attaches Google login & Firestore sync controls inside #settingsPanel
 * strictly for the packaged desktop app (구구단 원정대.app).
 */
export function initDesktopCloudSync({ getLocalData, applyRemoteData, isBusy }) {
  const settingsBody = document.querySelector('#settingsPanel .settings-body');
  if (!settingsBody) {
    return { activate() {}, markLocalChange() {} };
  }

  const group = document.createElement('div');
  group.className = 'settings-group desktop-cloud-sync';
  group.id = 'desktopCloudSyncGroup';
  group.hidden = true;
  group.innerHTML = `
    <h3 id="desktopCloudTitle">클라우드 동기화</h3>
    <p class="muted" id="desktopCloudAccount">계정: 로그인 안 됨 (로컬 저장 사용 중)</p>
    <p class="muted" id="desktopCloudLastSync">마지막 동기화: 기록 없음</p>
    <div class="row">
      <button type="button" id="desktopCloudAuthBtn">Google 로그인</button>
      <button type="button" id="desktopCloudSyncBtn" disabled>수동 동기화</button>
    </div>
    <p class="muted" id="desktopCloudStatus" role="status"></p>
  `;

  const runtimeNode = document.getElementById('runtimeVersion');
  if (runtimeNode && runtimeNode.parentElement === settingsBody) {
    settingsBody.insertBefore(group, runtimeNode);
  } else {
    settingsBody.append(group);
  }

  const accountEl = group.querySelector('#desktopCloudAccount');
  const lastSyncEl = group.querySelector('#desktopCloudLastSync');
  const authBtn = group.querySelector('#desktopCloudAuthBtn');
  const syncBtn = group.querySelector('#desktopCloudSyncBtn');
  const statusEl = group.querySelector('#desktopCloudStatus');

  let activated = false;
  let currentUser = null;
  let syncing = false;
  let authInitialized = false;
  let pendingConflictDirection = null;

  function setStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.dataset.error = String(Boolean(isError));
  }

  function renderUserState() {
    if (!currentUser) {
      accountEl.textContent = '계정: 로그인 안 됨 (로컬 저장 사용 중)';
      lastSyncEl.textContent = '마지막 동기화: 기록 없음';
      authBtn.textContent = 'Google 로그인';
      syncBtn.disabled = true;
      return;
    }
    const label = currentUser.email ? `${currentUser.email} (${currentUser.uid})` : currentUser.uid;
    accountEl.textContent = `계정: ${label}`;
    const lastSyncAt = readNum(metaKey(currentUser.uid, 'lastSyncAt'));
    lastSyncEl.textContent = `마지막 동기화: ${formatSyncTime(lastSyncAt)}`;
    authBtn.textContent = '로그아웃';
    syncBtn.disabled = syncing;
  }

  async function syncNow({ quiet = false } = {}) {
    if (!activated || !currentUser || syncing) return;
    if (isBusy()) {
      if (!quiet) setStatus('검사 중에는 동기화할 수 없습니다.', true);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('오프라인 상태입니다. 로컬 저장은 정상 유지됩니다.');
      return;
    }

    syncing = true;
    syncBtn.disabled = true;
    const preferDirection = pendingConflictDirection;
    pendingConflictDirection = null;
    if (!quiet) setStatus('클라우드와 동기화 중…');

    try {
      const uid = currentUser.uid;
      const localDirty = readNum(metaKey(uid, 'dirty')) === 1;
      const localModifiedAtMs = readNum(metaKey(uid, 'modifiedAt'));
      const lastSyncedUpdatedAtMs = readNum(metaKey(uid, 'updatedAt'));

      const result = await syncDesktopProgress(uid, getLocalData(), {
        localDirty,
        localModifiedAtMs,
        lastSyncedUpdatedAtMs,
        preferDirection,
      });

      if (result.status === 'conflict') {
        pendingConflictDirection = result.reason === 'local_newer' ? 'push' : 'pull';
        setStatus(
          result.reason === 'local_newer'
            ? '로컬 기록이 더 최신입니다. 수동 동기화를 다시 누르면 로컬 기록을 올립니다.'
            : '클라우드 기록이 더 최신입니다. 수동 동기화를 다시 누르면 클라우드를 반영합니다.',
          true
        );
        return;
      }

      if (result.status === 'pulled' && result.data) {
        applyRemoteData(result.data);
      }

      const now = Date.now();
      writeVal(metaKey(uid, 'dirty'), 0);
      writeVal(metaKey(uid, 'updatedAt'), result.updatedAtMs || now);
      writeVal(metaKey(uid, 'lastSyncAt'), now);
      renderUserState();
      setStatus(
        result.status === 'pulled'
          ? '✓ 클라우드 기록을 불러왔습니다.'
          : '✓ 클라우드 동기화 완료'
      );
    } catch {
      setStatus('동기화에 실패했습니다. 로컬 저장은 정상 유지됩니다.', true);
    } finally {
      syncing = false;
      renderUserState();
    }
  }

  function setupAuth() {
    if (authInitialized) return;
    authInitialized = true;
    if (!isFirebaseConfigured()) {
      authBtn.disabled = true;
      syncBtn.disabled = true;
      setStatus('클라우드 설정이 없습니다. 로컬 저장은 정상 유지됩니다.');
      return;
    }

    const auth = getFirebaseAuth();
    onAuthStateChanged(auth, (user) => {
      currentUser = user || null;
      pendingConflictDirection = null;
      renderUserState();
      if (!currentUser) {
        setStatus('로컬 저장 사용 중');
      } else {
        setStatus('클라우드 계정에 연결됨');
      }
    });

    getRedirectResult(auth).catch((error) => {
      console.error('[DesktopCloudSync redirect error]', error);
      const code = error?.code ? ` (${error.code})` : '';
      setStatus(`로그인에 실패했습니다${code}. 로컬 저장은 유지됩니다.`, true);
    });

    authBtn.addEventListener('click', async () => {
      if (currentUser) {
        authBtn.disabled = true;
        try {
          await signOut(auth);
          currentUser = null;
          pendingConflictDirection = null;
          renderUserState();
          setStatus('로그아웃되었습니다. 로컬 저장은 유지됩니다.');
        } catch {
          setStatus('로그아웃에 실패했습니다.', true);
        } finally {
          authBtn.disabled = false;
        }
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('오프라인 상태입니다. 인터넷 연결 후 로그인하세요.', true);
        return;
      }

      authBtn.disabled = true;
      setStatus('Google 로그인 중…');
      try {
        const credential = await signInWithPopup(auth, googleProvider);
        if (credential?.user) {
          currentUser = credential.user;
          renderUserState();
          await syncNow({ quiet: false });
        }
      } catch (error) {
        console.error('[DesktopCloudSync auth error]', error);
        if (POPUP_FALLBACK_CODES.has(error?.code)) {
          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirectError) {
            console.error('[DesktopCloudSync redirect fallback error]', redirectError);
            const rCode = redirectError?.code ? ` (${redirectError.code})` : '';
            setStatus(`로그인에 실패했습니다${rCode}. 로컬 저장은 유지됩니다.`, true);
          }
        } else if (error?.code === 'auth/popup-closed-by-user') {
          setStatus('로그인이 취소되었습니다.');
        } else if (error?.code === 'auth/unauthorized-domain') {
          setStatus('승인되지 않은 도메인입니다. Firebase Console에서 127.0.0.1을 추가하거나 브라우저에서 확인하세요.', true);
        } else {
          const code = error?.code ? ` (${error.code})` : '';
          setStatus(`로그인에 실패했습니다${code}. 데스크톱 앱 창에서 Google 로그인이 차단된 경우 Safari/Chrome으로 접속해 보세요.`, true);
        }
      } finally {
        authBtn.disabled = false;
      }
    });

    syncBtn.addEventListener('click', () => {
      void syncNow({ quiet: false });
    });

    window.addEventListener('online', () => {
      if (currentUser && readNum(metaKey(currentUser.uid, 'dirty')) === 1) {
        void syncNow({ quiet: true });
      }
    });
  }

  return {
    activate() {
      if (activated) return;
      activated = true;
      group.hidden = false;
      renderUserState();
      setupAuth();
    },
    markLocalChange() {
      const uid = currentUser?.uid || 'anon';
      const now = Date.now();
      writeVal(metaKey(uid, 'dirty'), 1);
      writeVal(metaKey(uid, 'modifiedAt'), now);
      if (currentUser) {
        writeVal(metaKey('anon', 'dirty'), 1);
        writeVal(metaKey('anon', 'modifiedAt'), now);
      }
    },
  };
}
