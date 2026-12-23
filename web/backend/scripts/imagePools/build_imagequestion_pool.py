"""Build the Image Questions pool from drawn (vector) scenes whose answers are known exactly.

Every scene is a list of objects (type, colour, position) drawn with iq_icons.py; every question's answer is computed
from that list, so it is right by construction. Objects never overlap and stay inside the frame. Output:
  web/backend/data/imagePools/imagequestion.json and web/backend/data/imagePools/images/imagequestion/<id>.webp
  plus contact sheets (scene + questions + answers) in <work>/sheets for the visual check.
usage: python3.13 build_imagequestion_pool.py <work dir> <repo web/backend dir> [easy medium hard counts]
"""
import json, random, subprocess, sys, io, hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, str(Path(__file__).parent))
from iq_icons import ICONS, COLORS, INTRINSIC, plural

work, backend = Path(sys.argv[1]), Path(sys.argv[2])
counts = dict(zip(['easy', 'medium', 'hard'], map(int, sys.argv[3:6]))) if len(sys.argv) > 5 else {'easy': 160, 'medium': 150, 'hard': 110}
W, H = 1024, 768
out_img = backend / 'data' / 'imagePools' / 'images' / 'imagequestion'; out_img.mkdir(parents=True, exist_ok=True)
(work / 'sheets').mkdir(parents=True, exist_ok=True)

THEMES = {
    'Party Time':   {'bg': ('#fff3e0', '#ffe0b2'), 'floor': '#f5cba7', 'objs': ['balloon', 'gift box', 'star', 'heart', 'ball']},
    'Seaside':      {'bg': ('#b3e5fc', '#e1f5fe'), 'floor': '#f3dfa2', 'objs': ['fish', 'sailboat', 'umbrella', 'ball', 'star']},
    'Toy Room':     {'bg': ('#ede7f6', '#d1c4e9'), 'floor': '#c8a27a', 'objs': ['car', 'ball', 'gift box', 'kite', 'star']},
    'Picnic':       {'bg': ('#e8f5e9', '#c8e6c9'), 'floor': '#9ccc65', 'objs': ['apple', 'mug', 'flower', 'heart', 'umbrella']},
    'Garden':       {'bg': ('#e0f7fa', '#f1f8e9'), 'floor': '#7cb342', 'objs': ['flower', 'umbrella', 'kite', 'apple', 'balloon']},
    'Windy Day':    {'bg': ('#bbdefb', '#e3f2fd'), 'floor': '#aed581', 'objs': ['kite', 'balloon', 'umbrella', 'sailboat', 'star']},
    'Market Stall': {'bg': ('#fffde7', '#fff9c4'), 'floor': '#bcaaa4', 'objs': ['apple', 'mug', 'gift box', 'flower', 'fish']},
}
# Colours a type is never drawn in (the drawing has fixed parts of that colour, so a colour question would be unclear).
NO_COLOR = {'sailboat': {'brown'}, 'mug': {'brown'}, 'flower': {'green', 'yellow'}, 'apple': {'brown'}, 'umbrella': set(),
            'car': {'brown'}, 'gift box': set(), 'ball': set(), 'kite': set(), 'balloon': set(), 'fish': set(), 'heart': {'brown'}, 'star': {'brown'}}
CFG = {
    'easy':   {'n': (4, 7), 'types': (2, 3), 'size': (150, 185), 'q': 2, 'colors': 4, 'rot': 0, 'timeLimit': 60000},
    'medium': {'n': (8, 12), 'types': (3, 4), 'size': (115, 145), 'q': 3, 'colors': 6, 'rot': 12, 'timeLimit': 75000},
    'hard':   {'n': (13, 19), 'types': (4, 5), 'size': (88, 112), 'q': 3, 'colors': 8, 'rot': 25, 'timeLimit': 90000},
}

def place(rng, n, size_rng):
    objs, tries = [], 0
    while len(objs) < n and tries < 4000:
        tries += 1
        s = rng.randint(*size_rng); x = rng.randint(14, W - s - 14); y = rng.randint(14, H - s - 14)
        if all(x + s + 12 < o['x'] or o['x'] + o['s'] + 12 < x or y + s + 12 < o['y'] or o['y'] + o['s'] + 12 < y for o in objs):
            objs.append({'x': x, 'y': y, 's': s})
    return objs if len(objs) == n else None

def svg(scene):
    th = THEMES[scene['theme']]; top, bot = th['bg']
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
             f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bot}"/></linearGradient></defs>',
             f'<rect width="{W}" height="{H}" fill="url(#g)"/>', f'<rect y="{int(H*0.72)}" width="{W}" height="{H-int(H*0.72)}" fill="{th["floor"]}" opacity="0.55"/>']
    for o in scene['objects']:
        k = o['s'] / 100
        parts.append(f'<g transform="translate({o["x"]} {o["y"]}) rotate({o["rot"]} {o["s"]/2} {o["s"]/2}) scale({k:.4f})">{ICONS[o["type"]](COLORS[o["color"]])}</g>')
    parts.append('</svg>')
    return ''.join(parts)

def num_options(rng, ans, lo=0):
    pool = {ans}
    for d in rng.sample([-2, -1, 1, 2, 3], 5):
        if len(pool) == 4: break
        if ans + d >= max(lo, 0): pool.add(ans + d)
    while len(pool) < 4: pool.add(max(pool) + 1)
    opts = [str(v) for v in sorted(pool)]
    return opts

def questions(rng, scene, level):
    objs = scene['objects']; types = sorted({o['type'] for o in objs}); colors_in = sorted({o['color'] for o in objs})
    by_type = {t: [o for o in objs if o['type'] == t] for t in types}
    cands = []
    for t in types:
        n = len(by_type[t])
        cands.append(('count', {'question': f'How many {plural(t)} are in the picture?', 'answer': str(n), 'options': num_options(rng, n, 1),
                                'hint': f'Count every {t}, whatever its colour.', 'explanation': f'There are {n} {plural(t) if n != 1 else t}.'}))
        if n == 1 and by_type[t][0]['color'] not in INTRINSIC.get(t, set()):
            c = by_type[t][0]['color']; others = [x for x in COLORS if x != c and x not in NO_COLOR[t]]
            opts = sorted(rng.sample(others, 3) + [c])
            cands.append(('color', {'question': f'What color is the {t}?', 'answer': c, 'options': opts,
                                    'hint': f'There is only one {t}.', 'explanation': f'The {t} is {c}.'}))
        cols = {}
        for o in by_type[t]: cols[o['color']] = cols.get(o['color'], 0) + 1
        if n >= 3 and len(cols) >= 2:
            top = sorted(cols.items(), key=lambda kv: -kv[1])
            if top[0][1] > top[1][1]:
                c = top[0][0]; others = [x for x in COLORS if x != c and x not in NO_COLOR[t]]
                opts = sorted(rng.sample([x for x in others if x in cols], min(len(cols) - 1, 2)) )
                opts = sorted(set(opts + [c] + rng.sample([x for x in others if x not in opts], 4 - len(opts) - 1)))
                cands.append(('most_color', {'question': f'What color are most of the {plural(t)}?', 'answer': c, 'options': opts,
                                             'hint': f'Count the {plural(t)} of each colour.', 'explanation': f'{top[0][1]} of the {n} {plural(t)} are {c}.'}))
        if level != 'easy' and n >= 2:
            for c, k in cols.items():
                if k < n:
                    cands.append(('count_color', {'question': f'How many {c} {plural(t)} are there?', 'answer': str(k), 'options': num_options(rng, k, 0),
                                                  'hint': f'Count only the {c} ones.', 'explanation': f'There {"is" if k == 1 else "are"} {k} {c} {t if k == 1 else plural(t)}.'}))
    absent = [t for t in ICONS if t not in types]
    if len(types) >= 3 and absent:
        a = rng.choice(absent); present = rng.sample(types, 3)
        cands.append(('not_present', {'question': 'Which of these is NOT in the picture?', 'answer': a, 'options': sorted(present + [a]),
                                      'hint': 'Check each one against the picture.', 'explanation': f'There is no {a} in the picture.'}))
    if len(types) >= 2:
        t1, t2 = rng.sample(types, 2); n1, n2 = len(by_type[t1]), len(by_type[t2])
        if n1 != n2:
            ans = plural(t1) if n1 > n2 else plural(t2)
            cands.append(('more', {'question': f'Are there more {plural(t1)} or more {plural(t2)}?', 'answer': ans,
                                   'options': [plural(t1), plural(t2), 'The same number'], 'hint': 'Count both.',
                                   'explanation': f'{n1} {plural(t1)} and {n2} {plural(t2)}.'}))
    if level == 'hard':
        n = len(objs)
        cands.append(('total', {'question': 'How many objects are in the picture altogether?', 'answer': str(n), 'options': num_options(rng, n, 1),
                                'hint': 'Count everything, row by row.', 'explanation': f'There are {n} objects in all.'}))
        cands.append(('count_colour_all', None))
        # green, yellow and brown also appear in fixed parts (leaves, stems, flower centres, hulls), so "how many green things" is unclear
        whole = [c for c in colors_in if c in ('red', 'blue', 'purple', 'pink', 'orange')]
        if not whole: whole = None
        c = rng.choice(whole) if whole else None; k = sum(o['color'] == c for o in objs)
        cands[-1] = ('count_colour_all', None if not c else {'question': f'How many {c} things are in the picture?', 'answer': str(k), 'options': num_options(rng, k, 1),
                                          'hint': f'Count every {c} object of any kind.', 'explanation': f'There {"is" if k == 1 else "are"} {k} {c} {"thing" if k == 1 else "things"}.'})
    # one question per kind, varied
    cands = [(k, q) for k, q in cands if q]
    rng.shuffle(cands); chosen, kinds = [], set()
    prefer = {'easy': ['count', 'color', 'not_present', 'more'], 'medium': ['count_color', 'most_color', 'color', 'more', 'not_present', 'count'],
              'hard': ['count_color', 'total', 'count_colour_all', 'most_color', 'more', 'not_present']}[level]
    # the first kind anchors the level (easy: a plain count; harder levels: a colour-filtered count); the rest vary per scene
    prefer = prefer[:1] + rng.sample(prefer[1:], len(prefer) - 1)
    for kind in prefer:
        for k, q in cands:
            if k == kind and k not in kinds and q['question'] not in {c['question'] for c in chosen}:
                chosen.append({**q, 'type': k}); kinds.add(k); break
        if len(chosen) == CFG[level]['q']: break
    return chosen if len(chosen) == CFG[level]['q'] else None

def make(level, idx, rng):
    cfg = CFG[level]
    for _ in range(200):
        theme = rng.choice(list(THEMES)); th = THEMES[theme]
        types = rng.sample(th['objs'], rng.randint(*cfg['types']))
        n = rng.randint(*cfg['n'])
        boxes = place(rng, n, cfg['size'])
        if not boxes: continue
        palette = rng.sample(list(COLORS), cfg['colors'])
        objs = []
        for i, b in enumerate(boxes):
            t = types[i % len(types)] if i < len(types) else rng.choice(types)
            allowed = [c for c in palette if c not in NO_COLOR[t]]
            objs.append({**b, 'type': t, 'color': rng.choice(allowed), 'rot': rng.randint(-cfg['rot'], cfg['rot']) if cfg['rot'] else 0})
        scene = {'theme': theme, 'objects': objs}
        qs = questions(rng, scene, level)
        if qs: return scene, qs
    raise RuntimeError('could not build a scene')

def render(scene):
    png = subprocess.run(['rsvg-convert', '-w', str(W), '-h', str(H)], input=svg(scene).encode(), capture_output=True, check=True).stdout
    im = Image.open(io.BytesIO(png)).convert('RGB'); buf = io.BytesIO(); im.save(buf, 'WEBP', quality=88, method=6)
    return im, buf.getvalue()

font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 15)
fontb = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 16)
items, total = [], 0
for level, n in counts.items():
    rng = random.Random(f'iq-{level}-2026-12-23')
    for i in range(n):
        scene, qs = make(level, i, rng)
        im, data = render(scene)
        pid = f'iq_pool_{level[0]}{i:03d}_' + hashlib.sha256(data).hexdigest()[:8]
        (out_img / f'{pid}.webp').write_bytes(data); total += len(data)
        for j, q in enumerate(qs): q['id'] = j + 1; q['difficulty'] = level; q['confidence'] = 'exact'
        question = {'puzzleId': pid, 'theme': scene['theme'], 'imageUrl': f'/pool-images/imagequestion/{pid}.webp', 'imageWidth': W, 'imageHeight': H,
                    'description': f'Look at the {scene["theme"].lower()} picture and answer {len(qs)} questions.', 'totalQuestions': len(qs),
                    'timeLimit': CFG[level]['timeLimit'], 'questions': qs}
        answer = {'questions': qs, 'maxScore': 10 * len(qs)}
        items.append({'id': pid, 'difficulty': level, 'group': pid, 'round': 1, 'question': question, 'answer': answer,
                      'scene': [{k: o[k] for k in ('type', 'color', 'x', 'y', 's')} for o in scene['objects']],
                      'qa': {'method': 'answers computed from the drawn scene; contact sheet viewed'}})
        im.thumbnail((480, 360)); items[-1]['_thumb'] = im
# contact sheets: 6 per sheet
for s in range(0, len(items), 6):
    sheet = Image.new('RGB', (3 * 490, 2 * 560), 'white'); d = ImageDraw.Draw(sheet)
    for k, it in enumerate(items[s:s + 6]):
        x0, y0 = (k % 3) * 490, (k // 3) * 560
        sheet.paste(it['_thumb'], (x0 + 5, y0 + 5)); d.text((x0 + 8, y0 + 368), f"#{s + k}  {it['id']}  [{it['difficulty']}]", fill='black', font=fontb)
        y = y0 + 390
        for q in it['question']['questions']:
            d.text((x0 + 8, y), q['question'], fill='black', font=font); y += 18
            d.text((x0 + 20, y), f"answer: {q['answer']}   options: {', '.join(q['options'])}", fill='#b00', font=font); y += 22
    sheet.save(work / 'sheets' / f'sheet_{s // 6:03d}.jpg', quality=80)
for it in items: it.pop('_thumb')
meta = {'game': 'imagequestion', 'built': '2026-12-23', 'items': len(items), 'byDifficulty': counts, 'imageBytes': total,
        'answers': 'computed from each scene object list (exact)'}
(backend / 'data' / 'imagePools' / 'imagequestion.json').write_text(json.dumps({'meta': meta, 'items': items}, indent=1))
print(json.dumps(meta))
