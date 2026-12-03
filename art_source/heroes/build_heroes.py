"""Cut the four hero sheets (art_source/heroes/<class>_sheet.png) into game atlases.

  python art_source/heroes/build_heroes.py

Writes assets/heroes/<class>.png (packed frames) and heroart_data.js (frame rectangles and foot anchors).
Each animation is picked by the area of the sheet its figures stand in (sheet pixels: x0, x1, y0, y1 of a figure's
centre), so the labels and colour swatches on the sheets are never picked up.
Every figure is cut from its own pixels only (its connected pieces), never from its box, so a sword swing that
reaches over the next frame is not copied twice.
"""
import json, os, sys
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'art_source', 'heroes')
OUT = os.path.join(ROOT, 'assets', 'heroes')
HERO_H = 34      # how tall the idle hero stands in the world (px)
STORE = 2        # frames are stored at twice world size, for zoomed-in screens

SPEC = {
    'swordsman': {
        'idle':   (0, 400, 150, 245), 'walk': (0, 400, 265, 355), 'run': (0, 545, 610, 720),
        'up':     (0, 330, 370, 460), 'down': (30, 125, 20, 130),
        'attack': (400, 1060, 15, 115), 'attack2': (400, 1125, 135, 235), 'spin': (430, 1045, 255, 350),
        'block':  (430, 690, 365, 465), 'hurt': (700, 1100, 365, 465), 'death': (430, 1110, 480, 580),
        'cast':   (565, 1115, 605, 720),
    },
    'wizard': {
        'idle':   (100, 620, 0, 90), 'walk': (100, 940, 90, 176), 'run': (100, 940, 178, 262),
        'attack': (100, 890, 264, 347), 'cast': (100, 940, 350, 437), 'release': (100, 528, 440, 522),
        'hurt':   (100, 580, 524, 600), 'death': (100, 690, 600, 670),
        'down':   (100, 330, 672, 745), 'up': (590, 800, 672, 745),
    },
    'necromancer': {
        'idle':   (0, 420, 0, 175), 'down': (0, 420, 185, 340), 'walk': (430, 1150, 185, 340), 'up': (1160, 1500, 185, 340),
        'cast':   (0, 1500, 345, 522), 'attack': (0, 1500, 524, 690),
        'block':  (0, 525, 690, 830), 'hurt': (525, 860, 690, 830), 'death': (860, 1500, 690, 830),
    },
    'thief': {
        'idle':   (190, 400, 60, 160), 'walk': (425, 655, 60, 160), 'run': (665, 915, 60, 160), 'hurt': (920, 1115, 60, 160),
        'down':   (25, 100, 220, 325), 'up': (180, 245, 220, 325),
        'attack': (345, 735, 220, 325), 'attack2': (755, 1115, 220, 325),
        'dash':   (0, 345, 375, 465), 'charge': (355, 745, 365, 465), 'throw': (755, 1095, 365, 465),
        'flurry': (0, 425, 505, 600), 'death': (715, 1125, 505, 600), 'cast': (540, 800, 655, 750),
    },
}

def load(cls):
    im = Image.open(os.path.join(SRC, cls + '_sheet.png')).convert('RGBA')
    a = np.asarray(im).astype(np.int32)
    on = (a[..., 3] > 110) & ~((a[..., 0] > 225) & (a[..., 1] > 225) & (a[..., 2] > 225))
    return a, on

def components(m):
    H, W = m.shape
    lab = np.zeros((H, W), np.int32); boxes = [None]
    ys, xs = np.nonzero(m)
    for y0, x0 in zip(ys, xs):
        if lab[y0, x0]: continue
        n = len(boxes); lab[y0, x0] = n; q = deque([(y0, x0)]); b = [x0, y0, x0, y0, 0]
        while q:
            y, x = q.popleft(); b[4] += 1
            if x < b[0]: b[0] = x
            if x > b[2]: b[2] = x
            if y < b[1]: b[1] = y
            if y > b[3]: b[3] = y
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n; q.append((ny, nx))
        boxes.append(b)
    return lab, boxes

def gap(a, b):
    return max(max(0, max(a[0], b[0]) - min(a[2], b[2])), max(0, max(a[1], b[1]) - min(a[3], b[3])))

def figures(on, big=225, join=20, minpx=6):
    """Pieces on a 2x-reduced mask: big ones are figures, small ones join the nearest figure."""
    H, W = on.shape
    m2 = on[:H // 2 * 2, :W // 2 * 2].reshape(H // 2, 2, W // 2, 2).any(axis=(1, 3))
    lab, boxes = components(m2)
    figs = [{'box': list(b[:4]), 'ids': [i], 'main': i} for i, b in enumerate(boxes) if b and b[4] >= big]
    for i, b in enumerate(boxes):
        if not b or b[4] >= big or b[4] < minpx: continue
        best, bd = None, 1e9
        for f in figs:
            d = gap(b, f['box'])
            if d < bd: bd, best = d, f
        if best is not None and bd <= join:
            best['ids'].append(i); fb = best['box']
            fb[0] = min(fb[0], b[0]); fb[1] = min(fb[1], b[1]); fb[2] = max(fb[2], b[2]); fb[3] = max(fb[3], b[3])
    return lab, boxes, figs

def build(cls):
    a, on = load(cls)
    lab, boxes, figs = figures(on)
    anims, frames = {}, []
    for name, (x0, x1, y0, y1) in SPEC[cls].items():
        pick = []
        for f in figs:
            b = f['box']; cx = (b[0] + b[2] + 1); cy = (b[1] + b[3] + 1)  # centre in full-size sheet px
            if x0 <= cx <= x1 and y0 <= cy <= y1: pick.append(f)
        pick.sort(key=lambda f: f['box'][0])
        if not pick: sys.exit('%s %s: no figures found' % (cls, name))
        anims[name] = pick
    # the size: the idle hero's body (its biggest piece) becomes HERO_H tall
    mb = [boxes[f['main']] for f in anims['idle']]
    idle_h = np.median([(b[3] - b[1] + 1) * 2 for b in mb])
    k0 = HERO_H * STORE / idle_h
    out = {}
    STAND = ('idle', 'walk', 'run', 'up', 'down', 'block')  # standing poses: the same height as idle, whatever size the sheet drew them at
    for name, pick in anims.items():
        out[name] = []
        k = k0
        if name in STAND and name != 'idle':
            ah = np.median([(boxes[f['main']][3] - boxes[f['main']][1] + 1) * 2 for f in pick])
            k = k0 * min(1.25, max(0.8, idle_h / ah))
        for f in pick:
            b = f['box']; X0, Y0, X1, Y1 = b[0] * 2, b[1] * 2, b[2] * 2 + 2, b[3] * 2 + 2
            sel = np.isin(lab[b[1]:b[3] + 1, b[0]:b[2] + 1], f['ids']).repeat(2, 0).repeat(2, 1)
            px = a[Y0:Y1, X0:X1].copy(); keep = sel & on[Y0:Y1, X0:X1]
            px[..., 3] = np.where(keep, 255, 0)
            img = Image.fromarray(px.astype(np.uint8), 'RGBA')
            w = max(1, round((X1 - X0) * k)); h = max(1, round((Y1 - Y0) * k))
            # shrink with the colour weighted by coverage, then make the edge crisp again
            pm = np.asarray(img).astype(np.float32); al = pm[..., 3:4] / 255.0; pm[..., :3] *= al
            sm = np.asarray(Image.fromarray(pm.astype(np.uint8), 'RGBA').resize((w, h), Image.LANCZOS)).astype(np.float32) if False else None
            chans = [Image.fromarray(pm[..., c].astype(np.uint8), 'L').resize((w, h), Image.BOX) for c in range(4)]
            rs = np.stack([np.asarray(c).astype(np.float32) for c in chans], -1)
            alpha = rs[..., 3:4] / 255.0
            rgb = np.where(alpha > 0.01, rs[..., :3] / np.maximum(alpha, 0.01), 0)
            res = np.concatenate([np.clip(rgb, 0, 255), np.where(alpha >= 0.45, 255, 0)], -1).astype(np.uint8)
            fr = Image.fromarray(res, 'RGBA')
            # the anchor: the feet are the bottom of the body piece, centred on the body piece
            mbx = boxes[f['main']]
            sub = lab[mbx[1]:mbx[3] + 1, mbx[0]:mbx[2] + 1] == f['main']
            cols = np.nonzero(sub.any(0))[0]
            bodyx = ((mbx[0] + (cols.min() + cols.max() + 1) / 2) * 2 - X0) * k
            feety = ((mbx[3] + 1) * 2 - Y0) * k
            frames.append(fr); out[name].append([len(frames) - 1, round(bodyx, 1), round(feety, 1)])
    # pack on shelves
    W = 1024; x = y = sh = 0; rects = []
    for fr in frames:
        if x + fr.width > W: x = 0; y += sh + 1; sh = 0
        rects.append([x, y, fr.width, fr.height]); x += fr.width + 1; sh = max(sh, fr.height)
    atlas = Image.new('RGBA', (W, y + sh), (0, 0, 0, 0))
    for fr, r in zip(frames, rects): atlas.paste(fr, (r[0], r[1]))
    os.makedirs(OUT, exist_ok=True)
    atlas.save(os.path.join(OUT, cls + '.png'), optimize=True)
    data = {n: [rects[i] + [ax, ay] for i, ax, ay in v] for n, v in out.items()}
    print(cls, 'frames', len(frames), 'atlas', atlas.size, {n: len(v) for n, v in data.items()})
    return data

if __name__ == '__main__':
    all_ = {'store': STORE, 'heroH': HERO_H, 'classes': {}}
    for cls in SPEC: all_['classes'][cls] = build(cls)
    with open(os.path.join(ROOT, 'heroart_data.js'), 'w', newline='\n') as fh:
        fh.write('/* generated by art_source/heroes/build_heroes.py: hero sprite frames [x, y, w, h, footX, footY] in assets/heroes/<class>.png */\n')
        fh.write('(function () { var root = typeof window !== "undefined" ? window : globalThis; root.CC = root.CC || {}; root.CC.HeroArtData = ')
        fh.write(json.dumps(all_, separators=(',', ':')))
        fh.write('; })();\n')
