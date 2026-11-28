(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const key = 'fudoki:texts';
  let docs = [];
  let pending = 0;
  const callbacks = [];
  const read = async () => (await api.storage.local.get(key))[key] ?? [];
  const bridge = globalThis.FudokiExtensionLibrary = {
    ready: read().then((latest) => { docs = latest; }),
    get: () => structuredClone(docs),
    onChange: (fn) => callbacks.push(fn),
    save(next) {
      const previous = new Map(docs.map((doc) => [doc.id, doc]));
      const ids = new Set(next.map((doc) => doc.id));
      const changed = next.filter((doc) => JSON.stringify(doc) !== JSON.stringify(previous.get(doc.id)));
      const removed = new Set([...previous.keys()].filter((id) => !ids.has(id)));
      docs = structuredClone(next);
      pending++;
      return navigator.locks.request('fudoki:articles', async () => {
        const latest = new Map((await read()).map((doc) => [doc.id, doc]));
        for (const id of removed) latest.delete(id);
        for (const doc of changed) latest.set(doc.id, doc);
        await api.storage.local.set({ [key]: [...latest.values()] });
      }).finally(async () => {
        if (--pending === 0) await refresh();
      });
    }
  };
  async function refresh() {
    const latest = await read();
    if (pending) return;
    docs = latest;
    for (const fn of callbacks) fn();
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key] && !pending) bridge.ready.then(refresh).catch(console.error);
  });
})();
