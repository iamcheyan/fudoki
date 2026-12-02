// SPDX-License-Identifier: MIT
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const send = (action, data) => api.runtime.sendMessage({ type: `fudoki:page-translation:${action}`, ...data });
  const fieldset = document.querySelector('#page-translation-form');
  const fields = document.querySelector('#page-translation-fields');
  const auth = document.querySelector('#page-translation-auth');
  const model = document.querySelector('#page-translation-model');
  const key = document.querySelector('#page-translation-key');
  const notice = document.querySelector('#page-translation-settings-status');
  const providers = [...fieldset.querySelectorAll('[data-page-provider]')];
  const targets = [...fieldset.querySelectorAll('[data-page-target]')];
  const defaults = { openai: 'gpt-4o-mini', ollama: '' };
  let saved, provider, target;

  function render() {
    fields.hidden = provider === 'off';
    auth.hidden = provider !== 'openai';
    for (const button of providers) button.setAttribute('aria-pressed', String(button.dataset.pageProvider === provider));
    for (const button of targets) button.setAttribute('aria-pressed', String(button.dataset.pageTarget === target));
    document.querySelector('#page-translation-privacy').textContent = provider === 'openai'
      ? '表示した段落のテキストを OpenAI に送信します。API の利用料金が発生する場合があります。'
      : 'この端末の 127.0.0.1:11434 で動く Ollama に段落を送信します。インストール済みのローカルモデル名を入力してください。';
    document.querySelector('#page-translation-key-state').textContent = saved.hasKey
      ? 'このセッションにキーを保存済みです。空欄のままで同じキーを使えます。オフにして保存すると削除します。'
      : 'キーはこのブラウザーセッション内でのみ使用します。';
  }
  function load(state) {
    saved = state;
    ({ provider, target } = state);
    model.value = state.model;
    render();
  }
  for (const button of providers) button.addEventListener('click', () => {
    if (provider === button.dataset.pageProvider) return;
    provider = button.dataset.pageProvider;
    key.value = '';
    model.value = provider === saved.provider ? saved.model : defaults[provider] || '';
    notice.textContent = '';
    render();
  });
  for (const button of targets) button.addEventListener('click', () => { target = button.dataset.pageTarget; render(); });
  document.querySelector('#page-translation-save').addEventListener('click', async () => {
    fieldset.disabled = true;
    notice.textContent = '';
    try {
      // Firefox requires a separate opt-in for sending website text to OpenAI.
      if (provider === 'openai' && api.runtime.getBrowserInfo &&
          !await api.permissions.request({ data_collection: ['websiteContent'] })) {
        notice.textContent = 'ウェブページのテキスト送信が許可されませんでした。';
        return;
      }
      const result = await send('settings-save', { provider, target, model: model.value, apiKey: provider === 'openai' ? key.value : '' });
      if (!result?.ok) { notice.textContent = result?.error || '翻訳設定を保存できませんでした。'; return; }
      load(result);
      notice.textContent = 'このセッションに保存しました。';
    } catch { notice.textContent = '翻訳設定を保存できませんでした。'; }
    finally { key.value = ''; fieldset.disabled = false; }
  });
  send('settings-get').then(result => {
    if (!result?.ok) throw new Error();
    load(result);
    fieldset.disabled = false;
  }).catch(() => { notice.textContent = 'このブラウザーではページ翻訳のセッション設定を開けません。'; });
})();
