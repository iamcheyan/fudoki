// Shared behaviour for the site bar: display language, translation target,
// review count and light/dark toggle. All three preferences already exist in
// the workspace, so the bar only reads and writes the same storage keys.
(() => {
  const root = document.documentElement;
  const store = {
    get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  };

  const langSelect = document.getElementById('fdLangSelect');
  const targetSelect = document.getElementById('fdTranslationSelect');
  if (langSelect) {
    const current = store.get('fudoki:lang', 'ja');
    if ([...langSelect.options].some(option => option.value === current)) langSelect.value = current;
    langSelect.addEventListener('change', () => {
      store.set('fudoki:lang', langSelect.value);
      store.set('fudoki:landingLang', langSelect.value);
      location.reload();
    });
  }
  if (targetSelect) {
    const current = store.get('fudoki:translationTarget', 'en');
    if ([...targetSelect.options].some(option => option.value === current)) targetSelect.value = current;
    targetSelect.addEventListener('change', () => {
      store.set('fudoki:translationTarget', targetSelect.value);
      location.reload();
    });
  }

  const review = document.querySelector('#fdReviewCount');
  if (review) {
    let due = 0;
    try {
      const book = JSON.parse(store.get('fudoki:wordbook', 'null'));
      const words = Array.isArray(book?.words) ? book.words : [];
      due = words.filter(word => Number(word.dueAt) <= Date.now()).length;
    } catch (_) {}
    review.textContent = String(due);
    review.closest('.bar-streak')?.setAttribute('title', due ? `${due} 語が復習待ちです` : '復習待ちの単語はありません');
  }

  const themeButton = document.getElementById('themeToggle');
  if (themeButton) {
    const label = () => themeButton.setAttribute('aria-label', root.dataset.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题');
    label();
    themeButton.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      store.set('fudoki:theme', next);
      label();
    });
  }
})();
