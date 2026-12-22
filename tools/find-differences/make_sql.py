#!/usr/bin/env python3
"""Turn a generator manifest into an additive insert and its rollback (public.puzzles, Supabase uujjodxicvifmiwlimob).

  python3 make_sql.py OUT/manifest.json OUT/insert.sql OUT/rollback.sql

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


def main():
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
