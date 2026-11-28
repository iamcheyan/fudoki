(() => {
  const state = window.parent !== window && window.parent.fudokiReaderSnapshot?.();
  if (!state) { location.replace('../'); return; }
  let docs = state.docs;
  const forward = () => window.parent.fudokiReaderLock?.();
  window.FudokiExtensionLibrary = {
    readOnly: true,
    ready: Promise.resolve(),
    get: () => structuredClone(docs),
    save: () => Promise.resolve(),
    onChange: () => {},
    settings: state.settings,
    clear() {
      docs = [];
      forward();
    }
  };
  window.addEventListener('pagehide', () => window.speechSynthesis?.cancel());
})();
