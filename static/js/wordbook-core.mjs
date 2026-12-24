const SCHEMA = 1;
const MAX_WORDS = 20000;
const MAX_NOTE = 1000;
const MAX_TAGS = 12;

function cleanWord(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.entry) || value.entry.length < 6) return null;
  const [entryId, spellings, readings, english, chinese, common] = value.entry;
  if (typeof entryId !== 'string' || !entryId || !Array.isArray(spellings) || !Array.isArray(readings) ||
      !Array.isArray(english) || !Array.isArray(chinese) || typeof common !== 'boolean' || value.id !== entryId) return null;
  return {
    id: entryId,
    entry: [entryId, spellings.slice(0, 12), readings.slice(0, 12), english.slice(0, 20), chinese.slice(0, 20), common],
    note: typeof value.note === 'string' ? value.note.slice(0, MAX_NOTE) : '',
    tags: [...new Set((Array.isArray(value.tags) ? value.tags : []).filter(tag => typeof tag === 'string').map(tag => tag.trim().slice(0, 32)).filter(Boolean))].slice(0, MAX_TAGS),
    addedAt: Number.isFinite(value.addedAt) ? Math.max(0, value.addedAt) : Date.now(),
    dueAt: Number.isFinite(value.dueAt) ? Math.max(0, value.dueAt) : Date.now(),
    intervalDays: Number.isFinite(value.intervalDays) ? Math.max(0, value.intervalDays) : 0,
    ease: Number.isFinite(value.ease) ? Math.max(1.3, Math.min(3, value.ease)) : 2.5,
    reviews: Number.isInteger(value.reviews) ? Math.max(0, value.reviews) : 0,
    lapses: Number.isInteger(value.lapses) ? Math.max(0, value.lapses) : 0,
    lastReviewedAt: Number.isFinite(value.lastReviewedAt) ? Math.max(0, value.lastReviewedAt) : 0
  };
}

export function normalizeBook(value) {
  const words = Array.isArray(value?.words) ? value.words.slice(0, MAX_WORDS).map(cleanWord).filter(Boolean) : [];
  return { schema: SCHEMA, words: [...new Map(words.map(word => [word.id, word])).values()] };
}

export function reviewWord(value, rating, now = Date.now()) {
  const word = cleanWord(value);
  if (!word || !['again', 'hard', 'good', 'easy'].includes(rating)) throw new Error('Invalid word or review rating');
  const interval = word.intervalDays;
  let intervalDays = interval, ease = word.ease;
  if (rating === 'again') intervalDays = 10 / 1440;
  if (rating === 'hard') { intervalDays = interval < 1 ? 1 : Math.max(interval + 0.3, interval * 1.2); ease = Math.max(1.3, ease - 0.15); }
  if (rating === 'good') intervalDays = interval < 1 ? 1 : Math.max(1, interval * ease);
  if (rating === 'easy') { intervalDays = interval < 1 ? 3 : Math.max(2, interval * ease * 1.3); ease = Math.min(3, ease + 0.15); }
  return cleanWord({ ...word, intervalDays, ease, reviews: word.reviews + 1, lapses: word.lapses + Number(rating === 'again'), lastReviewedAt: now, dueAt: now + intervalDays * 86_400_000 });
}

export function validateImport(value) {
  if (value?.app !== 'Fudoki' || value.wordbookVersion !== SCHEMA || !Array.isArray(value.words) || value.words.length > MAX_WORDS) {
    throw new Error('単語帳ファイルの形式が正しくありません。');
  }
  const words = value.words.map(cleanWord);
  if (words.some(word => !word)) throw new Error('単語帳に読み込めない項目があります。');
  if (new Set(words.map(word => word.id)).size !== words.length) throw new Error('単語帳に同じ ID が重複しています。');
  return { schema: SCHEMA, words };
}

// Japanese Reading Assistant's options page exports SYNC_EXPORT_DELTA, even
// for a full export (since = 0). Never apply remote deletions to local words.
function timestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15 ? value : 0;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function surface(value) {
  return text(value).normalize('NFKC').toLowerCase();
}

function reading(value) {
  return surface(value).replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96));
}

function assistantWord(item, now) {
  const word = text(item.word), kana = text(item.kana) || text(item.reading);
  const id = 'jra:' + JSON.stringify([surface(word), reading(kana)]);
  const glosses = [text(item.meaning)];
  if (Array.isArray(item.senses)) {
    for (const sense of item.senses.slice(0, 8)) {
      if (Array.isArray(sense?.terms)) glosses.push(sense.terms.map(text).filter(Boolean).join('、'));
    }
  }
  const meanings = [...new Set(glosses.filter(Boolean))];
  const sentences = [item.sentence, ...(Array.isArray(item.sentences) ? item.sentences : [])];
  const note = [...new Set([item.note, item.pitch, ...sentences].map(text).filter(Boolean))].join('\n');
  const tags = Array.isArray(item.tags) ? item.tags.slice() : [];
  if (text(item.jlpt)) tags.push(item.jlpt);
  const dueAt = timestamp(item.dueAt);
  const lastReviewedAt = timestamp(item.lastReviewAt);
  const intervalDays = lastReviewedAt && dueAt > lastReviewedAt
    ? (dueAt - lastReviewedAt) / 86_400_000 : 0;
  return cleanWord({
    id, entry: [id, [word], kana ? [kana] : [], [], meanings.length ? [[[], meanings, []]] : [], false],
    note, tags, addedAt: timestamp(item.createdAt) || now, dueAt: dueAt || now, lastReviewedAt, intervalDays,
    reviews: item.reviews, lapses: item.lapses
  });
}

function assistantWords(data, now) {
  const invalid = new Error('Japanese Reading Assistant の同期ファイルの形式が正しくありません。');
  if (data.schemaVersion !== '1.6.4' || !timestamp(data.exportedAt) ||
      !Number.isSafeInteger(data.since) || data.since < 0 || !Array.isArray(data.items) ||
      data.items.length > MAX_WORDS || !Array.isArray(data.tombstones)) throw invalid;
  const deleted = new Map();
  for (const marker of data.tombstones) {
    const key = surface(marker?.word);
    if (!key || !timestamp(marker.deletedAt)) throw invalid;
    deleted.set(key, Math.max(deleted.get(key) || 0, marker.deletedAt));
  }
  const words = [];
  for (const item of data.items) {
    const key = surface(item?.word);
    if (!key || item.word.length > 120) throw invalid;
    if (item.deletedAt != null || item.type === 'sentence' || item.graduated) continue;
    const touched = timestamp(item.updatedAt) || timestamp(item.createdAt);
    if (deleted.has(key) && deleted.get(key) >= touched) continue;
    words.push(assistantWord(item, now));
  }
  return words;
}

// Compare spellings and readings across different dictionary ID namespaces.
// Missing readings only match other missing readings, preserving homographs.
function wordKeys({ entry: [, spellings, readings] }) {
  const forms = spellings.length ? spellings : readings;
  const sounds = readings.length ? readings.map(reading) : [''];
  return forms.flatMap(form => sounds.map(sound => JSON.stringify([surface(form), sound])));
}

export function mergeWordbookImport(current, data, now = Date.now()) {
  // Refuse to overwrite a corrupt or newer local library with a partial recovery.
  if (current !== null && current?.schema !== SCHEMA) throw new Error('保存済みの単語帳を確認してください。');
  if (current) validateImport({ app: 'Fudoki', wordbookVersion: SCHEMA, words: current.words });
  const words = current ? current.words.slice() : [];
  const assistant = data?.schemaVersion === '1.6.4' && !data.app;
  const incoming = assistant ? assistantWords(data, now) : validateImport(data).words;
  const ids = new Set(words.map(word => word.id));
  const keys = new Set();
  if (assistant) for (const word of words) for (const key of wordKeys(word)) keys.add(key);
  const before = words.length;
  for (const word of incoming) {
    if (ids.has(word.id)) continue;
    if (assistant) {
      const candidates = wordKeys(word);
      if (candidates.some(key => keys.has(key))) continue;
      for (const key of candidates) keys.add(key);
    }
    ids.add(word.id);
    words.push(word);
  }
  if (words.length > MAX_WORDS) throw new Error('単語帳の上限（20,000 語）を超えるため、追加しませんでした。');
  const added = words.length - before;
  return { book: { schema: SCHEMA, words }, added, skipped: (assistant ? data.items.length : incoming.length) - added };
}
