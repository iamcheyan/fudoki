(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  let opening, tail = Promise.resolve();

  async function run(source, target, text) {
    const { createTranslator } = await import(api.runtime.getURL('static/libs/bergamot/translator.mjs'));
    const translator = createTranslator({ source, target });
    try { return await translator.translate(text); }
    finally { translator.close(); }
  }

  function runSerially({ source, target, text }) {
    const job = tail.then(() => run(source, target, text));
    tail = job.catch(() => {});
    return job.then(translation => ({ ok:true, translation }), () => ({ ok:false }));
  }

  if (location.pathname === '/extension/selection-translation.html') {
    api.runtime.onMessage.addListener((message, sender, respond) => {
      if (message?.type !== 'fudoki:selection-worker' || sender.id !== api.runtime.id || sender.tab) return false;
      runSerially(message).then(respond);
      return true;
    });
    return;
  }

  globalThis.FudokiSelectionTranslate = async (source, target, text) => {
    if (!api.offscreen) return runSerially({ source, target, text });
    opening ??= (async () => {
      const path = 'extension/selection-translation.html';
      const existing = await api.runtime.getContexts({ contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[api.runtime.getURL(path)] });
      if (!existing.length) await api.offscreen.createDocument({ url:path, reasons:['WORKERS'], justification:'Translate selected text locally using a WebAssembly worker.' });
    })().finally(() => { opening = undefined; });
    await opening;
    return api.runtime.sendMessage({ type:'fudoki:selection-worker', source, target, text });
  };
})();
