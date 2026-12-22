#!/usr/bin/env python3
"""Hand-check sheets for generated puzzles: each puzzle drawn at phone width (390 px) as players see it, and again with the
recorded difference boxes outlined (yellow on the original, red on the edited half).

  python3 preview.py OUT/manifest.json OUT/images SHEET_DIR [--limit 10] [--pick 0,5,9]
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fdlib as F  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('manifest')
    ap.add_argument('images')
    ap.add_argument('out')
    ap.add_argument('--limit', type=int, default=10)
    ap.add_argument('--pick', default='', help='comma list of manifest indexes (default: spread across the run)')
    a = ap.parse_args()
    rows = json.load(open(a.manifest))
    if a.pick:
        idx = [int(i) for i in a.pick.split(',')]
    else:
        idx = [round(i * (len(rows) - 1) / max(1, a.limit - 1)) for i in range(min(a.limit, len(rows)))]
    os.makedirs(a.out, exist_ok=True)
    for i in idx:
        r = rows[i]
        q = json.loads(r['question'])['question']
        img = Image.open(os.path.join(a.images, r['_file'])).convert('RGB')
        phone = img.resize((F.PHONE_CSS_W, round(F.PHONE_CSS_W * F.FULL_H / F.FULL_W)), Image.LANCZOS)
        marked = img.copy()
        dr = ImageDraw.Draw(marked)
        for n, d in enumerate(q['differences']):
            x0, y0, x1, y1 = d['bboxPx']
            for off in (0, F.HALF_W):
                dr.rectangle((x0 + off, y0, x1 + off, y1), outline=(255, 0, 0) if off else (255, 255, 0), width=5)
            dr.text((x0 + F.HALF_W + 6, y0 + 4), str(n + 1), fill=(255, 0, 0))
        marked = marked.resize((896, 512), Image.LANCZOS)
        sheet = Image.new('RGB', (896, 512 + phone.height + 30), (30, 30, 30))
        sheet.paste(phone, (0, 0))
        d2 = ImageDraw.Draw(sheet)
        d2.text((400, 8), f"#{i} {r['difficulty']} {len(q['differences'])} diffs (top: as drawn on a 390x844 phone, {F.PHONE_CSS_W}px wide)", fill=(255, 255, 255))
        for n, d in enumerate(q['differences']):
            d2.text((400, 26 + n * 16), f"{n + 1}. {d['description']} [tol {d['tolerance']}]", fill=(220, 220, 220))
        sheet.paste(marked, (0, phone.height + 30))
        sheet.save(os.path.join(a.out, f"sample_{i:03d}_{r['difficulty']}.jpg"), quality=85)
    print(f'wrote {len(idx)} sheets to {a.out}')


if __name__ == '__main__':
    main()
