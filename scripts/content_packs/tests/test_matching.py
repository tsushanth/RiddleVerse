"""Answer matching: typo tolerance, diacritics, per-language fillers. Cases come from fixtures/matching_cases.json,
which the Android unit test ContentPackMatchingTest reads too, so the Python mirror and RiddleMatcher.kt cannot drift."""
import json, pathlib, sys, unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from content_norm import Profile, matches_any, norm  # noqa: E402

FIX = json.loads((HERE.parent / "fixtures" / "matching_cases.json").read_text(encoding="utf-8"))


class MatchingCases(unittest.TestCase):
    def test_all_fixture_cases(self):
        profiles = {k: Profile.from_json(v) for k, v in FIX["profiles"].items()}
        bad = []
        for prof, typed, accepted, expected in FIX["cases"]:
            got = matches_any(typed, accepted, profiles[prof])
            if got != expected:
                bad.append("%s: %r vs %r expected %s got %s" % (prof, typed, accepted, expected, got))
        self.assertEqual([], bad)

    def test_legacy_profile_keeps_old_budget(self):
        legacy = Profile.from_json({})
        self.assertFalse(matches_any("cloak", ["clock"], legacy))
        self.assertTrue(matches_any("elephnat", ["elephant"], legacy))

    def test_arabic_persian_digits_fold_to_ascii(self):
        self.assertEqual(["3"], norm("٣", Profile.from_json({})))
        self.assertEqual(["3"], norm("۳", Profile.from_json({})))


if __name__ == "__main__":
    unittest.main()
