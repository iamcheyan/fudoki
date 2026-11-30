import { createPackagedDictionary } from './dictionary-engine.mjs';

const dictionary = createPackagedDictionary(new URL('./dictionary-data/', import.meta.url));

self.addEventListener('message', async ({ data }) => {
  try {
    const value = data.type === 'meta' ? await dictionary.meta() : await dictionary.search(data.query, data.mode, data.offset);
    self.postMessage({ id: data.id, value });
  } catch (error) {
    console.error(error);
    self.postMessage({ id: data.id, failed: true });
  }
});
