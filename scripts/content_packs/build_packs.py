#!/usr/bin/env python3
"""Builds android/app/src/main/assets/packs/*.json and manifest.json from src/*.txt.

Source file: header lines  #pack #prefix #lang #kind #weeks #source #review #match (JSON)
  riddle line:  tier | question | answer | alt1;alt2 | hint 1 | hint 2 | why        (tier 'easy*' marks a starter riddle)
  ladder line:  l | word > word > word
Hint 3 is generated from the answer (packfmt.hint3), ladder par from a BFS, and English riddles that have a common-word
neighbour inside the typo budget get "strict": true automatically. In Persian files ~ is written as a zero-width non-joiner.
Usage: build_packs.py [--check]    (--check rebuilds in memory and fails if the files on disk differ)
"""
import json, pathlib, sys
from collections import deque

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import validate_packs as vp  # noqa: E402
from content_norm import Profile, typo_budget, compact, edit_distance, variants  # noqa: E402
from packfmt import hint3  # noqa: E402

SRC = HERE / "src"
OUT = vp.PACKS_DIR
ZWNJ = "‌"


def parse(path):
    meta, riddles, ladders = {}, [], []
    for raw in path.read_text(encoding="utf-8").splitlines():
        if not raw.strip() or (raw.startswith("#") is False and False):
            continue
        if raw.startswith("#"):
            if raw.startswith("# "):
                continue
            k, _, v = raw[1:].partition(" ")
            meta[k] = v.strip()
            continue
        parts = [p.strip() for p in raw.split("|")]
        if parts[0] == "l":
            ladders.append([w.strip() for w in parts[1].split(">")])
        else:
            if len(parts) != 7:
                sys.exit("%s: expected 7 fields, got %d: %s" % (path.name, len(parts), raw[:70]))
            riddles.append(parts)
    return meta, riddles, ladders


def shortest(ctx, a, b):
    n = len(a)
    pool = ctx.pool(n)
    buckets = {}
    for w in pool:
        for i in range(n):
            buckets.setdefault(w[:i] + "_" + w[i + 1:], []).append(w)
    dist = {a: 0}
    q = deque([a])
    while q:
        cur = q.popleft()
        for i in range(n):
            for nb in buckets.get(cur[:i] + "_" + cur[i + 1:], []):
                if nb not in dist:
                    dist[nb] = dist[cur] + 1
                    q.append(nb)
    return dist.get(b)


def build_pack(path, ctx):
    meta, riddles, ladders = parse(path)
    lang = meta["lang"]
    prefix = meta["prefix"]
    profile = Profile.from_json(json.loads(meta.get("match", "{}")))
    fix = (lambda s: s.replace("~", ZWNJ)) if lang == "fa" else (lambda s: s)
    pack = {"version": 1, "pack": meta["pack"], "lang": lang, "kind": meta["kind"], "source": meta["source"], "review": meta["review"]}
    if meta.get("match"):
        pack["match"] = json.loads(meta["match"])
    counters = {"easy": 0, "medium": 0, "hard": 0}
    items = []
    for tier_raw, q, a, alt, h1, h2, why in riddles:
        starter = "*" in tier_raw
        force_strict = "!" in tier_raw
        tier = tier_raw.rstrip("*!")
        counters[tier] += 1
        r = {"id": "%s-%s%03d" % (prefix, tier[0], counters[tier]), "tier": tier, "q": fix(q), "a": fix(a),
             "alt": [fix(x.strip()) for x in alt.split(";") if x.strip()], "hints": [fix(h1), fix(h2), None], "why": fix(why)}
        r["hints"][2] = hint3(lang, r["a"])
        if starter:
            r["starter"] = True
        if force_strict:
            r["strict"] = True  # marked by hand: a near answer of another riddle would be accepted as a typo
        if lang == "en":
            for f in [r["a"]] + r["alt"]:
                b = typo_budget(f, profile)
                c = compact(f, profile)
                if b > 0 and any(w != c and abs(len(w) - len(c)) <= b and not (variants(w) & variants(c)) and edit_distance(w, c) <= b for w in ctx._neighbour_words):
                    r["strict"] = True
        items.append(r)
    if items:
        pack["riddles"] = items
    if ladders:
        out = []
        for i, words in enumerate(ladders, 1):
            par = shortest(ctx, words[0], words[-1])
            L = {"id": "%s-l%02d" % (prefix, i), "tier": "easy", "start": words[0], "target": words[-1], "par": par, "length": len(words[0]), "solution": words}
            if meta["pack"].startswith("starter10"):
                L["starter"] = True
            out.append(L)
        pack["ladders"] = out
    return meta, pack


def dumps(pack):
    lines = ["{"]
    keys = [k for k in pack if k not in ("riddles", "ladders")]
    for k in keys:
        lines.append("  %s: %s," % (json.dumps(k), json.dumps(pack[k], ensure_ascii=False)))
    for k in ("riddles", "ladders"):
        if k in pack:
            lines.append("  %s: [" % json.dumps(k))
            for i, it in enumerate(pack[k]):
                lines.append("    " + json.dumps(it, ensure_ascii=False, separators=(", ", ": ")) + ("," if i < len(pack[k]) - 1 else ""))
            lines.append("  ]" + ("," if k == "riddles" and "ladders" in pack else ""))
    lines.append("}")
    return "\n".join(lines) + "\n"


def main():
    check = "--check" in sys.argv
    ctx = vp.Context.default()
    entries, files = [], {}
    for f in sorted(SRC.glob("*.txt")):
        meta, pack = build_pack(f, ctx)
        files[pack["pack"] + ".json"] = dumps(pack)
        entries.append({"id": pack["pack"], "file": "packs/%s.json" % pack["pack"], "lang": pack["lang"], "kind": meta["kind"], "weeksAfterLaunch": int(meta["weeks"])})
    entries.sort(key=lambda e: (e["weeksAfterLaunch"], e["lang"] != "en", e["id"]))
    manifest = {"version": 1, "flag": "content_packs", "launchDate": None, "packs": entries}
    mtxt = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    files["manifest.json"] = mtxt
    bad = 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        p = OUT / name
        if check:
            if not p.exists() or p.read_text(encoding="utf-8") != text:
                print("OUT OF DATE:", name)
                bad += 1
        else:
            p.write_text(text, encoding="utf-8")
    print(("checked" if check else "wrote"), len(files), "files in", OUT)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
