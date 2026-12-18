import io
import json
import os
import re
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import apply_listing as al  # noqa: E402

LIMITS = {"title": 30, "short_description": 80, "full_description": 4000}
# Claims the store policies and the owner's rules do not allow in listing text.
BANNED = [
    r"\bios\b", r"iphone", r"ipad", r"app store", r"apple",
    r"\bfeatured\b", r"award", r"#\s?1\b", r"\bbest\b", r"\bultimate\b",
    r"\bearn (money|cash)", r"\bget paid\b", r"\bcash\b", r"\bguaranteed\b",
    r"\d[\d,]*\+? (million|downloads|installs)",
]


def run(argv):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        try:
            code = al.main(argv)
        except SystemExit as e:  # argparse errors
            code = e.code if isinstance(e.code, int) else 2
    return code, out.getvalue(), err.getvalue()


class CopyFiles(unittest.TestCase):
    def test_every_locale_file_within_play_limits(self):
        for loc, c in al.load_all().items():
            for k, m in LIMITS.items():
                self.assertLessEqual(len(c[k]), m, f"{loc} {k} is {len(c[k])} > {m}")

    def test_no_banned_claims_in_any_locale(self):
        for loc, c in al.load_all().items():
            text = " ".join([c["title"], c["short_description"], c["full_description"]] + c.get("screenshot_captions", []))
            for pat in BANNED:
                self.assertIsNone(re.search(pat, text, re.I), f"{loc}: banned claim {pat!r}")

    def test_en_us_is_proposed_and_machine_drafts_are_not_approved(self):
        allc = al.load_all()
        self.assertIn("en-US", allc)
        for loc, c in allc.items():
            if loc != "en-US":
                self.assertEqual(c["status"], "machine_draft", loc)

    def test_screenshot_captions_are_short_and_eight_or_fewer(self):
        caps = al.load_all()["en-US"]["screenshot_captions"]
        self.assertTrue(2 <= len(caps) <= 8)
        for c in caps:
            self.assertLessEqual(len(c), 40)

    def test_no_credentials_in_repo_dir(self):
        for name in os.listdir(HERE):
            p = os.path.join(HERE, name)
            if os.path.isfile(p) and name != "test_apply_listing.py":
                with open(p, encoding="utf8") as fh:
                    body = fh.read()
                self.assertNotIn("BEGIN PRIVATE KEY", body)
                self.assertNotIn("private_key", body)


class Fingerprint(unittest.TestCase):
    def test_stable_and_text_sensitive(self):
        a = al.fingerprint({"en-US": {"title": "t", "short_description": "s", "full_description": "f"}})
        b = al.fingerprint({"en-US": {"title": "t", "short_description": "s", "full_description": "f"}})
        c = al.fingerprint({"en-US": {"title": "t", "short_description": "s", "full_description": "f "}})
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)
        self.assertRegex(a, r"^[0-9a-f]{64}$")

    def test_screenshot_captions_do_not_change_text_fingerprint_inputs(self):
        sel = al.select(["en-US"])
        self.assertEqual(set(sel["en-US"]), {"title", "short_description", "full_description"})


class Cli(unittest.TestCase):
    def test_default_is_dry_run_and_prints_fingerprint(self):
        code, out, _ = run([])
        self.assertEqual(code, 0)
        self.assertIn("DRY RUN", out)
        self.assertIn(al.fingerprint(al.select(["en-US"])), out)

    def test_apply_without_fingerprint_refuses(self):
        code, _, err = run(["--apply"])
        self.assertNotEqual(code, 0)

    def test_apply_with_wrong_fingerprint_refuses(self):
        code, _, err = run(["--apply", "--approved-fingerprint", "0" * 64,
                            "--service-account-file", "/nonexistent.json", "--backup-file", "/tmp/x.json"])
        self.assertEqual(code, 3)
        self.assertIn("fingerprint", err.lower())

    def test_apply_with_right_fingerprint_still_needs_credentials_file_and_backup(self):
        fp = al.fingerprint(al.select(["en-US"]))
        code, _, err = run(["--apply", "--approved-fingerprint", fp])
        self.assertNotEqual(code, 0)

    def test_apply_refuses_unapproved_locale(self):
        fp = al.fingerprint(al.select(["fr-FR"]))
        code, _, err = run(["--locale", "fr-FR", "--apply", "--approved-fingerprint", fp,
                            "--service-account-file", "/nonexistent.json", "--backup-file", "/tmp/x.json"])
        self.assertEqual(code, 4)
        self.assertIn("not approved", err.lower())

    def test_apply_refuses_proposed_en_us_until_status_is_approved(self):
        fp = al.fingerprint(al.select(["en-US"]))
        code, _, err = run(["--apply", "--approved-fingerprint", fp,
                            "--service-account-file", "/nonexistent.json", "--backup-file", "/tmp/x.json"])
        self.assertEqual(code, 4)

    def test_dry_run_never_touches_the_network(self):
        called = []
        orig = al.play_service
        al.play_service = lambda *a, **k: called.append(1)
        try:
            code, _, _ = run([])
        finally:
            al.play_service = orig
        self.assertEqual(code, 0)
        self.assertEqual(called, [])


if __name__ == "__main__":
    unittest.main()
