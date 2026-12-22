"""Shared geometry and checks for the Find Differences generator and validator.

Puzzle format (what the web game and FindDifferencesScreenWrapper.kt read): one 1792x1024 JPEG holding the original scene on
the left half (896x1024) and the edited copy on the right half. Each difference is stored with side "right" and x/y as
percentages of the right half; the players' apps map it to the whole picture as (50 + x/2, y) and count a tap when its
distance (in whole-picture percent units) is within `tolerance`.
"""
import math
import re

import numpy as np
from PIL import Image, ImageFilter

HALF_W, HALF_H = 896, 1024
FULL_W, FULL_H = HALF_W * 2, HALF_H
# Width the whole 1792 px picture is actually drawn at on a 390x844 phone (puzzleverseai.com /puzzle/find_differences,
# measured with Playwright 2026-12-22: 308x176 css px, so each half is 154 px wide). Desktop 1280x800 draws it 622 px.
PHONE_CSS_W = 308
PHONE_SCALE = PHONE_CSS_W / FULL_W     # css px per source px (about 0.172)


def set_phone_width(css_w):
    """Re-measure support: validate against another on-screen picture width."""
    global PHONE_CSS_W, PHONE_SCALE
    PHONE_CSS_W = css_w
    PHONE_SCALE = css_w / FULL_W
EDGE_MARGIN = 40                       # source px a difference box keeps from every edge of its half
BOX_GAP = 24                           # source px between any two difference boxes
DIFF_THRESHOLD = 28                    # per-channel change (0..255) that counts as visibly changed

# Minimum changed area at phone size, in css px^2, per difficulty: about 12x12, 8x8 and 5.5x5.5.
MIN_PHONE_AREA = {'easy': 140, 'medium': 60, 'hard': 30}
# Strongest single change at phone size (0..255, after the eye-blur) each difference must reach, so a small Hard
# difference is a clear spot rather than a faint smear. Easy and Medium are large enough that area alone decides.
MIN_PHONE_PEAK = {'easy': 0, 'medium': 0, 'hard': 55}


def to_full_percent(cx, cy):
    """Box centre in right-half pixels -> whole-picture percent (what the apps compare taps against)."""
    return 50 + (cx / HALF_W * 100) / 2, cy / HALF_H * 100


def tolerance_for(box, slack):
    """Tap radius (whole-picture percent units) that covers the box plus finger slack."""
    x0, y0, x1, y1 = box
    half_w = (x1 - x0) / 2 / FULL_W * 100
    half_h = (y1 - y0) / 2 / FULL_H * 100
    return round(max(half_w, half_h) + slack, 2)


def centre(box):
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def full_dist(a, b):
    ax, ay = to_full_percent(*centre(a))
    bx, by = to_full_percent(*centre(b))
    return math.hypot(ax - bx, ay - by)


def boxes_conflict(a, b, gap=BOX_GAP):
    return not (a[2] + gap <= b[0] or b[2] + gap <= a[0] or a[3] + gap <= b[1] or b[3] + gap <= a[1])


def inside_margin(box, margin=EDGE_MARGIN):
    x0, y0, x1, y1 = box
    return x0 >= margin and y0 >= margin and x1 <= HALF_W - margin and y1 <= HALF_H - margin


def phone_diff_map(left, right):
    """Visible change at phone size: both halves shrunk to the size a 390 px phone draws them (and softened a little, as
    the eye does), then the max channel |left-right|. Busy texture that was merely shuffled mostly cancels out here, so a
    difference only counts if a player could actually see it."""
    w = max(1, round(HALF_W * PHONE_SCALE))
    h = max(1, round(HALF_H * PHONE_SCALE))

    def shrink(im):
        if not isinstance(im, Image.Image):
            im = Image.fromarray(np.asarray(im, dtype=np.uint8))
        return np.asarray(im.convert('RGB').resize((w, h), Image.BOX).filter(ImageFilter.GaussianBlur(0.6)), dtype=np.int16)

    d = np.abs(shrink(left) - shrink(right)).max(axis=2)
    return d, w / HALF_W, h / HALF_H


def phone_area_in(dmap, sx, sy, box, threshold=DIFF_THRESHOLD):
    x0, y0, x1, y1 = box
    sub = dmap[int(y0 * sy):int(math.ceil(y1 * sy)), int(x0 * sx):int(math.ceil(x1 * sx))]
    return int((sub > threshold).sum())


def phone_peak_in(dmap, sx, sy, box):
    x0, y0, x1, y1 = box
    sub = dmap[int(y0 * sy):int(math.ceil(y1 * sy)), int(x0 * sx):int(math.ceil(x1 * sx))]
    return int(sub.max()) if sub.size else 0


# Drawn shapes (a flat circle, square, star...) read as answer markers on the picture (owner bug 2026-12-22), so no
# difference may be one. The generator no longer draws them; this catches any row that still describes one.
DRAWN_SHAPE = re.compile(r'\b(circle|square|star|triangle|diamond|rectangle|dot)\b', re.I)


def split(img):
    img = img.convert('RGB')
    return img.crop((0, 0, HALF_W, HALF_H)), img.crop((HALF_W, 0, FULL_W, FULL_H))


def validate_puzzle(img, diffs, difficulty, counts=None):
    """Return a list of problems ([] = passes). `diffs` carry `bboxPx` = [x0, y0, x1, y1] in right-half pixels."""
    problems = []
    counts = counts or {'easy': (3, 4), 'medium': (5, 6), 'hard': (7, 8)}
    if img.size != (FULL_W, FULL_H):
        problems.append(f'picture is {img.size}, expected {(FULL_W, FULL_H)}')
        return problems
    lo, hi = counts[difficulty]
    if not lo <= len(diffs) <= hi:
        problems.append(f'{len(diffs)} differences, {difficulty} needs {lo}-{hi}')
    left, right = split(img)
    dmap, sx, sy = phone_diff_map(left, right)
    boxes = [tuple(d['bboxPx']) for d in diffs]
    for i, (d, b) in enumerate(zip(diffs, boxes)):
        if not inside_margin(b):
            problems.append(f'diff {i} box {b} is within {EDGE_MARGIN}px of an edge')
        area = phone_area_in(dmap, sx, sy, b)
        if area < MIN_PHONE_AREA[difficulty]:
            problems.append(f'diff {i} changes only {area} css px^2 at phone size (< {MIN_PHONE_AREA[difficulty]})')
        peak = phone_peak_in(dmap, sx, sy, b)
        if peak < MIN_PHONE_PEAK[difficulty]:
            problems.append(f'diff {i} peak change {peak} at phone size is too faint (< {MIN_PHONE_PEAK[difficulty]})')
        if DRAWN_SHAPE.search(d.get('description', '')):
            problems.append(f'diff {i} is a drawn shape ("{d["description"]}"): it looks like an answer marker')
        cx, cy = centre(b)
        if abs(d['x'] - cx / HALF_W * 100) > 0.6 or abs(d['y'] - cy / HALF_H * 100) > 0.6:
            problems.append(f'diff {i} x/y does not match its box centre')
        reach = max((b[2] - b[0]) / 2 / FULL_W * 100, (b[3] - b[1]) / 2 / FULL_H * 100)
        if d['tolerance'] < reach:
            problems.append(f'diff {i} tolerance {d["tolerance"]} does not cover its box ({reach:.2f})')
        for j in range(i + 1, len(boxes)):
            if boxes_conflict(b, boxes[j], gap=0):
                problems.append(f'diffs {i} and {j} overlap')
            if full_dist(b, boxes[j]) < d['tolerance'] + diffs[j]['tolerance']:
                problems.append(f'diffs {i} and {j} tap areas overlap')
    # Nothing may change outside the boxes (16 px allowance for JPEG blocks touching a box).
    mask = np.ones_like(dmap, dtype=bool)
    pad = 16
    for b in boxes:
        x0, y0, x1, y1 = b
        mask[max(0, int((y0 - pad) * sy)):int(math.ceil((y1 + pad) * sy)),
             max(0, int((x0 - pad) * sx)):int(math.ceil((x1 + pad) * sx))] = False
    stray = int(((dmap > DIFF_THRESHOLD) & mask).sum())
    if stray:
        problems.append(f'{stray} css px changed outside the recorded differences')
    return problems
