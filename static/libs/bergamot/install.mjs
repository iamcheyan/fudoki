export const MODEL_CACHE = 'fudoki-bergamot-v1';
const base = new URL('./', import.meta.url);

export async function installModelPack(onProgress) {
  const response = await fetch(new URL('assets-lock.json', base), { redirect: 'error' });
  if (!response.ok) throw new Error('Model manifest unavailable');
  const { files, assetVersion } = await response.json();
  if (assetVersion !== 'v1' || !Array.isArray(files) || files.length !== 16) throw new Error('Invalid model manifest');
  const cache = await caches.open(MODEL_CACHE);
  for (const [index, file] of files.entries()) {
    if (!/^[a-z0-9.-]+$/i.test(file.file) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('Invalid model entry');
    const url = new URL(`assets/v1/${file.file}`, base);
    if (!await cache.match(url)) {
      const result = await fetch(url, { redirect: 'error', cache: 'no-store', headers: { 'X-Fudoki-Model-Install': '1' } });
      if (!result.ok) throw new Error('Model unavailable');
      const data = await result.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      if (data.byteLength !== file.bytes || [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('') !== file.sha256) throw new Error('Model checksum mismatch');
      const headers = new Headers({ 'Content-Type': file.file.endsWith('.js') ? 'text/javascript' : file.file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' });
      await cache.put(url, new Response(data, { headers }));
    }
    onProgress(index + 1, files.length);
  }
  // A model install must work on the next offline visit, even without the base PWA pack.
  for (const filename of ['install.mjs', 'translator.mjs', 'translator.worker.js']) {
    const url = new URL(filename, base);
    const module = await fetch(url, { redirect: 'error', cache: 'no-store', headers: { 'X-Fudoki-Model-Install': '1' } });
    if (!module.ok) throw new Error('Model module unavailable');
    await cache.put(url, module);
  }
  await cache.put(new URL('installed-v1', base), new Response('ok'));
}

export async function isModelPackInstalled() {
  return Boolean(await caches.match(new URL('installed-v1', base), { cacheName: MODEL_CACHE }));
}
