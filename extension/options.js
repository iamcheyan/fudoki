(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { key, min, max, defaults, normalize } = globalThis.FudokiCardPreferences;
  const buttons = [...document.querySelectorAll('[data-option]')];
  const selectionModes = [...document.querySelectorAll('[data-selection-mode]')];
  const kanaScripts = [...document.querySelectorAll('[data-kana-script]')];
  const directions = [...document.querySelectorAll('[data-translation-direction]')];
  const automaticTargets = [...document.querySelectorAll('[data-auto-target]')];
  const size = document.querySelector('#size');
  const opacity = document.querySelector('#opacity'), opacityValue = document.querySelector('#opacity-value');
  const smaller = document.querySelector('#smaller'), larger = document.querySelector('#larger');
  const status = document.querySelector('#status');
  let state = defaults, busy = true, revision = 0;
  function render() {
    size.textContent = `${state.fontSize} pt`;
    opacity.value = String(state.opacity);
    opacityValue.textContent = `${state.opacity}%`;
    opacity.disabled = busy;
    smaller.disabled = busy || state.fontSize <= min;
    larger.disabled = busy || state.fontSize >= max;
    for (const button of buttons) {
      button.disabled = busy;
      button.setAttribute('aria-checked', String(state[button.dataset.option]));
    }
    for (const checkbox of automaticTargets) {
      checkbox.disabled = busy;
      checkbox.checked = state.automaticEnglishTargets.includes(checkbox.dataset.autoTarget);
    }
    for (const button of directions) {
      button.disabled = busy;
      button.setAttribute('aria-checked', String(state.translationDirections.includes(button.dataset.translationDirection)));
    }
    for (const button of kanaScripts) {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(state.kanaScript === button.dataset.kanaScript));
    }
    for (const button of selectionModes) {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(state.selectionMode === button.dataset.selectionMode));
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
  opacity.addEventListener('input', () => { opacityValue.textContent = `${opacity.value}%`; });
  opacity.addEventListener('change', () => save({ opacity: Number(opacity.value) }));
  smaller.addEventListener('click', () => save({ fontSize: state.fontSize - 1 }));
  larger.addEventListener('click', () => save({ fontSize: state.fontSize + 1 }));
  for (const button of buttons) button.addEventListener('click', () => {
    const option = button.dataset.option;
    if (option !== 'youdaoOnline' || state.youdaoOnline || !api.runtime.getBrowserInfo) {
      void save({ [option]:!state[option] });
      return;
    }
    busy = true;
    render();
    const notice = document.querySelector('#youdao-status');
    notice.textContent = '';
    const permissionRequest = api.runtime.getBrowserInfo
      ? api.permissions.request({ data_collection:['websiteContent'] })
      : api.permissions.request({ origins:['https://dict.youdao.com/*', 'https://m.youdao.com/*'] });
    permissionRequest.then(granted => {
      busy = false;
      if (granted) return save({ youdaoOnline:true });
      notice.textContent = '選択テキストの送信が許可されませんでした。';
      render();
    }).catch(() => {
      busy = false;
      notice.textContent = 'オンライン利用の許可を確認できませんでした。';
      render();
    });
  });
  for (const button of kanaScripts) button.addEventListener('click', () => {
    if (button.dataset.kanaScript !== state.kanaScript) void save({ kanaScript:button.dataset.kanaScript });
  });
  for (const checkbox of automaticTargets) checkbox.addEventListener('change', () => {
    void save({ automaticEnglishTargets: automaticTargets.filter(input => input.checked).map(input => input.dataset.autoTarget) });
  });
  for (const button of directions) button.addEventListener('click', () => {
    const direction = button.dataset.translationDirection;
    const enabled = state.translationDirections;
    save({ translationDirections: enabled.includes(direction) ? enabled.filter(item => item !== direction) : [...enabled, direction] });
  });
  for (const button of selectionModes) button.addEventListener('click', () => {
    if (button.dataset.selectionMode !== state.selectionMode) save({ selectionMode: button.dataset.selectionMode });
  });
})();
