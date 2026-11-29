"""Answer matching used by the content-pack validator. Mirrors RiddleMatcher.kt and TextFolding.kt (android/app/src/main/java/
com/kreativekoala/riddleverse), including the per-pack MatchProfile. tests/test_matching.py and the Android test
ContentPackMatchingTest read the same fixture file, so the two implementations are checked against each other."""
import re
import unicodedata
from dataclasses import dataclass, field
from typing import FrozenSet, List, Optional, Sequence, Tuple

DEFAULT_FILLERS = frozenset(["a", "an", "the", "it", "its", "is", "are", "they", "theyre", "i", "think", "maybe", "this", "that", "answer"])
_LATIN_SPECIALS = {"ß": "ss", "ø": "o", "đ": "d", "ð": "d", "ł": "l", "ı": "i", "æ": "ae", "œ": "oe", "þ": "th", "ħ": "h"}


def _script(cp: int) -> Optional[str]:
    try:
        name = unicodedata.name(chr(cp))
    except ValueError:
        return None
    for s in ("LATIN", "GREEK", "ARABIC", "HEBREW", "CYRILLIC"):
        if name.startswith(s):
            return s
    return "OTHER"


def _fold_arabic(cp: int) -> int:
    return {0x0622: 0x0627, 0x0623: 0x0627, 0x0625: 0x0627, 0x0671: 0x0627, 0x0649: 0x064A, 0x06CC: 0x064A, 0x06A9: 0x0643, 0x0629: 0x0647}.get(cp, cp)


def fold(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text).lower()
    out: List[str] = []
    last = None
    for ch in nfkd:
        cp = ord(ch)
        cat = unicodedata.category(ch)
        if cat == "Mn":
            if last in ("LATIN", "GREEK", "ARABIC", "HEBREW"):
                continue
            if last == "CYRILLIC" and cp != 0x0306:
                continue
            out.append(ch)
            continue
        if cp == 0x0640:
            continue
        sc = _script(cp)
        if cat.startswith("L") and sc is not None:
            last = sc
        if cp < 0x80 or cp > 0xFFFF:
            out.append(ch)
            continue
        if ch in _LATIN_SPECIALS:
            out.append(_LATIN_SPECIALS[ch])
        elif cat == "Nd":
            out.append(str(unicodedata.digit(ch, 0)) if unicodedata.digit(ch, None) is not None else ch)
        elif sc == "ARABIC":
            out.append(chr(_fold_arabic(cp)))
        else:
            out.append(ch)
    return unicodedata.normalize("NFC", "".join(out))


@dataclass(frozen=True)
class Profile:
    fillers: FrozenSet[str] = DEFAULT_FILLERS
    split_apostrophe: bool = False
    prefixes: Tuple[str, ...] = ()
    typo_min_len: int = 7  # legacy riddle pack: one edit from 7 letters
    typo_double_len: int = 12

    @staticmethod
    def from_json(o: dict) -> "Profile":
        fillers = DEFAULT_FILLERS
        if "fillers" in o:
            fillers = frozenset(fold(f) for f in o["fillers"])
        return Profile(
            fillers=fillers,
            split_apostrophe=bool(o.get("splitApostrophe", False)),
            prefixes=tuple(fold(p) for p in o.get("prefixes", [])),
            typo_min_len=int(o.get("typoMinLen", 7)),
            typo_double_len=int(o.get("typoDoubleLen", 12)),
        )


LEGACY = Profile()


def _is_word(ch: str) -> bool:
    cat = unicodedata.category(ch)
    return ch.isalnum() or cat in ("Mn", "Mc", "Me")


def norm(s: str, p: Profile = LEGACY) -> List[str]:
    folded = fold(s)
    sb: List[str] = []
    for ch in folded:
        if ch in ("'", "’"):
            sb.append(" " if p.split_apostrophe else "")
        elif ch == "&":
            sb.append(" and ")
        elif _is_word(ch):
            sb.append(ch)
        else:
            sb.append(" ")
    toks = "".join(sb).split()
    while len(toks) > 1 and toks[0] in p.fillers:
        toks = toks[1:]
    if p.prefixes and toks:
        for pre in p.prefixes:
            if toks[0].startswith(pre) and len(toks[0]) - len(pre) >= 2:
                toks[0] = toks[0][len(pre):]
                break
    return toks


def variants(t: str) -> set:
    if not all(("a" <= c <= "z") or ("0" <= c <= "9") for c in t):
        return {t}
    v = {t}
    if len(t) > 4 and t.endswith("ies"):
        v.add(t[:-3] + "y")
    if len(t) > 4 and t.endswith("ves"):
        v.add(t[:-3] + "f"); v.add(t[:-3] + "fe")
    if len(t) > 3 and t.endswith("es"):
        v.add(t[:-2])
    if len(t) > 2 and t.endswith("s") and not t.endswith("ss"):
        v.add(t[:-1])
    return v


def same(a: str, b: str, p: Profile = LEGACY) -> bool:
    ta, tb = norm(a, p), norm(b, p)
    return len(ta) > 0 and len(ta) == len(tb) and all(variants(x) & variants(y) for x, y in zip(ta, tb))


def compact(s: str, p: Profile = LEGACY) -> str:
    return "".join(norm(s, p))


def typo_budget(accepted: str, p: Profile = LEGACY) -> int:
    c = compact(accepted, p)
    if any(len(t) == 1 for t in norm(accepted, p)):
        return 0
    if len(c) < p.typo_min_len or c.isdigit():
        return 0
    return 2 if len(c) >= p.typo_double_len else 1


def edit_distance(a: str, b: str) -> int:
    """Optimal string alignment distance (insert, delete, substitute, swap neighbours)."""
    d = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) + 1):
        d[i][0] = i
    for j in range(len(b) + 1):
        d[0][j] = j
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
    return d[len(a)][len(b)]


def matches_form(typed: str, accepted: str, p: Profile = LEGACY, strict: bool = False) -> bool:
    if same(typed, accepted, p):
        return True
    u, c = compact(typed, p), compact(accepted, p)
    if not u or not c:
        return False
    if u == c:
        return True
    budget = 0 if strict else typo_budget(accepted, p)
    return budget > 0 and abs(len(u) - len(c)) <= budget and edit_distance(u, c) <= budget


def matches_any(typed: str, accepted: Sequence[str], p: Profile = LEGACY, strict: bool = False) -> bool:
    return any(matches_form(typed, a, p, strict) for a in accepted)
