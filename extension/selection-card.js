(() => {
  if (globalThis.fudokiLoaded || window !== window.top) return;
  globalThis.fudokiLoaded = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const key = 'fudoki:sites', blockedKey = 'fudoki:blockedSites', site = `${location.protocol}//${location.hostname}/*`;
  const preferences = globalThis.FudokiCardPreferences;
  const phrasebook = globalThis.FudokiOfflineTranslation;
  const translationTargets = {
    ja: { label:'日本語', button:'日訳', lang:'ja' },
    en: { label:'英語', button:'英訳', lang:'en' },
    zh: { label:'中国語', button:'中訳', lang:'zh-Hans' }
  };
  let display = preferences.defaults, preferencesChanged = false, renderReading, closeDetails, closeMenu, refreshFavorites, isPinned;
  let enabled = false, changed = false, blockedChanged = false, sitePatterns = [], blockedSites = [], host, toolbarHost, timer, placeCard, placeToolbar, lastReading;
  function close() {
    clearTimeout(timer);
    host?.remove(); toolbarHost?.remove(); host = toolbarHost = null;
    placeCard = placeToolbar = renderReading = closeDetails = closeMenu = refreshFavorites = isPinned = null;
  }
  const gap = 10;
  const copyIconPath = 'M9 9V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-4M6 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z';
  const copiedIconPath = 'm5 13 4 4L19 7';
  // Mirror the relevant design tokens inside each closed shadow root. Host-page
  // styles and CSP must not determine the palette or require a stylesheet fetch.
  const shadowPalette = (root) => `
    ${root}{color-scheme:dark;--surface:#101110;--ink:#f2f3f1;--muted:#a5aaa6;
      --rule:rgba(255,255,255,.1);--button:rgba(255,255,255,.08);--brand:#101110;
      --brand-ink:#f2f3f1;--focus:#d8ddd9;
      --shadow:0 8px 28px rgba(0,0,0,.3),0 1px 4px rgba(0,0,0,.22)}
  `;
  const panelCss = `
    ${shadowPalette('article')}
    article{position:relative;box-sizing:border-box;display:flex;flex-direction:column;max-height:var(--available);
      background:color-mix(in srgb, var(--surface) var(--card-opacity, 94%), transparent);color:var(--ink);border:1px solid var(--rule);
      border-radius:8px;box-shadow:var(--shadow);overflow:hidden;
      font:var(--card-size, 10pt)/1.45 system-ui,sans-serif;text-align:start;
      letter-spacing:normal;word-spacing:normal;text-indent:0;text-transform:none;
      direction:ltr;writing-mode:horizontal-tb;font-variant:normal;font-feature-settings:normal}
    header{display:flex;flex:0 0 auto;align-items:center;justify-content:flex-end;gap:2px;padding:2px 5px}
    article>header{background:var(--surface);color:var(--brand-ink);padding:0px 4px;min-height:22px}
    article>header button:hover:not(:disabled){background:rgba(255,255,255,.16)}
    article>header button:focus-visible{outline-color:currentColor}
    .popup-controls{display:flex;flex:0 0 auto;flex-wrap:wrap;justify-content:flex-end;gap:2px;max-width:100%}
    .menu-anchor{position:relative;flex:0 0 24px;height:22px}
    .menu-anchor>button{width:22px;height:22px}
    .popup-controls button{flex:0 0 24px;height:22px}
    .popup-controls button[aria-pressed=true],.popup-controls button[aria-expanded=true]{background:rgba(255,255,255,.16)}
    .popup-controls .pin[aria-pressed=true] svg{fill:currentColor}
    .popup-menu{position:absolute;z-index:3;top:calc(100% + 2px);right:0;min-width:180px;max-width:min(260px,calc(100vw - 24px));
      max-height:min(40vh,160px);overflow:auto;overscroll-behavior:contain;padding:4px 6px;border:1px solid var(--rule);
      border-radius:6px;background:var(--surface);color:var(--ink);box-shadow:var(--shadow)}
    .popup-menu button{display:block;width:100%;height:auto;min-height:28px;padding:4px 8px;
      font:inherit;font-size:.85em;text-align:start;overflow-wrap:anywhere}
    .status{color:var(--muted);font:inherit;padding:0 10px 6px}
    .status:empty{display:none}
    header button{width:22px;height:22px}
    button{display:grid;place-items:center;width:32px;height:32px;padding:0;cursor:pointer;
      color:inherit;background:transparent;border:0;border-radius:4px}
    button:hover:not(:disabled){background:var(--button)} button:disabled{cursor:default;opacity:.55}
    :focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
    button.word.pos-card:focus-visible{outline-color:currentColor}
    button svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7;
      stroke-linecap:round;stroke-linejoin:round}
    .reading{min-height:0;overflow:auto;overscroll-behavior:contain;padding:6px 8px;
      white-space:normal;overflow-wrap:anywhere;line-break:strict}
    .card-header{flex-wrap:wrap;cursor:grab;touch-action:none;user-select:none}
    article>.card-header{min-height:24px}
    .card-header.is-dragging{cursor:grabbing}
    .drag-handle{flex:1 1 18px;min-width:18px;height:22px;cursor:grab;touch-action:none;user-select:none}
    .drag-handle::after{content:"";display:block;width:30px;height:16px;margin:3px auto;opacity:.7;
      background:radial-gradient(circle,var(--muted) 1px,transparent 1.6px) 0 0/6px 6px}
    .resize-handle{position:absolute;z-index:4;right:1px;bottom:1px;display:block;width:16px;height:16px;padding:0;
      border-radius:0 0 6px 0;background:linear-gradient(135deg,transparent 45%,var(--muted) 46% 52%,transparent 53% 64%,var(--muted) 65% 71%,transparent 72%);
      cursor:nwse-resize;touch-action:none}
    .resize-handle:hover{background-color:var(--button)}
    [hidden]{display:none!important}
    .translation:not(:empty){border-top:1px solid var(--rule);margin-top:8px;padding-top:8px;white-space:pre-wrap}
    .translation>div+div{margin-top:8px}
    .translation-label{color:var(--muted);font-size:.82em;font-weight:650}
    .section-head{display:flex;align-items:center;gap:6px;min-height:26px}
    .section-head .section-label{flex:1 1 auto;min-width:0;margin:0;color:var(--muted);font-size:.78em;font-weight:650}
    .section-copy{flex:0 0 26px;width:26px;height:26px;color:var(--muted)}
    .section-copy:hover:not(:disabled){background:var(--button);color:var(--ink)}
    .section-copy.copied{color:var(--brand)}
    .translate-actions{display:flex;gap:2px}
    .translate-actions button{width:auto;padding-inline:6px;font:600 .72em/1 system-ui,sans-serif;white-space:nowrap}
    .display-controls{display:flex;flex:0 0 auto;align-items:center;gap:5px;margin-inline-end:auto;min-width:0}
    .display-controls .pos-toggle{width:22px;height:22px;color:#fff}
    .display-controls .pos-toggle[aria-pressed=true]{background:rgba(255,255,255,.16);color:#fff}
    .font-size-control{display:flex;align-items:center;gap:3px}
    .font-size-control input{width:72px;height:18px;margin:0;accent-color:#fff;color-scheme:dark;cursor:ew-resize}
    .font-size-control output{min-width:26px;color:var(--brand-ink);font:600 .7em/1 system-ui,sans-serif;text-align:end}
    .lookup-section,.provider{border-top:1px solid var(--rule);margin-top:5px}
    .lookup-heading,.provider>summary{padding:4px 0;color:var(--muted);font-size:.85em;font-weight:650;cursor:pointer}
    .lookup-heading .lookup-status{margin-inline-start:6px;font-weight:400}
    .provider-body{margin:0 0 4px;white-space:pre-wrap}
    .provider-body p{margin:2px 0}
    .provider-pronunciation{color:var(--muted);font-size:.85em}
    .lookup-status{margin:3px 0;color:var(--muted);font-size:.82em}
    .lookup-results{list-style:none;margin:0;padding:0}
    .lookup-entry{padding:5px 0;border-top:1px solid var(--rule)}
    .lookup-entry:first-child{border-top:0}
    .lookup-entry h3{display:inline;margin:0;font-size:1.15em}
    .lookup-reading,.lookup-gloss{margin:0}
    .lookup-reading{display:inline;margin-inline-start:8px}
    .lookup-sense{margin:4px 0;line-height:1.45;font-size:.9em}
    .lookup-sense .lookup-gloss{display:inline}
    .lookup-sense .lookup-pos{display:inline-flex;vertical-align:baseline;margin:0 6px 0 0}
    .lookup-reading,.lookup-source{color:var(--muted);font-size:.82em}
    .lookup-source{margin-top:5px;font-weight:600}
    .lookup-pos{display:flex;gap:4px;flex-wrap:wrap;margin:4px 0}
    .lookup-pos span{font-size:.72em;border-radius:999px;padding:1px 6px;background:var(--button);color:var(--muted)}
    .word-group{display:inline-flex;max-width:100%;flex-direction:column;align-items:center;vertical-align:bottom;margin:0 1px}
    .word-annotations{display:flex;flex-wrap:wrap;justify-content:center;gap:0 .3em;min-height:1.1em;color:var(--muted);font-size:.68em;line-height:1.2;white-space:nowrap}
    .word-annotations:empty{display:none}
    .romaji-label{font:inherit}
    button.word{--pos-color:var(--muted);display:block;width:auto;min-height:0;height:auto;font:inherit;line-height:1.35;padding:2px 5px;
      border:0;border-radius:4px;background:transparent;color:inherit;text-align:center;white-space:nowrap}
    button.word:hover{background:var(--button);text-decoration:underline;text-underline-offset:2px}
    button.english-word{display:inline;width:auto;height:auto;font:inherit;text-decoration:underline;
      text-decoration-color:var(--muted);text-underline-offset:2px}
    button.english-word[aria-expanded=true]{background:var(--button)}
    .word[data-pos=名詞],.english-word[data-pos=名詞]{--pos-color:#397950}
    .word[data-pos=動詞],.english-word[data-pos=動詞]{--pos-color:#3e63a8}
    .word[data-pos=形容詞],.english-word[data-pos=形容詞]{--pos-color:#935b23}
    .word[data-pos=副詞],.english-word[data-pos=副詞]{--pos-color:#76508f}
    .word[data-pos=助詞],.word[data-pos=助動詞],.english-word[data-pos=助詞],.english-word[data-pos=助動詞]{--pos-color:#9b4548}
    .word[data-pos=感動詞],.english-word[data-pos=感動詞]{--pos-color:#806718}
    button.word.pos-card,button.english-word.pos-card{background:var(--pos-color);color:#fff;font-weight:600}
    button.word.pos-card:hover,button.english-word.pos-card:hover{background:var(--pos-color);filter:brightness(1.12);text-decoration:none}
    button.word.pos-card[aria-expanded=true],button.english-word.pos-card[aria-expanded=true]{filter:brightness(1.2)}
    .english-word-group{margin-inline:2px}
    button.favorite[aria-pressed=true] svg{fill:#f2c94c;stroke:#d99b16}
    button.favorite.favorite-pop svg{animation:favorite-pop .48s cubic-bezier(.2,.8,.25,1.3)}
    @keyframes favorite-pop{0%{transform:scale(1) rotate(0)}35%{transform:scale(1.55) rotate(-14deg)}70%{transform:scale(.88) rotate(8deg)}100%{transform:scale(1) rotate(0)}}
    @media(prefers-reduced-motion:reduce){button.favorite.favorite-pop svg{animation:none}}
    .token-detail{position:fixed;z-index:1}
    .token-detail .reading{padding:8px 12px 10px}
    .token-detail h2{font-size:1.1em;line-height:1.45;margin:0 0 5px}
    .token-detail .reverse-entry{border-top:1px solid var(--rule);padding-top:6px;margin-top:6px}
    .token-detail .reverse-entry h3{display:inline;font-size:1em;margin:0}
    .token-detail dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 10px;margin:0 0 8px;font-size:.9em}
    .token-detail dt,.token-detail .source{color:var(--muted)}.token-detail dd{margin:0}
    .token-detail p{margin:4px 0}.token-detail .source,.token-detail .example{font-size:.85em}
    .token-detail .detail-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
    .token-detail .detail-actions button{width:30px;height:30px;min-height:0;padding:0;border:1px solid var(--rule);border-radius:50%}
    .token-detail .detail-actions button:hover{background:var(--button)}
  `;
  let panelStyles;
  try { panelStyles = new CSSStyleSheet(); panelStyles.replaceSync(panelCss); }
  catch { panelStyles = undefined; }
  function update() {
    enabled = !blockedSites.includes(site) && (sitePatterns.includes(site) || sitePatterns.includes('*://*/*'));
    if (!enabled) { lastReading = undefined; close(); }
  }
  function updateDisplay(value) {
    display = preferences.normalize(value);
    if (display.selectionMode === 'off') { close(); return; }
    renderReading?.();
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[key]) { changed = true; sitePatterns = Array.isArray(changes[key].newValue) ? changes[key].newValue : []; update(); }
    if (changes[blockedKey]) { blockedChanged = true; blockedSites = Array.isArray(changes[blockedKey].newValue) ? changes[blockedKey].newValue : []; update(); }
    if (changes[preferences.key]) { preferencesChanged = true; updateDisplay(changes[preferences.key].newValue); }
    if (changes['fudoki:texts']) refreshFavorites?.();
  });
  api.storage.local.get([key, blockedKey, preferences.key]).then((data) => {
    if (!changed) sitePatterns = Array.isArray(data[key]) ? data[key] : [];
    if (!blockedChanged) blockedSites = Array.isArray(data[blockedKey]) ? data[blockedKey] : [];
    update();
    if (!preferencesChanged) updateDisplay(data[preferences.key]);
  }).catch(() => {});
  const editable = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
  function element(tag, text, className) { const el = document.createElement(tag); if (text) el.textContent = text; if (className) el.className = className; return el; }
  function iconButton(label, path) {
    const button = element('button'); button.type = 'button'; button.title = label;
    button.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    shape.setAttribute('d', path); svg.append(shape); button.append(svg);
    return button;
  }
  function popupControls(text, status, { menuId, onClose, closeLabel = '閉じる', onPin, afterOpen, onLayout, isCurrent }) {
    const controls = element('div', '', 'popup-controls');
    controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', 'ポップアップの操作');
    const menu = element('div', '', 'popup-menu'); menu.id = menuId; menu.hidden = true;
    const menuButton = iconButton('メニュー', 'M4 6h16M4 12h16M4 18h16');
    menuButton.setAttribute('aria-expanded', 'false'); menuButton.setAttribute('aria-controls', menu.id);
    const favorite = iconButton('お気に入り', 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z');
    favorite.classList.add('favorite');
    const notebook = iconButton('単語帳を開く', 'M6 3h13a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v18M11 8h5m-5 4h5');
    const pin = iconButton('ピン留め', 'M9 4h6l-1 6 3 4v2H7v-2l3-4-1-6ZM12 16v5');
    pin.classList.add('pin');
    const dismiss = iconButton(closeLabel, 'm6 6 12 12M18 6 6 18');
    const menuAnchor = element('div', '', 'menu-anchor');
    menuAnchor.append(menuButton, menu);
    controls.append(menuAnchor, favorite, notebook, pin, dismiss);

    function hideMenu(restoreFocus = false) {
      if (menu.hidden) return false;
      menu.hidden = true; menuButton.setAttribute('aria-expanded', 'false');
      if (restoreFocus) menuButton.focus({ preventScroll:true });
      onLayout();
      return true;
    }
    function action(button, type, errorText) {
      let busy = false;
      button.addEventListener('click', async event => {
        if (!event.isTrusted || busy) return;
        busy = true; status.textContent = '';
        try {
          const result = await api.runtime.sendMessage({ type });
          if (!result?.ok) throw new Error();
          if (isCurrent()) { hideMenu(true); afterOpen?.(); }
        } catch { if (isCurrent()) { status.textContent = errorText; onLayout(); } }
        finally { busy = false; }
      });
    }
    for (const [label, type, errorText] of [
      ['記事一覧を開く', 'fudoki:open-library', '記事一覧を開けませんでした。'],
      ['表示設定', 'fudoki:open-options', '設定を開けませんでした。']
    ]) {
      const item = element('button', label); item.type = 'button'; item.setAttribute('aria-label', label);
      menu.append(item); action(item, type, errorText);
    }
    menuButton.addEventListener('click', event => {
      if (!event.isTrusted || hideMenu(true)) return;
      closeMenu?.();
      menu.hidden = false; menuButton.setAttribute('aria-expanded', 'true'); onLayout();
      menu.firstElementChild.focus({ preventScroll:true });
    });
    action(notebook, 'fudoki:open-wordbook', '単語帳を開けませんでした。');
    pin.addEventListener('click', event => { if (event.isTrusted) onPin(); });
    dismiss.addEventListener('click', event => { if (event.isTrusted) onClose(); });

    let revision = 0, saving = false;
    function showFavorite(value, animate = false) {
      favorite.setAttribute('aria-pressed', String(value));
      favorite.title = value ? 'お気に入りから外す' : 'お気に入りに追加';
      favorite.classList.remove('favorite-pop');
      if (animate && value) { void favorite.offsetWidth; favorite.classList.add('favorite-pop'); }
    }
    showFavorite(false);
    async function refreshFavorite() {
      if (favorite.disabled || saving) return;
      const request = ++revision;
      try {
        const result = await api.runtime.sendMessage({ type:'fudoki:favorite-status', text });
        if (isCurrent() && request === revision && result?.ok) showFavorite(result.favorite);
      } catch { /* The toggle can still be tried if the status read failed. */ }
    }
    favorite.disabled = text.length > 12000;
    favorite.addEventListener('click', async event => {
      if (!event.isTrusted || saving) return;
      saving = true; revision++; status.textContent = '';
      try {
        const result = await api.runtime.sendMessage({ type:'fudoki:save', text, toggleFavorite:true });
        if (!result?.ok) throw new Error(result?.error || 'お気に入りを変更できませんでした。');
        if (isCurrent()) showFavorite(result.favorite, true);
      } catch (error) { if (isCurrent()) status.textContent = error.message || 'お気に入りを変更できませんでした。'; }
      finally { saving = false; if (isCurrent()) onLayout(); }
    });
    return { controls, menu, hideMenu, refreshFavorite, updatePin(pinned) {
      pin.setAttribute('aria-pressed', String(pinned)); pin.title = pinned ? 'ピン留めを解除' : 'ピン留め';
    } };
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
  // A word card needs only its own lexical entries, never a second segmentation.
  function showTokenDetails(panel, token, status, isCurrent, onUpdate) {
    const terms = element('dl');
    for (const [label, value] of [
      ['基本形', token.lemma || token.surface], ['読み', token.reading], ['ローマ字', token.romaji],
      ['品詞', [token.pos, ...(token.grammar || [])].filter(Boolean).join(' / ')],
      ['活用', (token.conjugation || []).join(' / ')]
    ]) if (value) terms.append(element('dt', label), element('dd', value));

    const definitions = element('div'); definitions.setAttribute('aria-live', 'polite');
    const actions = element('div'); actions.className = 'detail-actions';
    const heading = element('h2', token.surface);
    if (token.english) heading.lang = 'en';
    panel.append(heading);
    if (!token.english) panel.append(terms);
    panel.append(definitions, actions);

    const synthesis = window.speechSynthesis;
    const voice = !token.english && synthesis?.getVoices().find(item => item.localService && /^ja(?:[-_]|$)/i.test(item.lang));
    if (voice && typeof SpeechSynthesisUtterance === 'function') {
      const play = iconButton('発音を聞く','M4 9v6h3l5 4V5L7 9H4Zm12-1a5 5 0 0 1 0 8');
      play.addEventListener('click', event => {
        if (!event.isTrusted) return;
        const spoken = token.surface === 'は' && token.pos === '助詞' ? 'わ' : token.reading || token.surface;
        const speech = new SpeechSynthesisUtterance(spoken);
        speech.voice = voice; speech.lang = voice.lang;
        synthesis.speak(speech);
      });
      actions.append(play);
    }
    const query = token.english ? englishKey(token.surface) : token.lemma || token.surface;
    const open = iconButton('辞書で詳しく見る','M5 4h9a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Zm4 4h4M9 12h4M17 11h4m-2-2 2 2-2 2');
    open.disabled = query.length > 80;
    open.addEventListener('click', async event => {
      if (!event.isTrusted) return;
      try {
        const result = await api.runtime.sendMessage({ type:'fudoki:open-dictionary', query, language:token.english ? 'en' : 'ja' });
        if (!result?.ok) throw new Error();
      } catch { if (isCurrent()) status.textContent = '辞書を開けませんでした。'; }
    });
    actions.append(open);

    const readGlosses = async () => {
      if ([token.surface, query, token.reading || ''].some(text => text.length > 80)) return;
      try {
        const response = await api.runtime.sendMessage(token.english
          ? { type:'fudoki:english-word-details', query }
          : { type:'fudoki:word-details', surface:token.surface, lemma:query, reading:token.reading });
        if (!isCurrent() || !definitions.isConnected) return;
        if (!response?.ok) throw new Error();
        const matches = response.matches;
        if (!matches.length) definitions.append(element('p', '辞書に一致する語がありません。'));
        for (const { title, readings, zh, en, example } of matches) {
          const target = token.english ? element('section', '', 'reverse-entry') : definitions;
          if (token.english) {
            target.lang = 'ja';
            target.append(element('h3', title));
            if (readings.length && (readings.length > 1 || readings[0] !== title)) {
              target.append(element('span', readings.join(' ・ '), 'lookup-reading'));
            }
            definitions.append(target);
          } else if (matches.length > 1) target.append(element('p', title));
          for (const [source, glosses, lang] of [['中文 · Jitendex', zh, 'zh-Hans'], ['English · JMdict', en, 'en']]) {
            if (!glosses.length) continue;
            const credit = element('p', source); credit.className = 'source';
            const gloss = element('p', glosses.join(' / ')); gloss.lang = lang;
            target.append(credit, gloss);
          }
          if (example) {
            const item = element('p', `例：${example[0]} ／ ${example[1]}（Tatoeba #${example[2]}）`);
            item.className = 'example'; target.append(item);
          }
        }
      } catch {
        if (!isCurrent() || !definitions.isConnected) return;
        definitions.append(element('p', '辞書データを読み込めませんでした。'));
      }
      onUpdate();
    };
    void readGlosses();
  }
  // Normalize display only. The selected string, including line breaks, is still saved as-is.
  // Copy the selection as clean text. Japanese keeps kana in parentheses only
  // where the reading differs from the surface, so paragraphs stay readable.
  function japaneseCopyText(text, tokens) {
    let output = '';
    let cursor = 0;
    for (const token of tokens || []) {
      const { surface, start, reading } = token;
      if (!surface || start < cursor || !text.startsWith(surface, start)) continue;
      output += text.slice(cursor, start);
      cursor = start + surface.length;
      const kana = (reading || '').trim();
      // Skip words already inside brackets so copied text never nests parentheses.
      const inBrackets = /[（(]/.test(text[start - 1] || '') || /[）)]/.test(text[start + surface.length] || '');
      const annotate = !inBrackets && kana && kana !== surface && /[\p{Script=Han}]/u.test(surface) && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(kana);
      output += annotate ? `${surface}（${kana}）` : surface;
    }
    output += text.slice(cursor);
    return output.split('\n').map(line => line.replace(/[ \t\u3000]+/gu, ' ').trim()).filter((line, index, all) => line || all[index - 1]).join('\n').trim();
  }
  async function copyToClipboard(value) {
    if (!value) return false;
    try { await navigator.clipboard.writeText(value); return true; } catch (_) {}
    const area = document.createElement('textarea');
    area.value = value; area.setAttribute('readonly', ''); area.setAttribute('aria-hidden', 'true');
    Object.assign(area.style, { position:'fixed', top:'-1000px', left:'0', opacity:'0' });
    document.documentElement.append(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (_) {}
    area.remove();
    return copied;
  }
  const latinWord = /(?<![\p{Script=Latin}\p{M}\p{N}_])\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’\-]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*(?![\p{Script=Latin}\p{M}\p{N}_])/gu;
  const englishKey = word => word.normalize('NFKC').toLowerCase().replace(/’/g, "'");
  function kanaForDisplay(value) {
    const offset = display.kanaScript === 'katakana' ? 96 : -96;
    return value.replace(display.kanaScript === 'katakana' ? /[ぁ-ゖゝゞ]/gu : /[ァ-ヶヽヾ]/gu,
      character => String.fromCodePoint(character.codePointAt(0) + offset));
  }
  function englishPosCategory(tags = []) {
    for (const tag of tags) {
      if (tag.startsWith('adj')) return '形容詞';
      if (tag.startsWith('adv')) return '副詞';
      if (tag.startsWith('v')) return '動詞';
      if (tag === 'int' || tag === 'exp') return '感動詞';
      if (tag === 'prt') return '助詞';
      if (tag.startsWith('aux')) return '助動詞';
      if (tag === 'n' || tag.startsWith('n-') || tag === 'pn') return '名詞';
    }
    return null;
  }
  function wordButton(token, className, onWord) {
    const { surface } = token;
    const word = element('button', surface, className); word.type = 'button';
    word.setAttribute('aria-expanded', 'false');
    word.setAttribute('aria-controls', 'fudoki-token-detail');
    word.setAttribute('aria-label', `「${surface}」の語句情報を表示`);
    word.addEventListener('click', event => { if (event.isTrusted) onWord(token, word); });
    return word;
  }
  function populate(reading, text, tokens, englishWords, englishAnnotations, onWord) {
    const output = document.createDocumentFragment();
    const append = (item) => { if (output.childNodes.length) output.append(' '); output.append(item); };
    const appendPlain = (part, start) => {
      if (!part.trim()) return;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      const appendText = (end) => fragment.append(part.slice(cursor, end).replace(/\s+/gu, ' '));
      cursor = part.length - part.trimStart().length;
      for (const { 0:surface, index } of part.matchAll(latinWord)) {
        const query = englishKey(surface);
        if (!englishWords.has(query)) continue;
        appendText(index);
        const annotation = englishAnnotations.get(query);
        const token = { surface, english:true, reading:annotation?.reading, pos:englishPosCategory(annotation?.pos) };
        const word = wordButton(token, 'english-word', onWord);
        word.lang = 'en';
        word.dataset.start = start + index;
        if (display.detailed && token.pos) { word.classList.add('pos-card'); word.dataset.pos = token.pos; }
        if (display.kana && token.reading) {
          const group = element('span'); group.className = 'word-group english-word-group';
          const annotations = element('span'); annotations.className = 'word-annotations';
          annotations.append(element('span', kanaForDisplay(token.reading)));
          group.append(annotations, word);
          fragment.append(group);
        } else fragment.append(word);
        cursor = index + surface.length;
      }
      appendText(part.trimEnd().length);
      append(fragment);
    };
    let cursor = 0;
    for (const token of tokens) {
      const { surface, start, reading: kana, pos, romaji } = token;
      if (!surface || start < cursor || !text.startsWith(surface, start) || /\s/u.test(surface) ||
          !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(surface)) continue;
      appendPlain(text.slice(cursor, start), cursor); cursor = start + surface.length;
      const group = element('span'); group.className = 'word-group';
      const annotations = element('span'); annotations.className = 'word-annotations';
      if (display.kana && kana !== surface) annotations.append(element('span', kanaForDisplay(kana)));
      if (display.romaji && romaji) {
        const romajiLabel = element('span', romaji); romajiLabel.className = 'romaji-label';
        annotations.append(romajiLabel);
      }
      group.append(annotations);
      const word = wordButton(token, 'word', onWord);
      word.dataset.start = start;
      if (display.detailed) { word.classList.add('pos-card'); word.dataset.pos = pos || '未分類'; }
      group.append(word);
      append(group);
    }
    appendPlain(text.slice(cursor), cursor);
    reading.replaceChildren(output);
  }
  function showToolbar() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const text = selection.toString().trim();
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Latin}]/u.test(text)) return;
    toolbarHost?.remove();
    const range = selection.getRangeAt(0).cloneRange();
    const host = toolbarHost = element('div');
    host.id = 'fudoki-selection-toolbar';
    Object.assign(host.style, { all:'initial', position:'fixed', zIndex:'2147483647', display:'block' });
    const shadow = host.attachShadow({mode:'closed'});
    const css = `
      ${shadowPalette('button')}
      button{display:grid;place-items:center;width:100%;height:100%;padding:0;border:1px solid var(--rule);border-radius:50%;background:var(--brand);color:var(--brand-ink);box-shadow:var(--shadow);cursor:pointer}
      button:hover{background:color-mix(in srgb,var(--brand) 88%,var(--brand-ink))}
      button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
      svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    `;
    shadow.append(element('style', css));
    const button = iconButton('Fudoki で選択テキストを解析','M4 5h16v14H4zM8 9h8M8 12h5M8 15h3');
    shadow.append(button);
    button.addEventListener('pointerdown', event => { if (event.isTrusted) event.preventDefault(); });
    button.addEventListener('click', event => { if (event.isTrusted && toolbarHost === host) show(); });
    document.documentElement.append(host);
    placeToolbar = () => {
      if (toolbarHost !== host || !range.startContainer.isConnected) return;
      const rect = range.getBoundingClientRect();
      if (!rect.height || rect.bottom <= 0 || rect.top >= innerHeight) { host.remove(); toolbarHost = null; placeToolbar = null; return; }
      const size = 28, edge = 8;
      const x = Math.max(edge, Math.min(innerWidth - size - edge, rect.left + rect.width / 2 - size / 2));
      const y = rect.top >= size + 12 ? rect.top - size - 8 : Math.min(innerHeight - size - edge, rect.bottom + 8);
      Object.assign(host.style, { left:`${x}px`, top:`${Math.max(edge,y)}px`, width:`${size}px`, height:`${size}px` });
    };
    placeToolbar();
  }
  function show() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || editable(document.activeElement) || editable(selection.anchorNode) || editable(selection.focusNode)) return;
    const text = selection.toString().trim();
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Latin}]/u.test(text)) return;
    const kanaCount = (text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length;
    const kanjiCount = (text.match(/[\p{Script=Han}]/gu) || []).length;
    const latinCount = (text.match(/[\p{Script=Latin}]/gu) || []).length;
    const hasJapanese = kanaCount + kanjiCount > 0;
    const language = kanaCount || kanjiCount >= latinCount ? 'ja' : 'en';
    close();
    const range = selection.getRangeAt(0).cloneRange();
    const card = host = element('div'); card.id = 'fudoki-selection-card';
    Object.assign(card.style, { all:'initial', position:'fixed', zIndex:'2147483647', display:'block' });
    const shadow = card.attachShadow({mode:'closed'});
    try { if (!panelStyles) throw new Error(); shadow.adoptedStyleSheets = [panelStyles]; }
    catch {
      // Firefox content scripts may reject adoption across the Xray boundary.
      shadow.append(element('style', panelCss));
    }
    // Keep pointer interaction with controls from clearing the page's native selection.
    shadow.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
    const article = element('article'); article.lang = language === 'ja' ? 'ja' : 'en'; article.setAttribute('aria-label','Fudoki の選択テキスト解析');
    const header = element('header'); header.className = 'card-header';
    const displayControls = element('div', '', 'display-controls');
    const posToggle = iconButton('品詞カラーを表示', 'M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.6 1.6 0 0 1 1.1-2.7H18a3 3 0 0 0 3-3c0-5-4-9-9-9Z');
    posToggle.classList.add('pos-toggle');
    const fontSizeControl = element('label', '', 'font-size-control');
    const fontSizeSlider = document.createElement('input');
    fontSizeSlider.type = 'range'; fontSizeSlider.min = preferences.min; fontSizeSlider.max = preferences.max;
    fontSizeSlider.step = '1'; fontSizeSlider.value = String(display.fontSize);
    fontSizeSlider.setAttribute('aria-label', '文字サイズ');
    fontSizeSlider.title = '文字サイズ';
    const fontSizeValue = element('output', `${display.fontSize} pt`);
    fontSizeControl.append(fontSizeSlider, fontSizeValue);
    displayControls.append(posToggle, fontSizeControl);
    const dragHandle = element('span', '', 'drag-handle');
    dragHandle.setAttribute('aria-hidden', 'true');
    dragHandle.title = 'ドラッグして気泡を移動';
    const resizeHandle = element('button', '', 'resize-handle'); resizeHandle.type = 'button';
    resizeHandle.setAttribute('aria-label', '気泡のサイズを変更');
    resizeHandle.title = '気泡のサイズを変更';
    const reading = element('div');
    reading.className = 'reading'; reading.tabIndex = 0;
    reading.setAttribute('aria-label','選択したテキストの解析結果');
    const words = element('div'); words.className = 'source-words'; words.setAttribute('aria-live','polite');
    const tokenDetail = element('article'); tokenDetail.className = 'token-detail'; tokenDetail.id = 'fudoki-token-detail'; tokenDetail.hidden = true;
    tokenDetail.setAttribute('role','dialog'); tokenDetail.setAttribute('aria-label','単語の詳細');
    tokenDetail.tabIndex = -1;
    const translationHead = element('div', '', 'section-head'); translationHead.hidden = true;
    const translationLabel = element('span', '', 'section-label');
    const translationCopy = iconButton('翻訳をコピー', copyIconPath); translationCopy.classList.add('section-copy');
    const japaneseCopy = iconButton('選択テキストをコピー', copyIconPath);
    translationLabel.textContent = '翻訳';
    translationHead.append(translationLabel, translationCopy);
    reading.append(words);
    const translated = element('div', '', 'translation');
    translated.lang = 'ja'; translated.setAttribute('role', 'status');
    const translateActions = element('div', '', 'translate-actions'); translateActions.hidden = true;
    const source = text.length <= 4000 ? phrasebook?.detect(text) : null;
    const translateButtons = [];
    const translationRows = new Map();
    let manualTarget;
    function syncTranslations() {
      const automatic = source === 'en' ? display.automaticEnglishTargets : [];
      const targets = new Set(automatic);
      if (manualTarget && display.translationDirections.includes(source + '-' + manualTarget)) targets.add(manualTarget);
      for (const [target, row] of translationRows) {
        if (!targets.has(target)) { row.section.remove(); translationRows.delete(target); }
      }
      for (const target of targets) {
        if (translationRows.has(target)) continue;
        const { label, lang } = translationTargets[target];
        const heading = element('div', 'オフライン翻訳 · ' + translationTargets[source].label + ' → ' + label, 'translation-label');
        const value = element('div', '翻訳中…');
        const section = element('div');
        section.append(heading, value);
        const row = { section, value:'' };
        translationRows.set(target, row);
        translated.append(section);
        const phrase = phrasebook.translate(text, { target, sources:[source] });
        const result = phrase.ok ? Promise.resolve(phrase) : api.runtime.sendMessage({ type:'fudoki:translate-selection', text, source, target });
        const render = (reply) => {
          if (host !== card || translationRows.get(target) !== row) return;
          row.value = reply?.ok ? reply.translation.trim() : '';
          if (row.value) value.lang = lang;
          value.textContent = row.value || 'オフライン翻訳を利用できませんでした。';
          translationHead.hidden = ![...translationRows.values()].some(item => item.value);
          placeCard?.();
        };
        void result.then(render, () => render());
      }
      translationHead.hidden = ![...translationRows.values()].some(row => row.value);
    }
    if (source) for (const target of phrasebook.LANGS) {
      if (source === target) continue;
      const direction = source + '-' + target;
      const { label, button: caption } = translationTargets[target];
      const button = element('button', caption); button.type = 'button'; button.hidden = true;
      button.title = 'オフラインで' + label + 'に翻訳';
      button.setAttribute('aria-label', button.title); button.lang = 'ja';
      button.addEventListener('click', event => {
        if (!event.isTrusted || host !== card || !display.translationDirections.includes(direction)) return;
        manualTarget = target;
        syncTranslations();
        placeCard?.();
      });
      translateButtons.push({ button, direction }); translateActions.append(button);
    }
    const lookupSection = element('details', '', 'lookup-section'); lookupSection.hidden = language !== 'en';
    lookupSection.open = true;
    const lookupHeading = element('summary', '', 'lookup-heading');
    const lookupStatus = element('span'); lookupStatus.className = 'lookup-status'; lookupStatus.textContent = '調べています…';
    lookupHeading.append(element('span', '英語の辞書 · オフライン'), lookupStatus);
    const lookupResults = element('ol'); lookupResults.className = 'lookup-results';
    lookupSection.append(lookupHeading, lookupResults);
    const renderLookup = (data) => {
      lookupResults.replaceChildren();
      if (!data?.entries?.length) { lookupSection.hidden = true; return; }
      lookupSection.hidden = false;
      lookupStatus.textContent = `${data.query} · ${data.total.toLocaleString('ja-JP')} 件`;
      for (const entry of data.entries) {
        const item = element('li'); item.className = 'lookup-entry';
        item.append(element('h3', entry.title));
        if (entry.readings.length) item.append(element('p', entry.readings.join(' ・ '), 'lookup-reading'));
        for (const sense of entry.english) {
          const pos = element('div'); pos.className = 'lookup-pos';
          for (const code of new Set(sense.pos)) pos.append(element('span', code));
          const row = element('div'); row.className = 'lookup-sense';
          if (pos.childElementCount) { row.append(pos); row.append(' '); }
          row.append(element('span', sense.glosses.join('; '), 'lookup-gloss'));
          item.append(row);
        }
        lookupResults.append(item);
      }
      placeCard?.();
    };
    const lookupEnglish = async () => {
      try {
        const response = await api.runtime.sendMessage({ type:'fudoki:dictionary-search', query:text });
        if (!response?.ok) throw new Error();
        renderLookup(response);
      } catch {
        lookupSection.hidden = true;
        lookupResults.replaceChildren();
      }
      placeCard?.();
    };
    const onlineResults = element('div'); onlineResults.hidden = true;
    const canUseYoudao = source === 'en' && /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s\p{M}]+$/u.test(text) && text.length <= 500;
    let onlineRequest;
    function addProvider(label, lang, render) {
      const section = element('details', '', 'provider'); section.open = true;
      const body = element('div', '', 'provider-body'); body.lang = lang;
      render(body);
      section.append(element('summary', label), body);
      section.addEventListener('toggle', () => { if (host === card) placeCard?.(); });
      onlineResults.append(section);
    }
    async function updateYoudao() {
      const showOnline = canUseYoudao && display.youdaoOnline;
      if (!showOnline) {
        if (onlineRequest) lookupSection.open = true;
        onlineRequest = undefined; onlineResults.hidden = true;
        onlineResults.replaceChildren();
        return;
      }
      if (onlineRequest || host !== card) return;
      const request = onlineRequest = {};
      onlineResults.hidden = false;
      onlineResults.append(element('p', '有道に問い合わせ中…', 'lookup-status'));
      try {
        const data = await api.runtime.sendMessage({ type:'fudoki:youdao', text });
        if (onlineRequest !== request || host !== card) return;
        onlineResults.replaceChildren();
        if (!data?.ok) throw new Error();
        if (data.translation) addProvider('有道翻訳 · 英語 → 中国語', 'zh-Hans', body => {
          if (!data.translation.ok) body.lang = 'ja';
          body.textContent = data.translation.ok ? data.translation.translation : '有道翻訳を取得できませんでした。';
        });
        if (data.dictionary) addProvider('有道詞典 · 英中', 'zh-Hans', body => {
          if (!data.dictionary.ok || !data.dictionary.words.length) {
            body.lang = 'ja';
            body.textContent = data.dictionary.ok ? '一致する語がありません。' : '有道詞典を取得できませんでした。';
            return;
          }
          for (const word of data.dictionary.words) {
            const title = element('strong', word.title); title.lang = 'en'; body.append(title);
            const accents = [word.uk && `英 /${word.uk}/`, word.us && word.us !== word.uk && `米 /${word.us}/`].filter(Boolean);
            if (accents.length) body.append(element('p', accents.join(' · '), 'provider-pronunciation'));
            for (const meaning of word.meanings) body.append(element('p', meaning));
          }
        });
        if (data.translation?.ok || data.dictionary?.words?.length) lookupSection.open = false;
        else lookupSection.open = true;
      } catch {
        if (onlineRequest !== request || host !== card) return;
        onlineResults.replaceChildren(element('p', '有道を利用できません。オフライン辞書は引き続き使えます。', 'lookup-status'));
        lookupSection.open = true;
      }
      placeCard?.();
    }
    lookupSection.addEventListener('toggle', () => { if (host === card) placeCard?.(); });
    const status = element('small'); status.className = 'status'; status.setAttribute('role','status');
    let copyTimer;
    function wireCopy(button, label, read) {
      const shape = button.querySelector('svg path');
      button.addEventListener('click', async event => {
        if (!event.isTrusted || button.disabled) return;
        const value = read();
        const copied = Boolean(value) && await copyToClipboard(value);
        if (host !== card) return;
        button.classList.toggle('copied', copied);
        shape?.setAttribute('d', copied ? copiedIconPath : copyIconPath);
        status.textContent = copied ? `${label}をコピーしました` : 'コピーできませんでした。';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          if (host !== card) return;
          button.classList.remove('copied');
          shape?.setAttribute('d', copyIconPath);
          if (status.textContent === `${label}をコピーしました`) status.textContent = '';
        }, 1600);
      });
    }
    wireCopy(japaneseCopy, '選択テキスト', () => japaneseCopyText(text, tokens));
    wireCopy(translationCopy, '翻訳', () => [...translationRows.values()].map(row => row.value).filter(Boolean).join('\n\n'));
    async function saveDisplayPreference() {
      try { await api.storage.local.set({ [preferences.key]:display }); }
      catch { status.textContent = '表示設定を保存できませんでした。'; placeCard?.(); }
    }
    fontSizeSlider.addEventListener('input', () => {
      display = preferences.normalize({ ...display, fontSize:Number(fontSizeSlider.value) });
      fontSizeValue.textContent = `${display.fontSize} pt`;
      article.style.setProperty('--card-size', `${display.fontSize}pt`);
      tokenDetail.style.setProperty('--card-size', `${display.fontSize}pt`);
      placeCard?.();
    });
    fontSizeSlider.addEventListener('change', () => { void saveDisplayPreference(); });
    posToggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      display = preferences.normalize({ ...display, detailed:!display.detailed });
      renderReading?.();
      void saveDisplayPreference();
    });
    if (language === 'en') void lookupEnglish();
    const analysisError = element('small'); analysisError.className = 'status'; analysisError.setAttribute('role','status');
    let drag, resizing, floating, resizedSize, pinned = false, detailControls;
    const layout = () => { if (host === card) placeCard?.(); };
    const afterOpen = () => { if (!pinned) close(); };
    const mainControls = popupControls(text, status, { menuId:'fudoki-card-menu', onClose:close,
      onPin:togglePin, afterOpen, onLayout:layout, isCurrent:() => host === card });
    mainControls.controls.prepend(japaneseCopy);
    header.append(displayControls, dragHandle, translateActions, mainControls.controls);
    reading.append(onlineResults, lookupSection, translationHead, translated, analysisError, status);
    article.append(header, reading, resizeHandle); shadow.append(article, tokenDetail);
    document.documentElement.append(card);
    mainControls.updatePin(false);
    isPinned = () => pinned;
    refreshFavorites = () => { void mainControls.refreshFavorite(); void detailControls?.refreshFavorite(); };
    refreshFavorites();
    closeMenu = restoreFocus => Boolean(detailControls?.hideMenu(restoreFocus) || mainControls.hideMenu(restoreFocus));
    function togglePin() {
      closeMenu?.();
      pinned = !pinned;
      const { left, top } = card.getBoundingClientRect();
      floating = pinned ? { left, top } : undefined;
      mainControls.updatePin(pinned); detailControls?.updatePin(pinned);
      layout();
    }
    function applyResize(width, height, left, top) {
      const viewport = document.compatMode === 'BackCompat' ? document.body : document.documentElement;
      const availableWidth = Math.max(0, (viewport.clientWidth || innerWidth) - 2 * gap);
      const availableHeight = Math.max(0, (viewport.clientHeight || innerHeight) - 2 * gap);
      resizedSize = {
        width:Math.max(Math.min(260, availableWidth), Math.min(availableWidth, width)),
        height:Math.max(Math.min(96, availableHeight), Math.min(availableHeight, height))
      };
      floating = { left, top };
      placeCard?.();
    }
    resizeHandle.addEventListener('pointerdown', event => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
      const { left, top, width, height } = card.getBoundingClientRect();
      resizing = { id:event.pointerId, x:event.clientX, y:event.clientY, left, top, width, height };
      resizeHandle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    resizeHandle.addEventListener('pointermove', event => {
      if (resizing?.id !== event.pointerId || host !== card) return;
      applyResize(resizing.width + event.clientX - resizing.x, resizing.height + event.clientY - resizing.y, resizing.left, resizing.top);
    });
    resizeHandle.addEventListener('lostpointercapture', event => {
      if (resizing?.id === event.pointerId) resizing = undefined;
    });
    resizeHandle.addEventListener('keydown', event => {
      if (!event.isTrusted || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      const { left, top, width, height } = card.getBoundingClientRect();
      const step = event.shiftKey ? 32 : 16;
      applyResize(width + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0),
        height + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0), left, top);
      event.preventDefault();
    });
    header.addEventListener('pointerdown', event => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0 || event.target.closest('button,input')) return;
      const { left, top } = card.getBoundingClientRect();
      drag = { id:event.pointerId, x:event.clientX, y:event.clientY, left, top };
      header.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    header.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId || host !== card) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!header.classList.contains('is-dragging') && Math.hypot(dx, dy) < 3) return;
      header.classList.add('is-dragging');
      floating = { left:drag.left + dx, top:drag.top + dy };
      placeCard?.();
    });
    header.addEventListener('lostpointercapture', event => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      header.classList.remove('is-dragging');
    });
    placeCard = () => {
      placeMainCard();
      if (host === card && !tokenDetail.hidden) placeDetails();
    };
    function placeMainCard() {
      const rect = range.getBoundingClientRect();
      // In quirks mode the root element's clientHeight can be just the page content height.
      const viewport = document.compatMode === 'BackCompat' ? document.body : document.documentElement;
      const width = viewport.clientWidth || window.innerWidth;
      const height = viewport.clientHeight || window.innerHeight;
      if (!pinned && (!range.startContainer.isConnected || (!floating && (rect.bottom <= 0 || rect.top >= height)))) { close(); return; }
      const below = height - rect.bottom - 2 * gap;
      const above = rect.top - 2 * gap;
      const availableWidth = Math.max(0, width - 2 * gap);
      const cardWidth = resizedSize
        ? Math.max(Math.min(260, availableWidth), Math.min(availableWidth, resizedSize.width))
        : Math.min(availableWidth, 400, Math.max(320, rect.width));
      const left = Math.max(gap, Math.min(rect.left, width - cardWidth - gap));
      const limit = resizedSize
        ? Math.min(resizedSize.height, Math.max(0, height - 2 * gap))
        : Math.max(0, Math.min(360, height - 2 * gap, Math.ceil(height * .55)));
       card.style.width = `${Math.max(0,cardWidth)}px`;
       card.style.left = `${left}px`;
       card.style.setProperty('--available', `${limit}px`);
      article.style.height = resizedSize ? `${limit}px` : '';
      const desired = card.getBoundingClientRect().height;
      if (floating) {
        card.style.left = `${Math.max(gap, Math.min(floating.left, width - cardWidth - gap))}px`;
        card.style.top = `${Math.max(gap, Math.min(floating.top, height - desired - gap))}px`;
        return;
      }
      const useBelow = below >= desired || below >= above;
      const room = useBelow ? below : above;
      if (room >= 100 || room >= desired) {
        card.style.setProperty('--available', `${Math.min(limit,room)}px`);
        card.style.top = `${useBelow ? rect.bottom + gap : rect.top - gap - card.getBoundingClientRect().height}px`;
      } else {
        // An almost full-screen selection leaves no usable outside slot.
        card.style.top = `${useBelow ? height - gap - desired : gap}px`;
      }
    }
    if (text.length > 12000) {
      words.textContent = '選択テキストは12,000文字以内にしてください。';
      placeCard();
      return;
    }
    // Make the selection readable immediately, without a loading placeholder.
    words.textContent = text.replace(/\s+/gu, ' ');
    const englishWords = new Set(), englishAnnotations = new Map(), englishAnnotationsLoaded = new Set();
    let tokens, activeWord, pendingWords = false, englishAnnotationPending = false;
    function refreshWords() {
      if (activeWord) { pendingWords = true; return; }
      pendingWords = false;
      if (tokens || englishWords.size) populate(words, text, tokens || [], englishWords, englishAnnotations, showWord);
    }
    async function loadEnglishAnnotations(wordsToLoad) {
      const missing = [...new Set(wordsToLoad)].filter(word => !englishAnnotationsLoaded.has(word));
      if (!display.kana || !missing.length || englishAnnotationPending || host !== card) return;
      englishAnnotationPending = true;
      try {
        for (let start = 0; start < missing.length && host === card; start += 128) {
          const batch = missing.slice(start, start + 128);
          const response = await api.runtime.sendMessage({ type:'fudoki:match-english-words', words:batch, includeAnnotations:true });
          if (host !== card || !response?.ok) break;
          for (const word of batch) englishAnnotationsLoaded.add(word);
          for (const annotation of response.annotations) englishAnnotations.set(annotation.word, annotation);
        }
      } catch { }
      finally {
        englishAnnotationPending = false;
        if (host === card) { refreshWords(); placeCard?.(); }
      }
    }
    function placeDetails() {
      const main = card.getBoundingClientRect();
      const width = Math.max(0, Math.min(360, innerWidth - 2 * gap));
      const right = main.right + gap;
      const left = main.left - gap - width;
      let x = main.left;
      if (right + width <= innerWidth - gap) x = right;
      else if (left >= gap) x = left;
      const limit = Math.max(0, Math.min(360, innerHeight - main.top - gap));
      tokenDetail.style.width = `${width}px`;
      tokenDetail.style.setProperty('--available', `${limit}px`);
      tokenDetail.style.left = `${Math.max(gap, Math.min(x, innerWidth - width - gap))}px`;
      tokenDetail.style.top = `${main.top}px`;
    }
    function clearWord(restoreFocus = false) {
      if (!activeWord) return false;
      const word = activeWord;
      word.setAttribute('aria-expanded', 'false');
      activeWord = undefined; detailControls = undefined;
      tokenDetail.hidden = true;
      tokenDetail.replaceChildren();
      if (restoreFocus) {
        if (pendingWords) {
          refreshWords();
          const replacement = words.querySelector(`button[data-start="${word.dataset.start}"]`);
          (replacement || reading).focus({ preventScroll:true });
          placeCard?.();
        } else word.focus({ preventScroll:true });
      }
      return true;
    }
    closeDetails = () => clearWord(true);
    function showWord(token, word) {
      clearWord();
      activeWord = word;
      word.setAttribute('aria-expanded', 'true');
      tokenDetail.hidden = false;
      tokenDetail.style.setProperty('--card-size', `${display.fontSize}pt`);
       tokenDetail.style.setProperty('--card-opacity', `${display.opacity}%`);
      const detailStatus = element('small', '', 'status');
      detailStatus.setAttribute('role','status');
      const isCurrent = () => host === card && activeWord === word && detailStatus.isConnected;
      mainControls.hideMenu();
      detailControls = popupControls(token.lemma || token.surface, detailStatus, { menuId:'fudoki-detail-menu',
        onClose:() => clearWord(true), closeLabel:'単語の詳細を閉じる', onPin:togglePin, afterOpen,
        onLayout:placeDetails, isCurrent });
      detailControls.updatePin(pinned);
      const heading = element('header'); heading.append(detailControls.controls);
      const detailBody = element('div', '', 'reading'); detailBody.tabIndex = 0;
      showTokenDetails(detailBody, token, detailStatus, isCurrent, placeDetails);
      detailBody.append(detailStatus);
      tokenDetail.append(heading, detailBody);
      void detailControls.refreshFavorite();
      placeDetails();
      tokenDetail.focus({ preventScroll:true });
    }
    renderReading = () => {
      article.style.setProperty('--card-size', `${display.fontSize}pt`);
       article.style.setProperty('--card-opacity', `${display.opacity}%`);
      for (const { button, direction } of translateButtons) button.hidden = !display.translationDirections.includes(direction);
      translateActions.hidden = translateButtons.every(({ button }) => button.hidden);
      syncTranslations();
      clearWord();
      fontSizeSlider.value = String(display.fontSize);
      fontSizeValue.textContent = `${display.fontSize} pt`;
      posToggle.setAttribute('aria-pressed', String(display.detailed));
      posToggle.setAttribute('aria-label', display.detailed ? '品詞カラーを隠す' : '品詞カラーを表示');
      posToggle.title = posToggle.getAttribute('aria-label');
      tokenDetail.style.setProperty('--card-size', `${display.fontSize}pt`);
      if (display.kana && englishWords.size) void loadEnglishAnnotations([...englishWords]);
      refreshWords();
      void updateYoudao();
      placeCard?.();
    };
    renderReading();
    function showAnalysisError(message) {
      if (host !== card) return;
      analysisError.textContent = message;
      placeCard?.();
    }
    if (latinCount) {
      const candidates = new Set();
      for (const [surface] of text.matchAll(latinWord)) {
        if (surface.length > 80) continue;
        const key = englishKey(surface);
        if (key.length <= 80) candidates.add(key);
      }
      const batch = [...candidates];
      const matchWords = async () => {
        for (let start = 0; start < batch.length && host === card; start += 128) {
          const response = await api.runtime.sendMessage({ type:'fudoki:match-english-words', words:batch.slice(start, start + 128), includeAnnotations:display.kana });
           if (host !== card || !response?.ok) break;
           for (const word of response.words) englishWords.add(word);
          if (response.annotations) {
            for (const word of response.words) englishAnnotationsLoaded.add(word);
            for (const annotation of response.annotations) englishAnnotations.set(annotation.word, annotation);
          }
        }
        if (host === card && englishWords.size) {
          if (display.kana) await loadEnglishAnnotations([...englishWords]);
          refreshWords();
          placeCard?.();
        }
      };
      void matchWords().catch(() => {});
    }
    if (!hasJapanese) return;
    getReading(text).then((result) => {
      if (host !== card) return;
      if (!result?.ok) { showAnalysisError(result?.error || 'テキストを解析できませんでした。'); return; }
      tokens = result.tokens;
      refreshWords();
      placeCard?.();
      const [token] = tokens;
      const word = words.querySelector('button[data-start="0"]');
      if (tokens.length === 1 && token.pos && token.surface === text && word) showWord(token, word);
    }).catch(() => showAnalysisError('テキストを解析できませんでした。ページを再読み込みしてください。'));
  }
  function schedule(event) {
    if (!event.isTrusted || !enabled || isPinned?.() || event.composedPath().includes(host) || event.composedPath().includes(toolbarHost) || editable(event.target)) return;
    if (event.type === 'pointerup' ? event.button !== 0 : !event.shiftKey && event.key !== 'Shift') return;
    // Let the browser finish updating the selection, without a fixed delay.
    clearTimeout(timer); timer = setTimeout(() => {
      if (!enabled || isPinned?.() || display.selectionMode === 'off') return;
      if (display.selectionMode === 'icon') showToolbar(); else show();
    }, 0);
  }
  window.addEventListener('resize', () => { placeCard?.(); placeToolbar?.(); });
  document.addEventListener('scroll', (event) => {
    if (host && !event.composedPath().includes(host)) placeCard?.();
    if (toolbarHost) placeToolbar?.();
  }, {capture:true, passive:true});
  document.addEventListener('pointerup',schedule,true);
  document.addEventListener('keyup',schedule,true);
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Escape') return;
    clearTimeout(timer);
    if (closeMenu?.(true) || closeDetails?.()) {
      event.preventDefault(); event.stopPropagation();
    } else close();
  },true);
  document.addEventListener('pointerdown', event => {
    if (!event.isTrusted || event.button !== 0 || event.composedPath().includes(host) || event.composedPath().includes(toolbarHost)) return;
    if (isPinned?.()) closeMenu?.();
    else if (host || toolbarHost) close();
  }, true);
  api.runtime.onMessage.addListener((message) => { if (message?.type === 'fudoki:show-selection' && !isPinned?.()) show(); });
})();
