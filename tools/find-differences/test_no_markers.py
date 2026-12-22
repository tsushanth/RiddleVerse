"""Find Differences pictures must never contain drawn shapes (flat circles, squares, stars...): on the picture they read
as answer markers before the player has tapped anything (owner bug 2026-12-22).

Run: python3 -m unittest tools/find-differences/test_no_markers.py
"""
import json
import os
import random
import sys
import unittest

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fdlib as F  # noqa: E402
import generate as G  # noqa: E402


def scene(seed=7):
    """A busy synthetic scene: textured ground and sky with scattered distinct objects (blobs with their own colour)."""
    rng = np.random.default_rng(seed)
    arr = np.zeros((F.HALF_H, F.HALF_W, 3), np.float32)
    arr[: F.HALF_H // 2] = (90, 140, 210)
    arr[F.HALF_H // 2:] = (70, 130, 60)
    arr += rng.normal(0, 6, arr.shape)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    dr = ImageDraw.Draw(img)
    for _ in range(30):
        x, y = int(rng.integers(30, F.HALF_W - 60)), int(rng.integers(30, F.HALF_H - 60))
        r = int(rng.integers(16, 30))
        col = tuple(int(c) for c in rng.integers(0, 255, 3))
        for k in range(r, 2, -4):  # striped, like a real object with its own detail
            dr.ellipse((x - k, y - int(k * 0.7), x + k, y + int(k * 0.7)), fill=col if (k // 4) % 2 else (20, 20, 20))
    return img


class NoDrawnShapes(unittest.TestCase):
    def test_extra_object_is_copied_from_the_picture_not_drawn(self):
        base = scene()
        arr = np.asarray(base, dtype=np.float32)
        det = G.detail_map(arr)
        rng = random.Random(3)
        made = 0
        for _ in range(400):
            s = rng.randint(100, 140)
            x0, y0 = rng.randint(40, F.HALF_W - 40 - s), rng.randint(40, F.HALF_H - 40 - s)
            box = (x0, y0, x0 + s, y0 + s)
            res = G.edit_add(arr, box, rng, G.SPEC['medium'], det)
            if res is None:
                continue
            patch, mask, desc = res
            made += 1
            self.assertIsNone(F.DRAWN_SHAPE.search(desc), desc)
            # the pasted pixels are a real patch of the same picture (somewhere else), not a painted fill
            h, w = patch.shape[:2]
            found = any(np.array_equal(patch, arr[sy:sy + h, sx:sx + w])
                        for sy in range(0, F.HALF_H - h + 1) for sx in range(0, F.HALF_W - w + 1)
                        if arr[sy, sx, 0] == patch[0, 0, 0] and arr[sy, sx, 1] == patch[0, 0, 1])
            self.assertTrue(found, 'extra object must be copied from the picture')
            # cut along the object's outline: the mask is not a filled disc or block
            self.assertLess(float(mask.mean()), 0.4)
            if made >= 3:
                break
        self.assertGreater(made, 0, 'the scene offers objects to copy')

    def test_whole_puzzles_describe_no_drawn_shapes(self):
        base = scene(11)
        for difficulty in ('easy', 'medium', 'hard'):
            res = G.place_and_edit(base, difficulty, random.Random(difficulty))
            if res is None:
                continue
            _, _, diffs = res
            for d in diffs:
                self.assertIsNone(F.DRAWN_SHAPE.search(d['description']), d['description'])

    def test_validator_rejects_a_drawn_shape(self):
        base = scene(5)
        right = base.copy()
        ImageDraw.Draw(right).ellipse((400, 400, 480, 480), fill=(240, 40, 200), outline=(20, 20, 20), width=4)
        canvas = Image.new('RGB', (F.FULL_W, F.FULL_H))
        canvas.paste(base, (0, 0))
        canvas.paste(right, (F.HALF_W, 0))
        box = (392, 392, 488, 488)
        cx, cy = F.centre(box)
        d = {'description': 'A pink circle appeared in the centre', 'bboxPx': list(box),
             'x': cx / F.HALF_W * 100, 'y': cy / F.HALF_H * 100, 'tolerance': F.tolerance_for(box, 3.0)}
        problems = F.validate_puzzle(canvas, [d] * 1, 'easy', counts={'easy': (1, 1)})
        self.assertTrue(any('answer marker' in p for p in problems), problems)


if __name__ == '__main__':
    unittest.main()
