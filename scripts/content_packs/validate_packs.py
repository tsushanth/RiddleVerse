#!/usr/bin/env python3
"""Validates the content packs in android/app/src/main/assets/packs (manifest.json plus one JSON file per pack).

Riddle checks: schema, id and tier rules, length limits, casing, hidden characters, script-specific letter forms, the answer is accepted
by the matcher, no answer leaked in the question or the first two hints, hint 3 consistent with the answer, no duplicate or near-duplicate
riddle (inside the pack, across packs of the language and against the shipped English bank), no duplicate accepted answers, typo tolerance
cannot make one riddle accept another riddle's answer, English answers with a common-word neighbour must be marked strict, offensive-word
list, starter rules. Ladder checks: every word is in the game's word list and not blocked, each step changes exactly one letter, no repeats,
par equals the shortest path (BFS), start and target familiar, no duplicate ladder. Manifest checks: files exist, ids unique, every language
has riddles in all three tiers at launch.

Usage: validate_packs.py [--sample N] [--seed S]      Exit code 1 on any error.
"""
import difflib, json, pathlib, random, re, sys, unicodedata
from collections import deque

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from content_norm import Profile, fold, matches_form, norm, same, typo_budget, compact, edit_distance, variants  # noqa: E402
from blocklists import blocked_tokens  # noqa: E402
from packfmt import hint3, letters  # noqa: E402

REPO = HERE.parent.parent
ASSETS = REPO / "android/app/src/main/assets"
PACKS_DIR = ASSETS / "packs"
LEGACY_RIDDLES = ASSETS / "riddles/riddles_v1.json"
COMMON_WORDS = ASSETS / "word_puzzles/common_words.txt"

TIERS = ("easy", "medium", "hard")
LIMITS = {"q": 240, "a": 40, "alt": 40, "hint": 140, "why": 160}
RIDDLE_KEYS = {"id", "tier", "q", "a", "alt", "hints", "why"}
OPTIONAL_KEYS = {"starter", "strict"}
END_MARKS = ("?", ".", "!", "...", "…", "؟")
HIDDEN = set("​‍‎‏‪‫‬‭‮⁦⁧⁨⁩﻿")
STARTER_MAX_Q = 110
STARTER_MAX_LETTERS = 9
LADDER_POOL = {3: 3000, 4: 3000, 5: 2500}  # WordLadderGenerator.poolFor
EASY_LADDER = {"length": 3, "max_par": 4}
FAMILIAR_RANK = 1500  # start and target of a ladder must be among the 1,500 most frequent words of that length

LATIN_IN_RTL = re.compile(r"[A-Za-z]")


class Context:
    def __init__(self, common, existing_questions=(), existing_forms=(), existing_ladders=()):
        self.common = list(common)  # frequency order, already filtered like WordPuzzleLists.common
        self.existing_questions = list(existing_questions)
        self.existing_forms = list(existing_forms)  # (riddle id, accepted form), English shipped bank
        self.existing_ladders = set(existing_ladders)
        self._by_len = {}
        for w in self.common:
            self._by_len.setdefault(len(w), []).append(w)
        self._neighbour_words = [w for w in self.common[:8000]]

    @staticmethod
    def for_tests(common, existing_questions=(), existing_forms=()):
        return Context(common, existing_questions, existing_forms)

    @staticmethod
    def default():
        blocked = blocked_tokens("en")
        words = []
        for line in COMMON_WORDS.read_text(encoding="utf-8").splitlines():
            w = line.strip().lower()
            if w and all("a" <= c <= "z" for c in w) and not _word_blocked(w, blocked):
                words.append(w)
        qs, forms = [], []
        if LEGACY_RIDDLES.exists():
            for r in json.loads(LEGACY_RIDDLES.read_text(encoding="utf-8"))["riddles"]:
                qs.append(r["q"])
                forms.extend((r["id"], f) for f in [r["a"]] + r["alt"])
        return Context(words, qs, forms)

    def pool(self, length):
        return self._by_len.get(length, [])[: LADDER_POOL.get(length, 3000)]

    def rank(self, word):
        pool = self._by_len.get(len(word), [])
        try:
            return pool.index(word)
        except ValueError:
            return 10 ** 9


def _word_blocked(w, blocked):
    if w in blocked:
        return True
    for suf in ("s", "es", "ed", "er", "ing", "y"):
        if w.endswith(suf) and len(w) - len(suf) >= 3 and w[: -len(suf)] in blocked:
            return True
    return False


def _cased(s):
    return any(c.islower() or c.isupper() for c in s)


def _tokens(s, p):
    return norm(s, p)


def _strip_pref(t, p):
    for pre in p.prefixes:
        if t.startswith(pre) and len(t) - len(pre) >= 3:
            return t[len(pre):]
    return t


def _contains_phrase(text_toks, ans_toks, p):
    n = len(ans_toks)
    if n == 0:
        return False
    avs = [variants(t) for t in ans_toks]
    stripped = [variants(_strip_pref(t, p)) for t in text_toks]
    plain = [variants(t) for t in text_toks]
    for i in range(len(text_toks) - n + 1):
        if all((plain[i + j] & avs[j]) or (stripped[i + j] & avs[j]) for j in range(n)):
            return True
    return False


def _hygiene(rid, field, s, lang, err):
    if s != unicodedata.normalize("NFC", s):
        err("%s: %s is not NFC normalised" % (rid, field))
    if s != s.strip():
        err("%s: %s has leading or trailing space" % (rid, field))
    if "  " in s:
        err("%s: %s has a double space" % (rid, field))
    for c in s:
        if unicodedata.category(c) == "Cc" or c in HIDDEN or (c == "‌" and lang != "fa"):
            err("%s: %s contains a hidden or control character U+%04X" % (rid, field, ord(c)))
            break
    if lang in ("ar", "fa"):
        if LATIN_IN_RTL.search(s):
            err("%s: %s has Latin letters in %s text" % (rid, field, lang))
        if re.search(r"[٠-٩۰-۹]", s):
            err("%s: %s uses Arabic-Indic digits, use ASCII digits" % (rid, field))
        if lang == "fa" and re.search(r"[يك]", s):
            err("%s: %s uses Arabic yeh or kaf in Persian text (use ی and ک)" % (rid, field))
        if lang == "ar" and re.search(r"[یک]", s):
            err("%s: %s uses Persian yeh or kaf in Arabic text" % (rid, field))


def _blocked_in(strings, lang, blocked):
    hits = []
    for s in strings:
        for t in fold(s).replace("'", " ").replace("’", " ").split():
            t = "".join(c for c in t if c.isalnum())
            if t and _word_blocked(t, blocked):
                hits.append(t)
    return hits


def _near_dup(a, b):
    ta = [t for t in a if len(t) > 2]
    tb = [t for t in b if len(t) > 2]
    sa, sb = set(ta), set(tb)
    u = sa | sb
    jac = len(sa & sb) / len(u) if u else 0
    big = len(sa) >= 5 and len(sb) >= 5
    return (big and jac >= 0.6) or difflib.SequenceMatcher(None, " ".join(a), " ".join(b)).ratio() >= 0.85, jac


def validate_pack(pack, ctx, seen_forms=None, seen_questions=None):
    """Returns a list of error strings for one pack dict. seen_* carry earlier packs of the same language (mutated)."""
    errs = []
    err = errs.append
    lang = pack.get("lang")
    pid = pack.get("pack", "?")
    for k in ("version", "pack", "lang", "source", "review"):
        if k not in pack:
            err("%s: pack is missing '%s'" % (pid, k))
    if lang not in ("en", "fr", "ar", "fa"):
        err("%s: unsupported lang %r" % (pid, lang))
        return errs
    profile = Profile.from_json(pack.get("match", {}))
    blocked = blocked_tokens(lang)
    # Earlier packs of the same language (seen_*) plus, for English, the shipped 300-riddle bank.
    forms_all = (list(ctx.existing_forms) if lang == "en" else []) + (list(seen_forms) if seen_forms else [])
    questions_all = seen_questions if seen_questions is not None else []
    ids = set()
    new_forms = []

    for r in pack.get("riddles", []):
        rid = r.get("id", "?")
        keys = set(r)
        if not (RIDDLE_KEYS <= keys <= RIDDLE_KEYS | OPTIONAL_KEYS):
            err("%s: bad keys %s" % (rid, sorted(keys ^ RIDDLE_KEYS)))
            continue
        if r["tier"] not in TIERS:
            err("%s: bad tier %r" % (rid, r["tier"]))
            continue
        if not re.fullmatch(r"[a-z0-9]{2,8}-[emh]\d{3}", rid) or rid.split("-")[1][0] != r["tier"][0]:
            err("%s: bad id for tier" % rid)
        if rid in ids:
            err("%s: duplicate id" % rid)
        ids.add(rid)
        if not (isinstance(r["q"], str) and 15 <= len(r["q"]) <= LIMITS["q"]):
            err("%s: q length %d" % (rid, len(r["q"])))
        if not (1 <= len(r["a"]) <= LIMITS["a"]):
            err("%s: answer length" % rid)
        if not isinstance(r["alt"], list) or len(r["alt"]) > 3:
            err("%s: alt must be a list of at most 3" % rid)
            continue
        for x in r["alt"]:
            if not (1 <= len(x) <= LIMITS["alt"]):
                err("%s: alt length %r" % (rid, x))
        if not isinstance(r["hints"], list) or len(r["hints"]) != 3 or any(not h or len(h) > LIMITS["hint"] for h in r["hints"]):
            err("%s: hints must be 3 non-empty strings of at most 140 characters" % rid)
            continue
        if not r["why"] or len(r["why"]) > LIMITS["why"] or "\n" in r["why"]:
            err("%s: why empty, too long or multi-line" % rid)
        for field, s in [("q", r["q"]), ("a", r["a"]), ("why", r["why"])] + [("alt", x) for x in r["alt"]] + [("h%d" % (i + 1), h) for i, h in enumerate(r["hints"])]:
            _hygiene(rid, field, s, lang, err)
        # casing
        if _cased(r["q"]):
            first = next((c for c in r["q"] if c.isalpha()), "")
            if first and not first.isupper():
                err("%s: q must start with a capital letter" % rid)
            if len(letters(r["q"])) >= 6 and r["q"] == r["q"].upper():
                err("%s: q is ALL CAPS" % rid)
        for form in [r["a"]] + r["alt"]:
            if _cased(form) and form != form.lower():
                err("%s: answer %r must be lower case" % (rid, form))
            if any(unicodedata.category(c) == "Mn" for c in unicodedata.normalize("NFC", form)) and lang in ("ar", "fa"):
                err("%s: answer %r carries diacritics, store the bare form" % (rid, form))
        for i, h in enumerate(r["hints"]):
            if _cased(h) and not next((c for c in h if c.isalpha()), "A").isupper():
                err("%s: hint %d must start with a capital letter" % (rid, i + 1))
        if _cased(r["why"]) and not next((c for c in r["why"] if c.isalpha()), "A").isupper():
            err("%s: why must start with a capital letter" % rid)
        if not r["q"].rstrip().endswith(END_MARKS):
            err("%s: q should end with a question mark or a full stop" % rid)
        # offensive words
        hits = _blocked_in([r["q"], r["a"], r["why"]] + r["alt"] + r["hints"], lang, blocked)
        if hits:
            err("%s: blocklist word(s) %s" % (rid, sorted(set(hits))))
        # answers
        forms = [r["a"]] + r["alt"]
        if any(not norm(f, profile) for f in forms):
            err("%s: an answer normalises to nothing" % rid)
            continue
        if norm(r["a"], profile) != norm(r["a"], Profile.from_json({"fillers": []})):
            err("%s: answer starts with a filler or article word, store it without" % rid)
        for i, f in enumerate(forms):
            if not matches_form(f, f, profile):
                err("%s: matcher does not accept its own answer %r" % (rid, f))
            for g in forms[:i]:
                if same(f, g, profile):
                    err("%s: answer/alt %r repeats another form of the same riddle (%r)" % (rid, f, g))
        # duplicates
        qn = norm(r["q"], Profile.from_json({"fillers": []}))
        qkey = " ".join(qn)
        for oid, otoks, okey in questions_all:
            if okey == qkey:
                err("%s: duplicate riddle text of %s" % (rid, oid))
            else:
                near, jac = _near_dup(qn, otoks)
                if near:
                    err("%s: near duplicate of %s (jaccard %.2f)" % (rid, oid, jac))
        if lang == "en":
            for i, q in enumerate(ctx.existing_questions):
                qt = norm(q, Profile.from_json({"fillers": []}))
                if " ".join(qt) == qkey:
                    err("%s: duplicate of existing riddle text (shipped bank #%d)" % (rid, i))
                else:
                    near, jac = _near_dup(qn, qt)
                    if near:
                        err("%s: near duplicate of an existing shipped riddle (jaccard %.2f)" % (rid, jac))
        strict_me = bool(r.get("strict"))
        for f in forms:
            for entry in forms_all + new_forms:
                oid, g = entry[0], entry[1]
                other_strict = entry[2] if len(entry) > 2 else False
                other_profile = profile if len(entry) > 2 else Profile.from_json({})  # shipped English bank uses the legacy rules
                if oid == rid:
                    continue
                if same(f, g, profile):
                    err("%s: accepted answer %r also accepted by %s (%r)" % (rid, f, oid, g))
                elif matches_form(g, f, profile, strict=strict_me):
                    err("%s: typo tolerance would accept %s's answer %r for %r" % (rid, oid, g, f))
                elif matches_form(f, g, other_profile, strict=other_strict):
                    err("%s: typo tolerance would accept this answer %r for %s (%r)" % (rid, f, oid, g))
        new_forms.extend((rid, f, strict_me) for f in forms)
        # leaks
        toks = {"q": norm(r["q"], profile), "h1": norm(r["hints"][0], profile), "h2": norm(r["hints"][1], profile)}
        for f in forms:
            at = norm(f, profile)
            if all(len(t) < 2 for t in at):
                continue
            for where, tt in toks.items():
                if _contains_phrase(tt, at, profile):
                    err("%s: answer form %r appears in %s" % (rid, f, where))
                elif len(at) == 1 and len(at[0]) >= (6 if lang == "en" else 5) and any(at[0] in t for t in tt):
                    err("%s: answer form %r is a substring of a word in %s" % (rid, f, where))
                elif lang in ("fr", "ar", "fa") and len(at) == 1 and len(at[0]) >= 3 and any(t.startswith(at[0]) and len(t) - len(at[0]) == 1 for t in tt):
                    # the answer plus one letter (fa "snow" inside "snowy", the adjective suffix; fr plural s) gives it away too. Longer derivations such as baker for bread are left to the reviewer
                    err("%s: answer form %r starts a word in %s (a derived form leaks the answer)" % (rid, f, where))
        # hint 3
        try:
            if r["hints"][2] != hint3(lang, r["a"]):
                err("%s: hint 3 does not match the generated hint (%r)" % (rid, hint3(lang, r["a"])))
        except Exception as e:  # noqa: BLE001
            err("%s: hint 3 could not be generated: %s" % (rid, e))
        # neighbour screen (English, where a frequency list exists)
        if lang == "en" and not r.get("strict"):
            for f in forms:
                b = typo_budget(f, profile)
                c = compact(f, profile)
                if b > 0:
                    near = [w for w in ctx._neighbour_words if w != c and abs(len(w) - len(c)) <= b and not (variants(w) & variants(c)) and edit_distance(w, c) <= b]
                    if near:
                        err("%s: common-word neighbour(s) %s of %r would be accepted as typos: mark the riddle strict" % (rid, near[:4], f))
        if r.get("strict") and not any(typo_budget(f, profile) > 0 for f in forms) and lang == "en":
            pass  # harmless
        # starter rules
        if r.get("starter"):
            if r["tier"] != "easy":
                err("%s: starter riddles must be easy" % rid)
            if len(r["q"]) > STARTER_MAX_Q:
                err("%s: starter riddle question is %d characters (max %d)" % (rid, len(r["q"]), STARTER_MAX_Q))
            if len(norm(r["a"], profile)) != 1 or len(letters(r["a"])) > STARTER_MAX_LETTERS:
                err("%s: starter answer must be one word of at most %d letters" % (rid, STARTER_MAX_LETTERS))
        questions_all.append((rid, qn, qkey))

    if seen_forms is not None:
        seen_forms.extend(new_forms)
    if seen_questions is None:
        pass

    # ladders
    seen_pairs = set(ctx.existing_ladders)
    for L in pack.get("ladders", []):
        lid = L.get("id", "?")
        sol = L.get("solution", [])
        errs.extend(_validate_ladder(L, lid, sol, ctx, blocked, seen_pairs))
    return errs


def _validate_ladder(L, lid, sol, ctx, blocked, seen_pairs):
    out = []
    err = out.append
    if set(L) - {"id", "tier", "start", "target", "par", "length", "solution", "starter"} or not {"id", "start", "target", "par", "length", "solution"} <= set(L):
        err("%s: bad ladder keys %s" % (lid, sorted(L)))
        return out
    if not re.fullmatch(r"[a-z0-9]{2,8}-l\d{2}", lid):
        err("%s: bad ladder id" % lid)
    if len(sol) < 2 or sol[0] != L["start"] or sol[-1] != L["target"]:
        err("%s: solution must run from start to target" % lid)
        return out
    n = len(L["start"])
    if L["length"] != n or any(len(w) != n for w in sol):
        err("%s: word length differs from 'length'" % lid)
        return out
    if len(set(sol)) != len(sol):
        err("%s: solution repeats a word" % lid)
    pool = ctx.pool(n)
    pset = set(pool)
    for w in sol:
        if w not in pset:
            err("%s: %r is not in word list (top %d words of %d letters)" % (lid, w, LADDER_POOL.get(n, 3000), n))
        if _word_blocked(w, blocked):
            err("%s: %r is on the blocklist" % (lid, w))
    for a, b in zip(sol, sol[1:]):
        if sum(x != y for x, y in zip(a, b)) != 1:
            err("%s: %r -> %r must change exactly one letter" % (lid, a, b))
    if out:
        return out
    # BFS shortest path
    buckets = {}
    for w in pool:
        for i in range(n):
            buckets.setdefault(w[:i] + "_" + w[i + 1:], []).append(w)
    dist = {L["start"]: 0}
    q = deque([L["start"]])
    while q:
        cur = q.popleft()
        for i in range(n):
            for nb in buckets.get(cur[:i] + "_" + cur[i + 1:], []):
                if nb not in dist:
                    dist[nb] = dist[cur] + 1
                    q.append(nb)
    if L["target"] not in dist:
        err("%s: target unreachable from start" % lid)
        return out
    shortest = dist[L["target"]]
    if L["par"] != shortest:
        err("%s: par %d but the shortest path is %d" % (lid, L["par"], shortest))
    if len(sol) - 1 != shortest:
        err("%s: stored solution has %d steps, shortest is %d" % (lid, len(sol) - 1, shortest))
    key = tuple(sorted((L["start"], L["target"])))
    if key in seen_pairs:
        err("%s: duplicate ladder %s/%s (or its reverse)" % (lid, L["start"], L["target"]))
    seen_pairs.add(key)
    if L.get("tier", "easy") == "easy":
        if n != EASY_LADDER["length"] or shortest > EASY_LADDER["max_par"]:
            err("%s: easy ladders use %d-letter words and par at most %d" % (lid, EASY_LADDER["length"], EASY_LADDER["max_par"]))
        for w in (L["start"], L["target"]):
            if ctx.rank(w) >= FAMILIAR_RANK:
                err("%s: %r is not a familiar word (rank %s, limit %d)" % (lid, w, ctx.rank(w), FAMILIAR_RANK))
    return out


def validate_manifest(manifest, packs_by_id, packs_dir=PACKS_DIR):
    errs = []
    err = errs.append
    if manifest.get("version") != 1:
        err("manifest: bad version")
    seen = set()
    by_lang_launch = {}
    for e in manifest.get("packs", []):
        pid = e.get("id")
        if not all(k in e for k in ("id", "file", "lang", "kind", "weeksAfterLaunch")):
            err("manifest: entry %r is missing keys" % pid)
            continue
        if pid in seen:
            err("manifest: duplicate pack id %s" % pid)
        seen.add(pid)
        if e["kind"] not in ("riddles", "ladders", "mixed"):
            err("manifest: %s has bad kind" % pid)
        if not isinstance(e["weeksAfterLaunch"], int) or not 0 <= e["weeksAfterLaunch"] <= 52:
            err("manifest: %s weeksAfterLaunch must be an integer 0..52" % pid)
        if e["file"] != "packs/%s.json" % pid:
            err("manifest: %s file must be packs/%s.json" % (pid, pid))
        p = packs_by_id.get(pid)
        if p is None:
            err("manifest: %s has no pack file" % pid)
            continue
        if p.get("pack") != pid or p.get("lang") != e["lang"]:
            err("manifest: %s pack id or lang disagrees with its file" % pid)
        if e["weeksAfterLaunch"] == 0:
            for r in p.get("riddles", []):
                by_lang_launch.setdefault(e["lang"], set()).add(r["tier"])
    for f in packs_dir.glob("*.json") if packs_dir.exists() else []:
        if f.name != "manifest.json" and f.stem not in seen:
            err("manifest: file %s is not listed" % f.name)
    for lang, tiers in by_lang_launch.items():
        if lang != "en" and set(tiers) != set(TIERS):
            err("manifest: language %s needs riddles in all three tiers at launch, has %s" % (lang, sorted(tiers)))
    lau = manifest.get("launchDate")
    if lau is not None and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(lau)):
        err("manifest: launchDate must be null or YYYY-MM-DD")
    return errs


def validate_all(packs_dir=PACKS_DIR):
    ctx = Context.default()
    manifest = json.loads((packs_dir / "manifest.json").read_text(encoding="utf-8"))
    errors, packs_by_id = [], {}
    counts = {"packs": 0, "riddles": 0, "ladders": 0}
    for e in manifest.get("packs", []):
        f = packs_dir / pathlib.Path(e["file"]).name
        if f.exists():
            packs_by_id[e["id"]] = json.loads(f.read_text(encoding="utf-8"))
    state = {}  # per language: accepted forms and question keys of the packs validated so far
    for e in manifest.get("packs", []):
        p = packs_by_id.get(e["id"])
        if p is None:
            continue
        st = state.setdefault(p.get("lang"), {"forms": [], "questions": []})
        errors.extend(validate_pack(p, ctx, seen_forms=st["forms"], seen_questions=st["questions"]))
        counts["packs"] += 1
        counts["riddles"] += len(p.get("riddles", []))
        counts["ladders"] += len(p.get("ladders", []))
    errors.extend(validate_manifest(manifest, packs_by_id, packs_dir))
    return {"errors": errors, "manifest": manifest, "packs_by_id": packs_by_id, **counts}


def sample_items(report, n, seed):
    items = []
    for p in report["packs_by_id"].values():
        for r in p.get("riddles", []):
            items.append((p["pack"], "riddle", r))
        for L in p.get("ladders", []):
            items.append((p["pack"], "ladder", L))
    return random.Random(seed).sample(items, min(n, len(items)))


def main():
    argv = sys.argv[1:]
    sample = int(argv[argv.index("--sample") + 1]) if "--sample" in argv else 0
    seed = int(argv[argv.index("--seed") + 1]) if "--seed" in argv else 7
    rep = validate_all()
    print("packs: %d  riddles: %d  ladders: %d" % (rep["packs"], rep["riddles"], rep["ladders"]))
    if sample:
        print("\n--- spot check sample (seed %d) ---" % seed)
        for pid, kind, it in sample_items(rep, sample, seed):
            if kind == "riddle":
                print("[%s] %s (%s%s) Q: %s\n   A: %s (alt: %s)\n   H: %s\n   W: %s" % (pid, it["id"], it["tier"], ", starter" if it.get("starter") else "", it["q"], it["a"], ", ".join(it["alt"]) or "-", " / ".join(it["hints"]), it["why"]))
            else:
                print("[%s] %s ladder %s" % (pid, it["id"], " > ".join(it["solution"])))
    if rep["errors"]:
        print("\nERRORS (%d):\n%s" % (len(rep["errors"]), "\n".join(rep["errors"])))
        sys.exit(1)
    print("OK: no errors")


if __name__ == "__main__":
    main()
