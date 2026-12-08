# Optional local Bergamot translation

Real CPU/WASM inference in a dedicated browser worker. Four Mozilla model packs support all six directed routes among `ja`, `en`, and `zh`; `ja↔zh` pivots through English. No translation API, language detection, or phrase lookup is built into this module. The workspace uses it on phrasebook misses after an explicit model install in Settings, or when built into an extension with `--with-models`. Published extension packages include the models for selection cards. Chromium runs the model worker in an offscreen extension document.

## Reproduce

From the repo root (Python 3.11+ and Node 22+ with Chrome/Chromium):

```sh
python3 tools/install-bergamot-assets.py
python3 tools/install-bergamot-assets.py --check
node tools/test-bergamot-chromium.mjs  # CHROME_BIN=/path/to/chromium if needed
```

The installer fetches 16 files, verifies size and SHA-256 against [`assets-lock.json`](assets-lock.json), and installs in the Git-ignored `assets/v1/` folder. Full install: **127,084,622 bytes (~121 MiB)**. Each direct route fetches only its own pack (~23–35 MiB) and the ~5 MiB shared runtime; pivot routes fetch two packs. The browser test serves the folder on loopback only under a same-origin CSP and tests real translations in all six directions. It requires the asset install, not an internet connection.

## App handoff

```js
const { createTranslator } = await import('./static/libs/bergamot/translator.mjs');
const engine = createTranslator({ source: 'ja', target: 'en' });
try {
  const text = await engine.translate('来週、図書館で新しい本を借ります。');
  console.log(text); // Plain text, not HTML.
} finally {
  engine.close();
}
```

- Supply explicit language codes. Reuse a worker for repeated requests on one route; close it when changing routes or disabling translation. A worker starts with a 234,291,200-byte (~223 MiB) WASM heap; avoid keeping several live. Inputs are nonblank strings, up to 4,000 UTF-16 code units. Render results as text.
- The web installer downloads and verifies files from the same origin; the worker reads them from the offline cache. The packaged extension reads the files from its own bundle. Only the worker receives the input; asset requests never carry text. If translation fails or is unavailable, the caller may use the existing phrase layer, explicitly labeled as such. No automatic network fallback. A failed worker must be recreated to retry.
- To ship the opt-in feature, serve or package the installed assets plus these JS files under the same relative paths. Serve `.gz` as raw gzip bytes, **not** with `Content-Encoding: gzip` (the worker decompresses them). If using a restrictive CSP, allow the same-origin worker, scripts and fetches and `script-src 'wasm-unsafe-eval'`. Install the base PWA pack separately if you want to start the whole workspace offline. The Chromium model-enabled extension was tested; Safari and real low-memory/mobile devices were not.

## Provenance and license

- **Weights, vocabularies and shortlists: MPL-2.0.** Mozilla's [pinned Firefox Translations README](https://github.com/mozilla/translations/blob/69c16b73f5e907466799d79e14b8df2241479c41/README.md#firefox-translations) explicitly licenses the hosted model files. The artifact URLs come from the [Mozilla model registry](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json); exact bytes are pinned in the lock, not resolved from the live registry at install time. `ja→en` and `zh→en` use the smaller `tiny` variants, not the Firefox release selections; `en→ja` and `en→zh` use the `base-memory` releases.
- **Runtime: MPL-2.0.** The [Firefox vendored glue and source metadata](https://github.com/mozilla-firefox/firefox/tree/2c8de06acae0a9edcbd1e0e49f951a0cbfe427a2/toolkit/components/translations/bergamot-translator) match the official [Remote Settings WASM record](https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-wasm/records/4fd32605-9889-4dd9-9fc7-577ad1136746), version `3.0` / Bergamot `v0.6.0+1de4a085d`. [Corresponding inference source and build scripts](https://github.com/mozilla/translations/tree/1de4a085d3a7afb625c51a60aabb5ad298e4059f/inference). No npm Bergamot runtime is used.
- Include [`LICENSE-MPL-2.0`](LICENSE-MPL-2.0) and the upstream notices/source links when distributing the Mozilla artifacts.
