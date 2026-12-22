"""Accepted composed pictures -> new puzzles rows (INSERT only) in the shape the Android app and the web read, plus rollback.

usage: gen_sql.py <out dir> <rejects.json> <tag>   (tag e.g. 20261222; writes <out>/insert.sql, <out>/rollback.sql, <out>/rows.json)
Rows: type find_object, difficulty medium|hard, source 'composed_sprites_owlv2'. Each object: x/y (placed centre,
percent), 0-based grid cell of an 8x6 grid, allValidInstances (one instance), totalInstancesOfType 1,
pointsSource 'composed-<tag>'. imageWidth/imageHeight are the real 1024x1024.
"""
import json, math, os, sys, uuid

out, rejects_path, tag = sys.argv[1], sys.argv[2], sys.argv[3]
STORAGE = 'https://uujjodxicvifmiwlimob.supabase.co/storage/v1/object/public/puzzle-images/find-object/'
NS = uuid.UUID('3b0b7c2e-1f4e-4c55-9f0e-f0b1ec700001')
SOURCE = 'composed_sprites_owlv2'
TIME = {'medium': 180000, 'hard': 240000}
SIZE = {'medium': 'medium', 'hard': 'small'}
rej = {r['name'] for r in json.load(open(rejects_path))} if os.path.exists(rejects_path) else set()
acc = [a for a in json.load(open(os.path.join(out, 'accepted.json'))) if a['name'] not in rej]


def num(v):
    v = round(v, 1)
    return int(v) if v == int(v) else v


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


rows = []
for a in acc:
    pid = str(uuid.uuid5(NS, a['name']))
    names = [t['name'] for t in a['targets']]
    objs = []
    for i, t in enumerate(a['targets']):
        oid = uuid.uuid5(NS, a['name'] + '/' + t['name']).hex[:9]
        r, c = min(5, math.floor(t['y'] / 100 * 6)), min(7, math.floor(t['x'] / 100 * 8))
        objs.append({'id': oid, 'name': t['name'], 'x': num(t['x']), 'y': num(t['y']), 'gridIndex': r * 8 + c, 'gridRow': r,
                     'gridCol': c, 'confidence': 'excellent', 'size': SIZE[a['difficulty']], 'visibility': 'clear',
                     'description': f"A {t['name']} in the scene", 'difficulty': a['difficulty'], 'tolerance': 23,
                     'hint': f"Look for the {t['name']}", 'gridValidated': True, 'discoveryMethod': 'composed_placement',
                     'matchesExpected': True, 'isSimplified': True, 'pointsSource': f'composed-{tag}',
                     'allValidInstances': [{'id': f'{oid}_1', 'x': num(t['x']), 'y': num(t['y']), 'gridIndex': r * 8 + c,
                                            'instanceNumber': 1, 'confidence': 'excellent'}],
                     'totalInstancesOfType': 1})
    theme = a['theme']
    q = {'puzzleId': a['name'], 'theme': theme,
         'description': f'Find the hidden objects in this {theme.lower()}', 'imageUrl': STORAGE + a['name'] + '.jpg',
         'imageWidth': 1024, 'imageHeight': 1024,
         'instructions': f"Find all {len(names)} hidden objects: {', '.join(names)}",
         'timeLimit': TIME[a['difficulty']], 'targetObject': objs[0], 'totalObjects': len(objs), 'objectsToFind': objs,
         'allFoundInstances': objs, 'gridConfig': {'rows': 6, 'cols': 8, 'totalCells': 48},
         'gameSettings': {'clickTolerance': 20, 'maxWrongClicks': 10, 'hintSystem': True, 'scoringSystem': 'per_object',
                          'gridBasedValidation': True},
         'imageStatus': 'generated', 'discoveryMethod': 'composed_placement', 'isSimplified': True}
    ans = {'targetObject': objs[0], 'allObjects': objs}
    rows.append({'puzzleid': pid, 'difficulty': a['difficulty'], 'name': a['name'], 'theme': theme,
                 'question': json.dumps(q, separators=(',', ':')), 'answer': json.dumps(ans, separators=(',', ':')),
                 'hint': f"Find and tap these {len(names)} objects: {', '.join(names)}"})
json.dump(rows, open(os.path.join(out, 'rows.json'), 'w'))
vals = ',\n'.join('(' + ', '.join([lit(r['puzzleid']), "'find_object'", lit(r['difficulty']), lit(r['question']), lit(r['answer']),
                                    "'[]'::jsonb", lit(r['hint']), lit(SOURCE), f"now() + interval '{k} milliseconds'"]) + ')'
                  for k, r in enumerate(rows))
ids = ', '.join(lit(r['puzzleid']) for r in rows)
open(os.path.join(out, 'insert.sql'), 'w').write(
    f'-- Find Object: {len(rows)} composed pictures (additive). Rollback: rollback.sql\n'
    'insert into public.puzzles (puzzleid, type, difficulty, question, answer, options, hint, source, "timestamp")\n'
    'select v.* from (values\n' + vals + '\n) as v(puzzleid, type, difficulty, question, answer, options, hint, source, ts)\n'
    'where not exists (select 1 from public.puzzles p where p.puzzleid = v.puzzleid)\nreturning id, puzzleid, difficulty;\n')
open(os.path.join(out, 'rollback.sql'), 'w').write(
    f"-- Removes only the {len(rows)} rows inserted by insert.sql (composed Find Object pictures, {tag}).\n"
    f"delete from public.puzzles where type = 'find_object' and source = '{SOURCE}'\n  and puzzleid in ({ids})\nreturning id;\n")
print(len(rows), 'rows:', {d: sum(1 for r in rows if r['difficulty'] == d) for d in ('medium', 'hard')})
