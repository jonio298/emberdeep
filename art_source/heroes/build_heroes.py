"""Cut the four hero sheets (art_source/heroes/<class>_sheet.png) into game atlases.

  python art_source/heroes/build_heroes.py

The sheets are grids: a label down the left names each row, and four column groups hold the
DOWN/FRONT, LEFT, RIGHT and UP/BACK frames. Death is one sequence along its row (the thief's is drawn
per direction). Rows of effects (the slashes) are cut on the grid of the idle row's figures, because an
effect is often several loose pieces; everything else is cut as whole figures from their own pixels only,
never from their box, so a sword that reaches over the next frame is not copied twice.

Writes assets/heroes/<class>.png and heroart_data.js: frames [x, y, w, h, footX, footY] (footX/footY: where the
feet are in the frame; for effects, the frame's centre).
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
DIRS = ['down', 'left', 'right', 'up']
LABEL_X = 112    # the row labels are left of this
HEADER_Y = 44    # the column headers are above this

ROWS = {  # each row of the sheet, top to bottom; 'fx' rows are effects cut on the grid
    'swordsman':   ['idle', 'walk', 'run', 'attack', 'fx:slash', 'skill', 'hurt', 'death'],
    'wizard':      ['idle', 'walk', 'run', 'cast', 'cast2', 'channel', 'hurt', 'death'],
    'necromancer': ['idle', 'walk', 'run', 'cast', 'cast2', 'cast3', 'hurt', 'death'],
    'thief':       ['idle', 'walk', 'run', 'attack', 'attack2', 'fx:slash', 'hurt', 'death:dirs'],
    # the townsfolk (town.js draws them with heroart.js)
    'npc_scout':    ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death:dirs'],
    'npc_barkeep':  ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death'],
    'npc_elder':    ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death'],
    'npc_peddler':  ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death'],
    'npc_farmhand': ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death:dirs'],
    'npc_maid':     ['idle', 'walk', 'run', 'talk', 'interact', 'hurt', 'death:dirs'],
}

# how opaque a pixel must be to count as part of a figure
ALPHA = {}
# sheets on a truly see-through background: near-white pixels are part of the art (the knight's sword blades), not background
WHITE_IS_ART = {'swordsman', 'npc_scout', 'npc_barkeep', 'npc_elder', 'npc_peddler', 'npc_farmhand', 'npc_maid'}

def base_mask(a, cls):
    """The automatic cut (sprite_editor.html works out the same thing before your painting)."""
    on = a[..., 3] > ALPHA.get(cls, 110)
    return on if cls in WHITE_IS_ART else on & ~((a[..., 0] > 225) & (a[..., 1] > 225) & (a[..., 2] > 225))

def load(cls):
    a = np.asarray(Image.open(os.path.join(SRC, cls + '_sheet.png')).convert('RGBA')).astype(np.int32)
    on = base_mask(a, cls)
    mp = os.path.join(SRC, cls + '_mask.png')  # painted in sprite_editor.html: red = keep this pixel, blue = erase it
    if os.path.exists(mp):
        m = np.asarray(Image.open(mp).convert('RGBA')).astype(np.int32)
        if m.shape[:2] == on.shape:
            keep = (m[..., 3] > 0) & (m[..., 0] > 128) & (m[..., 2] < 128); erase = (m[..., 3] > 0) & (m[..., 2] > 128) & (m[..., 0] < 128)
            on = (on | keep) & ~erase; a[..., 3] = np.where(keep, 255, a[..., 3])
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

def figures(on, big=150, join=4, minpx=8):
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
    for f in figs:  # full-size sheet px
        b = f['box']; f['X0'], f['Y0'], f['X1'], f['Y1'] = b[0] * 2, b[1] * 2, b[2] * 2 + 2, b[3] * 2 + 2
        f['cx'] = (f['X0'] + f['X1']) / 2; f['cy'] = (f['Y0'] + f['Y1']) / 2
    return lab, boxes, figs

def despeckle(m, passes=2):
    """Clean edges: drop lone pixels and one-pixel spurs (fewer than 2 of the 8 neighbours on), then fill pinholes."""
    m = m.copy()
    for _ in range(passes):
        p = np.pad(m, 1); n = sum(p[1 + dy:p.shape[0] - 1 + dy, 1 + dx:p.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
        m &= n >= 2
    p = np.pad(m, 1); n4 = p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]
    return m | (n4 >= 4)

# heroes whose left-facing frames are their right-facing ones mirrored (their own left frames hold the staff behind them)
MIRROR_LEFT = {'necromancer', 'wizard'}

def shrink(px, k, soft=False):
    """Coverage-weighted box shrink, then a crisp edge again."""
    h0, w0 = px.shape[:2]; w = max(1, round(w0 * k)); h = max(1, round(h0 * k))
    pm = px.astype(np.float32); al = pm[..., 3:4] / 255.0; pm[..., :3] *= al
    rs = np.stack([np.asarray(Image.fromarray(pm[..., c].astype(np.uint8), 'L').resize((w, h), Image.BOX)).astype(np.float32) for c in range(4)], -1)
    alpha = rs[..., 3:4] / 255.0
    rgb = np.where(alpha > 0.01, rs[..., :3] / np.maximum(alpha, 0.01), 0)
    out_a = rs[..., 3:4] if soft else np.where(alpha >= 0.45, 255, 0)  # effects keep their soft glow
    return Image.fromarray(np.concatenate([np.clip(rgb, 0, 255), out_a], -1).astype(np.uint8), 'RGBA')

def build(cls):
    a, on = load(cls)
    lab, boxes, figs = figures(on)
    labels = sorted([f for f in figs if f['X0'] <= 24 and f['X1'] <= LABEL_X + 40 and f['cy'] > HEADER_Y], key=lambda f: f['cy'])
    names = ROWS[cls]
    if len(labels) != len(names): sys.exit('%s: %d row labels, expected %d' % (cls, len(labels), len(names)))
    bands = []  # each row runs from halfway to the label above to halfway to the label below
    for i, L in enumerate(labels):
        top = HEADER_Y if i == 0 else (labels[i - 1]['cy'] + L['cy']) / 2
        bot = a.shape[0] if i == len(labels) - 1 else (L['cy'] + labels[i + 1]['cy']) / 2
        bands.append((top, bot))
    body = [f for f in figs if f['X0'] > LABEL_X and f['cy'] > HEADER_Y and not (f['Y1'] < labels[0]['cy'] and f['X1'] - f['X0'] > 120)]  # not the column headers (wide boxes above the first row)
    rowfigs = [[f for f in body if top <= f['cy'] < bot] for (top, bot) in bands]
    # the four column groups, from the idle row (4 figures in each)
    clean = [sorted(r, key=lambda f: f['cx']) for r, n in zip(rowfigs, names) if not n.startswith(('fx', 'death', 'hurt')) and len(r) == 16]
    if not clean: sys.exit('%s: no row with 16 separate figures to find the columns from' % cls)
    centres = [float(np.median([r[i]['cx'] for r in clean])) for i in range(16)]
    idle = sorted(rowfigs[0], key=lambda f: f['cx'])
    groups = [(centres[g * 4], centres[g * 4 + 3]) for g in range(4)]
    def group_of(x):
        for g in range(4):
            lo = groups[g][0] - 40; hi = groups[g][1] + 40
            if lo <= x <= hi: return g
        return min(range(4), key=lambda g: min(abs(x - groups[g][0]), abs(x - groups[g][1])))
    idle_h = np.median([boxes[f['main']][3] - boxes[f['main']][1] + 1 for f in idle if group_of(f['cx']) == 0]) * 2
    k = HERO_H * STORE / idle_h
    frames, out = [], {}

    def add_fig(f):
        b = f['box']; X0, Y0, X1, Y1 = f['X0'], f['Y0'], f['X1'], f['Y1']
        sel = np.isin(lab[b[1]:b[3] + 1, b[0]:b[2] + 1], f['ids']).repeat(2, 0).repeat(2, 1)
        px = a[Y0:Y1, X0:X1].copy(); px[..., 3] = np.where(despeckle(sel & on[Y0:Y1, X0:X1]), 255, 0)
        mbx = boxes[f['main']]; sub = lab[mbx[1]:mbx[3] + 1, mbx[0]:mbx[2] + 1] == f['main']; cols = np.nonzero(sub.any(0))[0]
        fx = ((mbx[0] + (cols.min() + cols.max() + 1) / 2) * 2 - X0) * k; fy = ((mbx[3] + 1) * 2 - Y0) * k
        frames.append(shrink(px, k)); return [len(frames) - 1, round(fx, 1), round(fy, 1)]

    def add_cell(X0, Y0, X1, Y1, soft=False):
        X0, Y0, X1, Y1 = int(X0), int(Y0), int(X1), int(Y1)
        px = a[Y0:Y1, X0:X1].copy(); m = on[Y0:Y1, X0:X1].copy()
        if soft:  # an effect: its glow is see-through on the sheet, so keep the coloured pixels with their own alpha
            col = px[..., :3].max(-1); m = m | ((px[..., 3] > 40) & (col > 70)); px[..., 3] = np.where(m, np.maximum(px[..., 3], np.where(on[Y0:Y1, X0:X1], 255, 0)), 0)
            # drop slivers of the neighbouring rows (plume tips poking into the cell): small pieces cut by the cell's top or bottom edge
            cl, cb = components(m); big = max([b[4] for b in cb if b] or [0]); hh = m.shape[0]
            for i, b in enumerate(cb):
                if b and b[4] < big * 0.25 and (b[1] <= 1 or b[3] >= hh - 2 or b[4] < big * 0.02): m[cl == i] = False
            px[..., 3] = np.where(m, px[..., 3], 0)
        else:  # a figure cut on the grid: keep it, not the slivers of its neighbours that the cell's sides slice off
            m = despeckle(m); cl, cb = components(m); big = max([b[4] for b in cb if b] or [0]); ww = m.shape[1]
            for i, b in enumerate(cb):
                if b and b[4] < big * 0.35 and (b[0] <= 1 or b[2] >= ww - 2 or b[4] < big * 0.02): m[cl == i] = False
            px[..., 3] = np.where(m, 255, 0)
        ys, xs = np.nonzero(m)
        if not len(ys): return None
        px = px[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        fr = shrink(px, k, soft); frames.append(fr)
        return [len(frames) - 1, round(((X0 + X1) / 2 - (X0 + xs.min())) * k, 1), round(fr.height / 2, 1)]  # x: the grid column's centre

    def split_touching(top, bot, cs, step):
        """Figures that touch (a sword reaching the next frame): each grows out from its own body along its own pixels,
        so a blade stays with the hand that holds it instead of being sliced at a cell edge."""
        X0 = int(max(0, cs[0] - step)); X1 = int(min(on.shape[1], cs[-1] + step)); Y0, Y1 = int(top), int(bot)
        m = despeckle(on[Y0:Y1, X0:X1]); core = m.copy()
        for _ in range(5):  # thin parts (blades, staffs) vanish, bodies stay
            p = np.pad(core, 1); core = core & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
        cl, cb = components(core); owner = np.zeros(m.shape, np.int32); q = deque()
        for fi, c in enumerate(cs):  # each frame's seed: the biggest body piece nearest its column
            cands = [(abs((b[0] + b[2]) / 2 + X0 - c) > step * 0.5, -b[4], i) for i, b in enumerate(cb) if b]
            if not cands: continue
            far, _, i = min(cands)
            if far: continue
            ys, xs = np.nonzero(cl == i); owner[ys, xs] = fi + 1; q.extend(zip(ys.tolist(), xs.tolist()))
        H, W = m.shape
        while q:  # grow all seeds together through the figure pixels
            y, x = q.popleft(); o = owner[y, x]
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not owner[ny, nx]: owner[ny, nx] = o; q.append((ny, nx))
        res = []
        for fi, c in enumerate(cs):
            sel = owner == fi + 1
            if sel.sum() < 50: continue
            cl2, cb2 = components(sel); big = max(b[4] for b in cb2 if b)
            for i, b in enumerate(cb2):
                if b and b[4] < big * 0.05: sel[cl2 == i] = False
            ys, xs = np.nonzero(sel); px = a[Y0:Y1, X0:X1].copy(); px[..., 3] = np.where(sel, 255, 0)
            px = px[ys.min():ys.max() + 1, xs.min():xs.max() + 1]; fr = shrink(px, k); frames.append(fr)
            res.append([len(frames) - 1, round((c - (X0 + xs.min())) * k, 1), round(fr.height, 1)])
        return res

    for name, row, (top, bot) in zip(names, rowfigs, bands):
        if name.startswith('fx:'):  # effects: one grid cell per frame, centred on the idle figures' columns
            nm = name[3:]
            for g, d in enumerate(DIRS):
                cs = centres[g * 4:g * 4 + 4]; step = (cs[3] - cs[0]) / 3; lst = []
                for c in cs:
                    r = add_cell(c - step / 2, top, c + step / 2, bot, True)
                    if r: lst.append(r)
                out[nm + '_' + d] = lst
            continue
        if name == 'death':  # one sequence along the row
            out['death'] = [add_fig(f) for f in sorted(row, key=lambda f: f['cx'])]
            continue
        nm = name.split(':')[0]; want = 2 if nm == 'hurt' else 4
        if nm == 'death': want = None  # the thief's death: as many as each direction has
        for g, d in enumerate(DIRS):
            mine = sorted([f for f in row if group_of(f['cx']) == g], key=lambda f: f['cx'])
            if want and len(mine) != want:  # figures touching (a sword over the next frame): cut those on the grid instead
                print('  %s %s_%s: %d figures, cut on the grid' % (cls, nm, d, len(mine)))
                cs = centres[g * 4:g * 4 + 4]; step = (cs[3] - cs[0]) / 3
                out[nm + '_' + d] = split_touching(top, bot, cs[:want], step)  # anchored by the column centre and the feet
            else:
                out[nm + '_' + d] = [add_fig(f) for f in mine]
    if cls in MIRROR_LEFT:
        for name in [n for n in out if n.endswith('_right')]:
            lst = []
            for i, ax, ay in out[name]:
                frames.append(frames[i].transpose(Image.FLIP_LEFT_RIGHT)); lst.append([len(frames) - 1, round(frames[i].width - ax, 1), ay])
            out[name[:-6] + '_left'] = lst
    used = sorted({e[0] for v in out.values() for e in v}); remap = {o: n for n, o in enumerate(used)}  # drop frames nothing plays
    frames = [frames[o] for o in used]; out = {n: [[remap[e[0]], e[1], e[2]] for e in v] for n, v in out.items()}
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
    print(cls, len(frames), 'frames', atlas.size, ' '.join('%s:%d' % (n, len(v)) for n, v in data.items()))
    return data, (staff_tips(cls, frames, out) if cls in ORB else None)

# ---------- free sheets: no labels or columns, just rows of figures (the shopkeepers, the guards) ----------
# Figures are numbered 'row.index' (rows top to bottom by the figure's centre, then left to right); 'a+b' joins pieces
# (a stirring spoon and its steam). An entry is a list of figures, {'f': [...], 'drop': d} for poses drawn behind
# their own counter (the feet are d x the standing height below the counter), or 'mirror:<anim>'.
C = 0.42  # behind a counter: the feet are this far below the bottom of the picture
def L(a, b, r): return ['%d.%d' % (r, i) for i in range(a, b + 1)]
FREE = {
    'npc_tavernkeep': {'idle_down': ['3.0', '3.1', '3.2'], 'idle_right': ['0.2'], 'idle_up': ['0.4'], 'idle_left': ['0.6'], 'walk_right': L(0, 8, 1), 'walk_left': L(0, 8, 2),
                       'talk_down': L(3, 5, 3), 'cross_down': L(7, 9, 3), 'wipe_down': L(0, 1, 4), 'drink_down': L(2, 4, 4), 'lean_down': {'f': L(5, 8, 4), 'drop': C},
                       'pour_down': L(0, 4, 5), 'raise_down': L(5, 6, 5), 'laugh_down': L(1, 3, 6), 'sleep_down': {'f': ['6.4'], 'drop': C}, 'cheer_down': ['6.6']},
    'npc_chef': {'idle_down': L(0, 2, 0), 'idle_up': L(6, 9, 0), 'walk_right': L(3, 5, 0), 'walk_left': L(10, 13, 0), 'talk_down': L(1, 5, 1), 'cross_down': L(6, 8, 1),
                 'chop_down': {'f': L(0, 3, 2), 'drop': C}, 'stir_down': {'f': ['2.4+2.5', '2.6+2.7', '2.8'], 'drop': C}, 'bowl_down': ['2.9', '2.10'],
                 'carry_left': L(0, 5, 3), 'carry_right': 'mirror:carry_left', 'drink_down': L(7, 9, 3), 'wipe_down': ['4.8'], 'cheer_down': ['4.9+4.10'], 'sleep_down': {'f': ['4.12'], 'drop': C}},
    'npc_host': {'idle_down': ['0.0', '0.6'], 'walk_down': L(0, 5, 0), 'talk_down': L(7, 9, 0), 'walk_left': L(0, 5, 1), 'cross_down': L(6, 10, 1), 'walk_right': L(0, 5, 2),
                 'welcome_down': L(6, 7, 2), 'walk_up': L(0, 5, 3), 'idle_up': ['3.0'], 'bow_down': L(6, 8, 3), 'cheer_down': L(9, 10, 3),
                 'desk_down': {'f': L(0, 3, 4), 'drop': C}, 'desktalk_down': {'f': L(4, 5, 4), 'drop': C}, 'sleep_down': {'f': L(6, 8, 4), 'drop': C}},
    'npc_dealer': {'idle_down': L(0, 3, 0), 'walk_down': L(4, 7, 0), 'idle_up': ['0.8'], 'walk_left': L(0, 8, 1), 'walk_right': 'mirror:walk_left', 'walk_up': L(0, 8, 2),
                   'table_down': {'f': L(0, 1, 3), 'drop': C}, 'deal_down': {'f': L(2, 3, 3) + L(8, 9, 3), 'drop': C}, 'chips_down': {'f': L(4, 6, 3), 'drop': C},
                   'drink_down': {'f': ['5.0'], 'drop': C}, 'wipe_down': {'f': ['5.2'], 'drop': C}, 'talk_down': {'f': ['5.5', '5.6'], 'drop': C}, 'sleep_down': {'f': ['5.8'], 'drop': C}},
    'npc_banker': {'idle_down': L(0, 3, 0), 'idle_right': L(4, 7, 0), 'idle_left': L(8, 9, 0), 'idle_up': ['0.12'], 'walk_down': L(0, 3, 1), 'walk_right': L(4, 7, 1), 'walk_left': L(8, 11, 1),
                   'walk_up': L(12, 15, 1), 'talk_down': ['2.0', '2.1', '2.3'], 'coins_down': {'f': L(0, 3, 3), 'drop': C}, 'bow_down': L(4, 6, 3), 'laugh_down': ['3.8'], 'cross_down': ['3.9', '3.10']},
    'npc_gambler': {'idle_down': L(0, 4, 0), 'idle_up': L(5, 6, 0), 'walk_right': L(0, 8, 1), 'walk_left': L(0, 8, 2), 'talk_down': L(0, 5, 3), 'table_down': {'f': L(6, 12, 3), 'drop': C},
                    'toss_down': L(0, 2, 4), 'cross_down': L(6, 7, 4), 'laugh_down': ['4.9'], 'cheer_down': ['4.10'], 'lounge_down': L(0, 3, 5)},
    'npc_mage': {'idle_down': L(0, 4, 0), 'walk_right': L(5, 9, 0), 'idle_up': L(0, 3, 1), 'walk_left': L(4, 7, 1), 'walk_up': L(8, 9, 1), 'walk_down': ['0.0', '0.2'],
                 'read_down': L(0, 2, 2), 'orb_down': ['2.3', '2.4', '2.5+2.6', '2.7'], 'talk_down': L(9, 10, 2), 'brew_down': {'f': L(0, 4, 3), 'drop': C},
                 'cross_down': ['3.5'], 'sleep_down': ['3.6'], 'lantern_down': ['3.8'], 'wave_down': ['3.9']},
    'npc_trader': {'idle_down': ['0.0', '0.2'], 'idle_left': L(3, 6, 0), 'idle_right': L(7, 10, 0), 'idle_up': L(11, 14, 0), 'walk_down': L(0, 3, 1), 'walk_left': L(4, 7, 1),
                   'walk_right': L(8, 11, 1), 'walk_up': L(12, 13, 1), 'talk_down': L(1, 2, 2), 'think_down': ['2.3'], 'book_down': ['2.4'], 'scroll_down': ['2.5'], 'bag_down': ['2.6'],
                   'coin_down': ['2.7'], 'welcome_down': ['2.9'], 'wave_down': ['2.10'], 'hammer_down': L(0, 3, 3), 'chest_down': ['3.4'], 'gem_down': ['3.5'], 'drink_down': L(7, 8, 3), 'sleep_down': ['3.10']},
    'npc_smith': {'idle_down': L(0, 3, 0), 'idle_right': L(4, 7, 0), 'idle_left': 'mirror:idle_right', 'idle_up': L(8, 11, 0), 'walk_down': L(0, 3, 1), 'walk_right': L(4, 7, 1),
                  'walk_up': L(8, 11, 1), 'walk_left': L(12, 15, 1), 'forge_down': L(0, 10, 2), 'talk_down': L(0, 2, 3), 'cross_down': ['3.3'], 'think_down': ['3.4'], 'surprise_down': ['3.6'],
                  'drink_down': ['3.8'], 'sit_down': L(0, 3, 4), 'sleep_down': ['4.8']},
    'npc_guard': {'idle_down': L(0, 2, 4)},  # the spear stance only
}
WHITE_IS_ART |= set(FREE)

def build_free(cls):
    a, on = load(cls)
    lab, boxes, figs = figures(on)
    figs.sort(key=lambda f: f['cy']); rows = []
    for f in figs:
        if rows and abs(f['cy'] - rows[-1][-1]['cy']) < 60: rows[-1].append(f)
        else: rows.append([f])
    rows = [sorted(r, key=lambda f: f['cx']) for r in rows]
    def fig(ref):
        parts = [rows[int(s.split('.')[0])][int(s.split('.')[1])] for s in ref.split('+')]
        if len(parts) == 1: return parts[0]
        g = dict(parts[0]); g['ids'] = sum((p['ids'] for p in parts), []); g['box'] = [min(p['box'][0] for p in parts), min(p['box'][1] for p in parts), max(p['box'][2] for p in parts), max(p['box'][3] for p in parts)]
        b = g['box']; g['X0'], g['Y0'], g['X1'], g['Y1'] = b[0] * 2, b[1] * 2, b[2] * 2 + 2, b[3] * 2 + 2
        return g
    spec = FREE[cls]
    idle = [fig(r) for r in spec['idle_down']]
    idle_h = float(np.median([(boxes[f['main']][3] - boxes[f['main']][1] + 1) * 2 for f in idle]))
    k = HERO_H * STORE / idle_h
    frames, out = [], {}
    def body_h(f): return (boxes[f['main']][3] - boxes[f['main']][1] + 1) * 2
    for name, ent in spec.items():
        if isinstance(ent, str): continue
        refs, drop = (ent['f'], ent.get('drop', 0)) if isinstance(ent, dict) else (ent, 0)
        lst = []; ka = k
        if name.startswith(('walk_', 'idle_', 'carry_')):  # some sheets draw the walking figure smaller than the standing one (the smith): walk at the standing size
            hh = float(np.median([body_h(fig(r)) for r in refs]))
            if abs(hh / idle_h - 1) > 0.08: ka = k * idle_h / hh; print('  %s %s: drawn %.0f%% of standing height, scaled to match' % (cls, name, 100 * hh / idle_h))
        for ref in refs:
            f = fig(ref); b = f['box']; X0, Y0, X1, Y1 = f['X0'], f['Y0'], f['X1'], f['Y1']
            sel = np.isin(lab[b[1]:b[3] + 1, b[0]:b[2] + 1], f['ids']).repeat(2, 0).repeat(2, 1)
            px = a[Y0:Y1, X0:X1].copy(); px[..., 3] = np.where(despeckle(sel & on[Y0:Y1, X0:X1]), 255, 0)
            mbx = boxes[f['main']]; sub = lab[mbx[1]:mbx[3] + 1, mbx[0]:mbx[2] + 1] == f['main']; cols = np.nonzero(sub.any(0))[0]
            fx = ((mbx[0] + (cols.min() + cols.max() + 1) / 2) * 2 - X0) * ka; fy = ((mbx[3] + 1) * 2 - Y0 + drop * idle_h) * ka
            frames.append(shrink(px, ka)); lst.append([len(frames) - 1, round(fx, 1), round(fy, 1)])
        out[name] = lst
    for name, ent in spec.items():
        if isinstance(ent, str) and ent.startswith('mirror:'):
            lst = []
            for i, ax, ay in out[ent[7:]]:
                frames.append(frames[i].transpose(Image.FLIP_LEFT_RIGHT)); lst.append([len(frames) - 1, round(frames[i].width - ax, 1), ay])
            out[name] = lst
    W = 1024; x = y = sh = 0; rects = []
    for fr in frames:
        if x + fr.width > W: x = 0; y += sh + 1; sh = 0
        rects.append([x, y, fr.width, fr.height]); x += fr.width + 1; sh = max(sh, fr.height)
    atlas = Image.new('RGBA', (W, y + sh), (0, 0, 0, 0))
    for fr, r in zip(frames, rects): atlas.paste(fr, (r[0], r[1]))
    atlas.save(os.path.join(OUT, cls + '.png'), optimize=True)
    data = {n: [rects[i] + [ax, ay] for i, ax, ay in v] for n, v in out.items()}
    print(cls, len(frames), 'frames', atlas.size)
    return data

# the glowing tip of the staff: the wizard's blue flame, the necromancer's green skull
ORB = {'wizard': lambda r, g, b: (b > 140) & (b > r + 50) & (b > g + 10),
       'necromancer': lambda r, g, b: (g > 130) & (g > r + 40) & (g > b + 40)}

def staff_tips(cls, frames, out):
    """Per animation frame: where the staff's glowing tip is, from the feet, in stored px (0 when it is hidden)."""
    tips = {}
    for name, lst in out.items():
        if name.startswith('slash'): continue
        row = []
        for i, ax, ay in lst:
            px = np.asarray(frames[i]).astype(np.int32)
            m = (px[..., 3] > 128) & ORB[cls](px[..., 0], px[..., 1], px[..., 2])
            lab, bx = components(m)
            cand = [(b[1], k) for k, b in enumerate(bx) if b and b[4] >= 5]
            if not cand: row.append(0); continue
            k = min(cand)[1]; ys, xs = np.nonzero(lab == k)
            row.append([round(float(xs.mean()) - ax, 1), round(float(ys.mean()) - ay, 1)])
        tips[name] = row
    return tips

if __name__ == '__main__':
    all_ = {'store': STORE, 'heroH': HERO_H, 'classes': {}, 'tips': {}}
    for cls in ROWS:
        all_['classes'][cls], tips = build(cls)
        if tips: all_['tips'][cls] = tips
    for cls in FREE: all_['classes'][cls] = build_free(cls)
    with open(os.path.join(ROOT, 'heroart_data.js'), 'w', newline='\n') as fh:
        fh.write('/* generated by art_source/heroes/build_heroes.py: hero sprite frames [x, y, w, h, footX, footY] in assets/heroes/<class>.png */\n')
        fh.write('(function () { var root = typeof window !== "undefined" ? window : globalThis; root.CC = root.CC || {}; root.CC.HeroArtData = ')
        fh.write(json.dumps(all_, separators=(',', ':')))
        fh.write('; })();\n')
