import { initAppVersionSync } from './appVersion.js';
initAppVersionSync();
import './styles.css';
import { cloudMode, setSession, apiFetch, journalScope } from './session.js';

async function startCloudApp() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const originalPage = [...document.body.children].filter(element => element.tagName !== 'SCRIPT');
  const hiddenStates = originalPage.map(element => element.hidden);
  originalPage.forEach(element => element.hidden = true);
  document.body.classList.add('cloud-login-active');

  const login = document.createElement('main');
  login.className = 'cloud-login';
  login.innerHTML = `<section class="student-panel">
    <h1>구구단 원정대</h1><p>교사 계정으로 로그인하세요.</p>
    <form><label>이메일 <input type="email" name="email" required autocomplete="username"></label>
    <label>비밀번호 <input type="password" name="password" required autocomplete="current-password"></label>
    <button type="submit" class="primary">로그인</button><p role="status"></p></form>
  </section>`;
  document.body.append(login);
  const form = login.querySelector('form');
  const status = login.querySelector('[role=status]');
  const submit = form.querySelector('button');
  if (!url || !key) {
    status.textContent = '서버 배포 설정이 필요합니다.';
    submit.disabled = true;
    return;
  }
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(url, key);
  let started = false;
  async function enter(session) {
    setSession(session);
    if (started) return;
    // Verify storage is reachable before starting the existing synchronous boot sequence.
    const response = await apiFetch('/api/data', { cache: 'no-store' });
    if (!response.ok) throw new Error('Cloud data unavailable');
    started = true;
    document.body.classList.remove('cloud-login-active');
    login.remove();
    originalPage.forEach((element,index) => { element.hidden = hiddenStates[index]; });
    await import('./main.js');
    const settings = document.getElementById('settingsPanel');
    const signOut = document.createElement('button');
    signOut.type = 'button';
    signOut.textContent = '로그아웃';
    signOut.addEventListener('click', async () => {
      if (!confirm('저장된 기록은 유지됩니다. 로그아웃할까요?')) return;
      document.getElementById('manualSave')?.click();
      const prefix = 'gugudan-v27-pending:' + journalScope();
      if (Object.keys(localStorage).some(key => key.startsWith(prefix))) {
        alert('아직 저장되지 않은 기록이 있습니다. 연결을 확인한 후 로그아웃해 주세요.');
        return;
      }
      await supabase.auth.signOut();
      location.reload();
    });
    settings?.append(signOut);
  }
  supabase.auth.onAuthStateChange((event, session) => {
    setSession(session);
    if (event === 'SIGNED_OUT' && started) location.reload();
  });
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    try { await enter(data.session); return; }
    catch { status.textContent = '학습 기록 서버 연결을 확인해 주세요.'; }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '로그인 중…';
    try {
      const result = await supabase.auth.signInWithPassword({
        email: form.elements.email.value.trim(),
        password: form.elements.password.value
      });
      if (result.error || !result.data.session) {
        status.textContent = '이메일 또는 비밀번호를 확인해 주세요.';
        return;
      }
      form.reset();
      await enter(result.data.session);
    } catch {
      status.textContent = '로그인 연결을 확인해 주세요.';
    } finally { submit.disabled = false; }
  });
}

if (cloudMode) {
  document.documentElement.classList.add('cloud-mode');
  await startCloudApp();
} else {
  await import('./main.js');
}
