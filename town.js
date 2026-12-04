/* CC.Town - ELDERHEART VILLAGE, the starting town: storefronts and homes built into enormous ancient trees around a stone plaza.
 * (Replaces Hollowpine. This town IS the approved picture: assets/town/elderheart.webp is drawn as the backdrop, one image, and the hero walks on top of it.
 * What can be walked on is a hand-traced layout over that picture: the plaza, the decks in front of every shop, the stairs and the rope bridges.
 * The picture's own HUD was painted out of it - the real game HUD is drawn over the town as everywhere else.)
 *
 * Shell contract (see main.js): load(), enter(), leave(), update(dt), draw(ctx,cam), interact(), drawPanel(ctx,W,H,addHit), map (a CC.Realm map: npcs, doors).
 * Also: floors, layout (anchors + transitions), walkAt/heroOK/levelAt, isSafePosition(x,y,level,r), serialize()/restore(saved).
 *
 * THE LAYOUT (picture pixels = world pixels; all numbers below are read off the picture):
 *   floor 0 'town-ground'  the plaza (campfire, rune stone, market stalls, notice board) and the south lane to the Giant Forest
 *   floor 1 'town-lower'   the decks of the Blacksmith, General Goods, Restaurant, Magic Shop and Apothecary, and the Elderheart's lower walkways
 *   floor 2 'town-upper'   the Inn deck, the Casino deck and the Elderheart's upper walkway and rope bridges
 *   floor 3 'town-summit'  the lookout platform at the top of the Elderheart
 *   Routes: Pub (door on the plaza) | Apothecary (stair + ramp down the pub's right side) | Magic Shop (ONE stair, centre of its deck) | Casino (right-hand stair lands on the Magic
 *   Shop's deck, rope bridge to the Elderheart) | General Goods (stair to the plaza) | Blacksmith (shares General Goods' deck) | Inn (stair down to that deck, rope bridge to the Elderheart)
 *   | Restaurant (deck, bridge across the water, landing, plaza) | Elderheart (stairs round the trunk to the walkway, then up to the lookout; no door, no house in it).
 *   The hero's collision is a fine walk-mask (4 px cells) traced from the shapes below, so a rope bridge 22 px wide is walkable and a railing is a wall.
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {};
  var T = CC.TILE = CC.TILE || 32;
  var PI2 = Math.PI * 2;
  var IW = 1672, IH = 941, CS = 4, GW = Math.ceil(IW / CS), GH = Math.ceil(IH / CS);
  var TW = Math.ceil(IW / T), TH = Math.ceil(IH / T);
  var FS = 1, FW = Math.ceil(IW / FS), FH = Math.ceil(IH / FS); // the foreground mask: 1 px cells (single pixels) marking railings (and the like) the hero walks BEHIND
  var SPAWN = { x: 873, y: 775 }, EXIT_Y = 930, GATE_Y = 912, GATE_X0 = 796, GATE_X1 = 944;
  var Town = CC.Town = { map: null, dialog: null, bridgeAnim: 0, hintT: 8, note: null, built: false, level: 0, doors: [], flights: [], bridges: [], npcs: [], layout: null, grid: null, debug: false };
  Town.nestPos = { x: 1116, y: 367 }; // the Egg Quest's nest, in the fork of the tree beside Sister Alder's balcony, left of the Magic Shop (egg_quest.js)
  Town.geom = { W: IW, H: IH, SPAWN: SPAWN, EXIT_Y: EXIT_Y, FIRE_X: 873, FIRE_Y: 682, IMAGE: 'assets/town/elderheart.webp', LAYOUT: 'assets/town/town_layout.json' };
  Town.floors = [
    { id: 'town-ground', level: 0, name: 'Plaza and Roots' },
    { id: 'town-lower', level: 1, name: 'Lower Decks' },
    { id: 'town-upper', level: 2, name: 'Upper Canopy' },
    { id: 'town-summit', level: 3, name: 'Elderheart Summit' },
    { id: 'root-cellar', level: null, name: 'The Hidden Root Cellar' } // a separate floor (the secret area: a later slice)
  ];
  Town.floorId = function (level) { var f = Town.floors.filter(function (q) { return q.level === (level | 0); })[0]; return f ? f.id : null; };
  Town.landmarks = [{ id: 'elderheart', name: 'The Elderheart', type: 'uninhabited-tree', hasDoor: false, hasInterior: false, hasResidence: false }];

  function st() { return CC.state; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* ---------- what can be walked on (picture pixels). poly = [level, [x,y,...]] | rib = ribbon along a centre line: [levels, halfWidth, [x,y,...]] ---------- */
  var DECKS = [ // [name, level, polygon]
    ['plaza', 0, [555, 648, 600, 640, 640, 636, 780, 634, 800, 598, 1150, 598, 1158, 745, 1262, 752, 1276, 772, 1222, 794, 1212, 950, 780, 950, 765, 800, 700, 795, 610, 785, 560, 775]],
    ['shared deck (blacksmith + general goods)', 1, [75, 484, 628, 484, 628, 528, 75, 528]],
    ['restaurant deck', 1, [125, 684, 290, 684, 290, 720, 125, 720]],
    ['restaurant landing', 1, [440, 740, 566, 738, 570, 798, 440, 802]],
    ['magic shop deck', 1, [1100, 480, 1338, 480, 1338, 516, 1100, 516]],
    ['apothecary deck', 1, [1405, 520, 1658, 520, 1658, 556, 1405, 556]],
    ['inn deck', 2, [198, 262, 500, 252, 500, 292, 198, 296]],
    ['casino deck', 2, [1222, 276, 1530, 276, 1530, 306, 1222, 306]],
    ['summit', 3, [775, 128, 1030, 126, 1030, 160, 775, 160]]
  ];
  var FLIGHTS = [ // stairs, rope bridges, ramps: [id, kind, levels (low to high along the line), half width, centre line from the low end to the high end]
    ['goods-plaza', 'stairs', [0, 1], 22, [625, 640, 600, 622, 560, 578, 517, 525]],
    ['inn-goods', 'stairs', [1, 2], 17, [345, 520, 362, 470, 352, 432, 318, 398, 288, 365, 250, 322, 222, 292]],
    ['magic-plaza', 'stairs', [0, 1], 20, [1168, 600, 1192, 568, 1214, 540, 1232, 514]],
    ['casino-magic', 'stairs', [1, 2], 18, [1322, 498, 1352, 470, 1400, 438, 1448, 398, 1472, 358, 1468, 325, 1445, 300]],
    ['apothecary-plaza', 'stairs', [0, 1], 15, [1262, 758, 1300, 750, 1342, 734, 1388, 712, 1427, 690, 1445, 660, 1438, 625, 1425, 592, 1440, 565, 1472, 548]],
    ['elderheart-climb', 'stairs', [0, 0, 1, 1, 2], 15, [895, 596, 895, 552, 860, 530, 810, 505, 772, 480, 765, 460, 800, 440, 860, 420, 930, 402, 985, 388, 996, 368, 965, 350, 935, 340]],
    ['elderheart-branch', 'stairs', [2, 2], 11, [935, 340, 975, 315, 1005, 285, 1022, 250, 1034, 218]],
    ['elderheart-summit-right', 'stairs', [2, 3], 11, [1034, 218, 1030, 185, 1024, 158]],
    ['elderheart-summit-left', 'stairs', [2, 3], 11, [722, 240, 738, 196, 776, 160]],
    ['restaurant-bridge', 'bridge', [1, 1], 13, [285, 702, 330, 712, 380, 730, 430, 748, 470, 760]],
    ['inn-bridge', 'bridge', [2, 2], 11, [498, 266, 540, 256, 600, 242, 640, 232, 690, 236, 722, 240]],
    ['casino-bridge', 'bridge', [2, 2], 11, [1226, 266, 1180, 268, 1130, 264, 1090, 252, 1055, 238, 1034, 218]]
  ];
  var BLOCKS = [ // things standing on the walkable floor: [kind, ...]  e = ellipse (cx, cy, rx, ry), r = rectangle (x0, y0, x1, y1)
    ['e', 873, 682, 76, 32],            // the campfire and its stone ring
    ['e', 997, 803, 50, 27], ['r', 975, 728, 1020, 790], // the waypoint rune stone
    ['r', 1062, 788, 1184, 890],        // the notice board
    ['r', 708, 792, 792, 942],          // the lamp, fence and root left of the south lane
    ['r', 535, 654, 642, 744],          // the market stall on the plaza's west edge
    ['e', 1043, 703, 28, 17], ['e', 1125, 712, 28, 17], ['e', 1182, 756, 26, 13] // pub tables
  ];
  var BUILDINGS = [ // the eight storefronts: where the hero stands to knock, and who keeps them
    { id: 'blacksmith', name: 'Blacksmith', level: 1, door: [205, 500], keeper: { name: 'Brann', cloak: '#3a2a22', hair: '#8a8a88', shop: 'smith', classId: 'npc_smith', at: [244, 506] } },
    { id: 'goods', name: 'General Goods', level: 1, door: [512, 504], keeper: { name: 'Tovin', cloak: '#6a2a2e', hair: '#4a3020', shop: 'trader', classId: 'npc_trader', at: [552, 508] } },
    { id: 'inn', name: 'Inn', level: 2, door: [366, 278], keeper: { name: 'Barnaby', cloak: '#6a3a2a', hair: '#5a3a28', shop: 'inn', classId: 'npc_tavernkeep', at: [404, 280] } },
    { id: 'restaurant', name: 'Restaurant', level: 1, door: [236, 702], keeper: { name: 'Oren', cloak: '#d8d0b8', hair: '#3a2a20', shop: 'kitchen', classId: 'npc_chef', at: [270, 704] } },
    { id: 'magic', name: 'Magic Shop', level: 1, door: [1214, 498], keeper: { name: 'Aldren', cloak: '#3a3a7a', hair: '#8a8aa0', shop: 'arcane', classId: 'npc_mage', at: [1252, 500] } },
    { id: 'casino', name: 'Casino', level: 2, door: [1316, 290], keeper: { name: 'Pip', cloak: '#5a3a5a', hair: '#7a5a3a', shop: 'arcade', classId: 'npc_host', at: [1354, 292] } },
    { id: 'apothecary', name: 'Apothecary', level: 1, door: [1490, 538], keeper: { name: 'Mira', cloak: '#5a5a2e', hair: '#6a4a2a', shop: 'herb', at: [1530, 540] } },
    { id: 'pub', name: 'Pub', level: 0, door: [1262, 752], keeper: { name: 'Fen', cloak: '#4a4a52', hair: '#2a1e18', shop: 'pub', at: [1226, 754] } }
  ];
  var LAMPS = [ // [x, y, radius, colour, strength]: the warm and coloured glows that breathe over the picture
    [873, 668, 230, '255,150,60', 0.45], [205, 462, 110, '255,150,60', 0.3], [512, 492, 110, '255,170,80', 0.3], [366, 252, 120, '255,160,60', 0.3], [236, 640, 130, '255,160,70', 0.3],
    [1214, 455, 120, '180,100,255', 0.32], [1316, 255, 120, '190,90,255', 0.32], [1490, 490, 120, '120,230,120', 0.28], [1272, 676, 150, '255,150,60', 0.4],
    [1087, 658, 80, '255,180,90', 0.3], [1196, 660, 80, '255,180,90', 0.3], [775, 822, 80, '255,180,90', 0.3], [498, 686, 80, '255,180,90', 0.3], [545, 745, 80, '255,180,90', 0.3],
    [845, 345, 150, '255,190,90', 0.38], [997, 760, 100, '90,220,240', 0.4]
  ];

  /* ---------- the walk mask ---------- */
  function inPoly(x, y, p) { var c = false, i, j, n = p.length / 2; for (i = 0, j = n - 1; i < n; j = i++) { var xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
  function ribbonAt(x, y, hw, p) { // 0..1 along the centre line if (x,y) lies within hw of it, else -1
    var n = p.length / 2 - 1, total = 0, seg = [], i, best = 1e9, bt = -1;
    for (i = 0; i < n; i++) { var l = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]); seg.push(l); total += l; }
    var run = 0;
    for (i = 0; i < n; i++) {
      var ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3], dx = bx - ax, dy = by - ay, u = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)), d = Math.hypot(x - (ax + dx * u), y - (ay + dy * u));
      if (d < best) { best = d; bt = (run + seg[i] * u) / total; } run += seg[i];
    }
    return best <= hw ? bt : -1;
  }
  function buildGrid() {
    var walk = new Uint8Array(GW * GH), lvl = new Uint8Array(GW * GH), flight = new Uint8Array(GW * GH), x, y, i, k;
    DECKS.forEach(function (d) {
      var p = d[2], x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0; for (k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); }
      for (y = Math.max(0, Math.floor(y0 / CS)); y <= Math.min(GH - 1, Math.ceil(y1 / CS)); y++) for (x = Math.max(0, Math.floor(x0 / CS)); x <= Math.min(GW - 1, Math.ceil(x1 / CS)); x++) if (inPoly(x * CS + CS / 2, y * CS + CS / 2, p)) { i = y * GW + x; walk[i] = 1; lvl[i] = d[1]; }
    });
    FLIGHTS.forEach(function (f, fi) {
      var hw = f[3], p = f[4], lv = f[2], x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0; for (k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); }
      for (y = Math.max(0, Math.floor((y0 - hw) / CS)); y <= Math.min(GH - 1, Math.ceil((y1 + hw) / CS)); y++) for (x = Math.max(0, Math.floor((x0 - hw) / CS)); x <= Math.min(GW - 1, Math.ceil((x1 + hw) / CS)); x++) {
        var t = ribbonAt(x * CS + CS / 2, y * CS + CS / 2, hw, p); if (t < 0) continue; i = y * GW + x; walk[i] = 1; lvl[i] = lv[Math.min(lv.length - 1, Math.floor(t * lv.length))]; flight[i] = fi + 1;
      }
    });
    BLOCKS.forEach(function (b) {
      var bx0 = b[0] === 'e' ? b[1] - b[3] : b[1], by0 = b[0] === 'e' ? b[2] - b[4] : b[2], bx1 = b[0] === 'e' ? b[1] + b[3] : b[3], by1 = b[0] === 'e' ? b[2] + b[4] : b[4];
      for (y = Math.max(0, Math.floor(by0 / CS)); y <= Math.min(GH - 1, Math.ceil(by1 / CS)); y++) for (x = Math.max(0, Math.floor(bx0 / CS)); x <= Math.min(GW - 1, Math.ceil(bx1 / CS)); x++) {
        var cx = x * CS + CS / 2, cy = y * CS + CS / 2, hit = b[0] === 'e' ? Math.pow((cx - b[1]) / b[3], 2) + Math.pow((cy - b[2]) / b[4], 2) <= 1 : cx >= b[1] && cx <= b[3] && cy >= b[2] && cy <= b[4];
        if (hit && !flight[y * GW + x]) walk[y * GW + x] = 0; // a stair is never blocked by a prop
      }
    });
    return { cs: CS, gw: GW, gh: GH, walk: walk, lvl: lvl, flight: flight };
  }
  function gateShut() { var s = st(); return !(s && s.bridgeDown && Town.bridgeAnim >= 1); }
  function walkAt(x, y) { // can a point stand here?
    var G = Town.grid; if (!G || !isFinite(x) || !isFinite(y) || x < 0 || y < 0 || x >= IW || y >= IH) return false;
    if (y >= GATE_Y && x >= GATE_X0 && x <= GATE_X1 && gateShut()) return false;
    return G.walk[((y / CS) | 0) * GW + ((x / CS) | 0)] === 1;
  }
  var RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  function heroOK(x, y, r) { // the hero's body (a circle of radius 0.75 r) lies on the walk mask
    var k = (r || 8) * 0.75, i; if (!walkAt(x, y)) return false;
    for (i = 0; i < 8; i++) if (!walkAt(x + RING[i][0] * k, y + RING[i][1] * k)) return false;
    return true;
  }
  /* walk assist: hold one direction and the hero finds the way. When the way straight ahead is blocked (a winding stair, a bridge bend, the
   * campfire ring), a short search over the walk mask finds the reachable spot that gets furthest in the held direction (within about 200 px
   * of walking) and the hero heads along that route, so the climb round the Elderheart to the lookout is one held key. Pushing into a wall
   * with nowhere further to go still stops. Only the hero is steered, and it reads the painted walk mask, so it follows whatever F2 paints.
   * The search grid is 4 px cells; a cell is open if the hero fits ANYWHERE in it (checked to the pixel near edges), and the route runs through
   * those spots, so a rope bridge or a stair top where the hero only just fits (a strand a pixel wide) still joins up. */
  var ASSIST_LOOK = 16, ASSIST_BUDGET = 50, ASSIST_MIN = 14, TURNS = [15, 30, 45, 60, 75, 80];
  var aGrid = null, aDist = null, aPrev = null, aStamp = null, aGen = 0, aQueue = null, aMemo = null;
  function clearRun(x, y, vx, vy, dist, r) { var n = Math.max(1, Math.ceil(dist / 2)), k; for (k = 1; k <= n; k++) if (!heroOK(x + vx * dist * k / n, y + vy * dist * k / n, r)) return false; return true; }
  function assistOpen() { // per 4 px cell: can the hero stand somewhere in it, and where (the spot nearest its middle). Reads the mask directly (fast);
    if (aGrid) return aGrid; // the drawbridge is left to the step-by-step checks
    var G = Town.grid; if (!G) return null;
    var W = G.walk, ggw = G.gw || GW, gw = Math.ceil(IW / PC), gh = Math.ceil(IH / PC), n = gw * gh, o = new Uint8Array(n), ax = new Float32Array(n), ay = new Float32Array(n), x, y, i, k, q = 6, dq = 0.7 * 6;
    function wk(px, py) { return px >= 0 && py >= 0 && px < IW && py < IH && W[((py / CS) | 0) * ggw + ((px / CS) | 0)] === 1; }
    function fit(px, py) { return wk(px, py) && wk(px + q, py) && wk(px - q, py) && wk(px, py + q) && wk(px, py - q) && wk(px + dq, py + dq) && wk(px - dq, py + dq) && wk(px + dq, py - dq) && wk(px - dq, py - dq); }
    var SUB = []; for (k = 0; k < 16; k++) SUB.push([(k % 4) + 0.5, Math.floor(k / 4) + 0.5]); SUB.sort(function (a, b) { return Math.hypot(a[0] - 2, a[1] - 2) - Math.hypot(b[0] - 2, b[1] - 2); });
    for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) {
      var x0 = x * PC, y0 = y * PC; i = y * gw + x;
      if (!wk(x0 + 0.5, y0 + 0.5) && !wk(x0 + 3.5, y0 + 0.5) && !wk(x0 + 0.5, y0 + 3.5) && !wk(x0 + 3.5, y0 + 3.5)) continue; // no walkable ground in the cell at all
      if (fit(x0 + 2.25, y0 + 2.25)) { o[i] = 1; ax[i] = x0 + 2.25; ay[i] = y0 + 2.25; continue; } // a quarter pixel off the middle, so the body's edge never sits on a mask line
      for (k = 0; k < SUB.length; k++) if (fit(x0 + SUB[k][0], y0 + SUB[k][1])) { o[i] = 1; ax[i] = x0 + SUB[k][0]; ay[i] = y0 + SUB[k][1]; break; }
    }
    return (aGrid = { gw: gw, gh: gh, o: o, ax: ax, ay: ay });
  }
  function assistRoute(x, y, ux, uy) { // spots (one per 4 px cell) from the hero to the best reachable spot in the held direction, or null
    var P = assistOpen(); if (!P) return null; var gw = P.gw, gh = P.gh, o = P.o, AX = P.ax, AY = P.ay, n = gw * gh, cx = Math.floor(x / PC), cy = Math.floor(y / PC), a = -1, rr, dx, dy, bd = 1e9;
    if (!aDist || aDist.length !== n) { aDist = new Int16Array(n); aPrev = new Int32Array(n); aStamp = new Uint32Array(n); aQueue = new Int32Array(n); aGen = 0; }
    for (rr = 0; rr < 3 && a < 0; rr++) for (dy = -rr; dy <= rr; dy++) for (dx = -rr; dx <= rr; dx++) { var X = cx + dx, Y = cy + dy, j = Y * gw + X; if (X >= 0 && Y >= 0 && X < gw && Y < gh && o[j]) { var dd = Math.hypot(AX[j] - x, AY[j] - y); if (dd < bd) { bd = dd; a = j; } } }
    if (a < 0) return null;
    aGen++; var h = 0, t = 0, best = -1, bs = -1e9, gen = aGen, dist = aDist, prev = aPrev, stamp = aStamp, queue = aQueue;
    stamp[a] = gen; dist[a] = 0; prev[a] = -1; queue[t++] = a;
    while (h < t) {
      var c = queue[h++], d = dist[c], prog = (AX[c] - x) * ux + (AY[c] - y) * uy, sc = prog - 0.2 * d * PC;
      if (prog >= ASSIST_MIN && sc > bs) { bs = sc; best = c; }
      if (d >= ASSIST_BUDGET) continue;
      var col = c % gw, row = (c - col) / gw, L = col > 0, R = col < gw - 1, U = row > 0, D = row < gh - 1, oL = L && o[c - 1], oR = R && o[c + 1], oU = U && o[c - gw], oD = D && o[c + gw];
      for (var k = 0; k < 8; k++) { // the four sides, then a diagonal only past at least one open side (no squeezing between two closed corners)
        var m;
        if (k === 0) { if (!oR) continue; m = c + 1; } else if (k === 1) { if (!oL) continue; m = c - 1; } else if (k === 2) { if (!oD) continue; m = c + gw; } else if (k === 3) { if (!oU) continue; m = c - gw; }
        else if (k === 4) { if (!(D && R) || !(oD || oR)) continue; m = c + gw + 1; } else if (k === 5) { if (!(D && L) || !(oD || oL)) continue; m = c + gw - 1; }
        else if (k === 6) { if (!(U && R) || !(oU || oR)) continue; m = c - gw + 1; } else { if (!(U && L) || !(oU || oL)) continue; m = c - gw - 1; }
        if (stamp[m] === gen || !o[m]) continue;
        stamp[m] = gen; dist[m] = d + 1; prev[m] = c; queue[t++] = m;
      }
    }
    if (best < 0) return null;
    var out = []; for (var c2 = best; c2 >= 0; c2 = aPrev[c2]) out.push({ x: AX[c2], y: AY[c2] }); return out.reverse();
  }
  function lands(e, dx, dy, step, r) { return heroOK(e.x + dx * step, e.y + dy * step, r); } // the exact spot a step puts the hero (the same sums as the move itself)
  function alongRoute(e, route, len, r) { // the way to go along a route: toward the furthest spot (up to ~36 px on) in plain reach, else one step
    var i, vx, vy, l, pass;
    for (pass = 0; pass < 2; pass++) for (i = Math.min(route.length - 1, 9); i >= 1; i--) { // first a clear 6 px toward a spot ahead, then just this step
      vx = route[i].x - e.x; vy = route[i].y - e.y; l = Math.hypot(vx, vy); if (l < 2) continue;
      if (clearRun(e.x, e.y, vx / l, vy / l, Math.min(l, pass ? len : Math.max(len, 6)), r) && lands(e, vx / l, vy / l, Math.min(len, l), r)) return { x: vx / l, y: vy / l, step: Math.min(len, l) };
    }
    for (i = 1; i < Math.min(route.length, 3); i++) { // a notch in a jagged stair: a straight step across or down it toward the next spot
      var tx = route[i].x - e.x, ty = route[i].y - e.y, sx = Math.sign(tx) * Math.min(len, Math.abs(tx)), sy = Math.sign(ty) * Math.min(len, Math.abs(ty)), opts = [];
      if (Math.abs(sx) > 0.05 && lands(e, Math.sign(sx), 0, Math.abs(sx), r)) opts.push({ x: Math.sign(sx), y: 0, step: Math.abs(sx) });
      if (Math.abs(sy) > 0.05 && lands(e, 0, Math.sign(sy), Math.abs(sy), r)) opts.push({ x: 0, y: Math.sign(sy), step: Math.abs(sy) });
      if (opts.length) return opts.sort(function (a, b) { return b.step - a.step; })[0];
    }
    for (i = 1; i < Math.min(route.length, 3); i++) { // where the painted shape only touches at a pixel corner (a thin rope bridge), hop the 1-3 px onto the
      vx = route[i].x - e.x; vy = route[i].y - e.y; l = Math.hypot(vx, vy); // next spot: the body fits at both ends, so no wall can lie between
      if (l > 0.3 && l <= 3 && lands(e, vx / l, vy / l, l, r)) return { x: vx / l, y: vy / l, step: l };
    }
    vx = route[0].x - e.x; vy = route[0].y - e.y; l = Math.hypot(vx, vy); // last: onto the route's first spot (a tight neck)
    if (l >= 0.3 && clearRun(e.x, e.y, vx / l, vy / l, Math.min(l, len), r) && lands(e, vx / l, vy / l, Math.min(len, l), r)) return { x: vx / l, y: vy / l, step: Math.min(len, l) };
    return null;
  }
  function walkAssist(e, dx, dy) {
    var s = st(); if (!s || e !== s.player || Town.assist === false || Town.room) return null; Town.assisting = null;
    var len = Math.hypot(dx, dy); if (len < 0.01 || len > 40) return null; // a walking step (not a blink or a knock-back)
    var r = e.r || e.radius || 8, ux = dx / len, uy = dy / len, M = aMemo, same = M && M.ux * ux + M.uy * uy > 0.999;
    if (clearRun(e.x, e.y, ux, uy, Math.max(len, same && M.route ? 40 : ASSIST_LOOK), r)) { aMemo = null; return null; } // the way ahead is open: walk as normal (once following a route, only when it is open well ahead, so it does not flick back and forth)
    if (same && M.stuck && Math.hypot(e.x - M.x, e.y - M.y) < 0.5) return null; // already found there is nowhere further to go from here
    var route = null, reused = false, k;
    if (same && M.route && M.left > 0) for (k = 0; k < Math.min(M.route.length, 14); k++) if (Math.hypot(M.route[k].x - e.x, M.route[k].y - e.y) < 5) { route = M.route.slice(k); reused = true; break; } // reuse the last route for a few frames
    var dir = reused ? alongRoute(e, route, len, r) : null;
    if (!dir) { route = assistRoute(e.x, e.y, ux, uy); reused = false; dir = route ? alongRoute(e, route, len, r) : null; }
    if (!dir) { // no usable route: turn toward whichever side runs on furthest in the held direction
      var best = 0; route = null;
      TURNS.forEach(function (deg) {
        if (dir && deg > 45) return; // a gentle turn that works beats a sharp one
        [1, -1].forEach(function (sg) {
          var an = deg * Math.PI / 180, cx = ux * Math.cos(an) - uy * Math.sin(an) * sg, cy = uy * Math.cos(an) + ux * Math.sin(an) * sg, reach = 0;
          while (reach < 24 && clearRun(e.x + cx * reach, e.y + cy * reach, cx, cy, 2, r)) reach += 2;
          if (reach >= Math.max(4, len) && clearRun(e.x, e.y, cx, cy, len, r) && lands(e, cx, cy, len, r) && reach * Math.cos(an) >= 2 && reach * Math.cos(an) > best) { best = reach * Math.cos(an); dir = { x: cx, y: cy, step: len }; }
        });
      });
    }
    if (!dir) { aMemo = { ux: ux, uy: uy, x: e.x, y: e.y, stuck: true }; return null; }
    aMemo = { ux: ux, uy: uy, route: route, left: reused ? M.left - 1 : 8 };
    e.x = e.x + dir.x * dir.step; e.y = e.y + dir.y * dir.step; Town.assisting = { x: dir.x, y: dir.y, to: route ? route[route.length - 1] : null }; // exactly the spot lands() checked
    return { x: e.x, y: e.y, hitX: false, hitY: false };
  }
  Town.assistRoute = assistRoute;
  function levelAt(x, y) { var G = Town.grid; if (!G || !isFinite(x) || !isFinite(y) || x < 0 || y < 0 || x >= IW || y >= IH) return 0; return G.lvl[((y / CS) | 0) * GW + ((x / CS) | 0)] | 0; }
  Town.walkAt = walkAt; Town.heroOK = heroOK; Town.levelAt = levelAt;
  Town.solidAt = function (tx, ty) { return !walkAt(tx * T + T / 2, ty * T + T / 2); };
  function elevAt() { return 0; } // the picture already holds the height: a hero on a deck is simply drawn where the deck is painted
  Town.elevAt = elevAt;

  /* ---------- people (placeholder sprites until the sprite atlases: a human in chunky 8-bit proportions) ---------- */
  function drawPerson(ctx, sx, sy, t, n) {
    var b = Math.sin(t * 2 + (n.seed || 0)) * 0.8;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(sx, sy + 6, 8, 3, 0, 0, PI2); ctx.fill();
    ctx.fillStyle = '#2a2018'; ctx.fillRect(sx - 5, sy + 1, 4, 5); ctx.fillRect(sx + 1, sy + 1, 4, 5);
    ctx.fillStyle = n.cloak || '#5a4a3a'; ctx.fillRect(sx - 6, sy - 14 + b, 12, 16);
    ctx.fillStyle = '#d8aa84'; ctx.fillRect(sx - 4, sy - 22 + b, 8, 8);
    ctx.fillStyle = n.hair || '#3a2a1a'; ctx.fillRect(sx - 5, sy - 24 + b, 10, 4); ctx.fillStyle = '#1a1210'; ctx.fillRect(sx - 2, sy - 19 + b, 1, 1); ctx.fillRect(sx + 1, sy - 19 + b, 1, 1);
  }
  var FOLK_SCALE = 1.4; // the hero and the townsfolk are drawn this much bigger on the town map, grown from their feet
  function grown(ctx, fx, fy, fn) { ctx.save(); ctx.translate(fx, fy); ctx.scale(FOLK_SCALE, FOLK_SCALE); ctx.translate(-fx, -fy); fn(); ctx.restore(); }
  function drawTag(ctx, sx, sy, dr) { // a door's name and [F] when the hero is at it
    var p = st() && st().player; if (!p || Math.hypot(p.x - dr.x, p.y - dr.y) > 64) return;
    ctx.save(); ctx.font = 'bold 10px Georgia, serif'; ctx.textAlign = 'center'; var s = dr.name + '  [F]', w = ctx.measureText ? ctx.measureText(s).width + 12 : 100;
    ctx.fillStyle = 'rgba(14,10,8,0.82)'; ctx.fillRect(sx - w / 2, sy - 11, w, 17); ctx.fillStyle = '#ffe0a0'; ctx.fillText(s, sx, sy + 1); ctx.restore();
  }
  function drawGate(ctx, cam) { // the south gate: a raised drawbridge across the lane until the guard lowers it
    var a = Town.bridgeAnim, x0 = GATE_X0 - cam.x, w = GATE_X1 - GATE_X0, y = GATE_Y - cam.y, i;
    ctx.fillStyle = '#1a0e08'; ctx.fillRect(x0 - 8, y - 46, 8, 70); ctx.fillRect(x0 + w, y - 46, 8, 70); // the two gate posts
    ctx.fillStyle = 'rgba(255,170,70,0.9)'; ctx.fillRect(x0 - 10, y - 52, 12, 8); ctx.fillRect(x0 + w - 2, y - 52, 12, 8);
    var h = 28 + (IH - GATE_Y - 28) * a, top = y + (1 - a) * 0; // raised: a tall door standing on the lane; lowered: planks laid flat down the lane
    if (a < 1) { ctx.fillStyle = '#4a2e1a'; ctx.fillRect(x0, y - 40 * (1 - a), w, 30 + 10 * a); ctx.fillStyle = '#6a4626'; for (i = 0; i < 8; i++) ctx.fillRect(x0 + 2 + i * w / 8, y - 38 * (1 - a), w / 8 - 4, 26 + 10 * a); }
    if (a > 0) { ctx.fillStyle = '#4a2e1a'; ctx.fillRect(x0, top, w, h * a); ctx.fillStyle = '#6a4626'; for (i = 0; i < 6; i++) ctx.fillRect(x0 + 2, top + 2 + i * (h * a / 6), w - 4, h * a / 6 - 3); }
  }

  /* ---------- the living picture: breathing lamp light and fireflies (all drawn over the backdrop) ---------- */
  var FLIES = []; for (var fi0 = 0; fi0 < 72; fi0++) FLIES.push({ x: 20 + ((fi0 * 1607) % 1630), y: 30 + ((fi0 * 631) % 890), ph: fi0 * 1.7, sp: 0.2 + (fi0 % 5) * 0.06, big: fi0 % 7 === 0 }); // plenty of fireflies, over the trees as well as the plaza
  function drawLife(ctx, cam, t) {
    var i, g, L, sx, sy, fl;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < LAMPS.length; i++) {
      L = LAMPS[i]; sx = L[0] - cam.x; sy = L[1] - cam.y; if (sx < -L[2] || sx > cam.w + L[2] || sy < -L[2] || sy > cam.h + L[2]) continue;
      fl = L[4] * (0.82 + 0.18 * Math.sin(t * 7.3 + i * 2.1) * Math.sin(t * 2.9 + i));
      g = ctx.createRadialGradient(sx, sy, 0, sx, sy, L[2]); g.addColorStop(0, 'rgba(' + L[3] + ',' + (fl * 0.5) + ')'); g.addColorStop(1, 'rgba(' + L[3] + ',0)'); ctx.fillStyle = g; ctx.fillRect(sx - L[2], sy - L[2], L[2] * 2, L[2] * 2);
    }
    for (i = 0; i < FLIES.length; i++) {
      var f = FLIES[i], fx = f.x + Math.sin(t * f.sp + f.ph) * 26 - cam.x, fy = f.y + Math.cos(t * f.sp * 1.3 + f.ph) * 18 - cam.y;
      if (fx < -4 || fx > cam.w + 4 || fy < -4 || fy > cam.h + 4) continue;
      var fa = Math.max(0, Math.sin(t * 2.2 + f.ph)); ctx.fillStyle = 'rgba(255,230,140,' + (0.2 + 0.6 * fa) + ')'; ctx.fillRect(Math.round(fx), Math.round(fy), 2, 2);
      if (f.big || fa > 0.8) { var fg = ctx.createRadialGradient(fx + 1, fy + 1, 0, fx + 1, fy + 1, 7); fg.addColorStop(0, 'rgba(220,255,120,' + 0.35 * fa + ')'); fg.addColorStop(1, 'rgba(220,255,120,0)'); ctx.fillStyle = fg; ctx.fillRect(fx - 6, fy - 6, 14, 14); } // a soft halo when it lights up
    }
    ctx.restore();
  }
  /* ---------- scenes: a painted picture the hero walks on (the town, and every shop interior that has a picture) ----------
   * A scene is drawn at s world px per picture px (the town 1, the shop interiors 0.5 so the hero is the right size for the furniture).
   * walk mask: 4 world px cells (walkable + floor 0..3). Foreground mask: one cell per PICTURE pixel, marking railings and the like the hero walks BEHIND. */
  var TS = null, occTimer = 0;
  function makeScene(o) {
    var s = o.s || 1, sc = { id: o.id, iw: o.iw, ih: o.ih, s: s, W: o.iw * s, H: o.ih * s, cs: CS, occluders: [], img: null, layoutUrl: o.layout || null, draftKey: o.draft || null };
    sc.gw = Math.ceil(sc.W / CS); sc.gh = Math.ceil(sc.H / CS); sc.fw = o.iw; sc.fh = o.ih;
    sc.grid = o.grid || polyGrid(sc, o.floors || []);
    sc.base = { walk: Uint8Array.from(sc.grid.walk), lvl: Uint8Array.from(sc.grid.lvl) }; sc.front = new Uint8Array(sc.fw * sc.fh);
    if (o.image && root.Image && root.document) { sc.img = new root.Image(); sc.img.onload = function () { rebuildOccluders(sc); }; sc.img.src = o.image; }
    return sc;
  }
  function polyGrid(sc, floors) { // the starting walkable floor of a picture room: polygons in picture px
    var walk = new Uint8Array(sc.gw * sc.gh), x, y;
    for (y = 0; y < sc.gh; y++) for (x = 0; x < sc.gw; x++) { var px = (x * CS + CS / 2) / sc.s, py = (y * CS + CS / 2) / sc.s; for (var k = 0; k < floors.length; k++) if (inPoly(px, py, floors[k])) { walk[y * sc.gw + x] = 1; break; } }
    return { cs: CS, gw: sc.gw, gh: sc.gh, walk: walk, lvl: new Uint8Array(sc.gw * sc.gh), flight: new Uint8Array(sc.gw * sc.gh) };
  }
  function sceneWalk(sc, x, y) { if (!sc || !isFinite(x) || !isFinite(y) || x < 0 || y < 0 || x >= sc.W || y >= sc.H) return false; return sc.grid.walk[((y / CS) | 0) * sc.gw + ((x / CS) | 0)] === 1; }
  function sceneHeroOK(sc, x, y, r) { var k = (r || 8) * 0.75, i; if (!sceneWalk(sc, x, y)) return false; for (i = 0; i < 8; i++) if (!sceneWalk(sc, x + RING[i][0] * k, y + RING[i][1] * k)) return false; return true; }
  Town.makeScene = makeScene; Town.sceneWalk = sceneWalk; Town.sceneHeroOK = sceneHeroOK;

  function drawBackdrop(ctx, cam, sc, bg) {
    var x = Math.round(cam.x), y = Math.round(cam.y), im = sc.img;
    ctx.fillStyle = bg || '#0a1812'; ctx.fillRect(0, 0, cam.w + 2, cam.h + 2);
    if (im && im.complete && im.naturalWidth) { var sm = ctx.imageSmoothingEnabled; if (Town.editor.on) ctx.imageSmoothingEnabled = false; ctx.drawImage(im, -x, -y, sc.W, sc.H); ctx.imageSmoothingEnabled = sm; } // crisp pixels while painting
  }
  Town.drawBackdrop = drawBackdrop;
  function drawDebug(ctx, cam, sc) { // Town.debug = true tints everything the hero can stand on (blue ground, green lower, amber upper, pink summit) and the rails red
    sc = sc || TS; var G = sc.grid, gw = sc.gw, gh = sc.gh, s = sc.s, cols = ['rgba(60,140,255,0.35)', 'rgba(60,220,120,0.4)', 'rgba(255,190,60,0.4)', 'rgba(255,90,200,0.45)'], x, y, i;
    for (y = Math.max(0, Math.floor(cam.y / CS)); y < Math.min(gh, Math.ceil((cam.y + cam.h) / CS)); y++) for (x = Math.max(0, Math.floor(cam.x / CS)); x < Math.min(gw, Math.ceil((cam.x + cam.w) / CS)); x++) { i = y * gw + x; if (!G.walk[i]) continue; ctx.fillStyle = cols[G.lvl[i]]; ctx.fillRect(x * CS - cam.x, y * CS - cam.y, CS, CS); }
    ctx.fillStyle = 'rgba(255,60,60,0.45)'; var F = sc.front, fw = sc.fw, fx0 = Math.max(0, Math.floor(cam.x / s)), fx1 = Math.min(fw, Math.ceil((cam.x + cam.w) / s)), fy0 = Math.max(0, Math.floor(cam.y / s)), fy1 = Math.min(sc.fh, Math.ceil((cam.y + cam.h) / s));
    for (y = fy0; y < fy1; y++) for (x = fx0; x < fx1; x++) if (F[y * fw + x]) { var x0 = x; while (x + 1 < fx1 && F[y * fw + x + 1]) x++; ctx.fillRect(x0 * s - cam.x, y * s - cam.y, (x - x0 + 1) * s, s); }
    if (sc === TS) BUILDINGS.forEach(function (b) { ctx.fillStyle = '#fff'; ctx.fillRect(b.door[0] - 3 - cam.x, b.door[1] - 3 - cam.y, 6, 6); });
    if (Town.editor.on && Town.editor.tool === 'things') { drawThings(ctx, cam, sc); return; }
    if (Town.editor.on && Town.editor.cursor) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(Town.editor.cursor.x - cam.x, Town.editor.cursor.y - cam.y, Math.max(0.5, Town.editor.size * s), 0, PI2); ctx.stroke(); }
  }
  Town.drawDebug = drawDebug;
  var THING_COL = { fire: '#ff8a3a', water: '#6ad0ff', wheel: '#e0b070', pad: '#7ee07a', smoke: '#d0d0d8', eyes: '#ffe04a', point: '#ffffff' };
  function pxPerWorld(cam) { var cv = root.document && root.document.getElementById('game'); return cv ? cv.getBoundingClientRect().width / cam.w : 2; }
  function drawThings(ctx, cam, sc) { // the Move-things handles: a ring per thing, its name beside it
    if (sc !== TS || !CC.TownLife) return; var k = 1 / pxPerWorld(cam), H = CC.TownLife.handles(), hov = ED.thingHover;
    ctx.save(); ctx.font = 'bold ' + (11 * k) + 'px Georgia, serif'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3 * k;
    H.forEach(function (h) { var x = h.x - cam.x, y = h.y - cam.y, r = (h.label === (ED.dragThing && ED.dragThing.label) || h.label === hov ? 12 : 9) * k; ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(x, y, r + k, 0, PI2); ctx.fill(); ctx.strokeStyle = THING_COL[h.kind] || '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, PI2); ctx.stroke(); ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(x - 1.5 * k, y - 1.5 * k, 3 * k, 3 * k);
      if (true) { var tw = ctx.measureText(h.label).width; ctx.fillStyle = 'rgba(10,8,14,0.8)'; ctx.fillRect(x + r + 3 * k, y - 7 * k, tw + 6 * k, 14 * k); ctx.fillStyle = '#fff'; ctx.fillText(h.label, x + r + 6 * k, y); } });
    ctx.restore();
  }
  function thingAt(w) { if (!CC.TownLife || Town.room) return null; var cam = Town.lastCam, lim = 16 / pxPerWorld(cam), best = null, bd = lim; CC.TownLife.handles().forEach(function (h) { var d = Math.hypot(h.x - w.x, h.y - w.y); if (d < bd) { bd = d; best = h; } }); return best; }

  /* ---------- the paintable layout: walk / obstacle edits and the foreground (draw-over-hero) mask ----------
   * Press F2 in town or inside a shop with a picture (or run CC.Town.edit()) for the painter. Edits are stored as a small file applied over the starting layout:
   * the town in assets/town/town_layout.json, a shop in assets/town/interiors/<shop>_layout.json.
   * File format: { v: 1, fs: 1, walk: [[row, x0, x1, walkable 0/1, floor 0..3], ...] (4 world px cells), front: [[row, x0, x1], ...] (picture px) } */
  function applyLayout(j, sc) {
    sc = sc || TS; var G = sc && sc.grid, F = sc && sc.front, gw = sc && sc.gw, x; if (!j || !G || !F) return false;
    if (sc !== TS && +j.heroScale > 0) sc.heroScale = Math.max(0.3, Math.min(4, +j.heroScale)); // a shop's saved hero size (the F2 slider)
    (j.walk || []).forEach(function (r) { for (x = r[1]; x <= r[2]; x++) if (r[0] >= 0 && r[0] < sc.gh && x >= 0 && x < gw) { G.walk[r[0] * gw + x] = r[3] ? 1 : 0; G.lvl[r[0] * gw + x] = r[4] & 3; } });
    var k = (j.fs || 2) / FS, a, b; // files saved with a coarser foreground grid are scaled up to the current one
    (j.front || []).forEach(function (r) { for (b = 0; b < k; b++) for (x = r[1] * k; x <= r[2] * k + k - 1; x++) { a = r[0] * k + b; if (a >= 0 && a < sc.fh && x >= 0 && x < sc.fw) F[a * sc.fw + x] = 1; } });
    if (sc === TS) { pathGrid = null; aGrid = null; aMemo = null; } // the folk's paths and the walk assist follow the new mask
    return true;
  }
  function exportLayout(sc) {
    sc = sc || TS; var G = sc.grid, B = sc.base, F = sc.front, gw = sc.gw, fw = sc.fw, out = { v: 1, fs: FS, walk: [], front: [] }, y, x, i, x0;
    function changed(k) { return G.walk[k] !== B.walk[k] || (G.walk[k] && G.lvl[k] !== B.lvl[k]); }
    for (y = 0; y < sc.gh; y++) for (x = 0; x < gw;) {
      i = y * gw + x; if (!changed(i)) { x++; continue; }
      x0 = x; while (x + 1 < gw && changed(y * gw + x + 1) && G.walk[y * gw + x + 1] === G.walk[i] && G.lvl[y * gw + x + 1] === G.lvl[i]) x++;
      out.walk.push([y, x0, x, G.walk[i], G.lvl[i]]); x++;
    }
    for (y = 0; y < sc.fh; y++) for (x = 0; x < fw;) { if (!F[y * fw + x]) { x++; continue; } x0 = x; while (x + 1 < fw && F[y * fw + x + 1]) x++; out.front.push([y, x0, x]); x++; }
    if (sc !== TS && sc.heroScale) out.heroScale = Math.round(sc.heroScale * 100) / 100;
    return out;
  }
  function rebuildOccluders(sc) { // every connected painted foreground piece becomes a cut-out of the picture, drawn over the hero while the hero is behind it
    sc = sc || TS; if (!sc) return; var F = sc.front, FWs = sc.fw, FHs = sc.fh, s = sc.s, IMGs = sc.img, occ = [], lab, n = 0, x, y, i, c, cx, cy, dx, dy, nx, ny, j, stack, x0, y0, x1, y1, bw, bh, cv, q, m, mq, xx;
    sc.occluders = occ; if (sc === TS) Town.occluders = occ;
    if (!F || !root.document || !IMGs || !IMGs.complete || !IMGs.naturalWidth) return;
    lab = new Int32Array(FWs * FHs);
    for (y = 0; y < FHs; y++) for (x = 0; x < FWs; x++) {
      i = y * FWs + x; if (!F[i] || lab[i]) continue; n++; stack = [i]; lab[i] = n; x0 = x1 = x; y0 = y1 = y;
      while (stack.length) {
        c = stack.pop(); cx = c % FWs; cy = (c / FWs) | 0; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
        for (dy = -2; dy <= 2; dy++) for (dx = -2; dx <= 2; dx++) { nx = cx + dx; ny = cy + dy; if (nx < 0 || ny < 0 || nx >= FWs || ny >= FHs) continue; j = ny * FWs + nx; if (F[j] && !lab[j]) { lab[j] = n; stack.push(j); } }
      }
      // no extra canvases (phones, iPhones above all, run out of canvas memory and then fail silently): the piece is a clip shape of picture-pixel runs,
      // drawn straight from the picture. Runs on rows next to each other with the same span are merged into one rectangle.
      bw = x1 - x0 + 1; bh = y1 - y0 + 1; var rects = [], open = {}, nextOpen, key;
      for (cy = y0; cy <= y1; cy++) { nextOpen = {}; for (cx = x0; cx <= x1;) { if (lab[cy * FWs + cx] !== n) { cx++; continue; } xx = cx; while (cx + 1 <= x1 && lab[cy * FWs + cx + 1] === n) cx++; key = xx + ',' + cx; if (open[key]) { open[key][3]++; nextOpen[key] = open[key]; } else { nextOpen[key] = [xx - x0, cy - y0, cx - xx + 1, 1]; rects.push(nextOpen[key]); } cx++; } open = nextOpen; }
      cv = root.Path2D ? new root.Path2D() : null; if (cv) rects.forEach(function (r) { cv.rect(r[0], r[1], r[2], r[3]); });
      occ.push({ x: x0 * s, y: y0 * s, w: bw * s, h: bh * s, base: (y1 + 1) * s, sx: x0, sy: y0, sw: bw, sh: bh, path: cv, rects: rects, img: IMGs });
    }
  }
  function occluderItems(ctx, cam, sc, items) { // the scene's rails, ready to be depth-sorted with the people
    (sc.occluders || []).forEach(function (oc) {
      if (oc.x > cam.x + cam.w || oc.x + oc.w < cam.x || oc.y > cam.y + cam.h || oc.y + oc.h < cam.y) return;
      items.push({ y: oc.base, fn: function () {
        var dx = Math.round(oc.x - cam.x), dy = Math.round(oc.y - cam.y), k = oc.w / oc.sw, i, r;
        ctx.save(); ctx.translate(dx, dy); ctx.scale(k, k);
        if (oc.path) { ctx.clip(oc.path); ctx.drawImage(oc.img, oc.sx, oc.sy, oc.sw, oc.sh, 0, 0, oc.sw, oc.sh); }
        else for (i = 0; i < oc.rects.length; i++) { r = oc.rects[i]; ctx.drawImage(oc.img, oc.sx + r[0], oc.sy + r[1], r[2], r[3], r[0], r[1], r[2], r[3]); }
        ctx.restore();
      } });
    });
  }
  Town.occluderItems = occluderItems;
  function loadLayout(sc) { // the saved file first, then any unsaved local draft from the painter
    sc = sc || TS;
    function after() { try { var d = sc.draftKey && root.localStorage && root.localStorage.getItem(sc.draftKey); if (d) applyLayout(JSON.parse(d), sc); } catch (e) { /* no draft */ } rebuildOccluders(sc); }
    if (root.fetch && root.document && sc.layoutUrl) root.fetch(sc.layoutUrl + '?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { applyLayout(j, sc); after(); }, after);
  }
  Town.frontW = FW; Town.applyLayout = applyLayout; Town.exportLayout = exportLayout; Town.rebuildOccluders = rebuildOccluders; Town.loadLayout = loadLayout;

  var ED = Town.editor = { on: false, tool: 'walk', lvl: 0, size: 14, undo: [], stroke: null, cursor: null, last: null, el: null, msg: '', painting: null };
  function edScene() { return Town.room ? Town.room.scene || null : TS; } // the painter paints whatever you are standing in
  Town.editScene = edScene;
  function edSave(sc) { sc = sc || edScene(); try { if (sc && sc.draftKey) root.localStorage.setItem(sc.draftKey, JSON.stringify(exportLayout(sc))); } catch (e) { /* storage blocked */ } }
  function edWorld(e) { var cam = Town.lastCam, cv = root.document.getElementById('game'), r = cv.getBoundingClientRect(); return { x: cam.x + (e.clientX - r.left) / r.width * cam.w, y: cam.y + (e.clientY - r.top) / r.height * cam.h }; }
  function edPaint(wx, wy, tool) {
    var S = ED.stroke, sc = S.sc, G = sc.grid, F = sc.front, gw = sc.gw, gh = sc.gh, fw = sc.fw, s = sc.s, R = ED.size * s, x, y, i, v; // the brush is measured in picture pixels
    if (tool === 'walk' || tool === 'block') {
      for (y = Math.max(0, Math.floor((wy - R) / CS)); y <= Math.min(gh - 1, Math.floor((wy + R) / CS)); y++) for (x = Math.max(0, Math.floor((wx - R) / CS)); x <= Math.min(gw - 1, Math.floor((wx + R) / CS)); x++) {
        if (Math.hypot(x * CS + CS / 2 - wx, y * CS + CS / 2 - wy) > R && !(x === Math.floor(wx / CS) && y === Math.floor(wy / CS))) continue; /* the cell under the cursor always counts, so a 1 px brush paints */ i = y * gw + x; v = tool === 'walk' ? 1 : 0;
        if (!S.walk.has(i)) S.walk.set(i, [G.walk[i], G.lvl[i]]); G.walk[i] = v; if (v) G.lvl[i] = ED.lvl; G.flight[i] = 0;
      }
      if (sc === TS) { pathGrid = null; aGrid = null; aMemo = null; }
    } else {
      var ix = wx / s, iy = wy / s, r = ED.size;
      for (y = Math.max(0, Math.floor(iy - r)); y <= Math.min(sc.fh - 1, Math.floor(iy + r)); y++) for (x = Math.max(0, Math.floor(ix - r)); x <= Math.min(fw - 1, Math.floor(ix + r)); x++) {
        if (Math.hypot(x + 0.5 - ix, y + 0.5 - iy) > r && !(x === Math.floor(ix) && y === Math.floor(iy))) continue; i = y * fw + x; v = tool === 'front' ? 1 : 0;
        if (!S.front.has(i)) S.front.set(i, F[i]); F[i] = v;
      }
    }
  }
  function edStroke(a, b, tool) { var d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(d / 1.5)), k; for (k = 1; k <= n; k++) edPaint(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n, tool); }
  function edUndo() {
    var sc = edScene(), u, k; if (!sc) return;
    for (k = ED.undo.length - 1; k >= 0; k--) if (ED.undo[k].sc === sc) break; if (k < 0) return; u = ED.undo.splice(k, 1)[0]; // only this scene's strokes
    u.walk.forEach(function (v, i) { sc.grid.walk[i] = v[0]; sc.grid.lvl[i] = v[1]; }); u.front.forEach(function (v, i) { sc.front[i] = v; });
    if (sc === TS) { pathGrid = null; aGrid = null; aMemo = null; }
    rebuildOccluders(sc); edSave(sc); edUi();
  }
  function edNudge(dir) { var s0 = ED.size, step = s0 + (dir > 0 ? 0 : -1) < 8 ? 1 : s0 + (dir > 0 ? 0 : -1) < 20 ? 2 : 4; ED.size = Math.max(1, Math.min(60, s0 + dir * step)); edUi(); } // fine steps for tiny ropes, bigger ones for floors
  function edZoom(f) { if (CC.setZoom && CC.getZoomTarget) CC.setZoom(CC.getZoomTarget() * f); }
  function edFile(sc) { return sc.id === 'town' ? 'assets/town/town_layout.json' : 'assets/town/interiors/' + sc.id + '_layout.json'; }
  function edUi() {
    var el = ED.el, b, k, on, sc = edScene(); if (!el) return; b = el.querySelectorAll('button[data-tool],button[data-lvl]');
    for (k = 0; k < b.length; k++) { on = b[k].dataset.tool ? b[k].dataset.tool === ED.tool : (+b[k].dataset.lvl === ED.lvl && ED.tool === 'walk'); b[k].style.background = on ? '#8a5a1e' : '#2c2236'; b[k].style.outline = on ? '2px solid #ffd27a' : 'none'; }
    var sz = el.querySelector('[data-size]'); if (sz) { sz.value = ED.size; el.querySelector('[data-sizetxt]').textContent = ED.size + ' px'; }
    var hrow = el.querySelector('[data-herorow]'); if (hrow) { var inRoom = !!(Town.room && Town.room.scene); hrow.style.display = inRoom ? 'block' : 'none'; if (inRoom) { var hv = Town.room.heroScale || 1; el.querySelector('[data-hero]').value = hv; el.querySelector('[data-herotxt]').textContent = 'x' + hv.toFixed(2); } }
    var where = el.querySelector('[data-where]'); if (where) where.textContent = sc ? (sc.id === 'town' ? 'Painting: the town' : 'Painting: ' + (Town.room && Town.room.name || sc.id) + ' (inside)') : 'This room has no picture yet - nothing to paint';
    el.querySelector('[data-msg]').textContent = ED.msg || ('tool: ' + ED.tool + ' - brush ' + ED.size + ' px' + (ED.tool === 'walk' ? ' - floor ' + ED.lvl : '') + (ED.tool === 'things' ? ' - drag the rings to move the fire, waterfalls, wheel, lily pads, chimney smoke and eyes' : ' - wheel = brush size, Ctrl+wheel or = / - zooms (up to 40x) - right-click paints the opposite'));
  }
  function edSend() {
    var sc = edScene(); if (!sc) return; var j = exportLayout(sc); if (sc.id !== 'town') j.room = sc.id;
    ED.msg = 'saving...'; edUi();
    if (sc === TS && CC.TownLife) root.fetch('/api/town-life', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(CC.TownLife.exportCfg()) }).then(function (r) { if (r.ok) CC.TownLife.clearDraft(); }, function () { /* reported below */ });
    root.fetch('/api/town-layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(j) }).then(function (r) { if (!r.ok) throw new Error(r.status); try { root.localStorage.removeItem(sc.draftKey); } catch (e) { /* ok */ } ED.msg = 'saved to ' + edFile(sc); edUi(); }, function () { ED.msg = 'could not save (is the dev server running on this PC?) - use Download'; edUi(); });
  }
  function edBuildUi() {
    var d = root.document, el = d.createElement('div'), m;
    function btn(label, attrs, fn) { var b = d.createElement('button'); b.textContent = label; b.style.cssText = 'font:600 12px Georgia,serif;color:#f5e9d4;background:#2c2236;border:1px solid #6b5a82;border-radius:5px;padding:5px 9px;margin:2px;cursor:pointer'; Object.keys(attrs || {}).forEach(function (k) { b.dataset[k] = attrs[k]; }); b.onclick = function () { ED.msg = ''; fn(); edUi(); }; el.appendChild(b); return b; }
    el.style.cssText = 'position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:99999;background:rgba(14,10,20,.92);border:1px solid #6b5a82;border-radius:8px;padding:5px 8px;max-width:96vw;text-align:center;font-family:Georgia,serif;color:#f5e9d4';
    m = d.createElement('div'); m.dataset.where = '1'; m.style.cssText = 'font-size:12px;font-weight:700;color:#ffd27a;margin-bottom:2px'; el.appendChild(m);
    btn('1 Walkable', { tool: 'walk' }, function () { ED.tool = 'walk'; }); btn('2 Obstacle', { tool: 'block' }, function () { ED.tool = 'block'; });
    btn('3 Rail (hero behind)', { tool: 'front' }, function () { ED.tool = 'front'; }); btn('4 Erase rail', { tool: 'unfront' }, function () { ED.tool = 'unfront'; }); btn('5 Move hero', { tool: 'move' }, function () { ED.tool = 'move'; }); btn('6 Move things', { tool: 'things' }, function () { ED.tool = 'things'; });
    [0, 1, 2, 3].forEach(function (l) { btn('Floor ' + l, { lvl: l }, function () { ED.lvl = l; ED.tool = 'walk'; }); });
    btn('Brush -  [', {}, function () { edNudge(-1); });
    var sl = d.createElement('span'); sl.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin:2px 6px;font-size:12px;vertical-align:middle';
    sl.innerHTML = '<input data-size type="range" min="1" max="60" step="1" style="width:150px;accent-color:#d9a24a;cursor:pointer"><b data-sizetxt style="min-width:38px;text-align:left"></b>';
    el.appendChild(sl); sl.querySelector('[data-size]').oninput = function () { ED.size = +this.value; ED.msg = ''; edUi(); };
    btn('Brush +  ]', {}, function () { edNudge(1); }); btn('Zoom - (-)', {}, function () { edZoom(1 / 1.4); }); btn('Zoom + (=)', {}, function () { edZoom(1.4); }); btn('Undo (Z)', {}, edUndo);
    btn('Save to project', {}, edSend);
    btn('Download', {}, function () { var sc = edScene(); if (!sc) return; var j = exportLayout(sc); if (sc.id !== 'town') j.room = sc.id; var a = d.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j)], { type: 'application/json' })); a.download = edFile(sc).split('/').pop(); a.click(); });
    btn('Reset all edits', {}, function () { var sc = edScene(); if (!sc || !root.confirm('Throw away every painted change ' + (sc.id === 'town' ? 'in the town' : 'in this room') + ' and go back to the starting layout?')) return; sc.grid.walk.set(sc.base.walk); sc.grid.lvl.set(sc.base.lvl); sc.front.fill(0); ED.undo = ED.undo.filter(function (u) { return u.sc !== sc; }); rebuildOccluders(sc); edSave(sc); });
    btn('Close (F2)', {}, function () { Town.edit(false); });
    // inside a shop: how big the hero (and the people in there) are drawn in this room, saved with the room's layout
    var hr = d.createElement('div'); hr.dataset.herorow = '1'; hr.style.cssText = 'font-size:12px;margin-top:3px';
    hr.innerHTML = '<span style="color:#ffd27a;font-weight:700">Hero size in this room</span> <input data-hero type="range" min="0.5" max="3" step="0.05" style="width:180px;vertical-align:middle;accent-color:#d9a24a;cursor:pointer"> <b data-herotxt style="display:inline-block;min-width:44px"></b> ';
    var hb = d.createElement('button'); hb.textContent = 'Save hero size'; hb.style.cssText = 'font:600 12px Georgia,serif;color:#f5e9d4;background:#3a5a2a;border:1px solid #7a9a5a;border-radius:5px;padding:4px 9px;cursor:pointer';
    hb.onclick = function () { ED.msg = ''; edSend(); };
    hr.appendChild(hb); el.appendChild(hr);
    hr.querySelector('[data-hero]').oninput = function () { var sc = edScene(); if (!sc || !Town.room) return; sc.heroScale = +this.value; edSave(sc); ED.msg = 'hero size x' + (+this.value).toFixed(2) + ' (not saved yet: Save hero size)'; edUi(); };
    m = d.createElement('div'); m.dataset.msg = '1'; m.style.cssText = 'font-size:11px;color:#c9b8e0;margin-top:2px'; el.appendChild(m); d.body.appendChild(el); ED.el = el; edUi();
  }
  function edOnDown(e) {
    var cv = root.document.getElementById('game'), w, tool, sc; if (!ED.on || e.target !== cv) return; e.preventDefault(); e.stopPropagation();
    w = edWorld(e); tool = ED.tool; if (e.button === 2) tool = { walk: 'block', block: 'walk', front: 'unfront', unfront: 'front' }[tool] || tool;
    if (tool === 'move') { var p = st() && st().player; if (p) { p.x = w.x; p.y = w.y; } return; }
    if (tool === 'things') { ED.dragThing = thingAt(w); if (ED.dragThing) { ED.dragOff = { x: ED.dragThing.x - w.x, y: ED.dragThing.y - w.y }; ED.msg = 'moving ' + ED.dragThing.label; } else ED.msg = Town.room ? 'Move things works in the town (leave the shop)' : 'grab a ring: fire, waterfall bends, the wheel, lily pads, chimneys, eyes'; edUi(); return; }
    sc = edScene(); if (!sc) return;
    ED.painting = tool; ED.stroke = { sc: sc, walk: new Map(), front: new Map() }; ED.last = w; edPaint(w.x, w.y, tool);
  }
  function edOnMove(e) { var cv = root.document.getElementById('game'), w; if (!ED.on || e.target !== cv) return; w = edWorld(e); ED.cursor = w;
    if (ED.tool === 'things') { if (ED.dragThing) { e.preventDefault(); e.stopPropagation(); ED.dragThing.set(w.x + ED.dragOff.x, w.y + ED.dragOff.y); ED.dragThing.x = w.x + ED.dragOff.x; ED.dragThing.y = w.y + ED.dragOff.y; } else { var hv = thingAt(w); ED.thingHover = hv && hv.label; } return; } if (ED.painting) { e.preventDefault(); e.stopPropagation(); edStroke(ED.last, w, ED.painting); ED.last = w; } }
  function edOnUp(e) {
    if (ED.on && ED.dragThing) { e.stopPropagation(); ED.msg = 'moved ' + ED.dragThing.label + ' to ' + Math.round(ED.dragThing.x) + ', ' + Math.round(ED.dragThing.y) + ' (Save to project keeps it)'; ED.dragThing = null; if (CC.TownLife) CC.TownLife.saveDraft(); edUi(); return; }
    if (!ED.on || !ED.painting) return; e.stopPropagation(); var sc = ED.stroke.sc; ED.painting = null; ED.undo.push(ED.stroke); if (ED.undo.length > 120) ED.undo.shift(); ED.stroke = null;
    clearTimeout(occTimer); occTimer = setTimeout(function () { rebuildOccluders(sc); }, 120); edSave(sc);
  }
  function edOnKey(e) {
    var k;
    if (e.code === 'F2') { e.preventDefault(); e.stopPropagation(); Town.edit(!ED.on); return; }
    if (!ED.on) return; k = { Digit1: 'walk', Digit2: 'block', Digit3: 'front', Digit4: 'unfront', Digit5: 'move', Digit6: 'things' }[e.code];
    if (k) { ED.tool = k; edUi(); e.stopPropagation(); e.preventDefault(); } else if (e.code === 'KeyZ' && !e.ctrlKey) { edUndo(); e.stopPropagation(); } else if (e.code === 'Equal' || e.code === 'NumpadAdd') { edZoom(1.4); e.stopPropagation(); } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { edZoom(1 / 1.4); e.stopPropagation(); } else if (e.code === 'BracketLeft') edNudge(-1); else if (e.code === 'BracketRight') edNudge(1);
  }
  Town.edit = function (on) { // open / close the painter (in town or inside a shop that has a picture, in a browser)
    if (!root.document) return false; if (on === undefined) on = !ED.on; Town.load();
    if (on && !(st() && st().area === 'town')) return false;
    if (on && !edScene()) { say('This room has no picture yet, so there is nothing to paint here.'); return false; }
    ED.on = !!on; Town.debug = ED.on; if (ED.on && !ED.el) edBuildUi(); if (ED.el) ED.el.style.display = ED.on ? 'block' : 'none';
    if (!ED.on) { ED.painting = null; ED.stroke = null; if (edScene()) rebuildOccluders(edScene()); if (CC.setZoom && CC.getZoomTarget && CC.zoomRange) CC.setZoom(Math.min(CC.getZoomTarget(), CC.zoomRange[1])); } edUi(); return ED.on;
  };
  Town.edUi = edUi;
  function edOnWheel(e) { // the mouse wheel over the town sizes the brush while the painter is open (instead of zooming); hold Ctrl to zoom as usual
    var cv = root.document.getElementById('game'); if (!ED.on || e.target !== cv || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); edNudge(e.deltaY < 0 ? 1 : -1);
  }
  if (root.addEventListener) root.addEventListener('wheel', edOnWheel, { capture: true, passive: false });
  if (root.addEventListener) { root.addEventListener('pointerdown', edOnDown, true); root.addEventListener('pointermove', edOnMove, true); root.addEventListener('pointerup', edOnUp, true); root.addEventListener('pointercancel', edOnUp, true); root.addEventListener('keydown', edOnKey, true); }

  /* ---------- build ---------- */
  function build() {
    var N = TW * TH, kind = new Uint8Array(N), tiles = new Uint8Array(N), npcs = [], doors = [];
    TS = makeScene({ id: 'town', iw: IW, ih: IH, s: 1, image: Town.geom.IMAGE, layout: Town.geom.LAYOUT, draft: 'emberdeep-town-layout', grid: buildGrid() });
    Town.scene = TS; Town.grid = TS.grid; Town.base = TS.base; Town.front = TS.front; Town.occluders = TS.occluders;
    loadLayout(TS);
    BUILDINGS.forEach(function (b) {
      var dr = { id: b.id, name: b.name, tx: Math.floor(b.door[0] / T), ty: Math.floor(b.door[1] / T), level: b.level, x: b.door[0], y: b.door[1] }; doors.push(dr);
      // the keeper works inside the shop (town_interiors.js), behind the counter
    });
    // Sister Alder (the Egg Quest giver) keeps the nest from the end of the balcony left of the Magic Shop, clear of the plaza portal;
    // the gate guard keeps the south lane: both are canon and stay
    // classId: their painted sheet (heroart.js); wander: how far they stroll from home; speed above 100 runs
    var alder = { x: 1044, y: 366, name: 'Sister Alder', cloak: '#d8d0c0', hair: '#6a4a2a', folk: 'healer', lvl: 1, seed: 1.1, classId: 'npc_maid', wander: 0, speed: 30 };
    var pip = { x: 860, y: 424, name: 'Finn', cloak: '#3a5a34', hair: '#5a3a1a', folk: 'pip', lvl: 1, seed: 2.2, classId: 'npc_scout', wander: 70, speed: 46, runs: true };
    // two spear guards flank the south gate and stand their post (F by either lowers the drawbridge)
    var guard = { x: 828, y: 898, name: 'Gate Guard', guard: true, still: true, lvl: 0, seed: 0.4, classId: 'npc_guard', face: 'down' };
    var guard2 = { x: 912, y: 898, name: 'Gate Guard', guard: true, still: true, lvl: 0, seed: 1.7, classId: 'npc_guard', face: 'down' };
    var brann = { x: 1000, y: 680, name: 'Elder Brann', folk: 'elder', lvl: 0, seed: 3.3, classId: 'npc_elder', wander: 34, speed: 22 };
    var odo = { x: 1150, y: 680, name: 'Odo the Barkeep', folk: 'barkeep', lvl: 0, seed: 4.4, classId: 'npc_barkeep', wander: 36, speed: 32 };
    var wren = { x: 547, y: 545, name: 'Wren the Peddler', folk: 'peddler', lvl: 1, seed: 5.5, classId: 'npc_peddler', wander: 50, speed: 30 };
    var tam = { x: 900, y: 840, name: 'Tam', folk: 'farmhand', lvl: 0, seed: 6.6, classId: 'npc_farmhand', wander: 95, speed: 38 };
    // routines: the stops each one walks between (found on the walk mask, so they take the stairs and bridges); door: they go inside for a while
    alder.route = [{ x: 1044, y: 366, pose: 'interact', dur: 9 }, { x: 1008, y: 367, dur: 4 }]; // leaning out over the rail to the nest, then a few steps back along the balcony
    pip.route = [{ x: 860, y: 424, dur: 6 }, { door: 'magic', dur: 9 }, { x: 1150, y: 560, pose: 'interact', dur: 4 }, { door: 'goods', dur: 7 }, { x: 640, y: 520, dur: 3 }, { door: 'inn', dur: 10 }];
    brann.route = [{ x: 1000, y: 680, dur: 9 }, { x: 960, y: 760, pose: 'interact', dur: 5 }, { door: 'pub', dur: 16 }, { x: 1080, y: 640, pose: 'talk', dur: 4 }];
    odo.route = [{ x: 1150, y: 680, pose: 'interact', dur: 6 }, { door: 'pub', dur: 12 }, { x: 1120, y: 760, dur: 4 }, { door: 'restaurant', dur: 10 }, { x: 760, y: 790, dur: 4 }];
    wren.route = [{ x: 547, y: 545, pose: 'interact', dur: 8 }, { door: 'goods', dur: 10 }, { door: 'blacksmith', dur: 8 }, { x: 900, y: 560, dur: 4 }, { door: 'apothecary', dur: 9 }, { door: 'magic', dur: 7 }];
    tam.route = [{ x: 900, y: 840, pose: 'interact', dur: 6 }, { x: 640, y: 800, dur: 3 }, { door: 'restaurant', dur: 10 }, { x: 1100, y: 830, pose: 'interact', dur: 5 }, { door: 'pub', dur: 9 }];
    npcs.push(alder, pip, guard, guard2, brann, odo, wren, tam);
    npcs.forEach(function (q) { if (q.classId) { q.npc = true; q.home = { x: q.x, y: q.y }; q.wait = 1 + (q.seed % 3); } });
    var map = CC.Realm.create({
      name: 'Elderheart Village', w: TW, h: TH, kind: kind, tiles: tiles, spawn: { x: SPAWN.x, y: SPAWN.y, tx: Math.floor(SPAWN.x / T), ty: Math.floor(SPAWN.y / T) }, props: [], lights: [],
      ambient: '0,0,0,0', playerLight: 0, viewR: 400, fog: 0, reveal: false, ground: function () { return '#0a1812'; }, detail: null, drawSolid: function () {}
    });
    map.npcs = npcs; map.guard = guard; map.doors = doors; map.waypoint = { x: 997, y: 812 }; map.painted = true;
    for (var q = 0; q < N; q++) map.explored[q] = 1; // the whole village is on the map
    // the collision comes from the walk mask, not from tiles
    map.isSolid = function (x, y) { return !walkAt(x, y); };
    map.isSolidTile = function (tx, ty) { return !walkAt((Math.floor(tx) + 0.5) * T, (Math.floor(ty) + 0.5) * T); };
    map.isVisible = function () { return true; }; map.revealAt = function () { return 1; };
    map.moveWithCollision = function (e, dx, dy) {
      var a = walkAssist(e, dx, dy); if (a) return a; // the hero follows the stairs and slides along slanted edges
      var r = e.r || e.radius || 8, sx0 = e.x, sy0 = e.y, steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2)), sx = dx / steps, sy = dy / steps, s;
      for (s = 0; s < steps; s++) { if (heroOK(e.x + sx, e.y + sy, r)) { e.x += sx; e.y += sy; } else if (sx && heroOK(e.x + sx, e.y, r)) e.x += sx; else if (sy && heroOK(e.x, e.y + sy, r)) e.y += sy; }
      return { x: e.x, y: e.y, hitX: Math.abs(e.x - sx0 - dx) > 0.01, hitY: Math.abs(e.y - sy0 - dy) > 0.01 };
    };
    map.draw = function (ctx, cam) { var t = Date.now() / 1000; drawBackdrop(ctx, cam, TS); }; // people, the hero and the light are layered in Town.draw
    map.drawFront = function () {}; map.drawLighting = function () {};
    Town.map = map; Town.doors = doors; Town.npcs = npcs; Town.buildings = BUILDINGS; Town.flights = FLIGHTS.map(function (f) { return { id: f[0], kind: f[1], lo: f[2][0], hi: f[2][f[2].length - 1], hw: f[3], pts: f[4].slice() }; }); Town.bridges = Town.flights.filter(function (f) { return f.kind === 'bridge'; });
    // floor / anchor / transition data (the contract other systems can read)
    var layout = { floors: Town.floors.slice(), anchors: [], transitions: [], landmarks: Town.landmarks.slice() };
    function anchor(id, level, x, y) { var a = { id: id, floorId: Town.floorId(level), x: x, y: y, tx: Math.floor(x / T), ty: Math.floor(y / T) }; layout.anchors.push(a); return a; }
    anchor('town:entrance', 0, SPAWN.x, SPAWN.y);
    Town.flights.forEach(function (f) { var p = f.pts, lo = anchor((f.kind === 'bridge' ? 'bridge:' : 'flight:') + f.id + ':a', f.lo, p[0], p[1]), hi = anchor((f.kind === 'bridge' ? 'bridge:' : 'flight:') + f.id + ':b', f.hi, p[p.length - 2], p[p.length - 1]); layout.transitions.push({ id: (f.kind === 'bridge' ? 'bridge:' : 'flight:') + f.id, type: f.kind, source: lo, destination: hi, returnRoute: [hi.id, lo.id] }); });
    doors.forEach(function (dr) { anchor('door:' + dr.id, dr.level, dr.x, dr.y); });
    anchor('cellar:entrance', 0, 1090, 840); // reserved: the hidden root cellar's hatch lies in the roots right of the notice board (its interior and discovery are a later slice)
    Town.layout = layout;
    return map;
  }

  /* ---------- dialogue and services (the existing economy; interiors are a later slice) ---------- */
  function say(text) { Town.note = { text: text, t: 2.6 }; }
  function junkSale() {
    var s = st(), inv = s.inventory || [], keep = [], gold = 0, n = 0;
    inv.forEach(function (it) { if ((it.rarity | 0) <= 1) { gold += it.value || 0; n++; } else keep.push(it); });
    s.inventory = keep; s.gold = (s.gold || 0) + gold;
    return n ? 'Sold ' + n + ' item' + (n > 1 ? 's' : '') + ' for ' + gold + ' G.' : 'Nothing common in your pack.';
  }
  function lowerBridge() { var s = st(); if (s.bridgeDown) return; s.bridgeDown = true; Town.bridgeAnim = Math.max(Town.bridgeAnim, 0.001); if (CC.Audio) CC.Audio.event('drawbridge'); say('The drawbridge groans down...'); }
  Town.lowerBridge = lowerBridge;
  function shopAction(d, merchant, label) { if (CC.Shops && CC.Economy) d.actions.unshift({ label: label, run: function () { CC.Shops.open('shop', merchant); } }); } // the shop screen (town_shops.js)
  function dialogFor(n) {
    var s = st(), p = s.player, d = { name: n.name, npc: n, text: '', actions: [] };
    if (n.guard) {
      if (!s.bridgeDown) { // F at a guard lowers the bridge straight away
        lowerBridge(); d.text = 'Halt-- ah, a traveler. Beyond this bridge is the Giant Forest, and nothing in it is friendly. Down it goes. Keep your light close.';
      } else d.text = 'The bridge is down. Follow the lamps south, keep your light close, and find the hollow tree. Good luck, traveler.';
    } else if (n.shop === 'smith') {
      d.text = 'Fresh off the anvil, made for your hand and your level. Or hand me your common junk and I will pay fair coin.';
      shopAction(d, 'smith', 'Browse the forge');
      d.actions.push({ label: 'Sell common & uncommon pack items', run: function () { d.text = junkSale(); } });
    } else if (n.shop === 'herb') {
      d.text = 'Potions, fresh this morning. Thirty gold. You have ' + (s.potions | 0) + '.';
      shopAction(d, 'herb', 'Browse potions');
      d.actions.push({ label: 'Buy potion (30 G)', enabled: function () { return (s.gold | 0) >= 30; }, run: function () { s.gold -= 30; s.potions = (s.potions | 0) + 1; d.text = 'One potion, wrapped. You now have ' + s.potions + '.'; } });
    } else if (n.shop === 'trader') {
      d.text = 'Supplies for the road, staples for the pot and tackle for the river. Cooking and fishing are coming - stock up early if you like.';
      shopAction(d, 'trader', 'Browse wares');
    } else if (n.shop === 'inn') {
      d.text = 'Welcome back, adventurer. A bed and a hot meal are on the house for those who come home from the forest.';
      d.actions.push({ label: 'Rest', run: function () { p.hp = p.maxHp; p.mana = p.maxMana; d.text = 'You sleep, and wake whole.'; } });
    } else if (n.folk === 'healer') {
      if (CC.EggQuest && CC.EggQuest.dialog) CC.EggQuest.dialog(d); else d.text = 'Up here the birds are safe, and so are you for a while.';
      d.actions.push({ label: 'Rest a while', run: function () { p.hp = p.maxHp; p.mana = p.maxMana; d.text = 'Warmth floods back. You feel whole.'; } });
    } else if (n.shop === 'pub') d.text = 'Pull up a stool. They say the great tree has never lost a leaf in all the years.';
    else if (n.shop === 'kitchen') {
      d.text = 'Sit, sit! Today it is root stew and fresh bread. Twelve gold, and it puts the colour back in your cheeks.';
      d.actions.push({ label: 'Hot stew (12 G)', enabled: function () { return (s.gold | 0) >= 12; }, run: function () { s.gold -= 12; p.hp = p.maxHp; d.text = 'Warm, thick and peppery. You feel whole again.'; } });
    } else if (n.shop === 'arcane') { d.text = 'Mind the candles, they bite. Rings, amulets and charms, and potions for the road.'; shopAction(d, 'arcane', 'Browse curios'); }
    else if (n.shop === 'arcade') {
      d.text = 'Welcome to the Gilded Hollow! The machines take gold only, and every chance is on the board. The Crucible at the centre turns three unwanted pieces into one new one. And that blade on the bar? Only the slots give it.';
      if (CC.Shops) {
        d.actions.push({ label: 'Play the slots', run: function () { CC.Shops.open('slots'); } });
        d.actions.push({ label: 'The Crucible of Fate', run: function () { CC.Shops.open('reforge'); } });
        d.actions.push({ label: "See Fortune's Edge", run: function () { CC.Shops.open('legend'); } });
      }
    }
    else if (n.folk === 'pip') d.text = 'Climb to the very top of the Elderheart if you can. You can see the whole land from the crown!';
    else if (n.folk === 'elder') d.text = 'The Elderheart was old when my grandmother was young. It keeps this village, and we keep it. Mind its roots, traveler.';
    else if (n.folk === 'barkeep') d.text = 'First round is on the house for anyone who comes back from that forest. The pub is just behind me, the door with the lamp.';
    else if (n.folk === 'peddler') d.text = 'Ribbons, thread, a lucky button? No? Then a bit of advice for free: the forest lamps lie less than the forest paths.';
    else if (n.folk === 'farmhand') d.text = 'Morning! Or evening, hard to tell under the great tree. If you see a stray chicken out there, it is not mine. Probably.';
    else if (n.line) d.text = n.line; // the casino's dealer, players and the like
    else d.text = '...';
    return d;
  }

  /* ---------- interiors: F at a door walks you in, the doorway at the bottom of the room walks you out ---------- */
  Town.room = null;
  Town.enterRoom = function (id) { // with the shell loaded, a quick fade to black and back covers the step inside (no camera sweep)
    var R = CC.TownInteriors && CC.TownInteriors.room(id), s = st(), p = s && s.player; if (!R || !p) return false;
    if (CC.fadeSwap) { CC.fadeSwap(function () { stepIn(id, R, p); }); return true; }
    stepIn(id, R, p); return true;
  };
  function stepIn(id, R, p) {
    Town.outside = { id: id, x: p.x, y: p.y }; Town.room = R; Town.dialog = null; Town.note = null;
    p.x = R.entry.x; p.y = R.entry.y; CC.Dungeon = R.map; if (ED.on) edUi(); if (CC.Audio && CC.Audio.event) CC.Audio.event('door', { vol: 0.4 }); // shop doors 60% quieter
  }
  Town.leaveRoom = function () { if (CC.fadeSwap) CC.fadeSwap(stepOut); else stepOut(); };
  function stepOut() {
    if (!Town.room) return;
    var s = st(), p = s && s.player, o = Town.outside, dr = o && Town.doors.filter(function (q) { return q.id === o.id; })[0];
    Town.room = null; Town.dialog = null; CC.Dungeon = Town.map;
    if (p) { if (o && heroOK(o.x, o.y, p.r)) { p.x = o.x; p.y = o.y; } else if (dr) { p.x = dr.x; p.y = dr.y; } Town.level = levelAt(p.x, p.y); p.townLevel = Town.level; }
    Town.outside = null; if (ED.on) edUi();
  }
  function doorNear(p) { var i, dr; for (i = 0; i < Town.doors.length; i++) { dr = Town.doors[i]; if (Math.hypot(p.x - dr.x, p.y - dr.y) < 52) return dr; } return null; }
  Town.camClamp = function (tx, ty, w, h) { // the camera never shows past the picture's edges (the town's or a shop's); zoomed out past its size, the picture is centred
    var R = Town.room, sc = R ? R.scene : TS, W0 = R ? R.W : sc && sc.W, H0 = R ? R.H : sc && sc.H; if (!W0 || !H0) return null;
    function ax(v, view, size) { return view >= size ? (size - view) / 2 : Math.max(0, Math.min(size - view, v)); }
    return { x: ax(tx, w, W0), y: ax(ty, h, H0) };
  };
  // inside a room, F means: a casino machine / the Crucible / the case, unless someone is standing much closer (then you talk to them)
  function roomChoice(p) {
    if (!Town.room || !p) return null; var kn = null, kd = 76, sp = CC.Shops && CC.Shops.spotAt(Town.room, p);
    Town.room.npcs.forEach(function (q) { var dd = Math.hypot(p.x - q.x, p.y - q.y); if (dd < kd) { kd = dd; kn = q; } });
    if (sp && (!kn || kd > sp.d * 0.6)) return { spot: sp }; return kn ? { npc: kn } : null;
  }
  function curNpcs() { return Town.room ? Town.room.npcs : Town.map.npcs; }
  Town.nearAction = function (p) { // the shell shows the ACTION prompt when this is true
    if (!p || !Town.map) return false; if (Town.dialog) return true;
    var reach = Town.room ? 76 : 48, L = curNpcs(), i; for (i = 0; i < L.length; i++) if (Math.hypot(p.x - L[i].x, p.y - L[i].y) <= reach) return true;
    if (Town.room && CC.Shops && CC.Shops.spotAt(Town.room, p)) return true; // a slot machine, the Crucible, the display case
    return !Town.room && (!!doorNear(p) || atSummit(p) || atBoard(p));
  };
  /* the lookout at the very top: F looks out through the gap in the canopy at the plains, the old tower and the mountains (main.js eases the camera there) */
  var VISTA = { x: 988, y: 108, zoom: 1.6 }; // centred so the hero, the mountains and the tower all fit
  // the notice board beside the south gate (the solid rect at the top of this file): standing within BOARD_REACH of it opens the bounty board with F
  var BOARD = { x0: 1062, y0: 788, x1: 1184, y1: 890, reach: 44 };
  function atBoard(p) {
    if (Town.room || !p || !Town.map) return false;
    var dx = Math.max(BOARD.x0 - p.x, 0, p.x - BOARD.x1), dy = Math.max(BOARD.y0 - p.y, 0, p.y - BOARD.y1);
    return Math.hypot(dx, dy) <= BOARD.reach && walkAt(p.x, p.y);
  }
  Town.atBoard = atBoard;
  function readBoard() { if (CC.BulletinBoard && CC.BulletinBoard.open) CC.BulletinBoard.open(); else say('The notice board is bare for now.'); }
  function atSummit(p) { return !Town.room && !!p && p.x > 770 && p.x < 1035 && p.y > 100 && p.y < 168 && walkAt(p.x, p.y); } // the lookout platform at the crown
  Town.lookout = function () { var p = st().player; if (!atSummit(p)) return false; Town.view = { x: VISTA.x, y: VISTA.y, zoom: VISTA.zoom, px: p.x, py: p.y }; say('The plains, the old tower, and the mountains beyond...'); return true; };
  Town.viewFocus = function () { var v = Town.view; return v ? { x: v.x, y: v.y, k: 1 } : null; };
  Town.viewZoom = function () { return Town.view ? Town.view.zoom : 1; };
  Town.picSize = function () { var R = Town.room; return R ? { w: R.W, h: R.H } : TS ? { w: TS.W, h: TS.H } : null; }; // the zoom cap keeps the picture filling the screen

  /* ---------- shell contract ---------- */
  Town.load = function () { if (!Town.built) { Town.map = build(); Town.built = true; } return Town.map; };
  Town.isSafePosition = function (x, y, level, radius) {
    Town.load(); radius = Math.max(0, Number(radius) || 0);
    if (!isFinite(x) || !isFinite(y) || level === null || level === undefined || !Town.floorId(level)) return false;
    return heroOK(x, y, radius / 0.75 * 0.75) && levelAt(x, y) === (level | 0);
  };
  Town.serialize = function () { var p = st() && st().player, o = Town.room && Town.outside; return { version: 2, floorId: Town.floorId(Town.level), level: Town.level | 0, x: o ? o.x : p && p.x, y: o ? o.y : p && p.y }; }; // inside a shop, the save keeps the spot outside its door
  Town.restore = function (saved) { // a saved position is kept only if it is a valid spot on a real floor; otherwise the hero stands on the plaza (old Hollowpine saves land safely)
    Town.load(); var p = st() && st().player, ok = saved && saved.version === 2, f = ok && Town.floors.filter(function (q) { return q.id === saved.floorId; })[0], level = f && f.level !== null ? f.level : 0;
    var x = ok ? Number(saved.x) : NaN, y = ok ? Number(saved.y) : NaN, relocated = !ok || !Town.isSafePosition(x, y, level, p && p.r);
    if (relocated) { level = 0; x = SPAWN.x; y = SPAWN.y; }
    if (p) { p.x = x; p.y = y; p.townLevel = level; }
    Town.level = level; return { ok: true, relocated: relocated, floorId: Town.floorId(level), x: x, y: y };
  };
  Town.enter = function () {
    Town.load();
    var s = st(), p = s.player, wasTown = s.area === 'town', fromForest = !!s.fromForest;
    CC.Dungeon = Town.map; s.area = 'town'; s.map = null; Town.room = null; Town.outside = null;
    Town.dialog = null; Town.hintT = 8; Town.bridgeAnim = s.bridgeDown ? 1 : 0;
    Town.level = 0;
    if (p) {
      if (fromForest) { p.x = 872; p.y = 870; }
      else if (s.fromPortal && portalArrival(p)) { /* beside the town-centre portal */ }
      else if (!(wasTown && heroOK(p.x, p.y, p.r))) { p.x = SPAWN.x; p.y = SPAWN.y; } // an old Hollowpine position (or a spot in the air) lands on the plaza
      Town.level = levelAt(p.x, p.y); p.townLevel = Town.level;
    }
    s.fromForest = false;
    if (!s.keepWorld) { if (CC.Enemies) { CC.Enemies.list.length = 0; CC.Enemies.projectiles.length = 0; } if (CC.Loot && CC.Loot.clear) CC.Loot.clear(); }
  };
  function portalArrival(p) { // a step below the purple portal, clear of it so the hero does not walk straight back through
    var at = CC.Portal && CC.Portal.townPos && CC.Portal.townPos(); if (!at) return false;
    var spots = [[0, 34], [-30, 30], [30, 30], [0, 46], [-40, 10], [40, 10]], i, x, y;
    for (i = 0; i < spots.length; i++) { x = at.x + spots[i][0]; y = at.y + spots[i][1]; if (heroOK(x, y, p.r)) { p.x = x; p.y = y; return true; } }
    return false;
  }
  Town.leave = function () { Town.view = null; Town.dialog = null; Town.room = null; Town.outside = null; if (CC.Shops) CC.Shops.close(); };
  Town.update = function (dt) {
    var s = st(), p = s.player;
    if (Town.room) { // inside a shop
      if (CC.Dungeon !== Town.room.map) CC.Dungeon = Town.room.map;
      if (CC.Classes && p && !p.stub) CC.Classes.update(dt, { noCombat: true });
      if (Town.note && (Town.note.t -= dt) <= 0) Town.note = null;
      if (p && Town.dialog && Math.hypot(p.x - Town.dialog.npc.x, p.y - Town.dialog.npc.y) > 110) Town.dialog = null;
      Town.map.npcs.forEach(function (q) { if (q.npc) folkStep(q, dt, p); }); // the village goes on outside (and folk come and go from this shop)
      if (p && p.y > Town.room.exit.line) Town.leaveRoom();
      return;
    }
    if (CC.Dungeon !== Town.map) CC.Dungeon = Town.map;
    if (!aGrid && Town.assist !== false) assistOpen(); // the walk assist's grid, built once on arriving (not mid-stride the first time it is needed)
    if (CC.Classes && p && !p.stub) CC.Classes.update(dt, { noCombat: true }); // no combat in town
    if (p && isFinite(p.x)) { Town.level = levelAt(p.x, p.y); p.townLevel = Town.level; }
    if (Town.view && (!p || Town.room || Math.hypot(p.x - Town.view.px, p.y - Town.view.py) > 18 || !atSummit(p))) Town.view = null; // walk away and the view eases back
    if (Town.hintT > 0) Town.hintT -= dt;
    if (Town.note && (Town.note.t -= dt) <= 0) Town.note = null;
    if (s.bridgeDown && Town.bridgeAnim > 0 && Town.bridgeAnim < 1) Town.bridgeAnim = Math.min(1, Town.bridgeAnim + dt / 1.6);
    if (p && Town.dialog && Math.hypot(p.x - Town.dialog.npc.x, p.y - Town.dialog.npc.y) > 96) Town.dialog = null;
    Town.map.npcs.forEach(function (q) { if (q.npc) folkStep(q, dt, p); });
    if (p && s.bridgeDown && Town.bridgeAnim >= 1 && p.y > EXIT_Y) { s.fromForest = false; CC.startRun(1, 'forest'); }
  };
  // the townsfolk live a little: stroll near home, stop to gesture or work, and turn to talk when spoken to
  function pathOK(q, x, y) { for (var k = 1; k <= 6; k++) if (!Town.isSafePosition(q.x + (x - q.x) * k / 6, q.y + (y - q.y) * k / 6, q.lvl, 10)) return false; return true; }
  /* the folk's paths: a breadth-first search over the walk mask in 4 px cells where a whole body fits (so stairs and bridges join the floors) */
  var PC = 4, pathGrid = null;
  function pathOpen() {
    if (pathGrid) return pathGrid; var gw = Math.ceil(IW / PC), gh = Math.ceil(IH / PC), o = new Uint8Array(gw * gh), x, y;
    for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) o[y * gw + x] = heroOK(x * PC + PC / 2, y * PC + PC / 2, 8) && !(y * PC + PC / 2 >= GATE_Y - 6 && x * PC >= GATE_X0 - 8 && x * PC <= GATE_X1 + 8) ? 1 : 0;
    return (pathGrid = { gw: gw, gh: gh, o: o });
  }
  Town.resetPaths = function () { pathGrid = null; aGrid = null; aMemo = null; };
  function findPath(x0, y0, x1, y1) {
    var P = pathOpen(), gw = P.gw, gh = P.gh, o = P.o;
    function snap(x, y) { var cx = Math.floor(x / PC), cy = Math.floor(y / PC), r, dx, dy; for (r = 0; r < 12; r++) for (dy = -r; dy <= r; dy++) for (dx = -r; dx <= r; dx++) { var X = cx + dx, Y = cy + dy; if (X >= 0 && Y >= 0 && X < gw && Y < gh && o[Y * gw + X]) return Y * gw + X; } return -1; }
    var a = snap(x0, y0), b = snap(x1, y1); if (a < 0 || b < 0) return null;
    var prev = new Int32Array(gw * gh).fill(-2), q = [a], h = 0, c, k, N = [1, -1, gw, -gw]; prev[a] = -1;
    while (h < q.length) { c = q[h++]; if (c === b) break; for (k = 0; k < 4; k++) { var n = c + N[k]; if (n < 0 || n >= gw * gh || prev[n] !== -2 || !o[n] || (k < 2 && Math.floor(n / gw) !== Math.floor(c / gw))) continue; prev[n] = c; q.push(n); } }
    if (prev[b] === -2) return null;
    var pts = []; for (c = b; c >= 0; c = prev[c]) pts.push({ x: (c % gw) * PC + PC / 2, y: Math.floor(c / gw) * PC + PC / 2 });
    pts.reverse(); var out = []; for (k = 4; k < pts.length - 1; k += 5) out.push(pts[k]); // every fifth cell: a smooth enough line
    out.push({ x: x1, y: y1 }); if (!heroOK(x1, y1, 8)) out[out.length - 1] = pts[pts.length - 1];
    return out;
  }
  Town.findPath = findPath;
  function doorById(id) { return Town.doors.filter(function (d) { return d.id === id; })[0]; }
  function nextStop(q, now) { // walk to the next stop of the routine
    for (var tries = 0; tries < q.route.length; tries++) {
      q.ri = ((q.ri === undefined ? -1 : q.ri) + 1) % q.route.length; var s = q.route[q.ri], dr = s.door && doorById(s.door), tx = dr ? dr.x : s.x, ty = dr ? dr.y : s.y;
      var path = findPath(q.x, q.y, tx, ty); if (path && path.length) { q.path = path; q.stop = s; q.pose = null; q.run = q.runs && Math.random() < 0.4; return true; }
    }
    q.wait = 3; return false;
  }
  function arrive(q, now, p) {
    var s = q.stop; q.path = null; q.moving = false; q.stop = null;
    if (s.door) { // in through the door: gone from the street (and inside that shop) for a while
      q.inside = s.door; q.insideT = s.dur; q.vanish = now; q.appear = 0;
      if (p && !Town.room && Math.hypot(p.x - q.x, p.y - q.y) < 220 && CC.Audio) CC.Audio.event('door', { vol: 0.25 });
      return;
    }
    q.wait = s.dur; q.pose = s.pose ? { base: s.pose, t0: now, fps: 4, loop: true } : null;
  }
  function folkStep(q, dt, p) {
    var now = Date.now() / 1000;
    q.lvl = levelAt(q.x, q.y);
    if (q.still) { // a guard at his post: faces you when you are close, and shifts his grip on the spear now and then (every 2-6 s)
      var nearG = p && Math.hypot(p.x - q.x, p.y - q.y) < 70; q.moving = false; q.face = nearG && HA() ? HA().dirOf(p.x - q.x, p.y - q.y) : 'down';
      if (q.swapAt === undefined) { q.holdFrame = Math.floor(Math.random() * 3); q.swapAt = now + 2 + Math.random() * 4; } // each guard on his own random clock
      if (!(now < q.swapAt)) { var h0 = q.holdFrame | 0, n3 = 3; q.holdFrame = (h0 + 1 + Math.floor(Math.random() * (n3 - 1))) % n3; q.swapAt = now + 2 + Math.random() * 4; }
      return;
    }
    if (q.inside) { // inside a shop: come back out when the time is up (not while you are talking to them in there)
      if (Town.dialog && Town.dialog.npc && Town.dialog.npc.of === q) return;
      if ((q.insideT -= dt) > 0) return;
      q.inside = null; q.vanish = 0; q.appear = now; q.wait = 0.6; q.pose = null;
      if (p && !Town.room && Math.hypot(p.x - q.x, p.y - q.y) < 220 && CC.Audio) CC.Audio.event('door', { vol: 0.25 });
      return;
    }
    var talking = Town.dialog && Town.dialog.npc === q, near = p && !Town.room && Math.hypot(p.x - q.x, p.y - q.y) < 70 && Town.level === q.lvl;
    if (talking || near) { // stop and look at the hero; gesture while talking
      q.moving = false; q.target = null; q.face = HA() ? HA().dirOf(p.x - q.x, p.y - q.y) : 'down';
      if (talking) { if (!q.pose || q.pose.base !== 'talk') q.pose = { base: 'talk', t0: now, fps: 5, loop: true }; } else if (q.pose && q.pose.base === 'talk') q.pose = null;
      return;
    }
    if (q.pose && q.pose.base === 'talk') q.pose = null;
    if (q.path) { // on the way to the next stop
      var tg = q.path[0], ddx = tg.x - q.x, ddy = tg.y - q.y, dd = Math.hypot(ddx, ddy), spd = q.run ? 110 : q.speed, mv = spd * dt;
      q.moving = true; q.speedNow = spd;
      if (dd <= mv) { q.x = tg.x; q.y = tg.y; q.path.shift(); if (!q.path.length) arrive(q, now, p); }
      else { q.x += ddx / dd * mv; q.y += ddy / dd * mv; }
      return;
    }
    if (q.route) { q.moving = false; if (q.pose && q.pose.until && now > q.pose.until) q.pose = null; if ((q.wait -= dt) > 0) return; nextStop(q, now); return; }
    if (q.target) {
      var dx = q.target.x - q.x, dy = q.target.y - q.y, d = Math.hypot(dx, dy), sp = q.target.run ? 110 : q.speed;
      if (d < 2) { q.target = null; q.moving = false; q.wait = 1.5 + Math.random() * 4; }
      else { var st0 = Math.min(d, sp * dt); q.x += dx / d * st0; q.y += dy / d * st0; q.moving = true; q.speedNow = sp; }
      return;
    }
    q.moving = false;
    if (q.pose && q.pose.until && now > q.pose.until) q.pose = null;
    if ((q.wait -= dt) > 0) return;
    if (!q.pose && Math.random() < 0.35) { q.pose = { base: 'interact', t0: now, fps: 4, loop: false, until: now + 2.6 }; q.wait = 2.8; return; } // a bit of work: serving, picking a flower, showing wares
    for (var tries = 0; tries < 8; tries++) {
      var a = Math.random() * 6.283, r = q.wander * (0.3 + Math.random() * 0.7), tx = q.home.x + Math.cos(a) * r, ty = q.home.y + Math.sin(a) * r * 0.7;
      if (pathOK(q, tx, ty)) { q.target = { x: tx, y: ty, run: q.runs && Math.random() < 0.4 }; q.pose = null; return; }
    }
    q.wait = 2;
  }
  function HA() { return CC.HeroArt && CC.HeroArt.enabled ? CC.HeroArt : null; }
  function drawFolk(ctx, q, sx, sy, t) { // the painted sheet when it is loaded, the little placeholder person until then
    q.speed0 = q.speed0 || q.speed; q.speed = q.speedNow && q.moving ? q.speedNow : q.speed0; q.anim = t + (q.seed || 0);
    if (!(q.classId && HA() && HA().draw(ctx, q, sx, sy - 4))) drawPerson(ctx, sx, sy, t, q);
  }
  function marker(ctx, qx, qy) { ctx.save(); ctx.shadowColor = '#efca73'; ctx.shadowBlur = 7; ctx.fillStyle = '#b68d4e'; ctx.beginPath(); ctx.arc(qx, qy, 10, 0, PI2); ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = '#16130f'; ctx.font = 'bold 16px Georgia'; ctx.textAlign = 'center'; ctx.fillText('!', qx, qy + 5); ctx.restore(); } // a gold "!" over someone worth talking to
  function heroMarker(ctx, cam, lift) { // a green arrow bobbing over the hero in town, so you can always find yourself in the crowd
    var p = st().player; if (!p) return; var x = p.x - cam.x, y = p.y - cam.y - lift - Math.abs(Math.sin(Date.now() / 260)) * 4;
    ctx.save(); ctx.shadowColor = '#3cff6a'; ctx.shadowBlur = 8; ctx.fillStyle = '#4dff78'; ctx.strokeStyle = '#0b3a16'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 8); ctx.lineTo(x + 6, y - 8); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0; ctx.stroke(); ctx.restore();
  }
  function drawPersonArt(ctx, sx, sy, t, n) { if (!(n.classId && HA() && HA().draw(ctx, n, sx, sy - 4))) drawPerson(ctx, sx, sy, t, n); } // inside a shop: the painted sheet when there is one
  Town.draw = function (ctx, cam) {
    var m = Town.load(), p = st().player, t = Date.now() / 1000, items = [], i, o;
    if (Town.room && CC.TownInteriors) { // inside a shop: the room, its furniture and its people, sorted with the hero
      Town.lastCam = { x: cam.x, y: cam.y, w: cam.w, h: cam.h }; if (CC.Dungeon !== Town.room.map) CC.Dungeon = Town.room.map;
      CC.TownInteriors.draw(ctx, cam, Town.room, { y: p ? p.y : 0, fn: function () {
        var hs = Town.room.heroScale || 1, fx = p ? p.x - cam.x : 0, fy = p ? p.y - cam.y + 10 : 0; // some rooms draw the hero bigger, grown from the feet
        if (hs !== 1) { ctx.save(); ctx.translate(fx, fy); ctx.scale(hs, hs); ctx.translate(-fx, -fy); }
        if (CC.Classes && CC.Classes.drawPlayer) CC.Classes.drawPlayer(ctx, cam);
        if (hs !== 1) ctx.restore();
        if (CC.EggQuest && CC.EggQuest.drawCompanion) CC.EggQuest.drawCompanion(ctx, cam); } }, drawPersonArt);
      heroMarker(ctx, cam, 34 * (Town.room.heroScale || 1) - 4);
      return;
    }
    if (CC.Dungeon !== m) CC.Dungeon = m;
    Town.lastCam = { x: cam.x, y: cam.y, w: cam.w, h: cam.h };
    m.draw(ctx, cam);
    if (CC.TownLife) CC.TownLife.draw(ctx, cam); // the campfire, waterfalls, chimney smoke, frogs and eyes in the trees (town_life.js)
    if (CC.TownGlow) CC.TownGlow.draw(ctx, cam); // the waystone's orbs and the Elderheart insignia lighting up (town_glow.js)
    drawGate(ctx, cam);
    if (CC.EggQuest && CC.EggQuest.drawTownNest) CC.EggQuest.drawTownNest(ctx, cam);
    m.npcs.forEach(function (q) {
      var al = q.vanish ? 1 - (t - q.vanish) / 0.45 : q.appear ? Math.min(1, (t - q.appear) / 0.45) : 1; if (al <= 0) return; // fading through a door
      items.push({ y: q.y, fn: function () { if (al < 1) { ctx.save(); ctx.globalAlpha *= al; } grown(ctx, q.x - cam.x, q.y - cam.y + 6, function () { drawFolk(ctx, q, q.x - cam.x, q.y - cam.y, t); }); if (al < 1) ctx.restore(); } });
    });
    if (CC.TownGlow && CC.TownGlow.frontItem) items.push(CC.TownGlow.frontItem(ctx, cam), CC.TownGlow.treeItem(ctx, cam)); // the waystone's near-side orbs and the insignia's light, over their painted front pieces
    items.push({ y: p ? p.y : 0, fn: function () { grown(ctx, p ? p.x - cam.x : 0, p ? p.y - cam.y + 10 : 0, function () { if (CC.Classes && CC.Classes.drawPlayer) CC.Classes.drawPlayer(ctx, cam); }); if (CC.EggQuest && CC.EggQuest.drawCompanion) CC.EggQuest.drawCompanion(ctx, cam); } });
    occluderItems(ctx, cam, TS, items); // a painted railing is in front of everyone whose feet are above its base line
    items.sort(function (a, b) { return a.y - b.y; });
    for (i = 0; i < items.length; i++) items[i].fn();
    if (CC.EggQuest && CC.EggQuest.stage() === 'unstarted') {
      var elder = m.npcs.filter(function (q) { return q.folk === 'healer'; })[0];
      if (elder) marker(ctx, elder.x - cam.x, elder.y - cam.y - 49 - Math.sin(Date.now() / 370) * 3);
    }
    if (!st().bridgeDown) m.npcs.forEach(function (g) { if (g.guard) marker(ctx, g.x - cam.x, g.y - cam.y - 58 - Math.sin(Date.now() / 370 + g.seed) * 3); }); // the guards wait to lower the bridge
    for (i = 0; i < m.doors.length; i++) drawTag(ctx, m.doors[i].x - cam.x, m.doors[i].y - cam.y - 34, m.doors[i]);
    drawLife(ctx, cam, t);
    heroMarker(ctx, cam, 34 * FOLK_SCALE + 4);
    if (Town.debug) drawDebug(ctx, cam);
  };
  Town.interact = function () {
    var s = st(), p = s.player, m = Town.map;
    if (!p || !m) return;
    if (Town.dialog) { Town.dialog = null; return; }
    if (Town.view) { Town.view = null; return; } // F again: back to the hero
    if (Town.room) { var rc = roomChoice(p); if (rc && rc.spot) { CC.Shops.useSpot(rc.spot); return; } if (rc && rc.npc) Town.dialog = dialogFor(rc.npc); else say('Walk out through the doorway to leave.'); return; }
    var best = null, bd = 60, i, d;
    for (i = 0; i < m.npcs.length; i++) { var n = m.npcs[i]; if (n.inside) continue; d = Math.hypot(p.x - n.x, p.y - n.y); if (d < bd) { bd = d; best = n; } }
    var dr = doorNear(p); if (dr && (!best || Math.hypot(p.x - dr.x, p.y - dr.y) < bd) && Town.enterRoom(dr.id)) return; // at a door, the door wins over a passer-by
    if (!best && atBoard(p)) { readBoard(); return; }
    if (!best && Town.lookout()) return;
    if (best) Town.dialog = dialogFor(best); else if (!Town.note) say('Nobody close enough. The guard at the south lane will lower the bridge to the forest.');
  };
  Town.drawPanel = function (ctx, Wd, Hd, addHit) {
    var d = Town.dialog;
    ctx.save();
    if (Town.hintT > 0 && !d && !Town.room) {
      ctx.globalAlpha = Math.min(1, Town.hintT / 2); ctx.fillStyle = 'rgba(14,10,8,0.7)'; ctx.fillRect(Wd / 2 - 150, Hd * 0.17, 300, 26);
      ctx.fillStyle = '#ffe0a0'; ctx.font = 'bold 12px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText(CC.EggQuest && CC.EggQuest.stage() === 'unstarted' ? 'Speak to Sister Alder on the balcony by the Magic Shop [F]' : 'Speak to the guard on the south lane [F]', Wd / 2, Hd * 0.17 + 17); ctx.globalAlpha = 1;
    }
    if (!d && !Town.view && atSummit(st().player)) { ctx.fillStyle = 'rgba(14,10,8,0.78)'; ctx.fillRect(Wd / 2 - 95, Hd * 0.62, 190, 26); ctx.strokeStyle = '#d9a24a'; ctx.strokeRect(Wd / 2 - 95, Hd * 0.62, 190, 26); ctx.fillStyle = '#ffe0a0'; ctx.font = 'bold 13px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('Look at the view  [F]', Wd / 2, Hd * 0.62 + 18); }
    if (!d && !Town.view && atBoard(st().player)) { ctx.fillStyle = 'rgba(14,10,8,0.78)'; ctx.fillRect(Wd / 2 - 105, Hd * 0.62, 210, 26); ctx.strokeStyle = '#d9a24a'; ctx.strokeRect(Wd / 2 - 105, Hd * 0.62, 210, 26); ctx.fillStyle = '#ffe0a0'; ctx.font = 'bold 13px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('Read the notice board [F]', Wd / 2, Hd * 0.62 + 18); }
    var rcP = !d && Town.room && roomChoice(st().player), spP = rcP && rcP.spot && CC.Shops.promptFor(Town.room, st().player);
    if (spP) { ctx.font = 'bold 13px Georgia, serif'; var spW = Math.max(190, ctx.measureText(spP).width + 30); ctx.fillStyle = 'rgba(14,10,8,0.78)'; ctx.fillRect(Wd / 2 - spW / 2, Hd * 0.62, spW, 26); ctx.strokeStyle = '#d9a24a'; ctx.strokeRect(Wd / 2 - spW / 2, Hd * 0.62, spW, 26); ctx.fillStyle = '#ffe0a0'; ctx.textAlign = 'center'; ctx.fillText(spP, Wd / 2, Hd * 0.62 + 18); }
    if (Town.note) { ctx.fillStyle = 'rgba(14,10,8,0.8)'; ctx.fillRect(Wd / 2 - 150, Hd * 0.25, 300, 24); ctx.fillStyle = '#f0e6d0'; ctx.font = '11px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText(Town.note.text, Wd / 2, Hd * 0.25 + 16); }
    if (d && CC.DialogBox) CC.DialogBox.draw(ctx, Wd, Hd, addHit, d);
    ctx.restore();
  };
})(window);
