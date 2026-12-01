// Identity is optional and separate from article storage and GitHub sync.
const $ = id => document.getElementById(id);
const login = $('googleLoginBtn');
const status = $('authStatus') || $('profile');
const logout = $('logout');
const sessionKey = 'fudoki:account-session';
const sdkRoot = 'https://www.gstatic.com/firebasejs/12.4.0/';
let authPromise;

function authContext() {
  return authPromise ??= (async () => {
    const response = await fetch('firebase-auth-config.json', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('unconfigured');
    const { apiKey, authDomain, projectId, appId } = await response.json();
    if (![apiKey, authDomain, projectId, appId].every(value => typeof value === 'string' && value && !value.startsWith('replace-')) || authDomain !== `${projectId}.firebaseapp.com`) throw new Error('unconfigured');
    const [{ initializeApp }, sdk] = await Promise.all([import(`${sdkRoot}firebase-app.js`), import(`${sdkRoot}firebase-auth.js`)]);
    const auth = sdk.initializeAuth(initializeApp({ apiKey, authDomain, projectId, appId }), {
      persistence: sdk.browserSessionPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver
    });
    await auth.authStateReady();
    return { auth, sdk };
  })().catch(error => { authPromise = undefined; throw error; });
}

function showGuest(message = '当前未登录。文章仍保存在本地。') {
  status.textContent = message;
  if (logout) logout.hidden = true;
}

$('guestModeBtn')?.addEventListener('click', () => location.assign('app.html'));
login?.addEventListener('click', async () => {
  login.disabled = true;
  status.textContent = '正在打开 Google 登录…';
  try {
    const { auth, sdk } = await authContext();
    if (!auth.currentUser) await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
    sessionStorage.setItem(sessionKey, '1');
    location.replace('account.html');
  } catch (error) {
    status.textContent = error?.message === 'unconfigured' ? '此站点尚未配置 Google 登录。工作区和手动同步仍可使用。' : error?.code === 'auth/popup-closed-by-user' ? '登录已取消。' : 'Google 登录不可用，请检查网络、弹窗权限或授权域名。';
    login.disabled = false;
  }
});

if (logout) {
  showGuest();
  if (sessionStorage.getItem(sessionKey) === '1') {
    status.textContent = '正在读取账号…';
    authContext().then(({ auth, sdk }) => {
      if (!auth.currentUser) { sessionStorage.removeItem(sessionKey); showGuest(); return; }
      status.textContent = [auth.currentUser.displayName, auth.currentUser.email].filter(Boolean).join(' · ') || '已登录';
      logout.hidden = false;
      logout.addEventListener('click', async () => {
        logout.disabled = true;
        try {
          await sdk.signOut(auth);
          sessionStorage.removeItem(sessionKey);
          showGuest('已退出。你的本地文章没有变动。');
        } catch (_) { status.textContent = '退出失败；关闭当前标签页可结束会话。'; }
        finally { logout.disabled = false; }
      });
    }).catch(() => showGuest('暂时无法读取账号。你仍可以打开本地工作区。'));
  }
}
