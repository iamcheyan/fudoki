// SPDX-License-Identifier: MIT
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const prefix = 'fudoki:page-translation:';
  const pageUrl = () => location.href.split('#')[0];
  if (globalThis.fudokiPageTranslationInstalled) return pageUrl();
  globalThis.fudokiPageTranslationInstalled = true;
  const excluded = 'form, input, textarea, select, button, [contenteditable], [role="textbox"], [role="dialog"], dialog, script, style, template, noscript, pre, code, [hidden], [inert], [aria-hidden="true"], [translate="no"]';
  let active;

  function visible(element, allowContents = false) {
    if (!element.isConnected || element.closest(excluded)) return false;
    const style = getComputedStyle(element);
    if (style.visibility !== 'visible') return false;
    // display:contents can expose visible child text without a box of its own.
    if (style.display !== 'contents' && element.checkVisibility) {
      return element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
    }
    if (style.display === 'contents' && !allowContents) return false;
    for (let node = element; node; node = node.parentElement) {
      const computed = getComputedStyle(node);
      if (computed.opacity === '0' || computed.display === 'none' || computed.contentVisibility === 'hidden') return false;
    }
    return true;
  }
  function paragraphText(paragraph, max) {
    if (!visible(paragraph)) return '';
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (!visible(node, true)) return NodeFilter.FILTER_REJECT;
        return node.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const part = node.nodeType === Node.TEXT_NODE ? node.textContent : '\n';
      if (text.length + part.length > max) return '';
      text += part;
    }
    text = text.trim();
    return /\p{L}/u.test(text) ? text : '';
  }
  function inViewport(paragraph) {
    const rect = paragraph.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
      rect.top < document.documentElement.clientHeight && rect.left < document.documentElement.clientWidth;
  }
  function removeTranslations(token) {
    if (!active || (token && active.token !== token)) return;
    active.observer.disconnect();
    for (const node of active.added) node.remove();
    active = undefined;
  }
  function leavePage() {
    if (!active) return;
    const { token } = active;
    removeTranslations(token);
    void api.runtime.sendMessage({ type: `${prefix}cancel`, token }).catch(() => {});
  }
  function status(run, text) {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:auto 1rem 1rem auto;max-width:min(25rem,calc(100vw - 2rem));z-index:2147483647';
    const label = document.createElement('div');
    label.style.cssText = 'font:14px/1.5 system-ui;padding:.65rem .85rem;border-radius:8px;background:#173c36;color:white;overflow-wrap:anywhere';
    label.setAttribute('role', 'status');
    label.textContent = text;
    host.attachShadow({ mode: 'closed' }).append(label);
    document.documentElement.append(host);
    run.added.add(host);
  }
  async function translateVisible(run) {
    if (active !== run || run.busy || run.finished || document.hidden) return;
    if (pageUrl() !== run.url) { leavePage(); return; }
    run.busy = true;
    try {
      while (active === run && !document.hidden && pageUrl() === run.url && run.ready.size) {
        const [paragraph] = [...run.ready].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        run.ready.delete(paragraph);
        if (!inViewport(paragraph)) continue;
        const text = paragraphText(paragraph, run.limits.chars);
        if (!text) continue;
        run.observer.unobserve(paragraph);
        const result = await api.runtime.sendMessage({ type: `${prefix}translate`, token: run.token, text }).catch(() => null);
        if (active !== run) return;
        if (pageUrl() !== run.url) { leavePage(); return; }
        if (!result?.ok) {
          run.finished = true;
          run.observer.disconnect();
          status(run, result?.error || 'ページ翻訳を完了できませんでした。');
          return;
        }
        if (paragraphText(paragraph, run.limits.chars) === text) {
          const translation = document.createElement('div');
          translation.dataset.fudokiPageTranslation = '';
          translation.lang = run.target;
          translation.dir = 'auto';
          translation.style.cssText = 'margin-block:.4em 1em;padding-inline-start:.7em;border-inline-start:2px solid currentColor;white-space:pre-wrap;overflow-wrap:anywhere';
          translation.textContent = result.text;
          paragraph.after(translation);
          run.added.add(translation);
        }
        if (++run.count >= run.limits.paragraphs) {
          run.finished = true;
          run.observer.disconnect();
          status(run, '翻訳できる段落数の上限に達しました。');
          return;
        }
        // Let layout and intersection entries update after inserting a translation.
        if (!document.hidden) await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      }
    } finally { run.busy = false; }
  }
  function start(message) {
    if (pageUrl() !== message.url || !document.body) return false;
    removeTranslations();
    const run = { ...message, count: 0, busy: false, finished: false, added: new Set(), ready: new Set() };
    run.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio > 0) run.ready.add(entry.target);
        else run.ready.delete(entry.target);
      }
      void translateVisible(run);
    });
    active = run;
    // Limit discovery to a bounded snapshot of ordinary top-level paragraphs.
    const paragraphs = document.getElementsByTagName('p');
    let observed = 0;
    for (let i = 0; i < Math.min(paragraphs.length, 4000); i++) {
      if (paragraphs[i].closest(excluded)) continue;
      run.observer.observe(paragraphs[i]);
      observed++;
    }
    if (!observed) status(run, '翻訳できる段落が見つかりませんでした。');
    return true;
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== api.runtime.id || sender.tab) return false;
    if (message?.type === `${prefix}start`) respond({ ok: start(message) });
    if (message?.type === `${prefix}stop`) { removeTranslations(message.token); respond({ ok: true }); }
    return false;
  });
  document.addEventListener('visibilitychange', () => { if (active) void translateVisible(active); });
  addEventListener('pagehide', leavePage);
  addEventListener('popstate', () => { if (active && pageUrl() !== active.url) leavePage(); });
  return pageUrl();
})();
