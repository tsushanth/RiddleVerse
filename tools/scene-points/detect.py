"""Open-vocabulary detection of the named objects in the Find Object / Find It pictures (RiddleVerse).

Reads work/manifest.json (one entry per picture: type, url, objs [{id, name, x, y}]), downloads each picture to a temp
file, runs OWLv2 with one text query per object name, deletes the picture, and appends one JSON line per picture to
work/detections.jsonl. Resumable (pictures already in the output are skipped). Polite: one process, 4 CPU threads,
pauses while /tmp/gradle-heavy.lock or /tmp/android-build.lock is held, stops if the disk has under 8 GB free.

Per object it records up to 6 boxes for its name (score, centre x/y and width/height in percent of the picture), best first,
non-overlapping (IoU < 0.3), so acceptance can use the score, other instances of the same name, and clashes between names.
"""
import io, json, os, shutil, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.environ.setdefault("HF_HOME", str(ROOT / "hf"))
import torch
from PIL import Image
from transformers import Owlv2ForObjectDetection, Owlv2Processor

MODEL = os.environ.get("MODEL", "google/owlv2-base-patch16-ensemble")
WORK = ROOT / "work"
OUT = WORK / os.environ.get("OUT", "detections.jsonl")
LOCKS = ["/tmp/gradle-heavy.lock", "/tmp/android-build.lock"]
torch.set_num_threads(4)


def lock_held(p):
    try:
        txt = Path(p).read_text().strip()
    except OSError:
        return False
    if not txt:
        return False
    if txt.isdigit():  # shlock style: a pid
        try:
            os.kill(int(txt), 0)
            return True
        except OSError:
            return False
    last = [l for l in txt.splitlines() if l.strip()][-1]
    return last.startswith("IN USE")


def wait_polite():
    waited = False
    while any(lock_held(p) for p in LOCKS):
        if not waited:
            print("paused: build lock held", flush=True)
        waited = True
        time.sleep(30)
    if waited:
        print("resumed", flush=True)


def free_gb():
    return shutil.disk_usage("/System/Volumes/Data").free / 1e9


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0


COLOURS = ["red", "orange", "yellow", "green", "blue", "purple", "pink", "white", "black", "brown"]
# Things that look alike enough that the picture's author may have meant either: never used against each other.
SYN = [
    {"cup", "mug", "teacup", "tea cup", "coffee mug", "coffee cup", "measuring cup", "hot chocolate"},
    {"pillow", "cushion"}, {"glasses", "reading glasses", "sunglasses", "spectacles"},
    {"book", "notebook", "journal", "notepad", "score pad", "grade book", "sheet music", "map", "paper"},
    {"rag", "cloth", "towel", "napkin", "blanket"}, {"pot", "plant pot", "planter", "flowerpot"},
    {"jar", "water jar", "bottle", "water bottle", "glass jar"}, {"pen", "marker", "whiteboard marker"},
    {"shovel", "small shovel", "spade", "trowel"}, {"timer", "clock", "alarm clock", "kitchen timer"},
    {"pitcher", "milk jug", "milk pitcher", "drink pitcher", "jug"}, {"soft toy", "teddy bear", "stuffed animal"},
    {"brush", "paintbrush"}, {"phone", "smartphone", "cell phone"}, {"remote", "remote control"},
    {"plant", "plant pot"}, {"glass", "water glass", "juice glass"}, {"bowl", "sugar bowl", "fruit bowl", "singing bowl"},
]
EXTRA = ["spade", "hoe", "trowel", "pitchfork", "vase", "jar", "basket", "box", "clock", "bag", "hat", "glass", "jug",
         "plate", "pan", "kettle", "teapot", "can", "tin", "watch", "sign", "flower", "leaf", "bird", "dog", "cat", "person",
         "chair", "table", "window", "picture frame", "tube", "fork", "ladle", "cutting board", "rolling pin", "tray"]


def related(a, b):
    a, b = a.lower(), b.lower()
    if a == b or set(a.split()) & set(b.split()):
        return True
    return any(a in g and b in g for g in SYN)


def is_swap(c, names):
    w = c.lower().split()
    return bool(w) and w[0] in COLOURS and any(n.lower().split()[1:] == w[1:] and n.lower().split()[0] in COLOURS for n in names)


def distractors(names, vocab, typ):
    """Other names to ask about in the same pass, so a box is only credited to a target when no look-alike explains it
    better. Excludes anything related to a target (shared word or synonym group)."""
    out = []
    cands = list(vocab) + EXTRA
    if typ == "waldopuzzle":  # same thing in another colour is the main confusion in Find It
        for n in names:
            w = n.lower().split()
            if w and w[0] in COLOURS:
                cands += [" ".join([c] + w[1:]) for c in COLOURS if c != w[0]]
    for c in cands:
        if c in out:
            continue
        if any(c.lower() == n.lower() for n in names):
            continue
        if typ == "waldopuzzle" and any(c.split()[1:] == n.lower().split()[1:] and c.split()[0] in COLOURS for n in names):
            out.append(c)  # colour swap of a target: always a distractor
            continue
        if any(related(c, n) for n in names):
            continue
        out.append(c)
    return out


def main():
    manifest = json.load(open(os.environ.get("MANIFEST") or (WORK / "manifest.json")))
    vocab = sorted({(o["name"]).lower() for e in manifest if e["type"] == "find_object"
                    for o in (json.loads(e["objs"]) if isinstance(e["objs"], str) else e["objs"])}
                   | set(json.load(open(os.environ["VOCAB"])) if os.environ.get("VOCAB") else []))
    only = os.environ.get("ONLY")  # comma list of urls (testing)
    if only:
        keep = set(only.split(","))
        manifest = [m for m in manifest if m["url"] in keep]
    limit = int(os.environ.get("LIMIT", "0") or 0)
    done = set()
    if OUT.exists():
        for line in OUT.open():
            try:
                done.add(json.loads(line)["url"])
            except Exception:
                pass
    todo = [m for m in manifest if m["url"] not in done]
    first = os.environ.get("TYPE_FIRST")  # e.g. waldopuzzle: do that type's pictures first
    if first:
        todo.sort(key=lambda m: m["type"] != first)
    if limit:
        todo = todo[:limit]
    print(f"{len(todo)} pictures to do ({len(done)} done)", flush=True)
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    proc = Owlv2Processor.from_pretrained(MODEL)
    model = Owlv2ForObjectDetection.from_pretrained(MODEL).to(dev).eval()
    t0 = time.time()
    with OUT.open("a") as out:
        for i, m in enumerate(todo):
            if i % 25 == 0:
                wait_polite()
                if free_gb() < 8:
                    print(f"STOP: disk free {free_gb():.1f} GB < 8", flush=True)
                    return 2
            objs = json.loads(m["objs"]) if isinstance(m["objs"], str) else m["objs"]
            names = [o["name"] for o in objs]
            try:
                req = urllib.request.Request(m["url"], headers={"User-Agent": "find-object-detector"})
                data = urllib.request.urlopen(req, timeout=60).read()
                img = Image.open(io.BytesIO(data)).convert("RGB")
            except Exception as e:
                out.write(json.dumps({"url": m["url"], "type": m["type"], "error": str(e)[:200]}) + "\n")
                out.flush()
                continue
            W, H = img.size
            dis = distractors(names, vocab, m["type"])
            queries = [[f"a photo of a {n}" for n in names + dis]]
            inputs = proc(text=queries, images=img, return_tensors="pt").to(dev)
            with torch.no_grad():
                res = model(**inputs)
            # Per patch: one box, and a probability per query. Boxes are relative to the padded square of side max(W, H).
            side = max(W, H)
            prob = torch.sigmoid(res.logits[0]).float().cpu()  # [P, Q]
            pb = res.pred_boxes[0].float().cpu()  # [P, 4] cx, cy, w, h in 0..1 of the padded square
            xyxy = torch.stack([pb[:, 0] - pb[:, 2] / 2, pb[:, 1] - pb[:, 3] / 2, pb[:, 0] + pb[:, 2] / 2, pb[:, 1] + pb[:, 3] / 2], 1) * side
            nt = len(names)
            # distractors split in two: colour swaps of a target (Find It) and everything else
            def colmax(cols):
                if not cols:
                    return torch.zeros(prob.shape[0]), torch.zeros(prob.shape[0], dtype=torch.long), []
                v, a = prob[:, [nt + j for j in cols]].max(1)
                return v, a, cols
            swap = [j for j, d in enumerate(dis) if is_swap(d, names)]
            rest = [j for j in range(len(dis)) if j not in set(swap)]
            dmax, darg, dcols = colmax(rest)
            cmax, carg, ccols = colmax(swap)
            per = []
            for k, o in enumerate(objs):
                pk = prob[:, k]
                order = torch.argsort(pk, descending=True)[:400].tolist()
                rec = {"id": o["id"], "name": o["name"], "old": [o.get("x"), o.get("y")]}
                kept = []  # up to 6 boxes for this name, non-overlapping (IoU < 0.3), best first
                for p in order:
                    sc = float(pk[p])
                    if sc < 0.05 or len(kept) >= 6:
                        break
                    bx = xyxy[p].tolist()
                    if all(iou(bx, kb) < 0.3 for _, kb, _ in kept):
                        kept.append((sc, bx, p))
                # each box: score, centre x/y, w/h (percent), best distractor score on the same patch, its name,
                # best other-target score on the same patch, best colour-swap score and its name
                def other_t(p):
                    return max([float(prob[p, j]) for j in range(nt) if j != k] or [0.0])
                rec["boxes"] = [[round(sc, 4), round((bx[0] + bx[2]) / 2 / W * 100, 2), round((bx[1] + bx[3]) / 2 / H * 100, 2),
                                 round((bx[2] - bx[0]) / W * 100, 2), round((bx[3] - bx[1]) / H * 100, 2),
                                 round(float(dmax[p]), 4), (dis[dcols[int(darg[p])]] if dcols else ""), round(other_t(p), 4),
                                 round(float(cmax[p]), 4), (dis[ccols[int(carg[p])]] if ccols else "")] for sc, bx, p in kept]
                if kept:
                    rec.update(score=rec["boxes"][0][0], x=rec["boxes"][0][1], y=rec["boxes"][0][2], w=rec["boxes"][0][3], h=rec["boxes"][0][4])
                per.append(rec)
            out.write(json.dumps({"url": m["url"], "type": m["type"], "size": [W, H], "nq": nt + len(dis), "objs": per}) + "\n")
            out.flush()
            if (i + 1) % 50 == 0:
                rate = (time.time() - t0) / (i + 1)
                print(f"{i + 1}/{len(todo)}  {rate:.2f} s/picture  free {free_gb():.1f} GB", flush=True)
    print("done", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
