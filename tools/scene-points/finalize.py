"""Merge accept3.py outputs and drop pictures rejected by eye. usage: finalize.py <rejects.json> <out.json> <acc.json>..."""
import json, sys
rej = {r["url"] for r in json.load(open(sys.argv[1]))}
out = [a for f in sys.argv[3:] for a in json.load(open(f)) if a["url"] not in rej]
json.dump(out, open(sys.argv[2], "w"))
print(len(out), "pictures,", len(rej), "rejected by eye")
