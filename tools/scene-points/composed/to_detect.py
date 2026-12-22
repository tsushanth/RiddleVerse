"""Generator manifest -> detect.py manifest (file:// URLs) and the vocabulary file. usage: to_detect.py <out dir>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from catalog import SPRITES
out = os.path.abspath(sys.argv[1])
man = json.load(open(os.path.join(out, 'manifest.json')))
det = [{'type': 'find_object', 'url': 'file://' + os.path.join(out, m['file']), 'diffs': [m['difficulty']],
        'objs': [{'id': str(i + 1), 'name': t['name'], 'x': t['x'], 'y': t['y']} for i, t in enumerate(m['targets'])]} for m in man]
json.dump(det, open(os.path.join(out, 'detect_manifest.json'), 'w'))
json.dump(sorted(SPRITES), open(os.path.join(out, 'vocab.json'), 'w'))
print(len(det))
