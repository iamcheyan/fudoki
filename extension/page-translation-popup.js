// SPDX-License-Identifier: MIT
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const toggle = document.querySelector('#page-translation-toggle');
  const summary = document.querySelector('#page-translation-summary');
  const notice = document.querySelector('#page-translation-status');
  let tab, state;
  const send = action => api.runtime.sendMessage({ type: `fudoki:page-translation:${action}`, tabId: tab.id, url: tab.url });

  function render() {
    toggle.textContent = state.active ? '原文だけを表示' : 'ページを翻訳';
    toggle.disabled = state.provider === 'off' && !state.active;
    const destination = { openai: '表示した段落を OpenAI に送信します。', ollama: '表示した段落をこの端末の Ollama に送信します。' };
    summary.textContent = destination[state.provider] || '翻訳設定でサービスを有効にしてください。';
  }
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    notice.textContent = '';
    try {
      const result = await send('toggle');
      if (!result?.ok) { notice.textContent = result?.error || 'ページ翻訳を切り替えられませんでした。'; return; }
      state.active = result.active;
      notice.textContent = state.active ? 'ページに戻ると、表示中の段落から翻訳します。' : '原文表示に戻しました。';
    } catch { notice.textContent = 'ページ翻訳を切り替えられませんでした。'; }
    finally { render(); }
  });
  (async () => {
    [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (!/^https?:\/\//.test(tab?.url ?? '')) {
      summary.textContent = 'このページでは翻訳を利用できません。';
      return;
    }
    state = await send('status');
    if (!state?.ok) throw new Error();
    render();
  })().catch(() => { summary.textContent = 'ページ翻訳の設定を読み込めませんでした。'; });
})();
