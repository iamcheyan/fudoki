#!/usr/bin/env python3
"""Build Fudoki's local lookup index from pinned upstream releases (Python 3 stdlib)."""
import argparse
import collections
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import tarfile
import tempfile
import unicodedata
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    'en': ('en.tgz', 'https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261123231529/jmdict-eng-3.6.2%2B20261123231529.json.tgz', 'fbeabd2f9dce8d5b2c831e1ee6f859f8f200dd6c96d7a16f0f0004dd5bc9c786'),
    'zh': ('zh.zip', 'https://github.com/greyindex/jitendex-yomitan-zh/releases/download/v2026.08.11-zh.4/jitendex-yomitan-zh-full-review-dedup-20260927.zip', '9872fc32d05e3f7ea9b5b70a253610e49d99b6eef7db519b96faad1bbec2b678'),
}
BUCKETS, PAGE = 128, 384


def checksum(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def source_archive(cache, spec):
    name, url, sha = spec
    path = cache / name
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as f:
            temp = Path(f.name)
        try:
            with urllib.request.urlopen(url, timeout=90) as response, temp.open('wb') as f:
                shutil.copyfileobj(response, f)
            if checksum(temp) != sha:
                raise ValueError(f'Checksum mismatch: {url}')
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)
    if checksum(path) != sha:
        raise ValueError(f'Checksum mismatch: {path}; remove the invalid source to retry')
    return path


def normal(text):
    text = unicodedata.normalize('NFKC', text).lower()
    text = ''.join(chr(ord(c) - 96) if 'ァ' <= c <= 'ヶ' or c in 'ヽヾ' else c for c in text)
    return ' '.join(text.split())


def bucket(key):
    return ord(key[0]) % BUCKETS


def unique(items):
    return list(dict.fromkeys(x for x in items if x))


def nodes(value):
    if isinstance(value, list):
        for child in value:
            yield from nodes(child)
    elif isinstance(value, dict):
        yield value
        yield from nodes(value.get('content'))


def kind(node):
    return node.get('data', {}).get('content')


def text(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return ''.join(text(child) for child in value)
    if isinstance(value, dict) and value.get('tag') not in ('rt', 'rp'):
        return text(value.get('content'))
    return ''


def chinese_records(path):
    result = {}
    with zipfile.ZipFile(path) as archive:
        index = json.loads(archive.read('index.json'))
        banks = sorted((n for n in archive.namelist() if re.fullmatch(r'term_bank_\d+\.json', n)), key=lambda n: int(n[10:-5]))
        for bank in banks:
            for word, reading, _, _, score, definitions, eid, _ in json.loads(archive.read(bank)):
                if not isinstance(eid, int) or eid <= 0:
                    continue
                entry = result.setdefault(str(eid), {'forms': set(), 'senses': {}, 'common': False})
                entry['forms'].add((word, reading))
                entry['common'] |= score > 0
                for group in (n for n in nodes(definitions) if kind(n) == 'sense-group'):
                    children = list(nodes(group.get('content')))
                    pos = tuple(unique(n.get('data', {}).get('code') for n in children if kind(n) == 'part-of-speech-info'))
                    for sense in (n for n in children if kind(n) == 'sense'):
                        glosses = tuple(unique(text(li.get('content')).strip() for g in nodes(sense) if kind(g) == 'glossary' for li in nodes(g.get('content')) if li.get('tag') == 'li'))
                        if not glosses:
                            continue
                        key = (pos, glosses)
                        examples = entry['senses'].setdefault(key, [])
                        if examples:
                            continue
                        for ex in (n for n in nodes(sense) if kind(n) == 'example-sentence'):
                            source = ex.get('data', {})
                            source_id = str(source.get('source', ''))
                            if source.get('source-type') != 'tat' or not source_id.isdigit():
                                continue
                            pieces = {kind(n): text(n.get('content')).strip() for n in nodes(ex) if kind(n) in ('example-sentence-a', 'example-sentence-b')}
                            if pieces.get('example-sentence-a') and pieces.get('example-sentence-b'):
                                examples.append([pieces['example-sentence-a'], pieces['example-sentence-b'], source_id])
                                break
    return index, result


def query_keys(lang, glosses):
    for gloss in glosses:
        value = normal(gloss)
        if lang == 'zh':
            yield from ((p.strip(), 2) for p in re.split(r'[、,;。/()\[\]：:]+', value))
        else:
            yield value, 3
            yield re.sub(r'^(?:to|a|an|the) ', '', re.split(r'\s*\(', value, maxsplit=1)[0]), 2
            yield from ((p, 0) for p in re.findall(r"[a-z][a-z'-]+", value) if p not in {'to', 'the', 'an', 'of', 'for', 'is', 'be', 'in', 'as', 'on', 'at', 'from', 'with', 'that', 'or', 'and', 'one'})


def dump(path, value):
    data = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
    path.write_bytes(gzip.compress(data, compresslevel=6, mtime=0))


def compile_data(en_path, zh_path, out):
    with tarfile.open(en_path, 'r:gz') as archive:
        with archive.extractfile('jmdict-eng-3.6.2.json') as f:
            en = json.load(f)
    zi, zh = chinese_records(zh_path)
    words = {w['id']: w for w in en['words']}
    ids = sorted(words.keys() | zh.keys(), key=int)
    shards = {lang: [collections.defaultdict(list) for _ in range(BUCKETS)] for lang in ('ja', 'zh', 'en')}
    counts = dict(en=0, zh=0, both=0, examples=0)
    page = []
    for row, eid in enumerate(ids):
        e, z = words.get(eid, {}), zh.get(eid, {})
        en_senses = []
        for sense in e.get('sense', []):
            glosses = unique(g['text'] for g in sense['gloss'] if g['lang'] == 'eng')
            if glosses:
                en_senses.append([sense['partOfSpeech'], glosses, unique(sense['field'] + sense['misc'] + sense['dialect']), sense['info'], sense['appliesToKanji'], sense['appliesToKana']])
        zh_senses = [[list(pos), list(glosses), examples] for (pos, glosses), examples in z.get('senses', {}).items()]
        common = any(x['common'] for x in e.get('kanji', []) + e.get('kana', [])) or z.get('common', False)
        kanji = unique([x['text'] for x in e.get('kanji', [])] + [w for w, r in sorted(z.get('forms', [])) if w != r])
        kana = unique([x['text'] for x in e.get('kana', [])] + [r or w for w, r in sorted(z.get('forms', []))])
        page.append([eid, kanji, kana, en_senses, zh_senses, bool(common)])
        counts['en'] += bool(en_senses)
        counts['zh'] += bool(zh_senses)
        counts['both'] += bool(en_senses and zh_senses)
        counts['examples'] += sum(len(s[2]) for s in zh_senses)
        # Keep the strongest match for each key. Low bits distinguish a label from
        # a word merely mentioned inside a definition; the sign marks common terms.
        for lang, keys in [('ja', ((normal(s), 3) for s in kanji + kana)),
                           ('en', query_keys('en', (g for s in en_senses for g in s[1]))),
                           ('zh', query_keys('zh', (g for s in zh_senses for g in s[1])))]:
            ranks = {}
            for key, rank in keys:
                if key:
                    ranks[key] = max(ranks.get(key, 0), rank)
            for key, rank in ranks.items():
                posting = (row + 1) * 4 + rank
                shards[lang][bucket(key)][key].append(posting if common else -posting)
        if len(page) == PAGE or row == len(ids) - 1:
            dump(out / f'r{row // PAGE}.gz', page)
            page = []
    for lang, buckets in shards.items():
        for num, entries in enumerate(buckets):
            dump(out / f'{lang}{num}.gz', sorted(entries.items()))
    meta = {'schema': 2, 'page': PAGE, 'buckets': BUCKETS, 'entries': len(ids), **counts, 'tags': en['tags'],
            'jmdict': en['dictDate'], 'chinese': zi['revision'], 'chineseAttribution': zi['attribution']}
    (out / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT / 'dist/dict-sources')
    parser.add_argument('--out', type=Path, default=ROOT / 'dist/dict-data')
    args = parser.parse_args()
    stamp = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    if (args.out / 'stamp').is_file() and (args.out / 'stamp').read_text() == stamp and (args.out / 'meta.json').is_file():
        print('Offline dictionary index is up to date')
        return
    args.out.mkdir(parents=True, exist_ok=True)
    en, zh = (source_archive(args.cache, SOURCES[lang]) for lang in ('en', 'zh'))
    (args.out / 'stamp').unlink(missing_ok=True)
    meta = compile_data(en, zh, args.out)
    (args.out / 'stamp').write_text(stamp)
    print('Offline dictionary: {entries:,} entries / {zh:,} Chinese / {en:,} English / {both:,} bilingual entries / {examples:,} examples'.format(**meta))


if __name__ == '__main__':
    main()
