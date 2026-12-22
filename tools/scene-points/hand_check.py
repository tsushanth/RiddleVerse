"""Compare accepted points with the 16 hand-verified Find Object rows. usage: hand_check.py <detections.jsonl> <acc.json> <hand16.json>
A point counts as on its object when it is within 12 percent of the hand point (the web's hit radius)."""
import json, math, sys
det = {json.loads(l)['url']: json.loads(l) for l in open(sys.argv[1])}
acc = {a['url']: a for a in json.load(open(sys.argv[2]))}
hand = json.load(open(sys.argv[3]))
seen = acc_n = on = tot = 0
for h in hand:
    if h['imageUrl'] not in det:
        continue
    seen += 1
    a = acc.get(h['imageUrl'])
    if not a:
        continue
    acc_n += 1
    hp = {o['name'].lower(): (o['x'], o['y']) for o in h['objects']}
    for o in a['objs']:
        best = min(math.hypot(p[0] - hp[o['name'].lower()][0], p[1] - hp[o['name'].lower()][1]) for p in o['points'][:1])
        tot += 1; on += best <= 12
        if best > 12:
            print('OFF', h['rowId'], o['name'], o['points'][0], hp[o['name'].lower()], round(best, 1))
print(f"hand rows detected {seen}/16, accepted {acc_n}, first points on object {on}/{tot}")
