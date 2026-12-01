// Identity is optional and separate from article storage and GitHub sync.
const $ = id => document.getElementById(id);
const login = $('googleLoginBtn');
const status = $('authStatus') || $('profile');
const logout = $('logout');
const accountLogin = $('accountLogin');
const sessionKey = 'fudoki:account-session';
const sdkRoot = 'https://www.gstatic.com/firebasejs/12.4.0/';
const startupTimeout = 8000;
let authPromise, initialized;

async function loadAuth(signal) {
  if (!initialized) {
    const response = await fetch('firebase-auth-config.json', { cache: 'no-store', redirect: 'error', signal });
    if (!response.ok) throw new Error('unconfigured');
    const { apiKey, authDomain, projectId, appId } = await response.json();
    if (![apiKey, authDomain, projectId, appId].every(value => typeof value === 'string' && value && !value.startsWith('replace-')) || authDomain !== `${projectId}.firebaseapp.com`) throw new Error('unconfigured');
    const [{ initializeApp }, sdk] = await Promise.all([import(`${sdkRoot}firebase-app.js`), import(`${sdkRoot}firebase-auth.js`)]);
    // Dynamic imports cannot be aborted; a late module must not initialize Auth.
    if (signal.aborted) throw signal.reason;
    const auth = sdk.initializeAuth(initializeApp({ apiKey, authDomain, projectId, appId }), {
      persistence: sdk.browserSessionPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver
    });
    initialized = { auth, sdk };
  }
  await initialized.auth.authStateReady();
  return initialized;
}

function authContext() {
  if (authPromise) return authPromise;
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException('Firebase startup timed out', 'TimeoutError');
      reject(error);
      controller.abort(error);
    }, startupTimeout);
  });
  authPromise = Promise.race([loadAuth(controller.signal), deadline])
    .catch(error => { authPromise = undefined; throw error; })
    .finally(() => clearTimeout(timer));
  return authPromise;
}

function showGuest(message = '当前未登录。文章仍保存在本地。') {
  status.textContent = message;
  status.dataset.state = 'guest';
  logout.hidden = true;
  accountLogin.hidden = false;
}

login?.addEventListener('click', async () => {
  login.disabled = true;
  status.textContent = '正在打开 Google 登录…';
  try {
    const { auth, sdk } = await authContext();
    if (!auth.currentUser) await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
    sessionStorage.setItem(sessionKey, '1');
    location.replace('account.html');
  } catch (error) {
    if (error?.message === 'unconfigured') status.textContent = '此站点尚未配置 Google 登录。工作区和手动同步仍可使用。';
    else if (error?.name === 'TimeoutError') status.textContent = 'Google 登录服务加载超时。你可以重试，或不登录直接打开工作区。';
    else if (error?.code === 'auth/popup-closed-by-user') status.textContent = '登录已取消。';
    else status.textContent = 'Google 登录不可用，请检查网络、弹窗权限或授权域名。';
    login.disabled = false;
  }
});

if (logout) {
  showGuest();
  if (sessionStorage.getItem(sessionKey) === '1') {
    status.textContent = '正在读取账号…';
    status.dataset.state = 'loading';
    accountLogin.hidden = true;
    authContext().then(({ auth, sdk }) => {
      if (!auth.currentUser) { sessionStorage.removeItem(sessionKey); showGuest(); return; }
      status.textContent = [auth.currentUser.displayName, auth.currentUser.email].filter(Boolean).join(' · ') || '已登录';
      status.dataset.state = 'signed-in';
      logout.hidden = false;
      logout.addEventListener('click', async () => {
        logout.disabled = true;
        try {
          await sdk.signOut(auth);
          sessionStorage.removeItem(sessionKey);
          showGuest('已退出。你的本地文章没有变动。');
          accountLogin.focus();
        } catch (_) { status.textContent = '退出失败；关闭当前标签页可结束会话。'; }
        finally { logout.disabled = false; }
      });
    }).catch(() => showGuest('暂时无法读取账号。你仍可以打开本地工作区。'));
  }
}
