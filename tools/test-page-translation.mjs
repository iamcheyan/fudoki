import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../extension/page-translation-background.js', import.meta.url), 'utf8');
const web = 'https://example.test/article';
const origin = 'chrome-extension://fudoki/';
const popup = { id: 'fudoki', url: `${origin}extension/popup.html`, frameId: 0 };
const options = { ...popup, url: `${origin}extension/options.html` };
const content = { id: 'fudoki', url: web, tab: { id: 4 }, frameId: 0, documentId: 'doc' };
const fakeKey = 'mock-openai-key';

function fixture({ fetcher, sessionAvailable = true, chromeAccessLevel = true, sessionAccess = async () => {}, permitted = true } = {}) {
  const store = {};
  const listeners = [];
  const controls = [];
  const requests = [];
  const events = {};
  const event = name => ({ addListener: fn => { events[name] = fn; } });
  const context = vm.createContext({ URL, crypto, AbortController, setTimeout, clearTimeout, TextDecoder,
    fetch: async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) });
      return fetcher ? fetcher(url, init) : Response.json({ choices: [{ message: { content: 'Translated paragraph' }, finish_reason: 'stop' }] });
    },
    chrome: {
      runtime: { id: 'fudoki', getURL: path => origin + path, onMessage: { addListener: fn => listeners.push(fn) } },
      storage: { session: sessionAvailable ? {
        ...(chromeAccessLevel && { setAccessLevel: sessionAccess }),
        async get(key) { return structuredClone({ [key]: store[key] }); },
        async set(changes) { Object.assign(store, structuredClone(changes)); },
        async remove(key) { delete store[key]; }
      } : undefined },
      permissions: { async contains() { return permitted; }, onRemoved: event('permissionRemoved') },
      tabs: {
        async get(id) { return { id, url: web, active: true }; },
        async sendMessage(id, message) { controls.push({ id, ...message }); return { ok: true }; },
        onUpdated: event('tabUpdated'), onRemoved: event('tabRemoved')
      },
      scripting: { async executeScript() { return [{ documentId: 'doc', frameId: 0, result: web }]; } }
    }
  });
  vm.runInContext(source, context);
  const send = (action, sender, payload = {}) => new Promise(resolve => {
    const message = { type: `fudoki:page-translation:${action}`, ...payload };
    if (!listeners.some(fn => fn(message, sender, result => resolve(structuredClone(result))) === true)) resolve(undefined);
  });
  const configure = (provider = 'openai') => send('settings-save', options, { provider, target: 'en', model: 'model-test', apiKey: provider === 'openai' ? fakeKey : '' });
  async function start() {
    assert.equal((await send('toggle', popup, { tabId: 4, url: web })).ok, true);
    const token = controls.findLast(message => message.type.endsWith(':start')).token;
    return (text = '日本語の段落。', sender = content, extra) => send('translate', sender, { token, text, ...extra });
  }
  return { send, configure, start, requests, controls, store, events };
}

test('translation is off by default and only a toolbar action starts a page run', async () => {
  const { send, configure, start, requests } = fixture();
  assert.deepEqual(await send('settings-get', options), { ok: true, provider: 'off', target: 'en', model: '', hasKey: false });
  assert.equal((await send('toggle', popup, { tabId: 4, url: web })).ok, false);
  assert.equal((await configure()).ok, true);
  assert.equal((await send('translate', content, { token: 'guessed', text: '日本語' })).ok, false);
  assert.equal(requests.length, 0);
  const translate = await start();
  assert.deepEqual(await translate(), { ok: true, text: 'Translated paragraph' });
});

test('settings expose only key presence, and content scripts cannot read, write or start a run', async () => {
  const accessLevels = [];
  const { send, configure, store } = fixture({ sessionAccess: async data => accessLevels.push(data.accessLevel) });
  assert.equal((await configure()).ok, true);
  assert.deepEqual(accessLevels, ['TRUSTED_CONTEXTS']);
  assert.deepEqual(await send('settings-get', { ...options, url: `${options.url}#page-translation` }),
    { ok: true, provider: 'openai', target: 'en', model: 'model-test', hasKey: true });
  assert.equal((await send('settings-get', content)).ok, false);
  assert.equal((await send('settings-get', { ...options, frameId: 1 })).ok, false);
  assert.equal((await send('settings-save', content, { provider: 'off' })).ok, false);
  assert.equal((await send('toggle', content, { tabId: 4, url: web })).ok, false);
  assert.equal((await send('settings-save', options, { provider: 'off' })).ok, true);
  assert.doesNotMatch(JSON.stringify(store), new RegExp(fakeKey));
});

test('an unavailable or unrestricted session cannot save credentials', async () => {
  for (const mock of [{ sessionAvailable: false }, { sessionAccess: async () => { throw new Error(); } }, { permitted: false }]) {
    const { configure, store, requests } = fixture(mock);
    assert.equal((await configure()).ok, false);
    assert.deepEqual(store, {});
    assert.equal(requests.length, 0);
  }
});

test('each provider uses its fixed endpoint and only OpenAI receives the key', async () => {
  const { configure, start, requests, store } = fixture();
  await configure();
  const cloud = await start();
  assert.equal((await cloud('Translate this', content, { url: 'https://ignored.invalid', model: 'ignored' })).ok, true);
  const [request] = requests;
  assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(request.init.headers.Authorization, `Bearer ${fakeKey}`);
  assert.equal(request.init.redirect, 'error');
  assert.equal(request.init.credentials, 'omit');
  assert.equal(request.init.referrerPolicy, 'no-referrer');
  assert.equal(request.body.store, false);
  assert.equal(request.body.model, 'model-test');
  assert.deepEqual(request.body.messages.at(-1), { role: 'user', content: 'Translate this' });
  assert.doesNotMatch(JSON.stringify(request.body), /example\.test|mock-openai-key/);
  await configure('ollama');
  assert.doesNotMatch(JSON.stringify(store), new RegExp(fakeKey));
  const local = await start();
  assert.equal((await local()).ok, true);
  assert.equal(requests[1].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(requests[1].init.headers.Authorization, undefined);
});

test('a run is bound to the authorized document and stops after 40 bounded calls', async () => {
  const { configure, start, requests } = fixture();
  await configure();
  const translate = await start();
  for (const sender of [{ ...content, frameId: 1 }, { ...content, documentId: 'other' }, { ...content, tab: { id: 3 } }, { ...content, url: web + '?next' }]) {
    assert.equal((await translate('Example', sender)).ok, false);
  }
  assert.equal((await translate('a'.repeat(1601))).ok, false);
  assert.equal(requests.length, 0);
  for (let i = 0; i < 40; i++) assert.equal((await translate()).ok, true);
  assert.equal((await translate()).ok, false);
  assert.equal(requests.length, 40);
});

test('navigation aborts a pending request and revokes the run', async () => {
  let started;
  const startedRequest = new Promise(resolve => { started = resolve; });
  const { configure, start, events, requests } = fixture({ fetcher: async (_url, { signal }) => {
    started();
    return new Promise((_, reject) => signal.addEventListener('abort', reject, { once: true }));
  } });
  await configure();
  const translate = await start();
  const request = translate();
  await startedRequest;
  assert.equal((await translate()).ok, false, 'one pending call per tab');
  events.tabUpdated(4, { url: web + '?next' });
  assert.equal((await request).ok, false);
  assert.equal((await translate()).ok, false);
  assert.equal(requests.length, 1);
});

test('malformed, oversized, refused and key-bearing responses never reach the content script', async () => {
  for (const mockedResponse of [
    new Response('not JSON'),
    new Response('x'.repeat(32769)),
    Response.json({ choices: [{ message: { refusal: 'no', content: 'text' } }] }),
    Response.json({ choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] }),
    Response.json({ choices: [{ message: { content: fakeKey } }] }),
    new Response(fakeKey, { status: 429 })
  ]) {
    const { configure, start, requests } = fixture({ fetcher: async () => mockedResponse });
    await configure();
    const result = await (await start())();
    assert.equal(result.ok, false);
    assert.equal(result.text, undefined);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(fakeKey));
    assert.equal(requests.length, 1, 'no retry on provider errors');
  }
});