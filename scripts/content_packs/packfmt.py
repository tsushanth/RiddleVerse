"""Shared format helpers for pack authoring (build_packs.py) and checking (validate_packs.py)."""
import unicodedata

ARTICLES_EN = ("the ", "a ", "an ")


def letters(s: str):
    return [c for c in s if unicodedata.category(c).startswith("L")]


def hint3(lang: str, answer: str) -> str:
    """Third hint: how long the answer is and which letter it starts with. Always built from the answer so it cannot disagree."""
    core = answer.lower()
    if lang == "en":
        for a in ARTICLES_EN:
            if core.startswith(a):
                core = core[len(a):]
    words = core.split()
    n = len(letters(core))
    first = letters(core)[0]
    if lang == "en":
        up = first.upper()
        return "It is %d words long and it starts with %s." % (len(words), up) if len(words) > 1 else "It has %d letters and it starts with %s." % (n, up)
    if lang == "fr":
        up = first.upper()
        return "Il y a %d mots et il commence par %s." % (len(words), up) if len(words) > 1 else "Il a %d lettres et il commence par %s." % (n, up)
    if lang == "ar":
        if len(words) > 1:
            w = len(words)
            return "الإجابة من كلمتين وتبدأ بحرف %s." % first if w == 2 else "الإجابة من %d كلمات وتبدأ بحرف %s." % (w, first)
        count = {1: "حرف واحد", 2: "حرفين"}.get(n) or ("%d حروف" % n if n <= 10 else "%d حرفا" % n)
        return "الإجابة من %s وتبدأ بحرف %s." % (count, first)
    if lang == "fa":
        return "جواب %d کلمه است و با «%s» شروع می‌شود." % (len(words), first) if len(words) > 1 else "جواب %d حرف دارد و با «%s» شروع می‌شود." % (n, first)
    raise ValueError("no hint template for language " + lang)
