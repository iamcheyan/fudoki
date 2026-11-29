(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { key, min, max, defaults, normalize } = globalThis.FudokiCardPreferences;
  const buttons = [...document.querySelectorAll('[data-option]')];
  const kanaChoices = [...document.querySelectorAll('[data-kana-position]')];
  const size = document.querySelector('#size');
  const smaller = document.querySelector('#smaller'), larger = document.querySelector('#larger');
  const status = document.querySelector('#status');
  let state = defaults, busy = true, revision = 0;
  function render() {
    size.textContent = `${state.fontSize} pt`;
    smaller.disabled = busy || state.fontSize <= min;
    larger.disabled = busy || state.fontSize >= max;
    for (const button of buttons) {
      button.disabled = busy;
      button.setAttribute('aria-checked', String(state[button.dataset.option]));
    }
    for (const button of kanaChoices) {
      button.disabled = busy || !state.kana;
      button.setAttribute('aria-pressed', String(state.kanaPosition === button.dataset.kanaPosition));
    }
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    revision++;
    state = normalize(changes[key].newValue);
    render();
  });
  api.storage.local.get(key).then((stored) => {
    if (!revision) state = normalize(stored[key]);
    busy = false;
    render();
  }).catch(() => { status.textContent = '設定を読み込めませんでした。ページを再読み込みしてください。'; });
  async function save(change) {
    if (busy) return;
    const next = normalize({ ...state, ...change }), before = revision;
    busy = true;
    status.textContent = '';
    render();
    try {
      await api.storage.local.set({ [key]: next });
      if (revision === before) state = next;
    } catch {
      status.textContent = '設定を保存できませんでした。';
    } finally {
      busy = false;
      render();
    }
  }
  smaller.addEventListener('click', () => save({ fontSize: state.fontSize - 1 }));
  larger.addEventListener('click', () => save({ fontSize: state.fontSize + 1 }));
  for (const button of buttons) button.addEventListener('click', () => save({ [button.dataset.option]: !state[button.dataset.option] }));
  for (const button of kanaChoices) button.addEventListener('click', () => {
    const kanaPosition = button.dataset.kanaPosition;
    if (kanaPosition !== state.kanaPosition) save({ kanaPosition });
  });
})();
