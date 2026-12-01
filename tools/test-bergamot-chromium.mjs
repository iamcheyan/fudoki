import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

// Fresh Chromium profile, loopback-only HTTP, restrictive CSP on the page AND its worker.
const base = new URL('../static/libs/bergamot/', import.meta.url);
const requests = [];
let missingModel;
const server = createServer(async (req, res) => {
  requests.push(req.url);
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'");
  if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end('<!doctype html><title>Bergamot test</title>');
  if (req.url === missingModel) return res.writeHead(404).end();
  if (!/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(req.url) || req.url.split('/').includes('..')) return res.writeHead(404).end();
  const types = { js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json' };
  try {
    const body = await readFile(new URL(`.${req.url}`, base));
    res.writeHead(200, { 'Content-Type': types[req.url.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
const profile = await mkdtemp(join(tmpdir(), 'fudoki-bergamot-'));
const chrome = process.env.CHROME_BIN || 'google-chrome';
let child, socket;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  child = spawn(chrome, ['--headless', '--disable-background-networking', '--disable-dev-shm-usage',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '', launchError;
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  child.on('error', error => { launchError = error; });
  let port;
  for (let i = 0; i < 100 && !port && !launchError && child.exitCode === null; ++i) {
    port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then(s => s.split('\n')[0], () => null);
    if (!port) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(port, `Chromium did not start: ${launchError || stderr}`);
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${origin}`, { method: 'PUT' })).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0;
  async function evaluate(expression, timeout = 5000) {
    const response = once(socket, 'message', { signal: AbortSignal.timeout(timeout) });
    socket.send(JSON.stringify({ id: ++id, method: 'Runtime.evaluate', params: {
      awaitPromise: true, returnByValue: true, expression,
    } }));
    const [message] = await response;
    const { result, error } = JSON.parse(message.data);
    assert.ok(!error, error?.message);
    assert.ok(!result.exceptionDetails, result.result.description);
    return result.result.value;
  }
  let loaded;
  for (let i = 0; i < 50 && !loaded; ++i) {
    loaded = await evaluate(`location.origin === ${JSON.stringify(origin)} && document.title === 'Bergamot test'`);
    if (!loaded) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(loaded, 'Loopback page did not load in Chromium');
  const outputs = await evaluate(`(${(async origin => {
      const { createTranslator } = await import(`${origin}/translator.mjs`);
      const ja = '小さな猫が窓のそばで眠っています。';
      const en = 'The little cat is sleeping by the window.';
      const zh = '小猫正在窗边睡觉。';
      const cases = [
        ['ja', 'en', ja, [/cat/i, /sleep/i, /window/i]],
        ['zh', 'en', zh, [/cat/i, /sleep/i, /window/i]],
        ['en', 'ja', en, [/猫/, /寝|眠/, /窓/]],
        ['en', 'zh', en, [/猫/, /睡/, /窗/]],
        ['ja', 'zh', ja, [/猫/, /睡/, /窗/]],
        ['zh', 'ja', zh, [/猫/, /寝|眠/, /窓/]],
      ];
      const outputs = [];
      for (const [source, target, input, expected] of cases) {
        const start = performance.now();
        const translator = createTranslator({ source, target });
        try {
          const result = await translator.translate(input);
          if (result === input || !expected.every(re => re.test(result))) {
            throw new Error(`${source}→${target}: unexpected output: ${result}`);
          }
          // A different non-phrasebook input on the already initialized ja→en model.
          if (source === 'ja' && target === 'en') {
            const second = await translator.translate('来週、図書館で新しい本を借ります。');
            if (!/library/i.test(second) || !/book/i.test(second)) throw new Error(`Unexpected second output: ${second}`);
          }
          outputs.push(`${source}→${target} (${Math.round(performance.now() - start)} ms): ${result}`);
        } finally { translator.close(); }
      }
      return outputs;
    }).toString()})(${JSON.stringify(origin)})`, 90000);
  assert.equal(outputs.length, 6);
  const lock = JSON.parse(await readFile(new URL('assets-lock.json', base), 'utf8'));
  const expectedAssets = lock.files.map(({ file }) => `/assets/${lock.assetVersion}/${file}`);
  assert.deepEqual(new Set(requests.filter(path => path.startsWith('/assets/'))), new Set(expectedAssets));

  missingModel = '/assets/v1/model.jaen.intgemm.alphas.bin.gz';
  const error = await evaluate(`(${(async origin => {
      const { createTranslator } = await import(`${origin}/translator.mjs`);
      const translator = createTranslator({ source: 'ja', target: 'en' });
      try { await translator.translate('明日は雨です。'); }
      catch (error) { return error.message; }
      finally { translator.close(); }
    }).toString()})(${JSON.stringify(origin)})`, 15000);
  assert.match(error, /Bergamot asset unavailable: model\.jaen.*HTTP 404/);
  console.log(outputs.join('\n'));
  console.log('PASS: real Bergamot WASM inference in all six directions; only loopback assets allowed.');
  console.log('PASS: missing weights report an error instead of silently falling back.');
} finally {
  socket?.close();
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    child.kill();
    await once(child, 'exit');
  }
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
