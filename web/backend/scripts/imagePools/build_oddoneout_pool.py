"""Build the Odd One Out pool from the stored rows and the fact check (one verdict per row: keep / fix / drop).
Pictures stay where they are (Supabase storage, permanent). usage: python3.13 build_oddoneout_pool.py <dump.json.gz> <qa dir> <backend dir>"""
import json, gzip, sys, hashlib, collections
from pathlib import Path
dump, qadir, backend = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
rows = json.load(gzip.open(dump))['oddoneout']
qa = {v['n']: v for f in sorted(qadir.glob('qa_*.json')) for v in json.loads(f.read_text())}
assert len(qa) == len(rows), (len(qa), len(rows))
pool, dropped = [], collections.Counter()
for n, r in enumerate(rows):
    v = qa[n]
    if v['verdict'] == 'drop': dropped['fact or picture check'] += 1; continue
    q = json.loads(r['question']); a = json.loads(r['answer'])
    if v['verdict'] == 'fix':
        ex = v['explanation'].strip()
        a['explanation'] = ex
        if isinstance(a.get('correctAnswer'), dict): a['correctAnswer']['explanation'] = ex
        q.setdefault('scenario', {})['explanation'] = ex
        q['description'] = 'Find the item that does not belong.'
    odd = [x for x in q['images'] if x.get('isOddOneOut')]
    assert len(odd) == 1 and odd[0]['item']['name'] == a['oddOneOut'], n
    d = v.get('difficulty') or r['difficulty']
    pid = 'oo_pool_' + hashlib.sha256(q['puzzleId'].encode()).hexdigest()[:10]
    q['puzzleId'] = pid; q['difficulty'] = d
    if isinstance(q.get('scenario'), dict): q['scenario']['difficulty'] = d
    pool.append({'id': pid, 'difficulty': d, 'group': pid, 'round': 1, 'question': q, 'answer': a,
                 'qa': {'method': 'pictures viewed; group rule, odd one and explanation fact-checked', 'verdict': v['verdict'],
                        'note': v.get('reason'), 'sourcePuzzleId': r['puzzleid']}})
meta = {'game': 'oddoneout', 'built': '2026-12-24', 'items': len(pool), 'storedRows': len(rows), 'dropped': len(rows) - len(pool),
        'fixed': sum(p['qa']['verdict'] == 'fix' for p in pool), 'byDifficulty': dict(collections.Counter(p['difficulty'] for p in pool))}
(backend / 'data' / 'imagePools' / 'oddoneout.json').write_text(json.dumps({'meta': meta, 'items': pool}, indent=1, ensure_ascii=False))
print(json.dumps(meta))
