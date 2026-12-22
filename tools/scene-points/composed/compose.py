"""Compose new Find Object pictures from object sprites, recording each target's position as it is placed.

usage: compose.py <out dir> <difficulty medium|hard> <count> <seed>
Writes <out>/images/<name>.jpg (1024x1024) and appends to <out>/manifest.json:
  {name, difficulty, theme, file, targets: [{name, x, y, w, h}], distractors: [names]}
x, y: the target's deepest-inside opaque pixel (on the object even for ring shapes), percent of the picture. w, h: its bounding box, percent.

Rules (the games' Medium/Hard: 4 / 5 objects to find, 180 / 240 s):
  medium: 4 targets 110-140 px, 20 other objects 90-150 px, rotation up to 20 degrees
  hard:   5 targets 78-100 px, 30 other objects 80-140 px, rotation up to 35 degrees, others may overlap each other
Targets are drawn last (never covered), at least 18 percent apart, and no other object in the picture shares a name,
a word, or a look-alike group (catalog.CONFUSE) with a target, so each target appears exactly once.
"""
import json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from catalog import SPRITES, THEMES, CONFUSE  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
W = 1024
SPEC = {
    'medium': dict(nt=4, tsize=(110, 140), nd=20, dsize=(90, 150), rot=20, overlap=0.0, sep=18),
    'hard': dict(nt=5, tsize=(78, 100), nd=30, dsize=(80, 140), rot=35, overlap=0.25, sep=18),
}
_cache = {}
# Names the detector confirmed reliably in a first run (target_names.json); others are used only as clutter.
ALLOWED = set(json.load(open(os.environ['TARGET_NAMES']))) if os.environ.get('TARGET_NAMES') else None


def sprite(name):
    if name not in _cache:
        im = Image.open(os.path.join(HERE, 'sprites', SPRITES[name] + '.png')).convert('RGBA')
        _cache[name] = im.crop(im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox())
    return _cache[name]


def related(a, b):
    if a == b or set(a.split()) & set(b.split()):
        return True
    return any(a in g and b in g for g in CONFUSE)


def rng_colour(r, base, spread=18):
    return tuple(int(max(0, min(255, c + r.randint(-spread, spread)))) for c in base)


def background(theme, r):
    a = np.zeros((W, W, 3), np.float32)
    yy, xx = np.mgrid[0:W, 0:W].astype(np.float32)
    noise = np.asarray(Image.effect_noise((W, W), 24).filter(ImageFilter.GaussianBlur(2)), np.float32)[..., None] / 255 - 0.5
    if theme == 'Busy Kitchen Table':  # checked tablecloth
        c1 = np.array(rng_colour(r, r.choice([(214, 72, 72), (70, 120, 200), (90, 160, 110), (230, 170, 60)])), np.float32)
        c2 = np.array([246, 242, 232], np.float32)
        s = r.choice([64, 80, 96])
        fx = ((xx // s) % 2).astype(np.float32)[..., None]; fy = ((yy // s) % 2).astype(np.float32)[..., None]
        m = (fx + fy) / 2
        a = c2 * (1 - m) + c1 * m
    elif theme == 'Messy Study Desk':  # wood grain
        base = np.array(rng_colour(r, (176, 124, 78)), np.float32)
        g = np.sin(yy / r.uniform(9, 14) + 3 * np.sin(xx / r.uniform(120, 200)) + noise[..., 0] * 3)[..., None]
        a = base * (0.9 + 0.08 * g)
        planks = ((yy % 256) < 3).astype(np.float32)[..., None]
        a = a * (1 - 0.35 * planks)
    elif theme == 'Garden Shed':  # grey-green planks
        base = np.array(rng_colour(r, (150, 140, 118)), np.float32)
        g = np.sin(xx / r.uniform(7, 11) + 2 * np.sin(yy / 150) + noise[..., 0] * 4)[..., None]
        a = base * (0.92 + 0.07 * g)
        a = a * (1 - 0.4 * ((xx % 170) < 4).astype(np.float32)[..., None])
    elif theme == 'Cluttered Bedroom':  # patterned rug
        c1 = np.array(rng_colour(r, r.choice([(196, 150, 190), (150, 180, 210), (220, 190, 150)])), np.float32)
        c2 = c1 * 0.8 + 40
        d = (np.abs((xx % 128) - 64) + np.abs((yy % 128) - 64))[..., None]
        m = (np.sin(d / 9) > 0.3).astype(np.float32)
        a = c1 * (1 - m) + c2 * m
    else:  # toy room: play mat squares
        pal = [(240, 110, 110), (110, 190, 240), (250, 210, 90), (130, 210, 140), (190, 140, 220)]
        s = 128
        idx = ((xx // s) + 2 * (yy // s)).astype(int) % len(pal)
        a = np.array(pal, np.float32)[idx]
        edge = (((xx % s) < 4) | ((yy % s) < 4)).astype(np.float32)[..., None]
        a = a * (1 - 0.25 * edge)
    a = a + noise * 18
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def place(canvas, sp, size, rot, cx, cy, shadow=True):
    s = size / max(sp.size)
    im = sp.resize((max(1, int(sp.width * s)), max(1, int(sp.height * s))), Image.LANCZOS).rotate(rot, Image.BICUBIC, expand=True)
    x0, y0 = int(cx - im.width / 2), int(cy - im.height / 2)
    if shadow:
        sh = Image.new('RGBA', im.size, (0, 0, 0, 0))
        sh.putalpha(im.getchannel('A').point(lambda a: int(a * 0.35)).filter(ImageFilter.GaussianBlur(5)))
        canvas.alpha_composite(sh, (x0 + 5, y0 + 6))
    canvas.alpha_composite(im, (x0, y0))
    # The answer point: the opaque pixel deepest inside the object (last pixels left when the shape is eroded), nearest the
    # centroid among those, so it is on the object even for ring shapes (glasses, donut, scissors) whose centroid is a hole.
    m = im.getchannel('A').point(lambda a: 255 if a > 128 else 0)
    ys, xs = np.nonzero(np.asarray(m))
    cy0, cx0 = ys.mean(), xs.mean()
    while True:
        e = m.filter(ImageFilter.MinFilter(3))
        if not np.asarray(e).any():
            break
        m = e
    ys, xs = np.nonzero(np.asarray(m))
    k = int(np.argmin((xs - cx0) ** 2 + (ys - cy0) ** 2))
    return dict(x=(x0 + xs[k]) / W * 100, y=(y0 + ys[k]) / W * 100, w=im.width / W * 100, h=im.height / W * 100,
                box=(x0, y0, x0 + im.width, y0 + im.height))


def overlap(b, c):
    ix = max(0, min(b[2], c[2]) - max(b[0], c[0])); iy = max(0, min(b[3], c[3]) - max(b[1], c[1]))
    return ix * iy / max(1, min((b[2] - b[0]) * (b[3] - b[1]), (c[2] - c[0]) * (c[3] - c[1])))


def compose(diff, r, name):
    sp = SPEC[diff]
    theme = r.choice(list(THEMES))
    vocab = THEMES[theme]
    targets = []
    allowed = [n for n in vocab if n in ALLOWED] if ALLOWED else vocab
    for n in r.sample(allowed, len(allowed)):
        if all(not related(n, t) for t in targets):
            targets.append(n)
        if len(targets) == sp['nt']:
            break
    others = [n for n in vocab if all(not related(n, t) for t in targets)]
    nd = min(sp['nd'], len(others) * 2)
    dnames = [r.choice(others) for _ in range(nd)]
    # target spots first (so they are spread out), then others around them
    spots = []
    for _ in range(4000):
        if len(spots) == sp['nt']:
            break
        size = r.uniform(*sp['tsize'])
        m = size * 0.75
        cx, cy = r.uniform(m, W - m), r.uniform(m, W - m)
        if all(math.hypot(cx - x, cy - y) >= sp['sep'] / 100 * W for x, y, _ in spots):
            spots.append((cx, cy, size))
    if len(spots) < sp['nt']:
        return None
    canvas = background(theme, r).convert('RGBA')
    tboxes = [(x - s * 0.7, y - s * 0.7, x + s * 0.7, y + s * 0.7) for x, y, s in spots]
    placed = []
    for n in dnames:
        for _ in range(200):
            size = r.uniform(*sp['dsize'])
            cx, cy = r.uniform(size * 0.45, W - size * 0.45), r.uniform(size * 0.45, W - size * 0.45)
            b = (cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2)
            if any(overlap(b, t) > 0.15 for t in tboxes):
                continue
            if any(overlap(b, c) > sp['overlap'] + 0.02 for c in placed):
                continue
            place(canvas, sprite(n), size, r.uniform(-sp['rot'], sp['rot']), cx, cy)
            placed.append(b)
            break
    tout = []
    for n, (cx, cy, size) in zip(targets, spots):
        p = place(canvas, sprite(n), size, r.uniform(-sp['rot'], sp['rot']), cx, cy)
        tout.append(dict(name=n, x=round(p['x'], 2), y=round(p['y'], 2), w=round(p['w'], 2), h=round(p['h'], 2)))
    return canvas.convert('RGB'), dict(name=name, difficulty=diff, theme=theme, targets=tout, distractors=dnames)


def main():
    out, diff, count, seed = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    os.makedirs(os.path.join(out, 'images'), exist_ok=True)
    mf = os.path.join(out, 'manifest.json')
    man = json.load(open(mf)) if os.path.exists(mf) else []
    r = random.Random(seed)
    made = 0
    while made < count:
        name = f'find_object_comp_{diff}_{seed}_{made:04d}'
        res = compose(diff, r, name)
        if not res:
            continue
        img, rec = res
        rec['file'] = f'images/{name}.jpg'
        img.save(os.path.join(out, rec['file']), quality=88)
        man.append(rec)
        made += 1
    json.dump(man, open(mf, 'w'), indent=0)
    print(made, 'made;', len(man), 'in manifest')


if __name__ == '__main__':
    main()
