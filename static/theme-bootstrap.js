(() => {
  try {
    const preference = localStorage.getItem('fudoki:theme');
    if (preference === 'dark' || preference === 'light') {
      document.documentElement.dataset.theme = preference;
    }
  } catch (_) {}
})();
