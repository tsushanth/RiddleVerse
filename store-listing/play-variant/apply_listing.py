#!/usr/bin/env python3
"""Apply reviewed Google Play listing text (title, short and full description only).

DRY RUN BY DEFAULT. Nothing is read from or written to Play unless --apply is passed,
and --apply is refused unless ALL of these hold:
  * --approved-fingerprint equals the SHA-256 of the exact copy being applied
    (printed by a dry run), so any edit to the text after review blocks the apply;
  * every selected locale file has "status": "approved" (machine drafts are refused);
  * --service-account-file points at a credentials file kept OUTSIDE this repository;
  * --backup-file names where the current live text is saved before anything changes.

It only calls listings.patch inside one edit. It never touches tracks, releases,
images, screenshots or ratings. If anything fails the edit is deleted.

  python3 apply_listing.py                          # dry run, offline, prints fingerprint
  python3 apply_listing.py --locale en-US --locale fr-FR
  python3 apply_listing.py --apply --approved-fingerprint <hex> \\
      --service-account-file <path> --backup-file <path>
"""
import argparse
import glob
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = "com.kreativekoala.riddleverse"
TEXT_FIELDS = ("title", "short_description", "full_description")
LIMITS = {"title": 30, "short_description": 80, "full_description": 4000}
API_FIELD = {"title": "title", "short_description": "shortDescription", "full_description": "fullDescription"}


def load_all():
    out = {}
    for path in sorted(glob.glob(os.path.join(HERE, "copy", "*.json"))):
        with open(path, encoding="utf8") as f:
            c = json.load(f)
        out[c["locale"]] = c
    return out


def select(locales):
    allc = load_all()
    missing = [loc for loc in locales if loc not in allc]
    if missing:
        raise KeyError("unknown locale(s): " + ", ".join(missing))
    return {loc: {k: allc[loc][k] for k in TEXT_FIELDS} for loc in locales}


def fingerprint(selected):
    """SHA-256 over the exact text of the selected locales (screenshot captions excluded)."""
    canonical = json.dumps(selected, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf8")).hexdigest()


def check_limits(selected):
    for loc, c in selected.items():
        for k, m in LIMITS.items():
            if len(c[k]) > m:
                raise ValueError(f"{loc} {k} is {len(c[k])} characters, limit {m}")


def play_service(service_account_file):
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds = service_account.Credentials.from_service_account_file(
        service_account_file, scopes=["https://www.googleapis.com/auth/androidpublisher"])
    return build("androidpublisher", "v3", credentials=creds, cache_discovery=False)


def die(code, msg):
    print("REFUSED: " + msg, file=sys.stderr)
    return code


def main(argv=None):
    ap = argparse.ArgumentParser(description="Apply reviewed Play listing text (dry run by default).")
    ap.add_argument("--locale", action="append", help="locale to include (default en-US); repeatable")
    ap.add_argument("--apply", action="store_true", help="write to Play. Without it nothing is contacted.")
    ap.add_argument("--approved-fingerprint", help="SHA-256 of the approved copy, as printed by a dry run")
    ap.add_argument("--service-account-file", help="path to credentials, kept outside the repository")
    ap.add_argument("--backup-file", help="where to save the current live text before changing it")
    a = ap.parse_args(argv)

    locales = a.locale or ["en-US"]
    try:
        selected = select(locales)
        check_limits(selected)
    except (KeyError, ValueError) as e:
        return die(2, str(e))
    fp = fingerprint(selected)

    print(("APPLY" if a.apply else "DRY RUN (nothing is read from or written to Play)") + " - package " + PACKAGE)
    for loc, c in selected.items():
        print(f"[{loc}] title ({len(c['title'])}/30): {c['title']}")
        print(f"[{loc}] short ({len(c['short_description'])}/80): {c['short_description']}")
        print(f"[{loc}] full ({len(c['full_description'])}/4000 characters)")
    print("fingerprint: " + fp)

    if not a.apply:
        print("To apply after the owner approves this exact text: re-run with --apply --approved-fingerprint "
              + fp + " --service-account-file <path> --backup-file <path>")
        return 0

    if not a.approved_fingerprint:
        return die(2, "--apply needs --approved-fingerprint")
    if a.approved_fingerprint != fp:
        return die(3, "fingerprint does not match the copy in the repository; the text changed after approval "
                      f"(expected {fp})")
    allc = load_all()
    unapproved = [loc for loc in locales if allc[loc].get("status") != "approved"]
    if unapproved:
        return die(4, "locale(s) not approved: " + ", ".join(unapproved)
                   + " (status must be 'approved' in copy/<locale>.json)")
    if not a.service_account_file or not a.backup_file:
        return die(2, "--apply needs --service-account-file and --backup-file")
    if not os.path.isfile(a.service_account_file):
        return die(2, "service account file not found")
    if os.path.abspath(a.service_account_file).startswith(os.path.abspath(os.path.join(HERE, "..", ".."))):
        return die(2, "keep the credentials file outside the repository")

    svc = play_service(a.service_account_file)
    edit_id = svc.edits().insert(packageName=PACKAGE, body={}).execute()["id"]
    committed = False
    try:
        backup = {}
        for loc in locales:
            live = svc.edits().listings().get(packageName=PACKAGE, editId=edit_id, language=loc).execute()
            backup[loc] = {k: live.get(API_FIELD[k], "") for k in TEXT_FIELDS}
        with open(a.backup_file, "w", encoding="utf8") as f:
            json.dump(backup, f, ensure_ascii=False, indent=2)
        for loc, c in selected.items():
            svc.edits().listings().patch(
                packageName=PACKAGE, editId=edit_id, language=loc,
                body={API_FIELD[k]: c[k] for k in TEXT_FIELDS}).execute()
        svc.edits().commit(packageName=PACKAGE, editId=edit_id).execute()
        committed = True
        print("committed listing text for: " + ", ".join(locales) + f" (previous text saved to {a.backup_file})")
        return 0
    finally:
        if not committed:
            svc.edits().delete(packageName=PACKAGE, editId=edit_id).execute()
            print("edit deleted, nothing changed", file=sys.stderr)


if __name__ == "__main__":
    sys.exit(main())
