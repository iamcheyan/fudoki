import { normalizeBook, reviewWord, mergeWordbookImport } from '../static/js/wordbook-core.mjs';
import { conjugateEntry } from './verb-grammar.mjs';

const $ = id => document.getElementById(id);
const form = $('lookup'), input = $('query'), status = $('status'), list = $('results'), more = $('more');
const modes = [...document.querySelectorAll('#lookup [data-mode]')];
const params = new URLSearchParams(location.search);
let mode = modes.some(b => b.dataset.mode === params.get('lang')) ? params.get('lang') : 'auto';
const isWeb = /^https?:$/.test(location.protocol);
const promptFull = '日本語の表記・読み、または中国語・英語の意味を入力してください。';
const promptWeb = '日本語の表記・読みを入力してください。';
let generation = 0, offset = 0, timer, requestId = 0, worker, failed, metadata, labels = {};
const BOOK_KEY = 'fudoki:wordbook';
let book = { schema: 1, words: [] }, bookFilter = 'all', reviewQueue = [], reviewIndex = 0;
const jobs = new Map();
const posNames = {
  n: '名詞', 'n-adv': '副詞的名詞', 'n-t': '時を表す名詞', 'n-pr': '固有名詞', 'n-pref': '接頭語的名詞', 'n-suf': '接尾語的名詞',
  'adj-i': 'イ形容詞', 'adj-ix': 'イ形容詞（特殊活用）', 'adj-na': 'ナ形容詞', 'adj-no': 'ノ形容詞', 'adj-pn': '連体詞', 'adj-t': 'タル形容詞',
  adv: '副詞', 'adv-to': '副詞（と）', v1: '一段動詞', 'v1-s': '一段動詞（特殊活用）', 'vs-i': 'サ変動詞', 'vs-s': 'サ変動詞（特殊活用）',
  vs: 'サ変名詞・動詞', vk: 'カ変動詞', vi: '自動詞', vt: '他動詞', aux: '助動詞', 'aux-v': '補助動詞', 'aux-adj': '補助形容詞',
  prt: '助詞', pn: '代名詞', exp: '表現', conj: '接続詞', int: '感動詞', pref: '接頭辞', suf: '接尾辞', ctr: '助数詞', num: '数詞', unc: '品詞未分類'
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function terminate(error) {
  failed = error;
  worker?.terminate(); worker = undefined;
  for (const job of jobs.values()) job.reject(error);
  jobs.clear();
}
function call(type, args = {}) {
  if (failed) return Promise.reject(failed);
  if (!worker) {
    try { worker = new Worker(new URL('./dictionary-worker.mjs', import.meta.url), { type: 'module' }); }
    catch (error) { terminate(error); return Promise.reject(error); }
    worker.addEventListener('error', () => terminate(new Error('Dictionary worker failed')));
    worker.addEventListener('message', ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      jobs.delete(data.id);
      if (data.failed) job.reject(new Error('Dictionary data unavailable')); else job.resolve(data.value);
    });
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, type, ...args });
  });
}

function tag(code) {
  const label = posNames[code] || (/^v5/.test(code) ? '五段動詞' : labels[code] || code);
  const node = element('span', label, 'tag');
  if (labels[code]) node.title = labels[code];
  if (label === labels[code]) node.lang = 'en';
  return node;
}
function senses(title, lang, items, chinese = false) {
  const block = element('section', '', 'senses');
  const source = chinese && items.every(item => item[3] === 'source');
  block.append(element('h3', source ? '中文词源 · JMdict' : title));
  const rows = element('ol');
  rows.lang = source ? 'zh-Latn' : lang;
  for (const [pos, glosses, extra, notes, kanji, kana] of items) {
    const li = element('li');
    const tags = element('div', '', 'tags');
    tags.lang = 'ja';
    for (const code of new Set(chinese ? pos : [...pos, ...extra])) tags.append(tag(code));
    if (tags.childElementCount) li.append(tags);
    li.append(element('p', glosses.join(chinese ? '；' : '; ')));
    if (!chinese) {
      const restricted = [kanji, kana].flat().filter(v => v && v !== '*');
      if (restricted.length) li.append(element('p', `表記・読みの制限：${restricted.join('、')}`, 'muted restrictions'));
      for (const note of notes) li.append(element('p', note, 'muted'));
    } else if (extra.length) {
      const example = element('details', '', 'example');
      example.append(element('summary', '例文'));
      for (const [japanese, translation, id] of extra) {
        const ja = element('p', japanese); ja.lang = 'ja';
        const credit = element('a', `Tatoeba #${id}`);
        if (/^\d+$/.test(id)) credit.href = `https://tatoeba.org/en/sentences/show/${id}`;
        example.append(ja, element('p', translation), credit);
      }
      li.append(example);
    }
    rows.append(li);
  }
  block.append(rows);
  return block;
}
function result(entry) {
  const [id, spellings, readings, english, chinese, common] = entry;
  const li = element('li', '', 'result'); li.dataset.entry = id;
  const header = element('header');
  const title = element('h2', spellings[0] || readings[0]);
  header.append(title);
  const speak = element('button', '発音', 'speak-word'); speak.type = 'button'; speak.setAttribute('aria-label', `${spellings[0] || readings[0]}の発音`);
  const speech = window.speechSynthesis;
  const localVoice = speech?.getVoices().find(voice => voice.localService && /^ja(?:[-_]|$)/i.test(voice.lang));
  speak.disabled = !localVoice || typeof SpeechSynthesisUtterance !== 'function';
  speak.addEventListener('click', event => {
    if (!event.isTrusted || !localVoice) return;
    const utterance = new SpeechSynthesisUtterance(readings[0] || spellings[0]);
    utterance.voice = localVoice; utterance.lang = localVoice.lang; speech.speak(utterance);
  });
  header.append(speak);
  if (common) header.append(element('span', 'よく使う語', 'common'));
  if (spellings.length) header.append(element('p', readings.join(' ・ '), 'reading'));
  if (spellings.length > 1) header.append(element('p', `別表記：${spellings.slice(1).join('、')}`, 'muted variants'));
  li.append(header);
  const body = element('div', '', 'definitions');
  if (chinese.length) body.append(senses(String(id).startsWith('jra:') ? 'Japanese Reading Assistant' : '中文释义 · Jitendex 中文版', 'zh-Hans', chinese, true));
  if (english.length) body.append(senses('English definitions · JMdict', 'en', english));
  li.append(body);
  const grammar = conjugateEntry(entry);
  if (grammar) {
    const lesson = element('details', '', 'verb-lesson');
    const summary = element('summary', `活用と文法 · ${grammar.type}`);
    const intro = element('p', `「${grammar.lemma}」の主な活用です。形の違いと、文中での使い方を確認できます。`, 'lesson-intro');
    const guide = element('p', grammar.guide, 'lesson-guide');
    const forms = element('dl', '', 'verb-forms');
    for (const item of grammar.forms) {
      const name = element('dt', item.name);
      const form = element('dd', '', 'verb-form');
      form.append(element('strong', item.form), element('p', item.explanation), element('p', `例：${item.example}`, 'lesson-example'));
      forms.append(name, form);
    }
    lesson.append(summary, intro, guide, forms); li.append(lesson);
  }
  li._entry = entry;
  return li;
}

function applyMetadata(meta) {
  if (metadata && metadata.exactJapaneseOnly === meta.exactJapaneseOnly) return;
  metadata = meta;
  labels = meta.tags || {};
  const coverage = $('coverage');
  if (meta.exactJapaneseOnly) {
    mode = 'ja';
    modes[0]?.closest('[role="group"]')?.setAttribute('hidden', '');
    updateMode();
    input.placeholder = '例：食べる、たべる、チャーハン';
    input.setAttribute('aria-describedby', 'coverage');
    const intro = document.querySelector('#search-view .intro > p:last-child');
    if (intro) intro.textContent = '输入日语单词或假名，查看读音、词性、英语释义及可用的中文词源。';
    coverage.textContent = 'ウェブ版 · 日本語の表記・読みの完全一致。前方一致と中国語・英語からの検索は拡張機能版で利用できます。';
  } else {
    const fmt = n => n.toLocaleString('ja-JP');
    coverage.textContent = `${fmt(meta.entries)} 語収録 · 中文 ${fmt(meta.zh)} 語 · English ${fmt(meta.en)} 語`;
  }
  if (!input.value.trim()) status.textContent = meta.exactJapaneseOnly ? promptWeb : promptFull;
}

function clearResults() {
  list.replaceChildren(); offset = 0; more.hidden = true;
  status.textContent = metadata?.exactJapaneseOnly ? promptWeb : promptFull;
}
async function lookup(append = false) {
  clearTimeout(timer);
  const current = ++generation;
  const query = input.value.trim();
  if (!query) { list.removeAttribute('aria-busy'); clearResults(); return; }
  if (!append) { list.replaceChildren(); offset = 0; }
  more.hidden = true;
  status.textContent = '検索中…';
  list.setAttribute('aria-busy', 'true');
  try {
    const { entries, total, meta, resetResults } = await call('search', { query, mode, offset });
    if (current !== generation) return;
    applyMetadata(meta);
    if (resetResults) { list.replaceChildren(); offset = 0; }
    list.append(...entries.map(entry => { const row = result(entry); addSaveButton(row); return row; }));
    refreshSavedButtons();
    offset += entries.length;
    status.textContent = total ? `${total.toLocaleString('ja-JP')} 件 · ${offset.toLocaleString('ja-JP')} 件を表示` : meta.exactJapaneseOnly
      ? '見つかりませんでした。日本語の表記や読みを最後まで入力してください。'
      : '見つかりませんでした。短い語や別の言語でお試しください。';
    more.hidden = offset >= total;
  } catch {
    if (current === generation) status.textContent = isWeb
      ? '辞書データを読み込めませんでした。接続を確認するか、記事の設定からオフライン用データをダウンロードしてください。'
      : '辞書データを読み込めませんでした。拡張機能を再読み込みしてください。';
  } finally { if (current === generation) list.removeAttribute('aria-busy'); }
}
const dictionaryNav = [...document.querySelectorAll('[data-view]')];
const searchView = $('search-view'), wordbookView = $('wordbook-view'), bookList = $('wordbook');
const bookStatus = $('book-status');
async function readBook() {
  try { return normalizeBook(JSON.parse(localStorage.getItem(BOOK_KEY) || 'null')); } catch { return { schema: 1, words: [] }; }
}
async function writeBook() {
  localStorage.setItem(BOOK_KEY, JSON.stringify(book));
  updateBookSummary();
}
function hasWord(id) { return book.words.some(word => word.id === String(id)); }
function addSaveButton(row) {
  const button = element('button', '', 'word-action save-word');
  button.type = 'button'; button.dataset.action = 'save'; button.setAttribute('aria-label', '単語帳に追加');
  button.textContent = '単語帳に追加';
  row.querySelector('header').append(button);
}
function refreshSavedButtons() {
  list.querySelectorAll('[data-action="save"]').forEach(button => {
    const row = button.closest('[data-entry]'), saved = row && hasWord(row.dataset.entry);
    button.disabled = Boolean(saved); button.textContent = saved ? '登録済み' : '単語帳に追加';
    button.setAttribute('aria-label', saved ? '単語帳に登録済み' : '単語帳に追加');
  });
}
function updateBookSummary() {
  const now = Date.now(), words = book.words;
  const due = words.filter(word => word.dueAt <= now).length;
  $('book-count').textContent = String(words.length);
  const reviewCount = $('fdReviewCount');
  if (reviewCount) {
    reviewCount.textContent = String(due);
    reviewCount.closest('a').setAttribute('aria-label', `${barCopy().review}: ${due}`);
  }
  if (!wordbookView) return;
  $('total-words').textContent = String(words.length);
  $('due-words').textContent = String(due);
  $('learned-words').textContent = String(words.filter(word => word.reviews >= 3).length);
}
function wordMatches(word, query) {
  if (!query) return true;
  const entryText = JSON.stringify(word.entry);
  return `${entryText} ${word.note} ${word.tags.join(' ')}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}
function renderBook() {
  updateBookSummary();
  const query = $('book-filter').value.trim();
  const now = Date.now();
  const words = book.words.filter(word => (bookFilter !== 'due' || word.dueAt <= now) && wordMatches(word, query))
    .sort((a, b) => a.dueAt - b.dueAt || b.addedAt - a.addedAt);
  bookList.replaceChildren();
  for (const word of words) {
    const row = result(word.entry); row.dataset.savedId = word.id;
    const action = element('div', '', 'word-actions');
    const remove = element('button', '削除', 'word-action'); remove.type = 'button'; remove.dataset.action = 'remove';
    remove.setAttribute('aria-label', `${word.entry[1][0] || word.entry[2][0]}を単語帳から削除`);
    const note = element('textarea'); note.maxLength = 1000; note.rows = 2; note.value = word.note;
    note.placeholder = '覚え方や使い分けをメモ'; note.setAttribute('aria-label', '単語のメモ');
    const tags = element('input'); tags.type = 'text'; tags.maxLength = 384; tags.value = word.tags.join(', ');
    tags.placeholder = 'タグ（カンマ区切り）'; tags.setAttribute('aria-label', '単語のタグ');
    const saveMeta = element('button', 'メモ・タグを保存'); saveMeta.type = 'button'; saveMeta.dataset.action = 'metadata';
    const controls = element('div', '', 'wordbook-meta'); controls.append(note, tags, saveMeta, remove);
    action.append(controls);
    const info = element('p', `追加 ${new Date(word.addedAt).toLocaleDateString()} · 復習 ${word.reviews}回 · 次回 ${word.dueAt <= now ? '今日' : new Date(word.dueAt).toLocaleDateString()}`, 'muted word-meta');
    row.append(info, action); bookList.append(row);
  }
  $('wordbook-view').classList.toggle('is-empty', words.length === 0);
  if (!book.words.length) bookStatus.textContent = 'まだ単語がありません。辞書で気になる単語を単語帳に追加してください。';
  else if (!words.length) bookStatus.textContent = '条件に合う単語はありません。';
  else bookStatus.textContent = `${words.length} 語を表示中`;
  refreshSavedButtons();
}
const reviewView = $('review-view'), reviewStatus = $('review-status');
function showView(name) {
  searchView.hidden = name !== 'search';
  wordbookView.hidden = name !== 'wordbook';
  reviewView.hidden = name !== 'review';
  dictionaryNav.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === name)));
  revealCurrentTab();
  if (name === 'wordbook') renderBook();
  document.querySelector('footer').hidden = name !== 'search';
}
function viewFromHash() {
  return location.hash === '#wordbook' ? 'wordbook' : location.hash === '#review' ? 'review' : 'search';
}
function navigate(name) {
  const hash = name === 'search' ? '' : `#${name}`;
  if (location.hash !== hash) history.pushState(null, '', hash || location.pathname + location.search);
  showView(name);
  if (name === 'review') void startReview();
  window.scrollTo(0, 0);
}
function bindNavigation() {
  dictionaryNav.forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
  document.querySelector('.bar-streak')?.addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate('review');
  });
  window.addEventListener('hashchange', () => {
    const name = viewFromHash();
    showView(name);
    if (name === 'review' && !activeReview) void startReview();
    window.scrollTo(0, 0);
  });
}
list?.addEventListener('click', async event => {
  const button = event.target.closest('[data-action="save"]');
  if (!button || button.disabled) return;
  const row = button.closest('[data-entry]'), entry = row?._entry;
  if (!entry) return;
  const word = { id: String(entry[0]), entry, note: '', tags: [], addedAt: Date.now(), dueAt: Date.now(), intervalDays: 0, ease: 2.5, reviews: 0, lapses: 0, lastReviewedAt: 0 };
  book = await readBook();
  if (!hasWord(word.id)) book.words.push(word);
  try { await writeBook(); button.disabled = true; button.textContent = '登録済み'; button.setAttribute('aria-label', '単語帳に登録済み'); bookStatus.textContent = `${entry[1][0] || entry[2][0]}を単語帳に追加しました。`; }
  catch { status.textContent = '単語帳に保存できませんでした。空き容量を確認してください。'; }
});
bookList?.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const row = button.closest('[data-saved-id]'), id = row?.dataset.savedId;
  if (!id) return;
  book = await readBook();
  const index = book.words.findIndex(word => word.id === id);
  if (index < 0) return renderBook();
  if (button.dataset.action === 'remove') {
    book.words.splice(index, 1); await writeBook(); renderBook(); bookStatus.textContent = '単語を単語帳から削除しました。';
  } else if (button.dataset.action === 'metadata') {
    book.words[index].note = row.querySelector('textarea').value.slice(0, 1000);
    book.words[index].tags = [...new Set(row.querySelector('input').value.split(',').map(tag => tag.trim()).filter(Boolean))].slice(0, 12);
    await writeBook(); renderBook(); bookStatus.textContent = 'メモとタグを保存しました。';
  }
});
$('book-filter')?.addEventListener('input', renderBook);
document.querySelectorAll('[data-book-filter]').forEach(button => button.addEventListener('click', () => {
  bookFilter = button.dataset.bookFilter;
  document.querySelectorAll('[data-book-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  renderBook();
}));
$('export-book')?.addEventListener('click', () => {
  const data = JSON.stringify({ app: 'Fudoki', wordbookVersion: 1, exportedAt: new Date().toISOString(), words: book.words }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json;charset=utf-8' }));
  const anchor = element('a'); anchor.href = url; anchor.download = `fudoki-wordbook-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  bookStatus.textContent = '単語帳を書き出しました。';
});
$('import-book-button')?.addEventListener('click', () => $('import-book').click());
$('import-book')?.addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    if (file.size > 10_000_000) throw new Error('ファイルが大きすぎます。');
    const data = JSON.parse(await file.text());
    const current = JSON.parse(localStorage.getItem(BOOK_KEY) ?? 'null');
    const merged = mergeWordbookImport(current, data);
    if (merged.added) localStorage.setItem(BOOK_KEY, JSON.stringify(merged.book));
    book = merged.book;
    renderBook();
    bookStatus.textContent = `${merged.added} 語を単語帳に追加しました。重複・対象外 ${merged.skipped} 件。既存のメモと復習記録は保持しました。`;
  } catch (error) {
    bookStatus.textContent = error.name === 'QuotaExceededError'
      ? '空き容量が足りないため、追加しませんでした。'
      : error.message || '単語帳を読み込めませんでした。';
  } finally { event.target.value = ''; }
});
let activeReview;
function renderReview() {
  const section = $('review'), word = reviewQueue[reviewIndex];
  if (!word) {
    section.hidden = true; reviewQueue = []; activeReview = null;
    reviewStatus.textContent = '今日の復習が終わりました。'; return;
  }
  activeReview = word;
  $('review-progress').textContent = `${reviewIndex + 1} / ${reviewQueue.length}`;
  $('review-title').textContent = word.entry[1][0] || word.entry[2][0];
  $('review-reading').textContent = word.entry[2].join(' ・ ');
  $('review-answer').replaceChildren(); $('review-answer').hidden = true;
  $('review-ratings').hidden = true; $('show-answer').hidden = false;
  reviewStatus.textContent = '';
  section.hidden = false;
  $('show-answer').focus({ preventScroll: true });
}
async function startReview() {
  if (activeReview) return;
  book = await readBook();
  if (reviewView.hidden || activeReview) return;
  updateBookSummary();
  reviewQueue = book.words.filter(word => word.dueAt <= Date.now()).sort((a, b) => a.dueAt - b.dueAt);
  reviewIndex = 0;
  if (!reviewQueue.length) {
    $('review').hidden = true;
    reviewStatus.textContent = '今日の復習はありません。';
    return;
  }
  renderReview();
}
$('start-review')?.addEventListener('click', () => navigate('review'));
$('end-review')?.addEventListener('click', () => {
  reviewQueue = []; activeReview = null; $('review').hidden = true;
  navigate('wordbook');
  $('start-review').focus({ preventScroll: true });
});
$('show-answer')?.addEventListener('click', () => {
  const word = activeReview; if (!word) return;
  const answer = $('review-answer'); answer.replaceChildren();
  if (word.entry[4].length) answer.append(senses('中文释义', 'zh-Hans', word.entry[4], true));
  if (word.entry[3].length) answer.append(senses('English definitions', 'en', word.entry[3]));
  if (word.note) answer.append(element('p', word.note, 'word-note'));
  $('show-answer').hidden = true; answer.hidden = false; $('review-ratings').hidden = false;
});
$('review-ratings')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-rating]'); if (!button || !activeReview) return;
  book = await readBook();
  const index = book.words.findIndex(word => word.id === activeReview.id);
  if (index >= 0) book.words[index] = reviewWord(book.words[index], button.dataset.rating);
  await writeBook(); reviewIndex++; renderReview();
});
async function refreshBook() {
  book = await readBook();
  if (wordbookView && !wordbookView.hidden) renderBook();
  else updateBookSummary();
}

function updateMode() {
  modes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
}
function initDictionary() {
  bindNavigation();
  updateMode();
  form.addEventListener('submit', event => { event.preventDefault(); lookup(); });
  input.addEventListener('input', event => {
    if (event.isComposing) return;
    clearTimeout(timer); generation++; more.hidden = true;
    if (!input.value.trim()) { list.removeAttribute('aria-busy'); clearResults(); return; }
    timer = setTimeout(() => lookup(), 160);
  });
  input.addEventListener('compositionend', () => { clearTimeout(timer); timer = setTimeout(() => lookup(), 160); });
  modes.forEach(button => button.addEventListener('click', () => { mode = button.dataset.mode; updateMode(); lookup(); }));
  more.addEventListener('click', () => lookup(true));
  call('meta').then(applyMetadata).catch(() => {});
  input.value = (params.get('q') || '').slice(0, 80);
  const initialView = viewFromHash();
  showView(initialView);
  if (initialView === 'review') void startReview();
  lookup();
}

// Use the homepage's preferences but leave dictionary content and search modes independent.
const barStrings = {
  ja: { display: '表示', translation: '翻訳', home: 'ホーム', articles: '記事', dictionary: '辞書', wordbook: '単語帳', review: '復習', download: '拡張機能を入手', account: 'ログイン / アカウント', nav: '主要ナビゲーション', light: 'ライトテーマに切り替える', dark: 'ダークテーマに切り替える' },
  zh: { display: '显示', translation: '翻译', home: '首页', articles: '文章', dictionary: '词典', wordbook: '单词本', review: '复习', download: '获取浏览器扩展', account: '登录 / 用户中心', nav: '主要导航', light: '切换到浅色主题', dark: '切换到深色主题' },
  en: { display: 'Language', translation: 'Translate', home: 'Home', articles: 'Library', dictionary: 'Dictionary', wordbook: 'Wordbook', review: 'Review', download: 'Get the extension', account: 'Log in / Account', nav: 'Primary navigation', light: 'Switch to light theme', dark: 'Switch to dark theme' }
};
const languages = [{ value: 'ja', label: '日本語' }, { value: 'zh', label: '中文' }, { value: 'en', label: 'English' }];
function preference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function savePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The control still updates for this page. */ }
}
function displayLanguage() {
  return [preference('fudoki:lang'), preference('fudoki:landingLang')].find(value => Object.hasOwn(barStrings, value)) || 'ja';
}
let barLanguage = displayLanguage();
const barCopy = () => barStrings[barLanguage];
const bar = document.querySelector('body > .product-bar');
const tabStrip = bar.querySelector('.product-links');
function revealCurrentTab() {
  const current = tabStrip.querySelector('[aria-pressed="true"], [aria-current="location"]');
  if (!current) return;
  const tab = current.getBoundingClientRect(), strip = tabStrip.getBoundingClientRect();
  if (tab.right > strip.right) tabStrip.scrollLeft += Math.ceil(tab.right - strip.right);
  else if (tab.left < strip.left) tabStrip.scrollLeft -= Math.ceil(strip.left - tab.left);
}
function currentTheme() {
  const saved = preference('fudoki:theme');
  return saved === 'dark' || saved === 'light' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function initProductBar() {
  const themeToggle = $('dictionary-theme-toggle');
  const avatar = bar.querySelector('.bar-avatar');
  const applyTheme = (theme = currentTheme()) => {
    document.documentElement.dataset.theme = theme;
    const label = barCopy()[theme === 'dark' ? 'light' : 'dark'];
    themeToggle.setAttribute('aria-label', label);
    themeToggle.title = label;
  };
  function localize() {
    const copy = barCopy();
    bar.lang = barLanguage;
    bar.querySelectorAll('[data-bar-text]').forEach(node => { node.textContent = copy[node.dataset.barText]; });
    tabStrip.setAttribute('aria-label', copy.nav);
    avatar?.setAttribute('aria-label', copy.account);
    applyTheme(document.documentElement.dataset.theme || currentTheme());
    updateBookSummary();
    revealCurrentTab();
  }
  if (isWeb) {
    bar.querySelectorAll('[data-web-only]').forEach(link => { link.hidden = false; });
    bar.querySelectorAll('[data-web-href]').forEach(link => { link.href = link.dataset.webHref; });
  }
  const languageRow = bar.querySelector('.bar-langs');
  let display, translation;
  const targetLanguage = () => {
    const value = preference('fudoki:translationTarget');
    return languages.some(option => option.value === value) ? value : 'en';
  };
  if (window.FDSelect) {
    function mount(id, label, value, onChange) {
      const node = $(id);
      const control = window.FDSelect.create(node, { options: languages, value, onChange });
      node.querySelector('.fd-select-value').id = `${id}-value`;
      node.querySelector('button').setAttribute('aria-labelledby', `${label} ${id}-value`);
      node.querySelector('[role="listbox"]').setAttribute('aria-labelledby', label);
      return control;
    }
    display = mount('fdLangSelect', 'display-language-label', barLanguage, value => {
      barLanguage = value;
      savePreference('fudoki:lang', value);
      savePreference('fudoki:landingLang', value);
      localize();
    });
    translation = mount('fdTranslationSelect', 'translation-language-label', targetLanguage(), value => {
      savePreference('fudoki:translationTarget', value);
    });
    languageRow.hidden = false;
  }
  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    savePreference('fudoki:theme', next);
    applyTheme(next);
  });
  window.addEventListener('storage', event => {
    if (event.key === 'fudoki:theme') applyTheme();
    else if (event.key === BOOK_KEY) void refreshBook();
    else if (event.key === 'fudoki:lang' || event.key === 'fudoki:landingLang') {
      barLanguage = displayLanguage();
      display?.setValue(barLanguage);
      localize();
    } else if (event.key === 'fudoki:translationTarget') translation?.setValue(targetLanguage());
  });
  window.addEventListener('resize', revealCurrentTab);
  localize();
}

initProductBar();
if (form) initDictionary();
void refreshBook();
