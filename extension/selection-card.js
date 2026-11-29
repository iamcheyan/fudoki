(() => {
  if (globalThis.fudokiLoaded || window !== window.top) return;
  globalThis.fudokiLoaded = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const key = 'fudoki:sites', site = `${location.protocol}//${location.hostname}/*`;
  const preferences = globalThis.FudokiCardPreferences;
  let display = preferences.defaults, preferencesChanged = false, renderReading;
  let enabled = false, changed = false, host, timer, placeCard, lastReading;
  function close() { host?.remove(); host = null; placeCard = null; renderReading = null; }
  const gap = 10;
  const panelStyles = new CSSStyleSheet();
  panelStyles.replaceSync(`
    article{box-sizing:border-box;display:flex;flex-direction:column;max-height:var(--available);
      --bg:#faf9f6;--ink:#272522;--muted:#625e57;--rule:#dedbd4;--button:#eeece6;
      background:var(--bg);color:var(--ink);color-scheme:light dark;border:1px solid var(--rule);
      border-radius:8px;box-shadow:0 6px 24px #0003;overflow:hidden;
      font:var(--card-size, 12pt)/1.55 system-ui,sans-serif;text-align:start;
      letter-spacing:normal;word-spacing:normal;text-indent:0;text-transform:none;
      direction:ltr;writing-mode:horizontal-tb;font-variant:normal;font-feature-settings:normal}
    @media(prefers-color-scheme:dark){article{--bg:#171716;--ink:#f4f0e9;--muted:#c1bbb0;--rule:#41403d;--button:#2b2a27}}
    header{display:flex;flex:0 0 auto;align-items:center;justify-content:flex-end;gap:2px;padding:4px 6px 0}
    .status{color:var(--muted);font:inherit;padding:0 10px 6px}
    .status:empty{display:none}
    button{display:grid;place-items:center;width:32px;height:32px;padding:0;cursor:pointer;
      color:inherit;background:transparent;border:0;border-radius:4px}
    button:hover{background:var(--button)} button:disabled{cursor:default;opacity:.55}
    button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
    button svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7;
      stroke-linecap:round;stroke-linejoin:round}
    .reading{min-height:0;overflow:auto;overscroll-behavior:contain;padding:8px 10px;
      white-space:normal;overflow-wrap:anywhere;line-break:strict}
    .word{display:inline-block;max-width:100%;vertical-align:baseline}
    .annotation{color:var(--muted);font:inherit}
    ruby{ruby-position:over;ruby-align:center}
    rt{color:var(--muted);font-size:.7em;line-height:1.2;text-align:center}
  `);
  function update(sites) { enabled = Array.isArray(sites) && sites.includes(site); if (!enabled) { lastReading = undefined; close(); } }
  function updateDisplay(value) { display = preferences.normalize(value); renderReading?.(); }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[key]) { changed = true; update(changes[key].newValue); }
    if (changes[preferences.key]) { preferencesChanged = true; updateDisplay(changes[preferences.key].newValue); }
  });
  api.storage.local.get([key, preferences.key]).then((data) => {
    if (!changed) update(data[key]);
    if (!preferencesChanged) updateDisplay(data[preferences.key]);
  }).catch(() => {});
  const editable = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
  function element(tag, text) { const el = document.createElement(tag); if (text) el.textContent = text; return el; }
  function iconButton(label, path) {
    const button = element('button'); button.type = 'button'; button.title = label;
    button.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    shape.setAttribute('d', path); svg.append(shape); button.append(svg);
    return button;
  }
  // Reuse the last selection in this page, including a request still in flight.
  // Nothing is persisted, and a failed request can be retried.
  function getReading(text) {
    if (lastReading?.text === text) return lastReading.promise;
    const request = { text };
    lastReading = request;
    const forget = () => { if (lastReading === request) lastReading = undefined; };
    request.promise = (async () => {
      try {
        const result = await api.runtime.sendMessage({ type:'fudoki:reading', text });
        if (!result?.ok) forget();
        return result;
      } catch (error) { forget(); throw error; }
    })();
    return request.promise;
  }
  // Normalize display only. The selected string, including line breaks, is still saved as-is.
  function populate(reading, text, tokens) {
    const output = document.createDocumentFragment();
    const append = (item) => { if (output.childNodes.length) output.append(' '); output.append(item); };
    const appendPlain = (part) => { for (const piece of part.trim().split(/\s+/u)) if (piece) append(piece); };
    let cursor = 0;
    for (const { surface, start, reading: kana, pos, romaji } of tokens) {
      if (!surface || start < cursor || !text.startsWith(surface, start)) continue;
      appendPlain(text.slice(cursor, start)); cursor = start + surface.length;
      if (/\s/u.test(surface) || /^[\p{P}\p{S}]+$/u.test(surface)) { appendPlain(surface); continue; }
      const word = element('span'); word.className = 'word';
      const furigana = display.kana && kana !== surface ? kana : '';
      const above = furigana && display.kanaPosition === 'above';
      if (above) {
        const ruby = element('ruby');
        ruby.append(element('span', surface), element('rt', furigana));
        word.append(ruby);
      } else word.textContent = surface;
      const labels = [!above && furigana, display.pos && pos, display.romaji && romaji].filter(Boolean);
      const annotation = labels.length ? `（${labels.join(' ')}）` : '';
      if (annotation) {
        const details = element('span', annotation); details.className = 'annotation'; word.append(details);
      }
      append(word);
    }
    appendPlain(text.slice(cursor));
    reading.replaceChildren(output);
  }
  function show() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || editable(document.activeElement) || editable(selection.anchorNode) || editable(selection.focusNode)) return;
    const text = selection.toString().trim();
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return;
    close();
    const range = selection.getRangeAt(0).cloneRange();
    const card = host = element('div'); card.id = 'fudoki-selection-card';
    Object.assign(card.style, { all:'initial', position:'fixed', zIndex:'2147483647', display:'block' });
    const shadow = card.attachShadow({mode:'closed'});
    shadow.adoptedStyleSheets = [panelStyles];
    // Keep pointer interaction with controls from clearing the page's native selection.
    shadow.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
    const article = element('article'); article.lang = 'ja'; article.setAttribute('aria-label','Fudoki の選択テキスト解析');
    const header = element('header');
    const notebook = iconButton('記事一覧を開く','M6 3h13a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v18M11 8h5m-5 4h5');
    const save = iconButton('お気に入りに保存して開く','m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z');
    const dismiss = iconButton('閉じる','m6 6 12 12M18 6 6 18');
    const reading = element('div');
    reading.className = 'reading'; reading.tabIndex = 0;
    reading.setAttribute('aria-label','選択したテキストの解析結果'); reading.setAttribute('aria-live','polite');
    const status = element('small'); status.className = 'status'; status.setAttribute('role','status');
    const analysisError = element('small'); analysisError.className = 'status'; analysisError.setAttribute('role','status');
    dismiss.addEventListener('click',close);
    let savedId, busy = false;
    function openOnClick(button, action, fallback) {
      button.addEventListener('click', async (event) => {
        if (!event.isTrusted || busy || button.disabled) return;
        busy = true; button.disabled = true; status.textContent = '';
        try {
          await action();
          if (host === card) close();
        } catch (error) {
          status.textContent = error?.message || fallback;
          if (host === card) placeCard?.();
        } finally { busy = false; button.disabled = false; }
      });
    }
    async function openLibrary(id) {
      const result = await api.runtime.sendMessage({ type:'fudoki:open-library', id });
      if (!result?.ok) throw new Error(id ? '記事を開けませんでした。' : '記事一覧を開けませんでした。');
    }
    openOnClick(notebook, () => openLibrary(), '記事一覧を開けませんでした。');
    openOnClick(save, async () => {
      if (!savedId) {
        const result = await api.runtime.sendMessage({ type:'fudoki:save', text, favorite:true });
        if (!result?.ok) throw new Error(result?.error || '記事を保存できませんでした。');
        savedId = result.id;
      }
      await openLibrary(savedId);
    }, 'お気に入りを開けませんでした。');
    header.append(notebook,save,dismiss); article.append(header,reading,analysisError,status); shadow.append(article);
    document.documentElement.append(card);
    placeCard = () => {
      const rect = range.getBoundingClientRect();
      const {clientWidth: width, clientHeight: height} = document.documentElement;
      if (!range.startContainer.isConnected || rect.bottom <= 0 || rect.top >= height) { close(); return; }
      const below = height - rect.bottom - 2 * gap;
      const above = rect.top - 2 * gap;
      const cardWidth = Math.min(width - 2 * gap, 760, Math.max(300, rect.width));
      const left = Math.max(gap, Math.min(rect.left, width - cardWidth - gap));
      const limit = Math.max(0, Math.min(480, height - 2 * gap, Math.ceil(height * .55)));
      card.style.width = `${Math.max(0,cardWidth)}px`;
      card.style.left = `${left}px`;
      card.style.setProperty('--available', `${limit}px`);
      const desired = card.getBoundingClientRect().height;
      const useBelow = below >= desired || below >= above;
      const room = useBelow ? below : above;
      if (room >= 100 || room >= desired) {
        card.style.setProperty('--available', `${Math.min(limit,room)}px`);
        card.style.top = `${useBelow ? rect.bottom + gap : rect.top - gap - card.getBoundingClientRect().height}px`;
      } else {
        // An almost full-screen selection leaves no usable outside slot.
        card.style.top = `${useBelow ? height - gap - desired : gap}px`;
      }
    };
    if (text.length > 12000) {
      reading.textContent = '日本語のテキストを12,000文字以内で選択してください。';
      save.disabled = true;
      placeCard();
      return;
    }
    // Make the selection readable immediately, without a loading placeholder.
    reading.textContent = text.replace(/\s+/gu, ' ');
    let tokens;
    renderReading = () => {
      article.style.setProperty('--card-size', `${display.fontSize}pt`);
      if (tokens) populate(reading, text, tokens);
      placeCard?.();
    };
    renderReading();
    function showAnalysisError(message) {
      if (host !== card) return;
      analysisError.textContent = message;
      placeCard?.();
    }
    getReading(text).then((result) => {
      if (host !== card) return;
      if (!result?.ok) { showAnalysisError(result?.error || 'テキストを解析できませんでした。'); return; }
      tokens = result.tokens;
      renderReading();
    }).catch(() => showAnalysisError('テキストを解析できませんでした。ページを再読み込みしてください。'));
  }
  function schedule(event) {
    if (!event.isTrusted || !enabled || event.composedPath().includes(host) || editable(event.target)) return;
    if (event.type === 'pointerup' ? event.button !== 0 : !event.shiftKey && event.key !== 'Shift') return;
    // Let the browser finish updating the selection, without a fixed delay.
    clearTimeout(timer); timer = setTimeout(() => { if (enabled) show(); }, 0);
  }
  window.addEventListener('resize', () => placeCard?.());
  window.addEventListener('scroll', (event) => { if (host && !event.composedPath().includes(host)) placeCard?.(); }, {capture:true, passive:true});
  document.addEventListener('pointerup',schedule,true);
  document.addEventListener('keyup',schedule,true);
  document.addEventListener('keydown',(event) => { if (event.isTrusted && event.key === 'Escape') { clearTimeout(timer); close(); } },true);
  document.addEventListener('pointerdown',(event) => { if (event.isTrusted && host && event.button === 0 && !event.composedPath().includes(host)) close(); },true);
  api.runtime.onMessage.addListener((message) => { if (message?.type === 'fudoki:show-selection') show(); });
})();
