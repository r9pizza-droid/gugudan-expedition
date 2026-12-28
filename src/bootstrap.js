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
      settings?.append(signOutBtn);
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
  } catch {
    status.textContent = '로그인 연결을 확인해 주세요.';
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
      if (POPUP_FALLBACK_CODES.has(error?.code)) {
        status.textContent = '로그인 페이지로 이동합니다…';
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          status.textContent = '로그인 연결을 확인해 주세요.';
        }
      } else if (error?.code === 'auth/popup-closed-by-user') {
        status.textContent = '로그인이 취소되었습니다.';
      } else {
        status.textContent = '로그인 연결을 확인해 주세요.';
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
