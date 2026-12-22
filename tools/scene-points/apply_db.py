"""Write the detector's accepted points into the puzzles rows, in the exact shape the Android app reads.

usage:
  apply_db.py fetch <acc.json> <out fetch.sql>          SQL that reads every row showing an accepted picture
  apply_db.py plan  <acc.json> <rows.json> <out dir>    new question text per row + backup/update/rollback/verify SQL

Only the answer fields change: find_object objectsToFind[].x/y/gridIndex/gridRow/gridCol (+ allValidInstances and
totalInstancesOfType when there is more than one copy), the same fields on targetObject and allFoundInstances entries for
that object; waldopuzzle hiddenObjects[].xPercent/yPercent/gridCell/gridRow/gridCol. Each changed object gets
pointsSource. A row is skipped (left alone) when its question does not round-trip byte-for-byte through the JSON encoder,
when an object name is missing or repeated, or when its names differ from the accepted picture's names.
Grid cells are 0-based (row = floor(y/100*rows), col = floor(x/100*cols), index = row*cols+col), as the phone computes them.
"""
import hashlib, json, math, os, sys

TAG = "owlv2-20261221"
BACKUP = "backups.puzzles_scene_points_20261221"


def num(v):
    v = round(v, 1)
    return int(v) if v == int(v) else v


def cell(x, y, rows, cols):
    r = min(rows - 1, max(0, math.floor(y / 100 * rows)))
    c = min(cols - 1, max(0, math.floor(x / 100 * cols)))
    return r, c, r * cols + c


def enc(o):
    return json.dumps(o, separators=(",", ":"), ensure_ascii=False)


def fetch_sql(acc):
    out = []
    for typ in ("find_object", "waldopuzzle"):
        urls = sorted({a["url"] for a in acc if a["type"] == typ})
        if not urls:
            continue
        arr = ",".join("'" + u.replace("'", "''") + "'" for u in urls)
        out.append(f"select id, type, question from puzzles where type = '{typ}' and (question::jsonb ->> 'imageUrl') = any(array[{arr}])")
    return "\nunion all\n".join(out) + ";\n"


def set_fo(o, pts, rows, cols, full):
    x, y = pts[0]
    r, c, i = cell(x, y, rows, cols)
    o.update(x=num(x), y=num(y), gridIndex=i, gridRow=r, gridCol=c, pointsSource=TAG)
    if full:
        if len(pts) > 1:
            inst = []
            for n, (px, py) in enumerate(pts, 1):
                _, _, pi = cell(px, py, rows, cols)
                inst.append({"id": f"{o.get('id', 'obj')}_{n}", "x": num(px), "y": num(py), "gridIndex": pi, "instanceNumber": n, "confidence": "good"})
            o["allValidInstances"] = inst
            o["totalInstancesOfType"] = len(pts)
        else:
            o.pop("allValidInstances", None)
            if "totalInstancesOfType" in o:
                o["totalInstancesOfType"] = 1


def plan_row(row, a):
    text = row["question"]
    q = json.loads(text)
    if isinstance(q, str):
        return None, "double-encoded"
    if enc(q) != text:
        return None, "no-roundtrip"
    g = q.get("gridConfig") or {}
    rows, cols = int(g.get("rows") or 6), int(g.get("cols") or 8)
    want = {o["name"].lower(): o["points"] for o in a["objs"]}
    key = "objectsToFind" if a["type"] == "find_object" else "hiddenObjects"
    objs = q.get(key) or []
    names = [str(o.get("name", "")).lower() for o in objs]
    if sorted(names) != sorted(want) or len(set(names)) != len(names):
        return None, "names-differ"
    if a["type"] == "find_object":
        by_id = {}
        for o in objs:
            set_fo(o, want[o["name"].lower()], rows, cols, True)
            by_id[o.get("id")] = o["name"].lower()
        t = q.get("targetObject")
        if isinstance(t, dict) and str(t.get("name", "")).lower() in want:
            set_fo(t, want[t["name"].lower()], rows, cols, True)
        for o in q.get("allFoundInstances") or []:
            n = by_id.get(o.get("id")) or str(o.get("name", "")).lower()
            if n in want:
                set_fo(o, want[n], rows, cols, True)
    else:
        for o in objs:
            x, y = want[o["name"].lower()][0]
            r, c, i = cell(x, y, rows, cols)
            o.update(xPercent=num(x), yPercent=num(y), gridCell=i, gridRow=r, gridCol=c, pointsSource=TAG)
    new = enc(q)
    return (new if new != text else None), ("ok" if new != text else "unchanged")


def dq(s):
    t = "q" + os.urandom(4).hex()
    while f"${t}$" in s:
        t = "q" + os.urandom(4).hex()
    return f"${t}${s}${t}$"


def main():
    cmd = sys.argv[1]
    acc = json.load(open(sys.argv[2]))
    if cmd == "fetch":
        open(sys.argv[3], "w").write(fetch_sql(acc))
        return
    rows = json.load(open(sys.argv[3]))
    out = sys.argv[4]
    os.makedirs(out, exist_ok=True)
    by_url = {a["url"]: a for a in acc}
    upd, why = [], {}
    for r in rows:
        try:
            url = json.loads(r["question"]).get("imageUrl")
        except Exception:
            url = None
        a = by_url.get(url)
        if not a or a["type"] != r["type"]:
            why["no-picture"] = why.get("no-picture", 0) + 1
            continue
        new, w = plan_row(r, a)
        why[w] = why.get(w, 0) + 1
        if new:
            upd.append((r["id"], new, a["type"], a["difficulty"], hashlib.md5(r["question"].encode()).hexdigest()))
    ids = [u[0] for u in upd]
    json.dump([{"id": i, "type": t, "difficulty": d} for i, _, t, d, _h in upd], open(f"{out}/updated_ids.json", "w"))
    idlist = ",".join(map(str, ids))
    open(f"{out}/00_backup.sql", "w").write(
        f"create schema if not exists backups;\ncreate table if not exists {BACKUP} as select * from public.puzzles where false;\n"
        f"insert into {BACKUP} select * from public.puzzles where id in ({idlist}) and id not in (select id from {BACKUP});\n"
        f"select count(*) as backed_up from {BACKUP} where id in ({idlist});\n")
    CH = 150
    for k in range(0, len(upd), CH):
        vals = ",\n".join(f"({i}, {dq(n)}, '{h}')" for i, n, _, _, h in upd[k:k + CH])
        open(f"{out}/10_update_{k // CH:03d}.sql", "w").write(
            "update public.puzzles p set question = v.q from (values\n" + vals + "\n) as v(id, q, old_md5)\n"
            f"where p.id = v.id and md5(p.question) = v.old_md5 and exists (select 1 from {BACKUP} b where b.id = p.id);\n")
    open(f"{out}/rollback.sql", "w").write(
        f"-- Restores every column of the rows changed on 2026-12-21 (scene points from OWLv2) from the backup table.\n"
        f"update public.puzzles p set question = b.question from {BACKUP} b where p.id = b.id;\n"
        f"select count(*) as restored from public.puzzles p join {BACKUP} b on b.id = p.id where p.question = b.question;\n")
    open(f"{out}/verify.sql", "w").write(
        f"select count(*) filter (where p.question like '%{TAG}%') as tagged, count(*) as total from public.puzzles p where p.id in ({idlist});\n")
    print(json.dumps({"rows": len(rows), "updates": len(upd), "why": why}))


if __name__ == "__main__":
    main()
