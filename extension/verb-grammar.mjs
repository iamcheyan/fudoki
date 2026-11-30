const ROWS = {
  'う': ['わ','い','う','え','お'], 'く': ['か','き','く','け','こ'], 'ぐ': ['が','ぎ','ぐ','げ','ご'],
  'す': ['さ','し','す','せ','そ'], 'つ': ['た','ち','つ','て','と'], 'ぬ': ['な','に','ぬ','ね','の'],
  'ぶ': ['ば','び','ぶ','べ','ぼ'], 'む': ['ま','み','む','め','も'], 'る': ['ら','り','る','れ','ろ']
};

const lesson = {
  dictionary: ['辞書形', '词典形／原形；用于查词，也可直接表达习惯或一般事实。', '毎日、日本語を勉強する。'],
  masu: ['ます形', '礼貌体非过去肯定；连接ます。', '毎日、日本語を勉強します。'],
  politeNegative: ['ます形・否定', '礼貌体非过去否定；词干＋ません。', '今日は勉強しません。'],
  politePast: ['ます形・过去', '礼貌体过去肯定；词干＋ました。', '昨日、図書館で勉強しました。'],
  politePastNegative: ['ます形・过去否定', '礼貌体过去否定；词干＋ませんでした。', '昨日は勉強しませんでした。'],
  negative: ['ない形', '普通体非过去否定；ない可继续变化为なかった（过去否定）。', '今日は勉強しない。'],
  negativePast: ['ない形・过去', '普通体过去否定；ない变为なかった。', '昨日は勉強しなかった。'],
  te: ['て形', '连接动作、请求或状态；常见结构：てください、ています、てもいい。', '本を読んで、メモします。'],
  past: ['た形', '普通体过去；たら可表示条件或先后，たり可列举动作。', '昨日、本を読んだ。'],
  potential: ['可能形', '表示能力或可能；很多动词可把对象助词を换成が。', '日本語が読める。'],
  passive: ['受身形', '表示受到动作或客观被动；施事常用に标记。', '先生にほめられた。'],
  causative: ['使役形', '表示让／使某人做；对象常用に或を，具体助词取决于句子。', '先生は学生に本を読ませる。'],
  causativePassive: ['使役受身形', '表示被迫做某事；口语中五段动词常见缩约形。', '私は野菜を食べさせられた。'],
  volitional: ['意向形', '表示提议、意志；也用于意向形＋と思う表达打算。', '一緒に勉強しよう。'],
  conditional: ['ば形', '表示“如果……就……”；后句说明条件成立时的结果。', '時間があれば、辞書を使う。'],
  tara: ['たら形', '表示假设条件，也可表示前项完成后再做后项。', '家に帰ったら、復習する。'],
  imperative: ['命令形', '直接命令语气较强；日常请求通常用てください。', '早く来い。'],
};

function stems(lemma, codes) {
  const irregular = codes.includes('vk') || lemma === '来る' || lemma === 'くる';
  if (irregular) return { kind: 'kuru', base: lemma.slice(0, -2), dictionary: lemma };
  if (codes.some(code => code === 'vs' || code === 'vs-i' || code === 'vs-s') || lemma === 'する' || lemma.endsWith('する')) {
    const base = lemma.endsWith('する') ? lemma.slice(0, -2) : lemma;
    return { kind: 'suru', base, dictionary: lemma.endsWith('する') ? lemma : `${lemma}する` };
  }
  if (codes.includes('v1') || codes.includes('v1-s')) return { kind: 'ichidan', base: lemma.endsWith('る') ? lemma.slice(0, -1) : lemma, dictionary: lemma };
  const ending = [...lemma].at(-1);
  if (ROWS[ending] && codes.some(code => code.startsWith('v5'))) return { kind: 'godan', base: lemma.slice(0, -1), row: ROWS[ending], ending, dictionary: lemma };
  return null;
}

function makeForms(s) {
  if (!s) return null;
  if (s.kind === 'kuru') return {
    dictionary: s.dictionary, masu: '来ます', politeNegative:'来ません', politePast:'来ました', politePastNegative:'来ませんでした', negative: '来ない', negativePast:'来なかった', te: '来て', past: '来た', potential: '来られる', passive: '来られる',
    causative: '来させる', causativePassive: '来させられる', volitional: '来よう', conditional: '来れば', tara: '来たら', imperative: '来い'
  };
  if (s.kind === 'suru') {
    const b = s.base;
    return { dictionary: s.dictionary, masu: `${b}します`, politeNegative:`${b}しません`, politePast:`${b}しました`, politePastNegative:`${b}しませんでした`, negative: `${b}しない`, negativePast:`${b}しなかった`, te: `${b}して`, past: `${b}した`, potential: `${b}できる`, passive: `${b}される`,
      causative: `${b}させる`, causativePassive: `${b}させられる`, volitional: `${b}しよう`, conditional: `${b}すれば`, tara: `${b}したら`, imperative: `${b}しろ` };
  }
  if (s.kind === 'ichidan') {
    const b = s.base;
    return { dictionary: s.dictionary, masu: `${b}ます`, politeNegative:`${b}ません`, politePast:`${b}ました`, politePastNegative:`${b}ませんでした`, negative: `${b}ない`, negativePast:`${b}なかった`, te: `${b}て`, past: `${b}た`, potential: `${b}られる`, passive: `${b}られる`,
      causative: `${b}させる`, causativePassive: `${b}させられる`, volitional: `${b}よう`, conditional: `${b}れば`, tara: `${b}たら`, imperative: `${b}ろ` };
  }
  const b = s.base, [a,i,u,e,o] = s.row;
  const teTail = ({'う':'って','つ':'って','る':'って','む':'んで','ぶ':'んで','ぬ':'んで','く':'いて','ぐ':'いで','す':'して'})[s.ending];
  const pastTail = teTail?.endsWith('で') ? teTail.slice(0,-1)+'だ' : teTail?.slice(0,-1)+'た';
  const causativePassive = `${b}${a}せられる`;
  if (s.dictionary === 'ある') return { dictionary:'ある', masu:'あります', politeNegative:'ありません', politePast:'ありました', politePastNegative:'ありませんでした', negative:'ない', negativePast:'なかった', te:'あって', past:'あった', potential:'（通常使いません）', passive:'あられる',
    causative:'あらせる', causativePassive:'あらせられる', volitional:'あろう', conditional:'あれば', tara:'あったら', imperative:'あれ' };
  return { dictionary:s.dictionary, masu:`${b}${i}ます`, politeNegative:`${b}${i}ません`, politePast:`${b}${i}ました`, politePastNegative:`${b}${i}ませんでした`, negative:`${b}${a}ない`, negativePast:`${b}${a}なかった`, te:s.dictionary === '行く' ? `${b}って` : `${b}${teTail}`,
    past:s.dictionary === '行く' ? `${b}った` : `${b}${pastTail}`, potential:`${b}${e}る`, passive:`${b}${a}れる`, causative:`${b}${a}せる`,
    causativePassive: causativePassive, volitional:`${b}${o}う`, conditional:`${b}${e}ば`, tara:`${b}${s.dictionary === '行く' ? 'った' : pastTail.slice(0,-1)+'た'}ら`,
    imperative:`${b}${e}` };
}

export function conjugateEntry(entry) {
  if (!Array.isArray(entry) || entry.length < 5) return null;
  const lemma = entry[1]?.[0] || entry[2]?.[0] || '';
  const codes = [...new Set([...entry[3], ...entry[4]].flatMap(sense => sense?.[0] || []))];
  const stem = stems(lemma, codes);
  if (!stem) return null;
  const forms = makeForms(stem);
  const guide = stem.kind === 'godan'
    ? `五段动词：词尾在五个元音行间变化。${lemma} → ${stem.base}${stem.row.join('・')}`
    : stem.kind === 'ichidan'
      ? `一段动词：通常去掉「る」，再接活用词尾。${lemma} → ${stem.base}＋ます／ない／て。`
      : stem.kind === 'suru'
        ? `サ变动词：「する」不规则变化；名词也常接「する」构成动词。${stem.dictionary} → ${stem.base}し／さ／す。`
        : 'カ变动词：「来る」是不规则变化，注意不同形式的读音也会改变。';
  return { lemma, type: stem.kind === 'godan' ? '五段動詞' : stem.kind === 'ichidan' ? '一段動詞' : stem.kind === 'suru' ? 'サ変動詞' : 'カ変動詞',
    guide, forms: Object.entries(lesson).map(([key, [name, explanation, example]]) => ({ key, name, form: forms[key], explanation, example })) };
}
