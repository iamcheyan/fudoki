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
