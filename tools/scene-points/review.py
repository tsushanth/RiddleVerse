"""Overlay input for boxes.mjs from an accepted file. usage: review.py <acc.json> <out.json> [N random] [seed] [type]"""
import json, random, sys
acc = json.load(open(sys.argv[1]))
if len(sys.argv) > 5: acc = [a for a in acc if a['type'] == sys.argv[5]]
n = int(sys.argv[3]) if len(sys.argv) > 3 else len(acc)
random.seed(int(sys.argv[4]) if len(sys.argv) > 4 else 1)
pick = random.sample(acc, min(n, len(acc)))
cols = ['#e11d48', '#2563eb', '#16a34a', '#9333ea', '#ea580c']
out = [{'id': a['url'].split('/')[-1][-16:-4], 'url': a['url'], 'marks': [{'label': f"{k+1}.{o['name']}", 'x': p[0], 'y': p[1], 'color': cols[k % 5]} for k, o in enumerate(a['objs']) for p in o['points']]} for a in pick]
json.dump(out, open(sys.argv[2], 'w')); print(len(out))
