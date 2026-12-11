"""The validator must FAIL on a bad riddle or ladder and PASS on a good one. Written before validate_packs.py existed."""
import copy, json, pathlib, sys, unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import validate_packs as vp  # noqa: E402

COMMON = ["the", "and", "cat", "cot", "dot", "dog", "cog", "bat", "hat", "mat", "rat", "sat", "pat", "fat", "bag", "big", "dig", "pig",
          "wig", "fig", "jig", "rig", "bug", "hug", "mug", "rug", "tug", "dug", "sun", "run", "fun", "bun", "gun", "nun", "pun",
          "cap", "map", "tap", "lap", "nap", "gap", "zap", "cop", "hop", "mop", "pop", "top", "tip", "hip", "lip", "sip", "zip",
          "red", "bed", "fed", "led", "wed", "pen", "hen", "men", "ten", "den", "ant", "and", "bit", "fit", "hit", "kit", "pit", "sit", "wit"]


def good_riddle(n=1, **over):
    r = {"id": "xx-e%03d" % n, "tier": "easy", "q": "I have hands but I cannot clap. What am I?", "a": "clock", "alt": ["watch"],
         "hints": ["You can see me on a wall.", "I tick all day long.", "It has 5 letters and it starts with C."], "why": "A clock has hands that point at the time."}
    r.update(over)
    return r


def pack(riddles, lang="en", **over):
    p = {"version": 1, "pack": "t_en_a", "lang": lang, "source": "original", "review": "native review pending", "match": {"typoMinLen": 5}, "riddles": riddles}
    p.update(over)
    return p


def ladder(n, solution, par=None, **over):
    d = {"id": "xx-l%02d" % n, "tier": "easy", "start": solution[0], "target": solution[-1], "par": par if par is not None else len(solution) - 1,
         "length": len(solution[0]), "solution": solution}
    d.update(over)
    return d


def errs(p, ctx=None, **kw):
    return vp.validate_pack(p, ctx or vp.Context.for_tests(common=COMMON), **kw)


def has(errors, fragment):
    return any(fragment in e for e in errors)


class RiddleChecks(unittest.TestCase):
    def test_good_pack_passes(self):
        self.assertEqual([], errs(pack([good_riddle(1)])))

    def test_answer_leaked_in_question(self):
        e = errs(pack([good_riddle(1, q="A clock has hands but cannot clap. What is it?")]))
        self.assertTrue(has(e, "appears in q"), e)

    def test_answer_leaked_in_hint(self):
        r = good_riddle(1)
        r["hints"] = ["It is a clock.", r["hints"][1], r["hints"][2]]
        self.assertTrue(has(errs(pack([r])), "appears in h1"))

    def test_duplicate_answers_across_riddles(self):
        r2 = good_riddle(2, q="Round and white, I tell you when to wake up. What am I?", a="clocks", alt=[], hints=["x one.", "y two.", "It has 6 letters and it starts with C."])
        self.assertTrue(has(errs(pack([good_riddle(1), r2])), "also accepted by"))

    def test_duplicate_question(self):
        e = errs(pack([good_riddle(1), good_riddle(2, a="mirror", alt=[], hints=["Look at me.", "I show you.", "It has 6 letters and it starts with M."])]))
        self.assertTrue(has(e, "duplicate riddle text"), e)

    def test_bad_hint3(self):
        r = good_riddle(1)
        r["hints"][2] = "It has 4 letters and it starts with C."
        self.assertTrue(has(errs(pack([r])), "hint 3"))

    def test_wrong_casing(self):
        self.assertTrue(has(errs(pack([good_riddle(1, a="Clock")])), "lower case"))
        self.assertTrue(has(errs(pack([good_riddle(1, q="i have hands but I cannot clap. What am I?")])), "start with a capital"))
        self.assertTrue(has(errs(pack([good_riddle(1, q="I HAVE HANDS BUT I CANNOT CLAP. WHAT AM I?")])), "ALL CAPS"))

    def test_missing_end_punctuation_and_spacing(self):
        self.assertTrue(has(errs(pack([good_riddle(1, q="I have hands but I cannot clap what am I")])), "end with"))
        self.assertTrue(has(errs(pack([good_riddle(1, q="I have  hands but I cannot clap. What am I?")])), "double space"))

    def test_offensive_word(self):
        r = good_riddle(1, why="A clock tells you the time, you stupid shit.")
        self.assertTrue(has(errs(pack([r])), "blocklist"))

    def test_bad_schema(self):
        r = good_riddle(1)
        del r["why"]
        self.assertTrue(has(errs(pack([r])), "keys"))
        self.assertTrue(has(errs(pack([good_riddle(1, tier="trivial")])), "tier"))
        self.assertTrue(has(errs(pack([good_riddle(1, id="xx-m001")])), "id"))

    def test_typo_collision_between_riddles(self):
        # "clock" and "clack" are one edit apart at 5 letters: typing either would be accepted for the other riddle.
        r2 = good_riddle(2, q="Spoken as a sharp sound in a dry crack. What is it?", a="clack", alt=[], hints=["Listen.", "A sound.", "It has 5 letters and it starts with C."])
        self.assertTrue(has(errs(pack([good_riddle(1), r2])), "typo"))

    def test_common_word_neighbour_needs_strict(self):
        ctx = vp.Context.for_tests(common=COMMON + ["block", "clock", "click"])
        e = errs(pack([good_riddle(1)]), ctx)
        self.assertTrue(has(e, "neighbour"), e)
        self.assertEqual([], errs(pack([good_riddle(1, strict=True)]), ctx))

    def test_near_duplicate_of_existing_content(self):
        ctx = vp.Context.for_tests(common=COMMON, existing_questions=["I have hands but I cannot clap. What am I?"], existing_forms=[("e001", "clock")])
        e = errs(pack([good_riddle(1)]), ctx)
        self.assertTrue(has(e, "existing"), e)

    def test_starter_rules(self):
        long_q = "I am a very long and winding riddle with many many words that go on and on so nobody can finish it quickly. What am I?"
        e = errs(pack([good_riddle(1, q=long_q, starter=True)]))
        self.assertTrue(has(e, "starter"), e)
        e = errs(pack([good_riddle(1, tier="medium", id="xx-m001", starter=True)]))
        self.assertTrue(has(e, "starter"), e)


class DerivedLeakCheck(unittest.TestCase):
    """fa/ar/fr: the answer plus one letter (fa snow + the adjective suffix) must not appear in the question or the first two hints."""
    def fa(self, q, a="برف", **over):
        r = {"id": "faa-e001", "tier": "easy", "q": q, "a": a, "alt": [], "hints": ["نشانه یک است.", "نشانه دو است.", "پاسخ ۲ حرف دارد."], "why": "این یک پاسخ آزمایشی است."}
        r.update(over)
        return r

    def fa_errs(self, riddle):
        from packfmt import hint3
        riddle["hints"][2] = hint3("fa", riddle["a"])
        return errs(pack([riddle], lang="fa", pack="t_fa_a", match={"fillers": ["این", "آن"], "typoMinLen": 6}))

    def test_adjective_form_of_the_answer_in_question_is_rejected(self):
        e = self.fa_errs(self.fa("از آسمان می ریزم و بچه ها از من آدم برفی می سازند. من کیستم؟"))
        self.assertTrue(has(e, "derived form"), e)

    def test_clean_question_and_a_longer_related_word_pass(self):
        self.assertEqual([], self.fa_errs(self.fa("از آسمان می ریزم و بچه ها با من بازی می کنند. من کیستم؟")))
        # a longer relative (baker for bread) is a clue, not a leak; the rule only fires on answer + one letter
        self.assertEqual([], self.fa_errs(self.fa("نانوا هر صبح مرا می پزد و سفره بدون من کامل نیست. من کیستم؟", a="نان")))


class ShippedContentRules(unittest.TestCase):
    """Rules found while fixing the fr/ar/fa packs, checked on the files that ship (independent of validate_pack)."""
    @classmethod
    def setUpClass(cls):
        rep = vp.validate_all()
        cls.packs = list(rep["packs_by_id"].values())
        cls.sources = sorted((HERE.parent / "src").glob("*.txt"))

    def riddles(self, lang):
        return [(p, r) for p in self.packs if p["lang"] == lang for r in p.get("riddles", [])]

    def test_every_answer_is_accepted_in_its_normalised_forms(self):
        from content_norm import Profile, matches_form
        bad = []
        for p in self.packs:
            prof = Profile.from_json(p.get("match", {}))
            for r in p.get("riddles", []):
                for form in [r["a"]] + r["alt"]:
                    typed = [form, form.upper(), "  %s  " % form, form + "!", form + "؟", "?" + form]
                    if p["lang"] == "fa":
                        typed += [form.replace("\u200c", ""), form.replace("\u200c", " "), form.replace("ی", "ي").replace("ک", "ك")]
                    if p["lang"] in ("ar", "fa"):
                        typed += [form.replace("ا", "أ"), form.replace("ة", "ه"), form + "\u064e"]
                    if p["lang"] == "ar":
                        typed.append("ال" + form)
                    if prof.fillers:
                        typed.append(sorted(prof.fillers)[0] + " " + form)
                    for t in typed:
                        if not matches_form(t, form, prof):
                            bad.append("%s %s: %r not accepted for %r" % (p["pack"], r["id"], t, form))
        self.assertEqual([], bad[:10], "%d problems" % len(bad))

    def test_no_answer_or_question_is_repeated_inside_a_language(self):
        from content_norm import Profile, norm
        for lang in ("en", "fr", "ar", "fa"):
            answers, questions = {}, {}
            for p, r in self.riddles(lang):
                prof = Profile.from_json(p.get("match", {}))
                for form in [r["a"]] + r["alt"]:
                    k = "".join(norm(form, prof))
                    self.assertNotIn(k, answers, "%s: %s repeats an answer of %s" % (lang, r["id"], answers.get(k)))
                    answers[k] = r["id"]
                qk = " ".join(norm(r["q"], Profile.from_json({"fillers": []})))
                self.assertNotIn(qk, questions, "%s: %s repeats the text of %s" % (lang, r["id"], questions.get(qk)))
                questions[qk] = r["id"]

    def test_ladder_words_are_in_the_game_word_list(self):
        ctx = vp.Context.default()
        pool = set(ctx.common)
        for p in self.packs:
            for L in p.get("ladders", []):
                for w in L["solution"]:
                    self.assertIn(w, pool, "%s: %r is not in the common word list" % (L["id"], w))

    def test_known_mistranslation_is_gone(self):
        # arw1-m003 once said "I put two bottles on your nose" for French "deux verres" (lenses)
        text = " ".join(r["q"] for _, r in self.riddles("ar"))
        self.assertNotIn("زجاجتين", text)

    def test_birthday_riddle_does_not_say_christmas(self):
        # Arabic "عيد الميلاد" is Christmas; a birthday is "عيد ميلاد"
        text = " ".join(r["q"] for _, r in self.riddles("ar"))
        self.assertNotIn("عيد الميلاد", text)

    def test_shipped_files_do_not_announce_how_the_text_was_made(self):
        files = [p for p in vp.PACKS_DIR.glob("*.json")] + list(self.sources) + [vp.REPO / "docs/content-packs.md"]
        for f in files:
            t = f.read_text(encoding="utf-8").lower()
            for needle in ("machine draft", "language model", "machine translat"):
                self.assertNotIn(needle, t, "%s mentions %r" % (f.name, needle))
            self.assertNotIn("claude", t)


class LadderChecks(unittest.TestCase):
    def lp(self, ladders):
        return {"version": 1, "pack": "t_en_l", "lang": "en", "source": "original", "review": "none", "ladders": ladders}

    def test_good_ladder_passes(self):
        self.assertEqual([], errs(self.lp([ladder(1, ["cat", "cot", "dot", "dog"])])))

    def test_step_not_one_letter(self):
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "dot", "dog"])])), "one letter"))

    def test_word_not_in_list(self):
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "cot", "cxt", "dot"])])), "not in word list"))

    def test_par_must_equal_shortest_path(self):
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "cot", "dot", "dog"], par=2)])), "par"))
        # cat -> bat -> bag takes 2 steps; the 4-step detour must be rejected even when par says 4.
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "bat", "bit", "big", "bag"], par=4)])), "shortest"))

    def test_unreachable_target(self):
        ctx = vp.Context.for_tests(common=COMMON + ["zzz"])
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "zzz"])]), ctx), "one letter"))

    def test_repeated_word_and_duplicate_ladders(self):
        self.assertTrue(has(errs(self.lp([ladder(1, ["cat", "cot", "cat", "cot", "dot"])])), "repeats"))
        e = errs(self.lp([ladder(1, ["cat", "cot", "dot", "dog"]), ladder(2, ["dog", "dot", "cot", "cat"])]))
        self.assertTrue(has(e, "duplicate ladder"), e)

    def test_offensive_word_in_ladder(self):
        ctx = vp.Context.for_tests(common=COMMON + ["ask", "ass"])
        self.assertTrue(has(errs(self.lp([ladder(1, ["ask", "ass"])]), ctx), "blocklist"))


class ShippedAssets(unittest.TestCase):
    def test_every_shipped_pack_validates(self):
        report = vp.validate_all()
        self.assertEqual([], report["errors"])
        self.assertGreater(report["packs"], 0)


class BuildIsReproducible(unittest.TestCase):
    def test_assets_match_the_sources(self):
        import subprocess
        r = subprocess.run([sys.executable, str(HERE.parent / "build_packs.py"), "--check"], capture_output=True, text=True)
        self.assertEqual(0, r.returncode, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
