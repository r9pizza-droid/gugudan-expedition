import { initAppVersionSync } from './appVersion.js';
initAppVersionSync();
import './styles.css';
import { cloudMode, setSession, journalScope } from './session.js';
import { getFirebaseAuth, googleProvider, isFirebaseConfigured } from './firebase.ts';
import { fetchCloudData } from './gugudanSync.ts';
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

function formatAuthError(error) {
  const code = error?.code || '';
  if (code === 'auth/unauthorized-domain') {
    return `승인되지 않은 도메인입니다(${location.hostname}). Firebase 콘솔 → Authentication → 설정 → 승인된 도메인에 추가해 주세요.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase 콘솔에서 Google 로그인 제공업체를 활성화해 주세요.';
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/api-key-not-valid') {
    return 'Firebase API 키 설정을 확인해 주세요.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return '로그인이 취소되었습니다.';
  }
  if (code === 'auth/network-request-failed') {
    return '네트워크 연결을 확인해 주세요.';
  }
  return code ? `로그인 연결을 확인해 주세요. (${code})` : '로그인 연결을 확인해 주세요.';
}

async function startCloudApp() {
  const originalPage = [...document.body.children].filter(element => element.tagName !== 'SCRIPT');
  const hiddenStates = originalPage.map(element => element.hidden);
  originalPage.forEach(element => element.hidden = true);
  document.body.classList.add('cloud-login-active');

  const login = document.createElement('main');
  login.className = 'cloud-login';
  login.innerHTML = `<section class="student-panel">
    <h1>구구단 원정대</h1><p>교사 계정으로 로그인하세요.</p>
    <button type="button" class="primary" id="googleSignInBtn">Google 계정으로 로그인</button>
    <p role="status"></p>
  </section>`;
  document.body.append(login);
  const signInBtn = login.querySelector('#googleSignInBtn');
  const status = login.querySelector('[role=status]');

  if (!isFirebaseConfigured()) {
    status.textContent = '서버 배포 설정이 필요합니다.';
    signInBtn.disabled = true;
    return;
  }

  const auth = getFirebaseAuth();
  let started = false;
  let entering = false;

  async function enter(user) {
    setSession(user);
    if (started || entering) return;
    entering = true;
    status.textContent = '학습 기록을 불러오는 중…';
    signInBtn.disabled = true;
    try {
      // Verify Firestore is reachable and migrate local snapshot before starting main.js.
      await fetchCloudData(user.uid);
      started = true;
      document.body.classList.remove('cloud-login-active');
      login.remove();
      originalPage.forEach((element, index) => { element.hidden = hiddenStates[index]; });
      await import('./main.js');
      const settings = document.getElementById('settingsPanel');
      const settingsContainer = settings?.querySelector('.settings-body') || settings;
      if (settingsContainer && !settingsContainer.querySelector('#cloudAccountGroup')) {
        const accountGroup = document.createElement('div');
        accountGroup.id = 'cloudAccountGroup';
        accountGroup.className = 'settings-group';
        accountGroup.setAttribute('role', 'group');
        accountGroup.setAttribute('aria-labelledby', 'cloudAccountTitle');
        const label = user.email || user.displayName || '로그인됨';
        accountGroup.innerHTML = `<h3 id="cloudAccountTitle">클라우드 계정</h3><p class="muted"></p><div class="row"></div>`;
        accountGroup.querySelector('p').textContent = `연결된 계정: ${label}`;
        const signOutBtn = document.createElement('button');
        signOutBtn.type = 'button';
        signOutBtn.textContent = '로그아웃';
        signOutBtn.addEventListener('click', async () => {
          if (!confirm('저장된 기록은 유지됩니다. 로그아웃할까요?')) return;
          document.getElementById('manualSave')?.click();
          const prefix = 'gugudan-v27-pending:' + journalScope();
          if (Object.keys(localStorage).some(key => key.startsWith(prefix))) {
            alert('아직 저장되지 않은 기록이 있습니다. 연결을 확인한 후 로그아웃해 주세요.');
            return;
          }
          await signOut(auth);
          location.reload();
        });
        accountGroup.querySelector('.row').append(signOutBtn);
        settingsContainer.append(accountGroup);
      }
    } catch {
      status.textContent = '학습 기록 서버 연결을 확인해 주세요.';
      signInBtn.disabled = false;
    } finally {
      entering = false;
    }
  }

  onAuthStateChanged(auth, async (user) => {
    setSession(user);
    if (user) {
      await enter(user);
    } else if (started) {
      location.reload();
    }
  });

  try {
    const redirectResult = await getRedirectResult(auth);
    if (redirectResult?.user) {
      await enter(redirectResult.user);
    }
  } catch (error) {
    console.error('[Firebase redirect auth error]', error);
    status.textContent = formatAuthError(error);
  }

  signInBtn.addEventListener('click', async () => {
    signInBtn.disabled = true;
    status.textContent = 'Google 로그인 중…';
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      if (credential?.user) {
        await enter(credential.user);
      }
    } catch (error) {
      console.error('[Firebase signIn error]', error);
      if (POPUP_FALLBACK_CODES.has(error?.code)) {
        status.textContent = '로그인 페이지로 이동합니다…';
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          console.error('[Firebase redirect error]', redirectError);
          status.textContent = formatAuthError(redirectError);
        }
      } else {
        status.textContent = formatAuthError(error);
      }
      signInBtn.disabled = false;
    }
  });
}

if (cloudMode) {
  document.documentElement.classList.add('cloud-mode');
  await startCloudApp();
} else {
  await import('./main.js');
}
