(() => {
  if (globalThis.fudokiLoaded || window !== window.top) return;
  globalThis.fudokiLoaded = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const key = 'fudoki:sites', site = `${location.protocol}//${location.hostname}/*`;
  let enabled = false, changed = false, host, timer, placeCard;
  function close() { host?.remove(); host = null; placeCard = null; }
  const gap = 10;
  const panelStyles = new CSSStyleSheet();
  panelStyles.replaceSync(`
    article{box-sizing:border-box;display:flex;flex-direction:column;max-height:var(--available);
      background:rgba(18,19,21,.96);color:#f5f5f5;color-scheme:dark;border:1px solid #575a60;
      border-radius:12px;box-shadow:0 8px 28px #0006;overflow:hidden;font:13px/1.4 system-ui,sans-serif}
    header,footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 12px}
    header{border-bottom:1px solid #ffffff1f} footer{border-top:1px solid #ffffff1f}
    strong,small{color:#ddd} button{cursor:pointer;font:inherit;color:inherit;background:#ffffff12;
      border:1px solid #ffffff35;border-radius:5px;padding:3px 8px}
    button:hover{background:#ffffff26} button:disabled{cursor:default;opacity:.55}
    .reading{min-height:0;overflow:auto;overscroll-behavior:contain;padding:8px 14px 12px;
      white-space:pre-wrap;overflow-wrap:anywhere;color:#a7f36b;font:20px/1.85 system-ui,sans-serif}
    .word{border-bottom:1px solid #a7f36455;box-decoration-break:clone}
    .noun{border-color:#a7f36b99}.verb{border-color:#83b6ff99}.adjective{border-color:#dab1ff99}
    .particle{border-color:#ffa6a699}.adverb{border-color:#ffc17899}
    rt{color:#f5f5f5;font-size:.64em;line-height:1.2}
  `);
  function update(sites) { enabled = Array.isArray(sites) && sites.includes(site); if (!enabled) close(); }
  api.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[key]) { changed = true; update(changes[key].newValue); } });
  api.storage.local.get(key).then((data) => { if (!changed) update(data[key]); }).catch(() => {});
  const editable = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
  function element(tag, text) { const el = document.createElement(tag); if (text) el.textContent = text; return el; }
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
    const article = element('article'); article.setAttribute('aria-label','Fudoki 日语假名');
    const header = element('header'), dismiss = element('button','关闭');
    dismiss.addEventListener('click',close); header.append(element('strong','Fudoki · 假名'),dismiss);
    const reading = element('div','正在加载本地假名字典…');
    reading.className = 'reading'; reading.lang = 'ja'; reading.tabIndex = 0;
    reading.setAttribute('aria-label','选中文字及假名'); reading.setAttribute('aria-live','polite');
    const footer = element('footer'), status = element('small'); status.setAttribute('role','status');
    const save = element('button','保存到文章库');
    save.addEventListener('click',async (event) => {
      if (!event.isTrusted || save.disabled) return;
      save.disabled = true;
      try {
        const result = await api.runtime.sendMessage({type:'fudoki:save',text});
        if (!result?.ok) throw new Error(result?.error || '保存失败');
        const open = element('button','打开文章');
        open.addEventListener('click',(event) => { if (event.isTrusted) api.runtime.sendMessage({type:'fudoki:open-library',id:result.id}).catch(() => { status.textContent = '请从工具栏进入文章库。'; }); });
        save.replaceWith(open); status.textContent = '已保存';
      } catch (error) { status.textContent = error.message || '保存失败'; save.disabled = false; }
    });
    footer.append(save,status); article.append(header,reading,footer); shadow.append(article);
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
    placeCard();
    if (text.length > 12000) { reading.textContent = '请选择不超过 12,000 字的日文。'; save.disabled = true; placeCard?.(); return; }
    api.runtime.sendMessage({type:'fudoki:reading',text}).then((result) => {
      if (!result?.ok) throw new Error(result?.error || '假名加载失败');
      const output = document.createDocumentFragment(); let cursor = 0;
      const posClass = new Map([['名詞','noun'], ['動詞','verb'], ['形容詞','adjective'], ['助詞','particle'], ['副詞','adverb']]);
      for (const {surface,start,reading:kana,pos} of result.tokens) {
        if (!surface || start < cursor || !text.startsWith(surface,start)) continue;
        output.append(text.slice(cursor,start)); cursor = start + surface.length;
        if (/^[\s\p{P}\p{S}]+$/u.test(surface)) { output.append(surface); continue; }
        const annotate = kana && kana !== surface && /[\p{Script=Han}0-9０-９A-Za-z]/u.test(surface);
        const word = element(annotate ? 'ruby' : 'span',surface);
        word.className = `word ${posClass.get(pos) || ''}`;
        if (annotate) word.append(element('rt',kana));
        output.append(word);
      }
      output.append(text.slice(cursor)); reading.replaceChildren(output);
    }).catch((error) => { reading.textContent = error.message || '假名加载失败。'; })
      .finally(() => { if (host === card) placeCard?.(); });
  }
  function schedule(event) {
    if (!event.isTrusted || !enabled || event.composedPath().includes(host) || editable(event.target)) return;
    if (event.type === 'pointerup' ? event.button !== 0 : !event.shiftKey && event.key !== 'Shift') return;
    clearTimeout(timer); timer = setTimeout(() => { if (enabled) show(); },60);
  }
  window.addEventListener('resize', () => placeCard?.());
  window.addEventListener('scroll', (event) => { if (host && !event.composedPath().includes(host)) placeCard?.(); }, {capture:true, passive:true});
  document.addEventListener('pointerup',schedule,true);
  document.addEventListener('keyup',schedule,true);
  document.addEventListener('keydown',(event) => { if (event.isTrusted && event.key === 'Escape') { clearTimeout(timer); close(); } },true);
  document.addEventListener('pointerdown',(event) => { if (event.isTrusted && host && event.button === 0 && !event.composedPath().includes(host)) close(); },true);
  api.runtime.onMessage.addListener((message) => { if (message?.type === 'fudoki:show-selection') show(); });
})();
