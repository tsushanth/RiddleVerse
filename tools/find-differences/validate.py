#!/usr/bin/env python3
"""Check generated Find Differences puzzles before upload (or re-check the uploaded copies).

  python3 validate.py OUT/manifest.json OUT/images          # local files
  python3 validate.py OUT/manifest.json --remote            # the uploaded pictures (public URLs in the rows)

Per puzzle: picture is 1792x1024; the right count for the difficulty; every difference visible at phone size (the
whole picture is drawn 308 css px wide on a 390x844 screen, measured live; --phone-width to change), Hard differences
also a clear spot (peak change), at least 40 px from every edge of its half, no two boxes overlapping, no two tap areas
overlapping, the tap area covering its box, nothing changed outside the boxes; and the row parses the way the web game
and the Android screen read it (question.question.imageUrl, differences[].x/x_percentage/y/y_percentage/side/tolerance).
Exit code 1 on any failure.
"""
import argparse
import io
import json
import os
import sys
import urllib.request

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fdlib as F  # noqa: E402


def row_problems(r):
    """(problems, differences) for one manifest row."""
    p = []
    if r.get('type') != 'find_differences':
        p.append('type is not find_differences')
    if r.get('difficulty') not in ('easy', 'medium', 'hard'):
        p.append(f"bad difficulty {r.get('difficulty')}")
    try:
        outer = json.loads(r['question'])
        q = outer['question']
    except Exception as e:  # noqa: BLE001
        return [f'question does not parse: {e}'], []
    if outer.get('difficulty') != r.get('difficulty') or q.get('expectedDifficulty') != r.get('difficulty'):
        p.append('difficulty fields disagree')
    if not str(q.get('imageUrl', '')).startswith('https://'):
        p.append('imageUrl missing')
    if q.get('imageWidth') != F.FULL_W or q.get('imageHeight') != F.FULL_H:
        p.append('imageWidth/imageHeight not 1792x1024 (the Android screen assumes this aspect)')
    diffs = q.get('differences') or []
    if q.get('totalDifferences') != len(diffs):
        p.append('totalDifferences does not match the list')
    for i, d in enumerate(diffs):
        if d.get('side') != 'right':
            p.append(f'diff {i} side is not right')
        if d.get('x') != d.get('x_percentage') or d.get('y') != d.get('y_percentage'):
            p.append(f'diff {i} x/y and x_percentage/y_percentage differ (web reads x, Android reads x_percentage)')
        if not (0 < d.get('x', -1) < 100 and 0 < d.get('y', -1) < 100):
            p.append(f'diff {i} x/y out of range')
        if not d.get('id') or not d.get('description') or not isinstance(d.get('tolerance'), (int, float)):
            p.append(f'diff {i} missing id/description/tolerance')
        if len(d.get('bboxPx') or []) != 4:
            p.append(f'diff {i} has no bboxPx')
    if len({d.get('id') for d in diffs}) != len(diffs):
        p.append('duplicate difference ids')
    return p, diffs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('manifest')
    ap.add_argument('images', nargs='?')
    ap.add_argument('--remote', action='store_true')
    ap.add_argument('--phone-width', type=float, default=F.PHONE_CSS_W,
                    help=f'css px the whole picture is drawn at on the phone (measured: {F.PHONE_CSS_W})')
    ap.add_argument('--difficulty', choices=['easy', 'medium', 'hard'], help='check only rows of this difficulty')
    a = ap.parse_args()
    F.set_phone_width(a.phone_width)
    rows = json.load(open(a.manifest))
    if a.difficulty:
        rows = [r for r in rows if r['difficulty'] == a.difficulty]
    bad = 0
    seen_ids, seen_urls = set(), set()
    for r in rows:
        probs, diffs = row_problems(r)
        q = json.loads(r['question'])['question'] if diffs else {}
        url = q.get('imageUrl')
        if r['puzzleid'] in seen_ids or (url and url in seen_urls):
            probs.append('duplicate puzzleid or imageUrl')
        seen_ids.add(r['puzzleid'])
        seen_urls.add(url)
        if diffs:
            if a.remote:
                with urllib.request.urlopen(url, timeout=60) as resp:
                    img = Image.open(io.BytesIO(resp.read()))
            else:
                img = Image.open(os.path.join(a.images, r['_file']))
            img.load()
            probs += F.validate_puzzle(img, diffs, r['difficulty'])
        if probs:
            bad += 1
            print(f"FAIL {r['puzzleid']} ({r['difficulty']}): " + '; '.join(probs))
    by = {}
    for r in rows:
        by[r['difficulty']] = by.get(r['difficulty'], 0) + 1
    print(f'{len(rows) - bad}/{len(rows)} pass  {by}')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
