#!/usr/bin/env python3
"""Make Find Differences puzzles from pictures we already host, with local Pillow edits (no paid API).

Each puzzle: a source picture cropped to 896x1024, put side by side with an edited copy (1792x1024 JPEG, the layout the
web game and the Android screen expect). Edits are deterministic for a given --seed: recolour an object, remove a patch by
cloning nearby texture, add a simple shape, mirror a patch, enlarge an element. Every edit's exact box is recorded and the
puzzle is only kept if it passes fdlib.validate_puzzle (visible at phone size, clear of the edges, no overlaps).

  python3 generate.py --sources DIR --pool pool.txt --out OUT --easy 55 --medium 50 --hard 50 --seed 20261221

--sources holds the downloaded pictures (file names = basenames of the storage paths listed in --pool; see
source_pool.txt for the image-puzzle pictures used on 2026-12-21). OUT gets images/<name>.jpg and manifest.json. Then
validate.py, preview.py (hand check), make_sql.py (upload steps, insert and rollback SQL).
"""
import argparse
import json
import math
import os
import random
import sys
import time
import uuid
from datetime import datetime, timezone

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fdlib as F  # noqa: E402

STORAGE_PUBLIC = 'https://uujjodxicvifmiwlimob.supabase.co/storage/v1/object/public/puzzle-images/'
NAMESPACE = uuid.UUID('6f1d7e0c-5b7a-4d0e-9a51-fd0000000001')

SPEC = {
    #          count     box px      tap slack  recolour hue shift   (shape/sat: unused since v3)
    'easy':   dict(n=(3, 4), box=(150, 200), slack=5.0, hue=(150, 180), strength=1.0, shape=(0.55, 0.75), sat=0.85),
    'medium': dict(n=(5, 6), box=(104, 140), slack=4.0, hue=(100, 150), strength=0.9, shape=(0.5, 0.65), sat=0.7),
    # Hard v2 (2026-12-22): boxes sized for the real phone picture (308 px wide: 84-112 px = 14-19 css px), no enlarge,
    # at most one mirror and only on a distinct object in a calm spot, removals filled by Poisson blending.
    'hard':   dict(n=(7, 8), box=(84, 112), slack=3.0, hue=(90, 140), strength=0.85, shape=(0.5, 0.65), sat=0.6,
                  clean_remove=True, recolour_max_cover=0.4, recolour_max_ring=0.3),
}
EDITS = ['recolour', 'remove', 'add', 'mirror', 'enlarge']
EDITS_FOR = {'easy': ['recolour', 'remove', 'add', 'recolour', 'remove'], 'medium': EDITS,
             'hard': ['recolour', 'remove', 'add', 'recolour', 'remove', 'mirror']}
MAX_PER_KIND = {'add': 2, 'enlarge': 2, 'mirror': 2, 'recolour': 3, 'remove': 3}
MAX_PER_KIND_FOR = {'hard': {'add': 3, 'enlarge': 0, 'mirror': 2, 'recolour': 4, 'remove': 3}}
# Visibility margin over the validator's floor, per edit: shuffled texture (mirror, enlarge) reads weaker than its pixel count.
NEED = {'add': 1.3, 'recolour': 1.5, 'remove': 1.5, 'mirror': 2.5, 'enlarge': 2.5}
COLOUR_NAMES = [(0, 'red'), (30, 'orange'), (55, 'yellow'), (110, 'green'), (180, 'teal'), (220, 'blue'),
                (275, 'purple'), (320, 'pink'), (360, 'red')]


def rgb_to_hsv(a):
    """Vectorised colorsys.rgb_to_hsv for an (..., 3) array of 0..1 floats."""
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(axis=-1), a.min(axis=-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-12), 0)
    dd = np.maximum(d, 1e-12)
    rc, gc, bc = (mx - r) / dd, (mx - g) / dd, (mx - b) / dd
    h = np.where(r == mx, bc - gc, np.where(g == mx, 2.0 + rc - bc, 4.0 + gc - rc))
    h = np.where(d > 0, (h / 6.0) % 1.0, 0)
    return np.stack([h, s, mx], axis=-1)


def hsv_to_rgb(a):
    """Vectorised colorsys.hsv_to_rgb."""
    h, s, v = a[..., 0], a[..., 1], a[..., 2]
    i = np.floor(h * 6.0)
    f = h * 6.0 - i
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    i = i.astype(int) % 6
    r = np.choose(i, [v, q, p, p, t, v])
    g = np.choose(i, [t, v, v, q, p, p])
    b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], axis=-1)


def colour_name(hue_deg):
    return min(COLOUR_NAMES, key=lambda c: abs(c[0] - hue_deg % 360))[1]


def where(box):
    cx, cy = F.centre(box)
    v = 'top' if cy < F.HALF_H / 3 else 'bottom' if cy > 2 * F.HALF_H / 3 else 'middle'
    h = 'left' if cx < F.HALF_W / 3 else 'right' if cx > 2 * F.HALF_W / 3 else 'centre'
    if v == 'middle' and h == 'centre':
        return 'in the centre'
    if v == 'middle':
        return f'on the {h}'
    return f'at the {v}' if h == 'centre' else f'at the {v} {h}'


def base_crop(img):
    """Cover-resize to at least 896x1024 and centre-crop."""
    img = img.convert('RGB')
    w, h = img.size
    s = max(F.HALF_W / w, F.HALF_H / h)
    if abs(s - 1) > 1e-6:
        img = img.resize((round(w * s), round(h * s)), Image.LANCZOS)
    w, h = img.size
    x0, y0 = (w - F.HALF_W) // 2, (h - F.HALF_H) // 2
    return img.crop((x0, y0, x0 + F.HALF_W, y0 + F.HALF_H))


def detail_map(arr):
    g = arr.mean(axis=2)
    gx = np.abs(np.diff(g, axis=1, prepend=g[:, :1]))
    gy = np.abs(np.diff(g, axis=0, prepend=g[:1, :]))
    return gx + gy


def box_stats(arr, det, box):
    x0, y0, x1, y1 = box
    sub = arr[y0:y1, x0:x1] / 255.0
    mx, mn = sub.max(axis=2), sub.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    return float(det[y0:y1, x0:x1].mean()), float(sat.mean()), sub


def ellipse_mask(w, h, feather):
    m = Image.new('L', (w, h), 0)
    inset = max(2, feather)
    ImageDraw.Draw(m).ellipse((inset, inset, w - inset - 1, h - inset - 1), fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(feather / 2)), dtype=np.float32) / 255.0


def blend(dst, patch, box, mask):
    x0, y0, x1, y1 = box
    m = mask[..., None]
    dst[y0:y1, x0:x1] = dst[y0:y1, x0:x1] * (1 - m) + patch * m


def has_object(arr, det, box):
    """A distinct thing sits in the middle of the box: its colour or detail stands out from the box's rim."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    sub, dsub = arr[y0:y1, x0:x1], det[y0:y1, x0:x1]
    core = (slice(h // 4, 3 * h // 4), slice(w // 4, 3 * w // 4))
    rim = np.ones((h, w), bool)
    rim[h // 6:h - h // 6, w // 6:w - w // 6] = False
    colour_gap = float(np.abs(sub[core].reshape(-1, 3).mean(0) - sub[rim].mean(0)).max())
    return colour_gap > 28 or dsub[core].mean() > 1.5 * max(dsub[rim].mean(), 1)


# ---- edits: each returns (patch float array 0..255, mask, description) or None when the spot does not suit it ----

def edit_recolour(arr, box, rng, spec):
    """Shift the hue of the main coloured object in the box (pixels near the dominant hue of its centre)."""
    x0, y0, x1, y1 = box
    sub = arr[y0:y1, x0:x1] / 255.0
    hsv = rgb_to_hsv(sub)
    hh, ss, vv = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    h, w = hh.shape
    core = (slice(h // 4, 3 * h // 4), slice(w // 4, 3 * w // 4))
    wts = (ss[core] > 0.25) & (vv[core] > 0.15)
    if wts.mean() < 0.3:
        return None
    ang = hh[core][wts] * 2 * np.pi
    dom = (math.atan2(np.sin(ang).mean(), np.cos(ang).mean()) / (2 * np.pi)) % 1.0
    dist = np.minimum(np.abs(hh - dom), 1 - np.abs(hh - dom))
    obj = np.clip((0.09 - dist) / 0.04, 0, 1) * np.clip((ss - 0.2) / 0.1, 0, 1) * np.clip((vv - 0.12) / 0.08, 0, 1)
    mask = np.asarray(Image.fromarray((obj * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) / 255.0
    mask *= ellipse_mask(w, h, 8)
    ring = np.concatenate([obj[:3].ravel(), obj[-3:].ravel(), obj[:, :3].ravel(), obj[:, -3:].ravel()])
    if not 0.15 <= mask.mean() <= spec.get('recolour_max_cover', 0.5) or ring.mean() > spec.get('recolour_max_ring', 0.45):
        return None  # nothing distinct there, or it is background (sky, wall) running through the whole box
    if 0.48 <= dom <= 0.72 and float(vv[core][wts].mean()) > 0.55:
        return None  # bright blue: almost always sky or water, which recolours into a smudge
    g = sub.mean(axis=2)
    edges = np.abs(np.diff(g, axis=1, prepend=g[:, :1])) + np.abs(np.diff(g, axis=0, prepend=g[:1, :]))
    if float((edges * mask).sum() / max(mask.sum(), 1e-6)) * 255 < 6:
        return None  # smooth area (no object edges inside): would read as a smudge, not an object
    shift = rng.uniform(*spec['hue']) / 360.0 * rng.choice([-1, 1])
    hsv2 = hsv.copy()
    hsv2[..., 0] = (hh + shift) % 1.0
    hsv2[..., 1] = np.clip(ss * 1.1, 0, 1)
    out = hsv_to_rgb(hsv2) * 255
    return out, mask, f'Colour changed {where(box)} (now {colour_name((dom + shift) * 360)})'


def poisson_fill(target, src, mask, iters=600):
    """Seamless clone: inside `mask` take the texture (gradients) of `src`, matched to `target` along the mask's edge, so
    the filled spot has no colour seam or ghost rim. Jacobi iterations on the Poisson equation, per channel."""
    inside = mask > 0.5
    f = src + (target[~inside].mean(axis=0) - src[~inside].mean(axis=0))
    f = np.where(inside[..., None], f, target)
    lap = 4 * src - (np.roll(src, 1, 0) + np.roll(src, -1, 0) + np.roll(src, 1, 1) + np.roll(src, -1, 1))
    for _ in range(iters):
        nb = np.roll(f, 1, 0) + np.roll(f, -1, 0) + np.roll(f, 1, 1) + np.roll(f, -1, 1)
        f = np.where(inside[..., None], (nb + lap) / 4.0, target)
    return np.clip(f, 0, 255)


def edit_remove(arr, box, rng, spec, det):
    """Remove the thing in the box: fill it from a calmer neighbouring patch whose rim matches the spot's rim, blended
    with a Poisson (seamless) fill and a soft edge, so it reads as background rather than a pasted patch."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    here = det[y0:y1, x0:x1].mean()
    target = arr[y0:y1, x0:x1]
    if not has_object(arr, det, box):
        return None  # nothing distinct to remove
    if spec.get('clean_remove'):
        rim = np.ones((h, w), bool)
        rim[h // 8:h - h // 8, w // 8:w - w // 8] = False
        if float(target[rim].std(axis=0).mean()) > 28:
            return None  # the thing is not sitting on a plain background: a fill would read as a smudge

    def ring(a):
        return np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3), a[:, :6].reshape(-1, 3), a[:, -6:].reshape(-1, 3)])

    t_ring = ring(target)
    best = None
    for fx in (-1.6, -1.1, -0.6, 0, 0.6, 1.1, 1.6):
        for fy in (-1.6, -1.1, -0.6, 0, 0.6, 1.1, 1.6):
            if abs(fx) < 1 and abs(fy) < 1:
                continue
            sx0, sy0 = x0 + int(fx * w), y0 + int(fy * h)
            if sx0 < 0 or sy0 < 0 or sx0 + w > F.HALF_W or sy0 + h > F.HALF_H:
                continue
            src = arr[sy0:sy0 + h, sx0:sx0 + w]
            d = det[sy0:sy0 + h, sx0:sx0 + w].mean()
            if d > here * 0.6:
                continue
            seam = float(np.abs(ring(src) - t_ring).mean())
            if best is None or seam < best[0]:
                best = (seam, sx0, sy0)
    if best is None or best[0] > (26 if spec.get('clean_remove') else 38):
        return None
    _, sx0, sy0 = best
    src = arr[sy0:sy0 + h, sx0:sx0 + w].astype(np.float32)
    hard_mask = ellipse_mask(w, h, 2)                     # region solved by the Poisson fill
    filled = poisson_fill(target.astype(np.float32), src, hard_mask)
    soft = ellipse_mask(w, h, 10)                         # feathered edge on top
    return filled, soft, f'Something is missing {where(box)}'


def ring_px(a, k=6):
    return np.concatenate([a[:k].reshape(-1, 3), a[-k:].reshape(-1, 3), a[:, :k].reshape(-1, 3), a[:, -k:].reshape(-1, 3)])


def edit_add(arr, box, rng, spec, det):
    """Something extra appears: a real object from elsewhere in the same picture (a bird, a rock, a flower) copied into a
    calmer spot whose surroundings match, cut out along its own outline so it sits in the scene. Never a drawn shape: flat circles and
    squares read as answer markers on the picture (owner bug 2026-12-22)."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    target = arr[y0:y1, x0:x1]
    here = float(det[y0:y1, x0:x1].mean())
    if here > 30:
        return None  # busy spot: a copied object would be lost in it
    t_ring = ring_px(target)
    best = None
    for _ in range(90):
        sx0 = rng.randint(0, F.HALF_W - w)
        sy0 = rng.randint(0, F.HALF_H - h)
        if abs(sx0 - x0) < w * 1.2 and abs(sy0 - y0) < h * 1.2:
            continue  # the copy must come from somewhere else, so both are visible
        sbox = (sx0, sy0, sx0 + w, sy0 + h)
        if float(det[sy0:sy0 + h, sx0:sx0 + w].mean()) < max(here * 1.5, 12) or not has_object(arr, det, sbox):
            continue
        s_ring = ring_px(arr[sy0:sy0 + h, sx0:sx0 + w])
        # same kind of background around both (average colour and texture), so the copy belongs where it lands
        seam = float(np.abs(s_ring.mean(0) - t_ring.mean(0)).max()) + abs(float(s_ring.std(0).mean()) - float(t_ring.std(0).mean()))
        if best is None or seam < best[0]:
            best = (seam, sx0, sy0)
    if best is None or best[0] > 18:
        return None  # nothing in the picture fits this spot's background
    _, sx0, sy0 = best
    src = arr[sy0:sy0 + h, sx0:sx0 + w].astype(np.float32)
    # Cut the object out along its own outline (what stands out from its rim), never as a round or square patch:
    # a disc or box of pasted texture reads as an answer marker too.
    s_ring = ring_px(src)
    obj = np.abs(src - s_ring.mean(0)).max(axis=2) > max(30.0, 1.5 * float(s_ring.std(0).mean()))
    m = Image.fromarray((obj * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.5))
    mask = np.asarray(m, dtype=np.float32) / 255.0 * ellipse_mask(w, h, 8)
    band = np.ones((h, w), bool)
    band[h // 6:h - h // 6, w // 6:w - w // 6] = False
    if not 0.12 <= float(mask.mean()) <= 0.35 or float(obj[band].mean()) > 0.2:
        return None  # no clear, self-contained object (texture filling the patch would land as a disc or block)
    return src, mask, f'Something extra appeared {where(box)}'


def edit_mirror(arr, box, rng, spec, det):
    x0, y0, x1, y1 = box
    sub = arr[y0:y1, x0:x1]
    patch = sub[:, ::-1].copy()
    if not has_object(arr, det, box) or np.abs(patch - sub).mean() < 18:
        return None
    return patch, ellipse_mask(x1 - x0, y1 - y0, 12), f'Something is flipped {where(box)}'


def edit_enlarge(arr, box, rng, spec, det):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if not has_object(arr, det, box):
        return None
    k = 1.45 if spec is SPEC['easy'] else 1.35
    cw, ch = int(w / k), int(h / k)
    cx0, cy0 = x0 + (w - cw) // 2, y0 + (h - ch) // 2
    src = Image.fromarray(arr[cy0:cy0 + ch, cx0:cx0 + cw].astype(np.uint8)).resize((w, h), Image.LANCZOS)
    patch = np.asarray(src, dtype=np.float32)
    if np.abs(patch - arr[y0:y1, x0:x1]).mean() < 16:
        return None
    return patch, ellipse_mask(w, h, 12), f'Something got bigger {where(box)}'


def place_and_edit(base, difficulty, rng):
    spec = SPEC[difficulty]
    arr = np.asarray(base, dtype=np.float32)
    det = detail_map(arr)
    n = rng.randint(*spec['n'])
    out = arr.copy()
    chosen, diffs = [], []
    edit_cycle = EDITS_FOR[difficulty][:]
    rng.shuffle(edit_cycle)
    attempts = 0
    while len(chosen) < n and attempts < 3000:
        attempts += 1
        if attempts == 900 and len(chosen) < spec['n'][0] - 4:
            return None  # this picture offers too few spots; move on
        size = rng.randint(*spec['box'])
        bw, bh = size, int(size * rng.uniform(0.85, 1.15))
        x0 = rng.randint(F.EDGE_MARGIN, F.HALF_W - F.EDGE_MARGIN - bw)
        y0 = rng.randint(F.EDGE_MARGIN, F.HALF_H - F.EDGE_MARGIN - bh)
        box = (x0, y0, x0 + bw, y0 + bh)
        tol = F.tolerance_for(box, spec['slack'])
        if any(F.boxes_conflict(box, c) or F.full_dist(box, c) < tol + d['tolerance'] for c, d in zip(chosen, diffs)):
            continue
        d_mean, sat_mean, _ = box_stats(arr, det, box)
        kind = edit_cycle[attempts % len(edit_cycle)]
        if sum(1 for d in diffs if d['kind'] == kind) >= MAX_PER_KIND_FOR.get(difficulty, MAX_PER_KIND)[kind]:
            continue
        if difficulty == 'hard' and kind == 'mirror' and d_mean > 22:
            continue  # busy spot: a flipped patch of busy texture cannot be seen at phone size
        if kind in ('remove', 'mirror', 'enlarge', 'recolour') and d_mean < 9:
            continue  # flat area: nothing there to change
        if kind == 'add' and d_mean > 40:
            continue  # very busy area: a shape would be lost in it
        fn = {'recolour': lambda: edit_recolour(arr, box, rng, spec), 'remove': lambda: edit_remove(arr, box, rng, spec, det),
              'add': lambda: edit_add(arr, box, rng, spec, det), 'mirror': lambda: edit_mirror(arr, box, rng, spec, det),
              'enlarge': lambda: edit_enlarge(arr, box, rng, spec, det)}[kind]
        res = fn()
        if res is None:
            continue
        patch, mask, desc = res
        trial = out.copy()
        blend(trial, patch, box, mask)
        # visible at phone size?
        dmap, sx, sy = F.phone_diff_map(base, Image.fromarray(np.clip(trial, 0, 255).astype(np.uint8)))
        if F.phone_area_in(dmap, sx, sy, box) < F.MIN_PHONE_AREA[difficulty] * NEED[kind]:
            continue
        if F.phone_peak_in(dmap, sx, sy, box) < F.MIN_PHONE_PEAK[difficulty] * (1.2 if kind == 'mirror' else 1.0):
            continue
        out = trial
        chosen.append(box)
        diffs.append({'tolerance': tol, 'kind': kind, 'description': desc})
    if len(chosen) < spec['n'][0]:
        return None
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)), chosen, diffs


def build_row(pid, difficulty, image_url, boxes, diffs, source_path, created_at, version='v1'):
    dlist = []
    for i, (b, d) in enumerate(zip(boxes, diffs)):
        cx, cy = F.centre(b)
        x = round(cx / F.HALF_W * 100, 2)
        y = round(cy / F.HALF_H * 100, 2)
        dlist.append({
            'id': f'gen_{i}_{pid[:6]}', 'description': d['description'], 'type': d['kind'], 'side': 'right',
            'x': x, 'y': y, 'x_percentage': x, 'y_percentage': y, 'tolerance': d['tolerance'],
            'bbox': {'x': round(b[0] / F.HALF_W * 100, 2), 'y': round(b[1] / F.HALF_H * 100, 2),
                     'w': round((b[2] - b[0]) / F.HALF_W * 100, 2), 'h': round((b[3] - b[1]) / F.HALF_H * 100, 2)},
            'bboxPx': list(b), 'confidence': 1, 'detectionMethod': 'generated_exact',
        })
    q = {
        'imageUrl': image_url,
        'instructions': f'Find all {len(dlist)} differences between the left and right images. Click on the differences in the right image.',
        'differences': dlist,
        'totalDifferences': len(dlist),
        'imageStatus': 'generated',
        'generatedAt': created_at,
        'generationType': f'pillow_local_edits_{version}',
        'expectedDifficulty': difficulty,
        'imageWidth': F.FULL_W, 'imageHeight': F.FULL_H,
        'coordinateSystem': 'split_screen_percentage',
        'sourceImage': source_path,
    }
    question = {'question': q, 'difficulty': difficulty, 'options': [],
                'metadata': {'puzzleType': 'visual_interactive', 'requiresImageGeneration': False, 'clickValidation': True,
                             'coordinateSystem': 'percentage', 'storagePattern': 'question_contains_all_data'}}
    return {'puzzleid': pid, 'type': 'find_differences', 'difficulty': difficulty, 'question': json.dumps(question),
            'answer': '', 'options': [], 'hint': '', 'source': 'fd_pillow_generator_v1', 'status': 'active'}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sources', required=True)
    ap.add_argument('--pool', required=True, help='storage paths (one per line) of the source pictures')
    ap.add_argument('--out', required=True)
    ap.add_argument('--easy', type=int, default=0)
    ap.add_argument('--medium', type=int, default=0)
    ap.add_argument('--hard', type=int, default=0)
    ap.add_argument('--seed', type=int, default=20261221)
    ap.add_argument('--stamp', type=int, default=None, help='ms used in file names (default: now)')
    ap.add_argument('--keep-order', action='store_true', help='use --pool in the given order (no shuffle)')
    ap.add_argument('--prefix', default='gen_diff', help='file name prefix (new names for a regenerated set)')
    ap.add_argument('--version', default='v1', help='tag kept in generationType (pillow_local_edits_<version>)')
    args = ap.parse_args()

    args.stamp = args.stamp or int(time.time() * 1000)
    pool = [p.strip() for p in open(args.pool) if p.strip()]
    pool = [p for p in pool if os.path.exists(os.path.join(args.sources, os.path.basename(p)))]
    rng = random.Random(args.seed)
    if not args.keep_order:
        rng.shuffle(pool)
    os.makedirs(os.path.join(args.out, 'images'), exist_ok=True)
    plan = ['easy'] * args.easy + ['medium'] * args.medium + ['hard'] * args.hard
    rows, used, k = [], 0, 0
    for difficulty in plan:
        if used >= len(pool):
            print(f'ran out of source pictures after {len(rows)} puzzles', file=sys.stderr)
            break
        while True:
            if used >= len(pool):
                break
            src = pool[used]
            used += 1
            prng = random.Random(f'{args.seed}:{src}:{difficulty}')
            base = base_crop(Image.open(os.path.join(args.sources, os.path.basename(src))))
            if detail_map(np.asarray(base, dtype=np.float32)).mean() < 10:
                continue  # too plain for a spot-the-difference scene
            res = place_and_edit(base, difficulty, prng)
            if res is None:
                continue
            edited, boxes, diffs = res
            canvas = Image.new('RGB', (F.FULL_W, F.FULL_H))
            canvas.paste(base, (0, 0))
            canvas.paste(edited, (F.HALF_W, 0))
            pid = str(uuid.uuid5(NAMESPACE, f'{args.seed}:{src}:{difficulty}'))
            stamp = args.stamp + k * 1000
            name = f'{args.prefix}_{stamp}_{pid[:9].replace("-", "")}.jpg'
            path = os.path.join(args.out, 'images', name)
            canvas.save(path, 'JPEG', quality=90, subsampling=2, optimize=True)
            saved = Image.open(path)
            created = datetime.fromtimestamp(stamp / 1000, timezone.utc).isoformat().replace('+00:00', 'Z')
            row = build_row(pid, difficulty, STORAGE_PUBLIC + 'find-differences/' + name, boxes, diffs, src, created, args.version)
            probs = F.validate_puzzle(saved, json.loads(row['question'])['question']['differences'], difficulty)
            if probs:
                os.remove(path)
                print(f'  rejected {src} ({difficulty}): {probs[0]}', file=sys.stderr)
                continue
            row['_file'] = name
            row['_timestamp_ms'] = stamp
            rows.append(row)
            k += 1
            print(f'{len(rows):4d} {difficulty:6s} {len(boxes)} diffs  {name}  <- {os.path.basename(src)}', flush=True)
            break
    with open(os.path.join(args.out, 'manifest.json'), 'w') as f:
        json.dump(rows, f, indent=1)
    print(f'wrote {len(rows)} puzzles, used {used} of {len(pool)} source pictures')


if __name__ == '__main__':
    main()
