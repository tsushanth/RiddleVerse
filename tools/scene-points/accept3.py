"""Acceptance v2 over detections.jsonl (boxes per name).

Per object: best score s1 >= S_MIN. Instances = boxes with score >= max(S_MIN, INST * s1) (other copies of the same thing,
all valid answers), at most MAX_INST (Find It: exactly 1). No grey-zone competitor: no other box with score in
[GREY * s1, instance cutoff) (the detector is unsure whether it is another copy). Per picture: every object accepted, and
no instance of one name within SEP of an instance of another name (same thing under two names, or too close to tell apart).

v3: a box only counts for its name when no distractor (look-alike name asked in the same pass, see detect.py) scores
D * its score or more on the same patch, and no other target name scores higher there.

usage: accept3.py <detections.jsonl> [S_MIN INST GREY MAX_INST D C O]  -> stats on stdout, <file>.acc.json
"""
import json, math, os, sys, collections

ARGS = sys.argv[2:]
S_MIN = float(ARGS[0]) if len(ARGS) > 0 else 0.3
INST = float(ARGS[1]) if len(ARGS) > 1 else 0.8
GREY = float(ARGS[2]) if len(ARGS) > 2 else 0.5
MAX_INST = int(ARGS[3]) if len(ARGS) > 3 else 3
D = float(ARGS[4]) if len(ARGS) > 4 else 1.0
C = float(ARGS[5]) if len(ARGS) > 5 else 1.0  # colour swaps (Find It)
O = float(ARGS[6]) if len(ARGS) > 6 else 1.0  # another target name on the same spot
SEP = 12.0
MANIFEST = os.environ.get('MANIFEST') or str(__import__('pathlib').Path(__file__).resolve().parent.parent / 'work' / 'manifest.json')


def clean(x):
    if len(x) < 8:
        return True
    return x[5] < D * x[0] and x[7] < O * x[0] and (len(x) < 10 or x[8] < C * x[0])


def judge_obj(o, typ):
    b = [x for x in (o.get('boxes') or []) if clean(x)]
    if not b or b[0][0] < S_MIN:
        return None, 'missed'
    s1 = b[0][0]
    cut = max(S_MIN, INST * s1)
    # Boxes whose centre is within SEP of a stronger kept box are parts of the same thing, not other candidates.
    kept = []
    for x in b:
        if all(math.hypot(x[1] - k[1], x[2] - k[2]) >= SEP for k in kept):
            kept.append(x)
    inst = [x for x in kept if x[0] >= cut]
    grey = [x for x in kept if GREY * s1 <= x[0] < cut]
    if grey:
        return None, 'unsure'
    if len(inst) > (1 if typ == 'waldopuzzle' else MAX_INST):
        return None, 'many'
    return [[x[1], x[2]] for x in inst], 'ok'


def pts_score(o):
    b = [x for x in (o.get('boxes') or []) if clean(x)]
    return b[0][0] if b else 0


def judge(r):
    if 'objs' not in r or not r['objs']:
        return None, 'error'
    out = []
    for o in r['objs']:
        pts, why = judge_obj(o, r['type'])
        if pts is None:
            return None, why
        out.append({'id': o['id'], 'name': o['name'], 'points': pts, 'score': pts_score(o)})
    for i, a in enumerate(out):
        for b in out[i + 1:]:
            if any(math.hypot(p[0] - q[0], p[1] - q[1]) < SEP for p in a['points'] for q in b['points']):
                return None, 'clash'
    return out, 'ok'


if __name__ == '__main__':
    rows = [json.loads(l) for l in open(sys.argv[1])]
    man = {m['url']: m for m in json.load(open(MANIFEST))}
    acc, why, tot, ok = [], collections.Counter(), collections.Counter(), collections.Counter()
    for r in rows:
        k = (r['type'], man[r['url']]['diffs'][0])
        tot[k] += 1
        objs, w = judge(r)
        why[w] += 1
        if objs:
            ok[k] += 1
            m = man[r['url']]
            acc.append({'type': r['type'], 'difficulty': k[1], 'url': r['url'], 'theme': m['theme'], 'objs': objs})
    print(f"S_MIN={S_MIN} INST={INST} GREY={GREY} MAX_INST={MAX_INST} D={D} C={C} O={O}: accepted {len(acc)}/{len(rows)}  {dict(why)}")
    for k in sorted(tot):
        print('  ', k, f'{ok[k]}/{tot[k]}')
    json.dump(acc, open(os.environ.get('ACC_OUT') or sys.argv[1].replace('.jsonl', '.acc.json'), 'w'))
