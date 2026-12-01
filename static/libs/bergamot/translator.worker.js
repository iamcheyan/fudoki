// The unmodified Mozilla glue is a classic script exposing loadBergamot().
const assets = './assets/v1/';
const modelConfig = `beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft`;

async function asset(filename) {
  const response = await fetch(assets + filename, { redirect: 'error' });
  if (!response.ok) throw new Error(`Bergamot asset unavailable: ${filename} (HTTP ${response.status}).`);
  return response;
}

async function initialize(source, target) {
  importScripts(assets + 'bergamot-translator.js');
  const wasmBinary = await (await asset('bergamot-translator.wasm')).arrayBuffer();
  const runtime = await new Promise((resolve, reject) => {
    const module = loadBergamot({
      wasmBinary,
      INITIAL_MEMORY: 234291200,
      print() {},
      onRuntimeInitialized: () => resolve(module),
      onAbort: reason => reject(new Error(`Bergamot WASM aborted: ${reason}`)),
    });
  });
  const service = new runtime.BlockingService({ cacheSize: 0 });
  const models = [];
  const legs = source === 'en' || target === 'en' ? [[source, target]] : [[source, 'en'], ['en', target]];
  for (const [from, to] of legs) {
    const key = from + to;
    const names = [`model.${key}.intgemm.alphas.bin`, `lex.50.50.${key}.s2t.bin`,
      ...(from === 'en' ? [`srcvocab.${key}.spm`, `trgvocab.${key}.spm`] : [`vocab.${key}.spm`])];
    const [model, lex, ...vocabs] = await Promise.all(names.map(async (name, i) => {
      const response = await asset(name + '.gz');
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const memory = new runtime.AlignedMemory(bytes.length, i === 0 ? 256 : 64);
      memory.getByteArrayView().set(bytes);
      return memory;
    }));
    const vocabList = new runtime.AlignedMemoryList();
    for (const vocab of vocabs) vocabList.push_back(vocab);
    try {
      models.push(new runtime.TranslationModel(from, to, modelConfig, model, lex, vocabList, null));
    } finally { vocabList.delete(); }
  }
  return { runtime, service, models };
}

let engine;
self.onmessage = async ({ data: { id, source, target, text } }) => {
  try {
    const { runtime, service, models } = await (engine ??= initialize(source, target));
    const input = new runtime.VectorString();
    const options = new runtime.VectorResponseOptions();
    let responses;
    try {
      input.push_back(text);
      options.push_back({ html: false, alignment: false, qualityScores: false });
      responses = models.length === 1
        ? service.translate(models[0], input, options)
        : service.translateViaPivoting(...models, input, options);
      self.postMessage({ id, translation: responses.get(0).getTranslatedText() });
    } finally {
      responses?.delete();
      options.delete();
      input.delete();
    }
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
