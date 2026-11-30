(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { key, min, max, defaults, normalize } = globalThis.FudokiCardPreferences;
  const buttons = [...document.querySelectorAll('[data-option]')];
  const selectionModes = [...document.querySelectorAll('[data-selection-mode]')];
  const placements = [
    ['kana', 'kanaPosition', '[data-kana-position]'],
    ['romaji', 'romajiPosition', '[data-romaji-position]']
  ].map(([toggle, key, selector]) => ({ toggle, key, choices: [...document.querySelectorAll(selector)] }));
  const size = document.querySelector('#size');
  const smaller = document.querySelector('#smaller'), larger = document.querySelector('#larger');
  const status = document.querySelector('#status');
  const translationPermission = document.querySelector('#translation-permission');
  const translationStatus = document.querySelector('#translation-status');
  const translateOrigin = 'https://translate.googleapis.com/*';
  let state = defaults, busy = true, revision = 0, translationEnabled = false;
  async function updateTranslationPermission() {
    translationEnabled = await api.permissions.contains({ origins:[translateOrigin] }).catch(() => false);
    translationPermission.textContent = translationEnabled ? 'オンライン翻訳を無効にする' : '翻訳を有効にする';
    translationStatus.textContent = translationEnabled ? '有効です。翻訳を実行したときだけ選択テキストを送信します。' : '無効です。日英の辞書検索はオフラインで使えます。';
  }
  translationPermission.addEventListener('click', async () => {
    translationPermission.disabled = true;
    try {
      if (translationEnabled) await api.permissions.remove({ origins:[translateOrigin] });
      else if (!await api.permissions.request({ origins:[translateOrigin] })) translationStatus.textContent = '権限が許可されませんでした。';
      await updateTranslationPermission();
    } catch { translationStatus.textContent = '権限を変更できませんでした。'; }
    finally { translationPermission.disabled = false; }
  });
  api.permissions.onAdded.addListener(updateTranslationPermission);
  api.permissions.onRemoved.addListener(updateTranslationPermission);
  void updateTranslationPermission();
  function render() {
    size.textContent = `${state.fontSize} pt`;
    smaller.disabled = busy || state.fontSize <= min;
    larger.disabled = busy || state.fontSize >= max;
    for (const button of buttons) {
      button.disabled = busy;
      button.setAttribute('aria-checked', String(state[button.dataset.option]));
    }
    for (const button of selectionModes) {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(state.selectionMode === button.dataset.selectionMode));
    }
    for (const { toggle, key, choices } of placements) {
      for (const button of choices) {
        button.disabled = busy || !state[toggle];
        button.setAttribute('aria-pressed', String(state[key] === button.dataset[key]));
      }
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
      status.dataset.state = 'saved';
      status.textContent = '設定を保存しました';
    } catch {
      status.dataset.state = 'error';
      status.textContent = '設定を保存できませんでした。';
    } finally {
      busy = false;
      render();
    }
  }
  smaller.addEventListener('click', () => save({ fontSize: state.fontSize - 1 }));
  larger.addEventListener('click', () => save({ fontSize: state.fontSize + 1 }));
  for (const button of buttons) button.addEventListener('click', () => save({ [button.dataset.option]: !state[button.dataset.option] }));
  for (const button of selectionModes) button.addEventListener('click', () => {
    if (button.dataset.selectionMode !== state.selectionMode) save({ selectionMode: button.dataset.selectionMode });
  });
  for (const { key, choices } of placements) for (const button of choices) {
    button.addEventListener('click', () => {
      if (button.dataset[key] !== state[key]) save({ [key]: button.dataset[key] });
    });
  }
})();
