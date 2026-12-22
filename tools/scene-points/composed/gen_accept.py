"""Accept composed pictures whose every target the detector confirms at the placed position and nowhere else.

usage: gen_accept.py <out dir> [S_MIN INST GREY D O NEAR]  -> <out>/accepted.json, stats on stdout
Per target: the detector's best box for the name must score >= S_MIN with its centre within NEAR percent of the placed
centre, and no box for that name farther than 12 percent from the placed centre may score >= GREY * best (the detector
sees the name a second time, e.g. on a look-alike object: unfair to the player, so the picture is dropped). D and O are
kept for comparison runs (D < 1: also require no look-alike name to score >= D * best on the target's own spot). The answer point stored
is the placed centre (known by construction); the detector only confirms it.
"""
import json, math, os, sys, collections
out = sys.argv[1]
A = sys.argv[2:]
S_MIN, INST, GREY, D, O, NEAR = [float(v) for v in (A + ['0.3', '0.75', '0.5', '9', '9', '6'][len(A):])]
man = {m['file'].split('/')[-1]: m for m in json.load(open(os.path.join(out, 'manifest.json')))}
det = [json.loads(l) for l in open(os.path.join(out, 'detections.jsonl'))]
clean = lambda x: x[5] < D * x[0] and x[7] < O * x[0]
acc, why, tot, ok = [], collections.Counter(), collections.Counter(), collections.Counter()
for r in det:
    m = man[r['url'].split('/')[-1]]
    tot[m['difficulty']] += 1
    if 'objs' not in r:
        why['error'] += 1; continue
    verdict = 'ok'
    for o, t in zip(r['objs'], m['targets']):
        b = [x for x in o['boxes'] if clean(x)]
        if not b or b[0][0] < S_MIN:
            verdict = 'missed'; break
        if math.hypot(b[0][1] - t['x'], b[0][2] - t['y']) > NEAR:
            verdict = 'elsewhere'; break
        if any(x[0] >= GREY * b[0][0] and math.hypot(x[1] - t['x'], x[2] - t['y']) > 12 for x in b[1:]):
            verdict = 'second'; break
        # a strong box of any kind (even one a look-alike explains) far from the target means the detector sees the name twice
        if any(x[0] >= INST * b[0][0] and math.hypot(x[1] - t['x'], x[2] - t['y']) > 12 for x in o['boxes']):
            verdict = 'second'; break
    why[verdict] += 1
    if verdict == 'ok':
        ok[m['difficulty']] += 1
        acc.append(dict(m, scores=[next(x for x in o['boxes'] if clean(x))[0] for o in r['objs']]))
json.dump(acc, open(os.path.join(out, 'accepted.json'), 'w'))
print(f'S_MIN={S_MIN} INST={INST} GREY={GREY} D={D} O={O} NEAR={NEAR}: {dict(why)}', {k: f'{ok[k]}/{tot[k]}' for k in tot})
