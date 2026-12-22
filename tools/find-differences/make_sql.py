#!/usr/bin/env python3
"""Turn a generator manifest into an additive insert and its rollback (public.puzzles, Supabase uujjodxicvifmiwlimob).

  python3 make_sql.py OUT/manifest.json OUT/insert.sql OUT/rollback.sql
  python3 make_sql.py --replace OUT/manifest.json BACKUP.json OUT/update.sql   # regenerate a set in place (same ids)

Full run, after generate.py and validate.py pass:
  1. Upload the pictures with the Supabase CLI (signed in; no keys in files). One file per call, one call at a time
     (parallel calls fail with "tuple concurrently updated" on the CLI login role):
       mkdir -p sbw/supabase/.temp && echo 'project_id = "rv"' > sbw/supabase/config.toml
       printf uujjodxicvifmiwlimob > sbw/supabase/.temp/project-ref
       for f in $(ls OUT/images); do supabase storage cp OUT/images/$f ss:///puzzle-images/find-differences/$f \
         --experimental --workdir sbw --content-type image/jpeg --cache-control max-age=31536000; done
  2. python3 validate.py OUT/manifest.json --remote   (checks the uploaded copies)
  3. Run insert.sql (SQL editor, psql, or in chunks through the Supabase MCP execute_sql). It only INSERTs and skips
     puzzleids that already exist, so a re-run is safe. It returns the new ids; keep them with the run.
  4. Rollback = rollback.sql: deletes exactly these puzzleids, and only rows tagged with the generator's source.
"""
import json
import sys


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def replace_in_place(manifest, backup_path, update_path):
    """Regenerated set -> UPDATE of existing rows, same ids and puzzleids (nothing pointing at them breaks).

    backup_path: JSON list of the current rows (all columns), in the order they are replaced; row k of the manifest
    replaces backup row k. Only question/answer/options/hint/status change; id, puzzleid, type, difficulty, timestamp and
    source stay. Restore with the rollback SQL written from the same backup (see runs/2026-12-22-hard-v2-rollback.sql).
    """
    rows = json.load(open(manifest))
    old = json.load(open(backup_path))
    if isinstance(old, dict):
        old = old['rows']
    if len(rows) != len(old):
        sys.exit(f'{len(rows)} new rows but {len(old)} rows to replace')
    out = ['-- Replace %d Find Differences rows in place (same ids and puzzleids).' % len(rows), 'begin;']
    for new, cur in zip(rows, old):
        if new['difficulty'] != cur['difficulty'] or cur['type'] != 'find_differences':
            sys.exit(f"row {cur['id']}: difficulty/type mismatch")
        q = json.loads(new['question'])
        for i, d in enumerate(q['question']['differences']):
            d['id'] = f"gen_{i}_{cur['puzzleid'][:6]}"   # difference ids follow the kept puzzleid
        out.append("update public.puzzles set question=%s, answer=%s, options=%s::jsonb, hint=%s, status=%s where id=%d and puzzleid=%s and type='find_differences';"
                   % (lit(json.dumps(q)), lit(new['answer']), lit(json.dumps(new['options'])), lit(new['hint']), lit(new['status']), cur['id'], lit(cur['puzzleid'])))
    out.append('commit;')
    open(update_path, 'w').write('\n'.join(out) + '\n')
    print(f'{len(rows)} in-place updates -> {update_path} (ids {old[0]["id"]}..{old[-1]["id"]})')


def main():
    if sys.argv[1] == '--replace':
        return replace_in_place(*sys.argv[2:5])
    manifest, insert_path, rollback_path = sys.argv[1:4]
    rows = json.load(open(manifest))
    values = []
    for k, r in enumerate(rows):
        values.append('(' + ', '.join([
            lit(r['puzzleid']), lit(r['type']), lit(r['difficulty']), lit(r['question']), lit(r['answer']),
            lit(json.dumps(r['options'])) + '::jsonb', lit(r['hint']), lit(r['source']), lit(r['status']),
            f"now() + interval '{k} milliseconds'",
        ]) + ')')
    ids = ', '.join(lit(r['puzzleid']) for r in rows)
    sources = sorted({r['source'] for r in rows})
    with open(insert_path, 'w') as f:
        f.write('-- Find Differences: %d generated puzzles (additive). Rollback: rollback.sql\n' % len(rows))
        f.write('insert into public.puzzles (puzzleid, type, difficulty, question, answer, options, hint, source, status, "timestamp")\n')
        f.write('select v.* from (values\n')
        f.write(',\n'.join(values))
        f.write('\n) as v(puzzleid, type, difficulty, question, answer, options, hint, source, status, ts)\n')
        f.write('where not exists (select 1 from public.puzzles p where p.puzzleid = v.puzzleid)\n')
        f.write('returning id, puzzleid, difficulty;\n')
    with open(rollback_path, 'w') as f:
        f.write('-- Removes only the rows inserted by insert.sql\n')
        f.write("delete from public.puzzles where type = 'find_differences' and source in (%s)\n  and puzzleid in (%s)\nreturning id;\n"
                % (', '.join(lit(s) for s in sources), ids))
    print(f'{len(rows)} rows -> {insert_path}; rollback -> {rollback_path}')


if __name__ == '__main__':
    main()
