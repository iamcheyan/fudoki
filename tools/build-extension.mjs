import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const zip = process.argv.includes('--zip');
const withModels = process.argv.includes('--with-models');
if (withModels) execFileSync('python3', [join(root, 'tools/install-bergamot-assets.py'), '--check'], { stdio: 'inherit' });
const version = process.env.EXTENSION_VERSION ?? '0.1.39';
if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version) ||
    version.split('.').some((part) => Number(part) > 65535) || version === '0.0.0') {
  throw new Error(`Invalid extension version: ${version}`);
}
// The public root is the marketing page; extensions package the full workspace entry.
const source = await readFile(join(root, 'app.html'), 'utf8');
const index = source
  .replace(/\s*<a [^>]*data-library-tab[^>]*>.*?<\/a>/g, '')
  .replace(/\s*<a [^>]*data-web-only[^>]*>.*?<\/a>/g, '')
  .replace('href="app.html" aria-current="page"', 'href="index.html?view=list" aria-current="page"')
  .replace('</head>', `${withModels ? '<meta name="fudoki-bundled-translation" content="1">' : ''}</head>`)
  .replace(/\s*<!-- PWA Manifest -->\s*<link rel="manifest" href="manifest.json">/, '')
  .replace(/<script>\s*\(function\(\) \{[\s\S]*?<\/script>/, '<script src="extension/library-bridge.js"></script>');
if (index.includes('<script>') || !index.includes('extension/library-bridge.js')) throw new Error('Unexpected index.html layout');

// Use fetch and the browser's native gzip decoder in the extension background.
// Keep the original loader for the library/standalone website.
const tokenizer = await readFile(join(root, 'static/libs/kuromoji.js'), 'utf8');
const workerTokenizer = tokenizer.replace(/(BrowserDictionaryLoader\.prototype\.loadArrayBuffer = function \(url, callback\) \{)[\s\S]*?\n\};/, `$1
    fetch(url).then(function (response) {
        if (!response.ok) throw new Error('Dictionary load failed: ' + response.status);
        return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }).then(function (buffer) { callback(null, buffer); }, function (error) { callback(error, null); });
};`);
if (workerTokenizer === tokenizer) throw new Error('Kuromoji loader not found');

// Kuromoji's record and UTF-8 feature buffers are padded to their allocation
// size in the source dictionary. Only strip zero tails in these four buffers;
// keep space for the last record/terminator and leave indexed tables untouched.
const compactDictionary = new Map();
for (const name of ['tid', 'tid_pos', 'unk', 'unk_pos']) {
  const path = `static/libs/dict/${name}.dat.gz`;
  const original = gunzipSync(await readFile(join(root, path)));
  let end = original.length;
  while (end > 0 && original[end - 1] === 0) end--;
  const length = Math.min(original.length, end + 16);
  if (length < original.length) compactDictionary.set(path, gzipSync(original.subarray(0, length)));
}

// Chromium service workers use importScripts; keep one dictionary engine source.
const dictionaryEngine = (await readFile(join(root, 'extension/dictionary-engine.mjs'), 'utf8')).replace(/^export /gm, '');
execFileSync('python3', [join(root, 'tools/build-offline-dictionary.py')], { stdio: 'inherit' });
await mkdir(dist, { recursive: true });
for (const browser of ['chrome', 'edge', 'firefox', 'safari']) {
  const usesBackgroundScripts = browser === 'firefox' || browser === 'safari';
  const target = join(dist, `extension-${browser}`);
  await rm(target, { recursive: true, force: true });
  await mkdir(target);
  await cp(join(root, 'static'), join(target, 'static'), {
    recursive: true,
    filter: (path) => !/\/(?:dict\/chunks|dict\/jmdict-[^/]+\.(?:zip|json)|logo|pwa-assets\.json)$/.test(path) && (withModels || !/\/libs\/bergamot(?:\/|$)/.test(path))
  });
  for (const [path, bytes] of compactDictionary) await writeFile(join(target, path), bytes);
  await cp(join(root, 'extension'), join(target, 'extension'), { recursive: true, filter: path => !path.endsWith('/auto-sync.js') && !path.endsWith('/external-sources.js') });
  await cp(join(dist, 'dict-data'), join(target, 'extension', 'dictionary-data'), {
    recursive: true, dereference: true, filter: path => !path.endsWith('/stamp') && !path.endsWith('\\stamp')
  });
  await cp(join(root, 'LICENSE'), join(target, 'LICENSE'));
  await writeFile(join(target, 'index.html'), index);
  await writeFile(join(target, 'extension/kuromoji-worker.js'), workerTokenizer);
  await writeFile(join(target, 'extension/dictionary-background.js'), `(() => {\n${dictionaryEngine}\n  globalThis.FudokiPackagedDictionary = createPackagedDictionary;\n})();\n`);
  const background = ['extension/kuromoji-worker.js', 'static/segmenter.js', 'static/js/dictionary.js', 'static/js/reading-tokens.js', 'static/js/romaji.js', 'extension/dictionary-background.js', 'extension/card-preferences.js', 'extension/youdao-online.js', 'extension/selection-translation.js', 'extension/page-translation-background.js', 'extension/background.js'];
  const manifest = {
    manifest_version: 3,
    name: 'Fudoki · 日本語のテキスト解析',
    description: 'ウェブページで選択した日本語の読みや品詞を表示し、記事を保存できます。',
    version,
    icons: { 128: 'static/icons/icon-192x192.png' },
    action: { default_title: 'Fudoki', default_popup: 'extension/popup.html' },
    commands: {
      'open-wordbook': {
        suggested_key: { default: 'Ctrl+Shift+Y' },
        description: 'Open the Fudoki wordbook'
      }
    },
    options_ui: { page: 'extension/options.html', open_in_tab: true },
    permissions: ['activeTab', 'contextMenus', 'scripting', 'storage', ...(!usesBackgroundScripts && withModels ? ['offscreen'] : [])],
    content_security_policy: {
      extension_pages: `script-src 'self'${withModels ? " 'wasm-unsafe-eval'" : ''}; object-src 'none'; img-src 'self' data: blob:; connect-src 'self' https://api.github.com https://dict.youdao.com https://m.youdao.com https://api.openai.com http://127.0.0.1:11434; form-action 'none'; base-uri 'none'`
    },
    host_permissions: ['http://*/*', 'https://*/*'],
    background: usesBackgroundScripts ? { scripts: background } : { service_worker: 'worker.js' },
    ...(browser === 'firefox' ? { browser_specific_settings: { gecko: {
      id: 'fudoki@iamcheyan.com', strict_min_version: '140.0',
      data_collection_permissions: { required: ['none'], optional: ['websiteContent'] }
    } } } : !usesBackgroundScripts ? { minimum_chrome_version: '120' } : {})
  };
  if (!usesBackgroundScripts) await writeFile(join(target, 'worker.js'), `importScripts(${background.map((path) => JSON.stringify(path)).join(', ')});\n`);
  await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (zip) {
    const archive = `${target}.zip`;
    await rm(archive, { force: true });
    execFileSync('zip', ['-q', '-r', archive, '.'], { cwd: target });
  }
  console.log(`Built ${target}${zip ? ' + .zip' : ''}`);
}
