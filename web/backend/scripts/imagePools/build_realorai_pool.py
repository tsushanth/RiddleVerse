"""Build the Real or AI pool (web/backend/data/imagePools/realorai.json + data/imagePools/images/realorai/*.jpg).

Input: the stored Real or AI pairs (Pixabay photo + DALL-E variation, already in Supabase storage), downloaded to
<work>/img/NNN_A.jpg / NNN_B.jpg with their puzzle JSON in <work>/items.json, and the visual QA verdicts
<work>/verdict_*.json (each pair judged blind, then checked against the key; see the pool's "qa" fields).
Both images of a pair are cut to the same 3:2 frame and size and re-encoded the same way, so neither the shape nor the
file size gives the answer away (the stored AI images were 3 MB squares, the photos 200 KB landscapes), and the file
names are content hashes, not a/b.

usage: python3.13 build_realorai_pool.py <work dir> <repo web/backend dir>
"""
import hashlib, io, json, sys
from pathlib import Path
from PIL import Image, ImageOps

work, backend = Path(sys.argv[1]), Path(sys.argv[2])
items = json.loads((work / 'items.json').read_text())
verdicts = {v['n']: v for f in sorted(work.glob('verdict_*.json')) for v in json.loads(f.read_text())}
groups = json.loads((work / 'groups.json').read_text())
EXTRA_DROPS = {53: 'QA: coin flip (confidence 2, no clear tell)'}
out_img = backend / 'data' / 'imagePools' / 'images' / 'realorai'
out_img.mkdir(parents=True, exist_ok=True)
SIZE = (960, 640)
TIER = {'easy': 0, 'medium': 1, 'hard': 2}

def encode(path):
    im = ImageOps.fit(Image.open(path).convert('RGB'), SIZE, Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=82, optimize=True, progressive=True)
    data = buf.getvalue(); name = hashlib.sha256(data).hexdigest()[:16] + '.jpg'
    (out_img / name).write_bytes(data)
    return f'/pool-images/realorai/{name}', len(data)

GENERIC_REAL = ['Real photos have natural noise, uneven light and small imperfections',
                'Look for details that stay consistent: text, edges, reflections, repeated patterns']
GENERIC_AI = ['AI images often melt or merge fine structures (cables, fingers, petals, wheels)',
              'Look for smeared textures, garbled text and shapes that fade into blur']
pool, dropped, total_bytes = [], [], 0
for it in items:
    n = it['n']; v = verdicts[n]
    if not v['keep'] or n in EXTRA_DROPS:
        dropped.append({'n': n, 'subject': it['q']['subjectName'], 'reason': v.get('drop_reason') or EXTRA_DROPS[n]}); continue
    real_side = 'A' if it['a']['correctAnswer'] == 'image_a' else 'B'
    assert v['key_real'] == real_side, n
    assert it['a']['imageDetails'][it['a']['correctAnswer']]['source'] == 'pixabay', n
    urlA, ba = encode(work / 'img' / f'{n:03d}_A.jpg'); urlB, bb = encode(work / 'img' / f'{n:03d}_B.jpg'); total_bytes += ba + bb
    pid = 'roai_pool_' + hashlib.sha256(it['q']['puzzleId'].encode()).hexdigest()[:10]
    q = it['q']
    question = {
        'puzzleId': pid, 'type': 'which_is_real', 'category': q['category'], 'displayCategory': q['displayCategory'],
        'subjectName': q['subjectName'],
        'description': 'Which one is the real photo? The other image was made by AI.',
        'imageA': {'url': urlA, 'position': 'image_a'}, 'imageB': {'url': urlB, 'position': 'image_b'},
        'instructions': {'task': 'Which one is the real photo?', 'method': 'Compare fine details, textures, edges and lighting',
                         'scoring': 'Pick the real photo to score.', 'tips': [
                             'Zoom in on fine structures such as cables, petals, fur or wheels',
                             'AI images often look smooth or smeared where a photo shows crisp detail',
                             'Check that edges and patterns stay consistent across the picture']},
        'timeLimit': 90000, 'expertClues': {'real': GENERIC_REAL, 'ai': GENERIC_AI},
        'reasoningEnabled': False, 'communityLearning': False,
    }
    real_key = it['a']['correctAnswer']; ai_key = 'image_b' if real_key == 'image_a' else 'image_a'
    answer = {
        'correctAnswer': real_key,
        'imageDetails': {real_key: {'type': 'real', 'source': 'pixabay', 'photographer': it['a']['imageDetails'][real_key].get('photographer')},
                         ai_key: {'type': 'ai_generated', 'source': 'dall-e-variation'}},
        'explanation': v['explanation'], 'aiTell': v['ai_tell'], 'realTell': v['real_tell'],
    }
    pool.append({'id': pid, 'difficulty': v['difficulty'], 'group': f"photo{groups[str(n)]}", 'question': question, 'answer': answer,
                 'qa': {'method': 'blind visual check, then answer key', 'blindCorrect': v['blind_correct'], 'confidence': v['confidence'],
                        'source': {'puzzleId': q['puzzleId'], 'difficulty': it['src_difficulty']}}})
# Round 1 = the easiest pair of each real photo; later pairs that reuse a photo go after every first pair.
seen = {}
for p in sorted(pool, key=lambda p: (TIER[p['difficulty']], -p['qa']['confidence'])):
    p['round'] = 1 if p['group'] not in seen else 2
    seen.setdefault(p['group'], p['id'])
meta = {'game': 'realorai', 'question': 'Which one is the real photo?', 'answerField': 'answer.correctAnswer names the REAL image',
        'built': '2026-12-23', 'items': len(pool), 'dropped': dropped,
        'byDifficulty': {d: sum(p['difficulty'] == d for p in pool) for d in TIER},
        'round1': sum(p['round'] == 1 for p in pool), 'imageBytes': total_bytes}
(backend / 'data' / 'imagePools').mkdir(parents=True, exist_ok=True)
(backend / 'data' / 'imagePools' / 'realorai.json').write_text(json.dumps({'meta': meta, 'items': pool}, indent=1, ensure_ascii=False))
print(json.dumps(meta, indent=1))
