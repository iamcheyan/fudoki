(() => {
  const demo = document.querySelector('.specimen');
  if (!demo) return;

  const scenes = [...demo.querySelectorAll('.demo-scene')];
  const controls = [...demo.querySelectorAll('[data-demo-to]')];
  const caption = demo.querySelector('.demo-caption');
  const labels = ['日语分词与词形', '日语单词词典', '英语单词词典', '英语离线翻译'];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let activeIndex = 0;
  let timer;
  let paused = false;

  function show(index) {
    activeIndex = index;
    scenes.forEach((scene, sceneIndex) => {
      const active = sceneIndex === activeIndex;
      scene.classList.toggle('is-active', active);
      scene.setAttribute('aria-hidden', String(!active));
    });
    controls.forEach((control, controlIndex) => {
      control.setAttribute('aria-pressed', String(controlIndex === activeIndex));
    });
    caption.textContent = labels[activeIndex];
  }

  function stop() {
    clearInterval(timer);
    timer = undefined;
  }

  function start() {
    stop();
    if (paused || reduceMotion.matches || document.hidden) return;
    timer = setInterval(() => show((activeIndex + 1) % scenes.length), 6000);
  }

  controls.forEach((control, index) => {
    control.addEventListener('click', () => {
      show(index);
      start();
    });
  });
  demo.addEventListener('pointerenter', () => { paused = true; stop(); });
  demo.addEventListener('pointerleave', () => { paused = false; start(); });
  demo.addEventListener('focusin', () => { paused = true; stop(); });
  demo.addEventListener('focusout', event => {
    if (!demo.contains(event.relatedTarget)) { paused = false; start(); }
  });
  document.addEventListener('visibilitychange', start);
  reduceMotion.addEventListener('change', start);
  start();
})();
