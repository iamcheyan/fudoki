import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path,root),'utf8');
const output = process.argv[2] ?? 'dist/mobile-reader/index.html';
const dest = dirname(output);
const core = (await read('extension/sync-core.mjs')).replace(/^export /gm,'');
const html = await read('extension/mobile-reader.html');
await mkdir(dest,{recursive:true});
const runtime = join(dest,'reader');
await mkdir(runtime,{recursive:true});
const rawApp = await read('app.html');
const bridge = await read('extension/mobile-app-bridge.js');
const version = createHash('sha256').update(bridge).update(rawApp).update(await read('static/main-js.js')).digest('hex').slice(0,12);
await writeFile(output, html.replace('/* SYNC_CORE */',() => core).replace('reader/?v=build',`reader/?v=${version}`));
const app = rawApp.replace(/\s*<link rel="manifest"[^>]*>/,'')
  .replace(/\s*<a [^>]*data-web-only[^>]*>.*?<\/a>/g, '')
  .replace('href="app.html" aria-current="page"', 'href="index.html" aria-current="page"')
  .replace(/<script>\s*\(function\(\) \{[\s\S]*?<\/script>/,`<meta name="fudoki-synced-reader" content="1"><script src="bridge.js?v=${version}"></script>`)
  .replace(/<script src="static\/libs\/easymde\/[^>]*><\/script>/,'')
  .replace(/<link rel="stylesheet" href="static\/libs\/(?:easymde|font-awesome)\/[^>]*>/g,'')
  .replace('</head>',`<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="reader.css"></head>`);
await writeFile(join(runtime,'index.html'),app.replace('src="static/main-js.js"',`src="static/main-js.js?v=${version}"`));
await cp(new URL('extension/mobile-app-bridge.js',root),join(runtime,'bridge.js'));
await writeFile(join(runtime,'reader.css'),'.synced-reader .doc-item-actions,.synced-reader .docbar-foot,.synced-reader #exportJsonBtn{display:none!important}.synced-reader #textInput{width:100%;box-sizing:border-box;min-height:60vh;resize:vertical}.synced-reader #extensionArticleSource{flex-shrink:0}');
const staticFiles = [...new Set([...app.matchAll(/(?:src|href)="(static\/[^"\s]+)"/g)].map((m) => m[1]))];
for (const path of staticFiles) {
  const file = join(runtime,path);
  await mkdir(dirname(file),{recursive:true});
  if (path.endsWith('segmenter.js') || path.endsWith('/dictionary-service.js')) {
    await writeFile(file,(await read(path)).replaceAll('/static/','./static/').replaceAll("import('./static/", "import('./"));
  } else await cp(new URL(path,root),file);
}
// Fetch dictionaries lazily from this deployment, not from a separate website.
await cp(new URL('static/libs/dict/',root),join(runtime,'static/libs/dict'),{
  recursive:true, filter:(path) => !/\/(?:chunks|dictionary-service\.js|jmdict-[^/]+\.(?:zip|json))$/.test(path)
});
await cp(new URL('LICENSE',root),join(runtime,'LICENSE'));