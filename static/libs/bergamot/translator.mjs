// Plain-text local translation. One worker owns the one or two models for a route.
export const LANGUAGES = Object.freeze(['ja', 'en', 'zh']);
export const MAX_TEXT_LENGTH = 4000;

export function createTranslator({ source, target }) {
  if (!LANGUAGES.includes(source) || !LANGUAGES.includes(target) || source === target) {
    throw new RangeError('Choose two distinct Bergamot languages: ja, en or zh.');
  }
  const worker = new Worker(new URL('./translator.worker.js', import.meta.url));
  const pending = new Map();
  let nextId = 0;
  let failure;

  function stop(error) {
    if (failure) return;
    failure = error;
    worker.terminate();
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  }

  worker.onmessage = ({ data: { id, translation, error } }) => {
    const task = pending.get(id);
    if (!task) return;
    if (error) {
      stop(new Error(error));
      return;
    }
    clearTimeout(task.timer);
    pending.delete(id);
    task.resolve(translation);
  };
  worker.onerror = event => stop(new Error(event.message || 'Could not start the Bergamot worker.'));
  worker.onmessageerror = () => stop(new Error('Could not read the Bergamot worker response.'));

  return Object.freeze({
    async translate(text) {
      if (failure) throw failure;
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH) {
        throw new RangeError(`Bergamot requires 1–${MAX_TEXT_LENGTH} nonblank UTF-16 code units of plain text.`);
      }
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => stop(new Error('Bergamot timed out.')), 60000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, source, target, text });
      });
    },
    close() { stop(new DOMException('Bergamot translator closed.', 'AbortError')); },
  });
}
