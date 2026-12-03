/* CC.TownInteriors - the eight storefront interiors of Elderheart Village, in the town picture's style: warm lantern light, dark bark and plank,
 * slate-purple accents, chunky pixels (every art pixel is 2 world pixels).
 *
 * Each room: back wall (with what hangs on it), floor, and free-standing furniture that is depth-sorted with the hero and the people.
 * Static art is painted once into a small canvas; fire, steam, bubbles, glows, twinkles and lights are animated on top every frame.
 * Rooms are 480 x 300 world px. The hero comes in at the bottom doorway and leaves by walking back out of it.
 *
 *   CC.TownInteriors.room(id)          -> the room (built on first use): { id, name, W, H, map, entry, exit, npcs, walk(x,y) }
 *   CC.TownInteriors.draw(ctx, cam, room, hero)   hero = { y, draw() } so the hero is sorted with the furniture
 *   CC.TownInteriors.ids               the eight shop ids
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {};
  var T = CC.TILE || 32, U = 2, AW = 240, AH = 150, WB = 58, FB = 142; // art size, wall bottom, floor bottom (art px)
  var RW = AW * U, RH = AH * U, PI2 = Math.PI * 2;
  var DOOR = [104, 136];                                                // the doorway in the front wall (art x)
  /* Shops that have a painted picture (assets/town/interiors/<id>.webp, 1672 x 941) use it as the room, drawn at half size so the hero fits the furniture.
   * floor: the starting walkable outline in picture px (repaint it with F2); entry: where you arrive; keeper: where the keeper stands (picture px).
   * The way out is the doorway at the bottom of the picture: walk off the bottom edge. */
  var PS = 0.5, PIC_W = 1672, PIC_H = 941;
  var PICS = {
    goods: { floor: [[130, 430, 1540, 430, 1565, 700, 1450, 745, 925, 770, 925, 941, 675, 941, 675, 770, 150, 745, 105, 690]], entry: [800, 800], keeper: [770, 372] },
    apothecary: { floor: [[140, 600, 380, 615, 380, 645, 855, 645, 870, 470, 1050, 470, 1060, 560, 1300, 620, 1300, 730, 880, 735, 880, 941, 740, 941, 740, 735, 150, 730]], entry: [810, 770], keeper: [905, 488], heroScale: 2.2 }, // heroScale: how much bigger the hero is drawn in this room
    pub: { floor: [[270, 345, 1290, 345, 1290, 430, 1580, 430, 1585, 760, 930, 780, 930, 941, 750, 941, 750, 780, 80, 760, 70, 590, 270, 590]], entry: [840, 800], keeper: [770, 292] },
    blacksmith: { floor: [[230, 450, 1460, 450, 1500, 700, 1010, 765, 1010, 941, 690, 941, 690, 765, 240, 700]], entry: [845, 790], keeper: [700, 560] },
    magic: { floor: [[160, 500, 1250, 500, 1500, 560, 1525, 800, 1300, 860, 950, 870, 950, 941, 730, 941, 730, 870, 150, 830]], entry: [840, 850], keeper: [830, 445] },
    // flicker: the painted flames and lanterns breathe; mouse: a little mouse lives by the crates; slots: the machines' lights run
    inn: { floor: [[130, 600, 205, 600, 415, 562, 480, 548, 595, 507, 600, 480, 980, 470, 1000, 520, 1230, 560, 1370, 560, 1375, 770, 960, 775, 960, 941, 720, 941, 720, 775, 290, 770, 290, 640, 130, 630]], entry: [840, 800], keeper: [430, 470], flicker: true, mouse: true },
    restaurant: { floor: [[60, 470, 470, 460, 1060, 460, 1300, 470, 1650, 480, 1650, 700, 920, 730, 920, 941, 680, 941, 680, 730, 40, 700]], entry: [800, 800], keeper: [790, 360], flicker: true },
    casino: { floor: [[140, 470, 330, 425, 640, 425, 1030, 425, 1140, 435, 1560, 520, 1560, 640, 1470, 690, 1000, 760, 1000, 941, 680, 941, 680, 760, 150, 700]], entry: [840, 800], keeper: [835, 356], flicker: true, slots: true }
  };
  var I = CC.TownInteriors = { ids: ['blacksmith', 'goods', 'inn', 'restaurant', 'magic', 'casino', 'apothecary', 'pub'], rooms: {} };

  /* ---------- palette (from the town picture) ---------- */
  var P = {
    ink: '#120b08', bark0: '#1e120b', bark1: '#2e1c11', bark2: '#43291a', bark3: '#5a3a22', bark4: '#74502f', bark5: '#94683d', hi: '#b98a52',
    plank0: '#3a2414', plank1: '#4f321d', plank2: '#5f3d23', plank3: '#6e4829', seam: '#24150c',
    st0: '#25222b', st1: '#34303b', st2: '#45404d', st3: '#57525f', st4: '#6c6774', mortar: '#1b1920',
    amb0: '#7a3d10', amb1: '#c0661c', amb2: '#f09a2e', amb3: '#ffc85a', amb4: '#fff0b0',
    pur0: '#241a33', pur1: '#3a2952', pur2: '#563a7a', pur3: '#7c54b0', pur4: '#b48cff', pur5: '#e2ccff',
    grn0: '#16301e', grn1: '#245236', grn2: '#3c7a4a', grn3: '#64b46a', grn4: '#a8f0a0',
    red0: '#4a1622', red1: '#7a2a3e', red2: '#a8414e', cream: '#d8c89c', cream2: '#efe2bd', teal: '#1d3a3a', sky0: '#121a36', sky1: '#2b2a58', sky2: '#4a3a6e',
    metal0: '#2a2c33', metal1: '#4a4e58', metal2: '#7a808c', metal3: '#b6bcc6', gold: '#d9a83a', gold2: '#f6d27a'
  };
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* ---------- the pixel kit: every function draws in art pixels on a context already scaled by U ---------- */
  function Kit(c, seed) {
    var r = rng(seed || 7), K = {};
    function R(x, y, w, h, col) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
    K.R = R; K.r = r;
    K.px = function (x, y, col) { R(x, y, 1, 1, col); };
    K.box = function (x, y, w, h, fill, line) { R(x, y, w, h, line || P.ink); R(x + 1, y + 1, w - 2, h - 2, fill); };
    K.text = function (s, x, y, col, size, align) { c.save(); c.font = 'bold ' + (size || 6) + 'px Georgia, serif'; c.textAlign = align || 'center'; c.textBaseline = 'middle'; c.fillStyle = P.ink; c.fillText(s, x + 0.5, y + 0.5); c.fillStyle = col || P.gold2; c.fillText(s, x, y); c.restore(); };
    // floors
    K.plankFloor = function (y0, y1, tint) {
      var y, x, len, col, cols = tint || [P.plank1, P.plank2, P.plank3, P.plank2];
      for (y = y0; y < y1; y += 6) for (x = -((y * 7) % 23); x < AW; x += len) {
        len = 18 + Math.floor(r() * 26); col = cols[Math.floor(r() * cols.length)]; R(x, y, len, 6, col); R(x, y, len, 1, 'rgba(255,220,170,0.07)'); R(x, y + 5, len, 1, P.seam); R(x + len - 1, y, 1, 6, P.seam);
        if (r() < 0.35) R(x + 3 + Math.floor(r() * (len - 6)), y + 2 + Math.floor(r() * 2), 2, 1, P.plank0); if (r() < 0.5) { K.px(x + 2, y + 2, P.plank0); K.px(x + len - 3, y + 2, P.plank0); }
      }
    };
    K.stoneFloor = function (y0, y1) {
      var y, x, w, row = 0;
      for (y = y0; y < y1; y += 8, row++) for (x = row % 2 ? -7 : 0; x < AW; x += w) { w = 12 + Math.floor(r() * 8); R(x, y, w, 8, P.mortar); R(x + 1, y + 1, w - 1, 7, [P.st1, P.st2, P.st2, P.st3][Math.floor(r() * 4)]); R(x + 1, y + 1, w - 1, 1, 'rgba(255,255,255,0.06)'); if (r() < 0.3) K.px(x + 3 + Math.floor(r() * (w - 5)), y + 3 + Math.floor(r() * 3), P.st0); }
    };
    // walls
    K.logWall = function (y0, y1, tint) {
      var y, x, t = tint || [P.bark2, P.bark3, P.bark3, P.bark2];
      for (y = y0; y < y1; y += 7) { var col = t[Math.floor(r() * t.length)]; R(0, y, AW, 7, col); R(0, y, AW, 1, P.bark4); R(0, y + 1, AW, 1, 'rgba(255,200,140,0.08)'); R(0, y + 6, AW, 1, P.bark0); for (x = Math.floor(r() * 30); x < AW; x += 25 + Math.floor(r() * 40)) { R(x, y + 3, 4, 1, P.bark1); K.px(x + 5, y + 2, P.bark1); } }
    };
    K.stoneWall = function (y0, y1) {
      var y, x, w, row = 0;
      for (y = y0; y < y1; y += 6, row++) for (x = row % 2 ? -6 : 0; x < AW; x += w) { w = 10 + Math.floor(r() * 6); R(x, y, w, 6, P.mortar); R(x + 1, y + 1, w - 1, 5, [P.st1, P.st2, P.st2, P.st0][Math.floor(r() * 4)]); R(x + 1, y + 1, w - 1, 1, 'rgba(255,255,255,0.07)'); }
    };
    K.panelWall = function (y0, y1, a, b) { // dark plaster panels between posts (magic shop, casino)
      R(0, y0, AW, y1 - y0, a); var x; for (x = 0; x < AW; x += 30) { R(x + 4, y0 + 6, 22, y1 - y0 - 14, b); R(x + 4, y0 + 6, 22, 1, 'rgba(255,255,255,0.06)'); R(x + 4, y1 - 9, 22, 1, 'rgba(0,0,0,0.3)'); }
    };
    K.posts = function (xs, y0, y1) { xs.forEach(function (x) { R(x, y0, 6, y1 - y0, P.bark1); R(x, y0, 1, y1 - y0, P.bark3); R(x + 5, y0, 1, y1 - y0, P.ink); }); };
    K.beam = function (y) { R(0, y, AW, 5, P.bark1); R(0, y, AW, 1, P.bark4); R(0, y + 4, AW, 1, P.ink); };
    K.baseboard = function () { R(0, WB - 3, AW, 3, P.bark0); R(0, WB - 3, AW, 1, P.bark3); };
    K.frontWall = function () { // the front edge of the room, with the doorway (and its mat)
      R(0, FB, AW, AH - FB, P.bark0); R(0, FB, AW, 1, P.bark4); R(0, FB + 1, AW, 1, P.bark3);
      R(DOOR[0], FB, DOOR[1] - DOOR[0], AH - FB, '#0b0705'); R(DOOR[0] - 3, FB - 2, 3, AH - FB + 2, P.bark3); R(DOOR[1], FB - 2, 3, AH - FB + 2, P.bark3);
      R(DOOR[0] + 4, FB - 8, DOOR[1] - DOOR[0] - 8, 7, P.red1); R(DOOR[0] + 5, FB - 7, DOOR[1] - DOOR[0] - 10, 5, P.red2); for (var x = DOOR[0] + 6; x < DOOR[1] - 6; x += 3) K.px(x, FB - 5, P.cream);
      R(0, WB, 3, FB - WB, P.bark0); R(AW - 3, WB, 3, FB - WB, P.bark0); // side walls, edge on
    };
    // wall things
    K.window = function (x, y, w, h) {
      R(x - 2, y - 2, w + 4, h + 4, P.bark1); R(x - 1, y - 1, w + 2, h + 2, P.bark4);
      var g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, P.sky0); g.addColorStop(0.7, P.sky1); g.addColorStop(1, P.sky2); c.fillStyle = g; c.fillRect(x, y, w, h);
      for (var i = 0; i < 5; i++) K.px(x + 1 + Math.floor(r() * (w - 2)), y + 1 + Math.floor(r() * (h * 0.5)), i % 2 ? '#fff6d0' : '#b9c4ff');
      for (i = 0; i < w; i += 3) R(x + i, y + h - 3 - Math.floor(r() * 5), 3, 8, '#0c1a16'); R(x, y + h - 2, w, 2, '#0c1a16');
      R(x + Math.floor(w / 2) - 1, y, 2, h, P.bark1); R(x, y + Math.floor(h / 2) - 1, w, 2, P.bark1);
      R(x - 3, y + h + 1, w + 6, 3, P.bark4); R(x - 3, y + h + 1, w + 6, 1, P.hi);
    };
    K.shelf = function (x, y, w) { R(x, y, w, 2, P.bark4); R(x, y + 2, w, 1, P.bark0); R(x + 2, y + 3, 2, 3, P.bark1); R(x + w - 4, y + 3, 2, 3, P.bark1); };
    K.bottle = function (x, y, col, tall) { var h = tall ? 7 : 5; R(x, y - h, 3, h, P.ink); R(x, y - h + 1, 3, h - 1, col); K.px(x, y - h + 1, 'rgba(255,255,255,0.55)'); R(x + 1, y - h - 2, 1, 2, col); K.px(x + 1, y - h - 3, P.bark4); };
    K.jar = function (x, y, col) { R(x, y - 6, 5, 6, P.ink); R(x + 1, y - 5, 3, 5, col); R(x, y - 7, 5, 1, P.bark4); K.px(x + 1, y - 5, 'rgba(255,255,255,0.5)'); };
    K.books = function (x, y, w) { var cols = [P.red1, P.pur2, P.grn1, P.bark4, P.teal, P.red2, P.gold], bx = x; while (bx < x + w - 2) { var bw = 2 + Math.floor(r() * 2), bh = 6 + Math.floor(r() * 4), col = cols[Math.floor(r() * cols.length)]; R(bx, y - bh, bw, bh, col); R(bx, y - bh, bw, 1, 'rgba(255,255,255,0.2)'); if (bh > 7) K.px(bx, y - bh + 3, P.gold); bx += bw + (r() < 0.15 ? 2 : 0); } };
    K.sackSmall = function (x, y, col) { R(x, y - 6, 6, 6, P.ink); R(x + 1, y - 5, 4, 5, col || P.cream); R(x + 2, y - 7, 2, 2, P.bark4); };
    K.lantern = function (x, y0, y) { R(x, y0, 1, y - y0 - 5, P.metal1); R(x - 2, y - 6, 5, 1, P.metal0); R(x - 2, y - 5, 5, 6, P.ink); R(x - 1, y - 4, 3, 4, P.amb3); K.px(x, y - 3, P.amb4); R(x - 2, y + 1, 5, 1, P.metal0); };
    K.candle = function (x, y) { R(x, y - 4, 2, 4, P.cream); K.px(x, y - 4, P.cream2); R(x - 1, y, 4, 1, P.metal1); };
    K.banner = function (x, y, w, h) { // the village's purple banner with the golden tree
      R(x - 1, y - 1, w + 2, 2, P.bark4); R(x, y + 1, w, h, P.pur1); R(x + 1, y + 1, w - 2, h - 2, P.pur2); for (var i = 0; i < w; i += 2) K.px(x + i, y + h, P.pur1);
      var cx = x + w / 2; R(cx - 1, y + h * 0.45, 2, h * 0.35, P.gold); R(cx - 4, y + h * 0.3, 8, 3, P.gold); R(cx - 3, y + h * 0.22, 6, 2, P.gold2); R(cx - 4, y + h * 0.78, 8, 1, P.gold);
    };
    K.sign = function (x, y, w, s, col) { R(x, y, w, 10, P.ink); R(x + 1, y + 1, w - 2, 8, P.bark1); R(x + 1, y + 1, w - 2, 1, P.bark3); K.text(s, x + w / 2, y + 5.5, col || P.gold2, 6); R(x + 3, y - 4, 1, 4, P.metal1); R(x + w - 4, y - 4, 1, 4, P.metal1); };
    K.fireplace = function (x, y, w, h) { // stone surround, black mouth, logs; the flames are animated
      var yy, xx; for (yy = y; yy < y + h; yy += 5) for (xx = x + ((yy / 5) % 2 ? -3 : 0); xx < x + w; xx += 8) { R(Math.max(x, xx), yy, Math.min(8, x + w - Math.max(x, xx)), 5, P.mortar); R(Math.max(x, xx) + 1, yy + 1, Math.min(7, x + w - Math.max(x, xx) - 1), 4, [P.st2, P.st3, P.st2][Math.floor(r() * 3)]); }
      var mx = x + 6, my = y + 12, mw = w - 12, mh = h - 14; R(mx, my, mw, mh, '#0d0805'); R(mx, my, mw, 2, '#1d120b');
      R(mx + 3, my + mh - 4, mw - 6, 3, P.bark1); R(mx + 5, my + mh - 6, mw - 12, 3, P.bark2); R(mx + 2, my + mh - 1, mw - 4, 1, P.amb0);
      R(x - 3, y + 8, w + 6, 4, P.bark3); R(x - 3, y + 8, w + 6, 1, P.hi); R(x - 3, y + 11, w + 6, 1, P.ink);
      return { x: mx, y: my, w: mw, h: mh };
    };
    K.counter = function (x, y, w, h, top, front) { R(x, y, w, h, P.ink); R(x + 1, y + 3, w - 2, h - 4, front || P.bark3); R(x, y, w, 4, top || P.bark5); R(x, y, w, 1, P.hi); R(x, y + 4, w, 1, P.ink); for (var i = x + 3; i < x + w - 8; i += 14) { R(i, y + 7, 10, h - 11, 'rgba(0,0,0,0.22)'); R(i, y + 7, 10, 1, 'rgba(255,220,160,0.12)'); } R(x, y + h - 2, w, 2, P.bark0); };
    K.barrel = function (x, y) { R(x, y - 14, 12, 14, P.ink); R(x + 1, y - 13, 10, 12, P.bark3); R(x + 3, y - 13, 2, 12, P.bark4); R(x + 9, y - 13, 1, 12, P.bark1); R(x, y - 11, 12, 1, P.metal1); R(x, y - 4, 12, 1, P.metal1); R(x + 1, y - 14, 10, 2, P.bark2); R(x + 2, y - 14, 8, 1, P.bark0); };
    K.crate = function (x, y, s) { s = s || 12; R(x, y - s, s, s, P.ink); R(x + 1, y - s + 1, s - 2, s - 2, P.bark4); R(x + 1, y - s + 1, s - 2, 1, P.hi); R(x + 1, y - 2, s - 2, 1, P.bark1); for (var i = 1; i < s - 2; i++) K.px(x + i + 0.5, y - 1 - i, P.bark2); };
    K.sack = function (x, y, col) { R(x + 1, y - 9, 10, 9, P.ink); R(x, y - 7, 12, 6, P.ink); R(x + 1, y - 8, 10, 7, col || '#b49a6a'); R(x + 2, y - 8, 4, 2, 'rgba(255,255,255,0.2)'); R(x + 4, y - 11, 4, 3, P.bark4); };
    K.roundTable = function (x, y, w) { w = w || 22; R(x - w / 2 + 2, y - 11, w - 4, 1, P.ink); R(x - w / 2, y - 10, w, 6, P.ink); R(x - w / 2 + 1, y - 10, w - 2, 5, P.bark4); R(x - w / 2 + 2, y - 10, w - 4, 1, P.hi); R(x - w / 2 + 1, y - 5, w - 2, 1, P.bark1); R(x - 2, y - 4, 4, 4, P.bark1); R(x - 5, y - 1, 10, 1, P.ink); };
    K.stool = function (x, y) { R(x - 4, y - 6, 8, 3, P.ink); R(x - 3, y - 6, 6, 2, P.bark4); R(x - 3, y - 3, 1, 3, P.bark1); R(x + 2, y - 3, 1, 3, P.bark1); };
    K.chair = function (x, y, back) { R(x - 4, y - 6, 8, 3, P.ink); R(x - 3, y - 6, 6, 2, P.bark4); R(x - 3, y - 3, 1, 3, P.bark1); R(x + 2, y - 3, 1, 3, P.bark1); if (back) { R(x - 4, y - 13, 8, 7, P.ink); R(x - 3, y - 12, 6, 6, P.bark3); R(x - 2, y - 11, 4, 1, P.bark5); } };
    K.mug = function (x, y) { R(x, y - 4, 3, 4, P.bark5); R(x, y - 4, 3, 1, P.cream2); K.px(x + 3, y - 3, P.bark5); };
    K.plate = function (x, y, food) { R(x - 3, y - 2, 7, 2, P.cream2); R(x - 2, y - 3, 5, 1, P.cream); if (food) R(x - 1, y - 4, 3, 2, food); };
    K.rug = function (x, y, w, h, a, b, edge) { R(x, y, w, h, edge || P.gold); R(x + 1, y + 1, w - 2, h - 2, a); R(x + 3, y + 3, w - 6, h - 6, b); R(x + 4, y + 4, w - 8, h - 8, a); for (var i = x + 8; i < x + w - 8; i += 10) { K.px(i, y + h / 2, edge || P.gold); K.px(i + 1, y + h / 2 - 1, edge || P.gold); K.px(i + 1, y + h / 2 + 1, edge || P.gold); K.px(i + 2, y + h / 2, edge || P.gold); } for (i = x; i < x + w; i += 2) { K.px(i, y - 1, P.cream); K.px(i, y + h, P.cream); } };
    K.plant = function (x, y) { R(x - 4, y - 6, 8, 6, P.ink); R(x - 3, y - 5, 6, 5, P.red1); R(x - 3, y - 5, 6, 1, P.red2); var i; for (i = 0; i < 7; i++) R(x - 5 + Math.floor(r() * 9), y - 13 + Math.floor(r() * 7), 3, 2, i % 2 ? P.grn2 : P.grn3); };
    K.herbs = function (x, y) { R(x, y, 1, 4, P.bark4); for (var i = 0; i < 4; i++) R(x - 2 + Math.floor(r() * 3), y + 3 + i * 2, 4, 2, [P.grn1, P.grn2, '#6a7a2a', P.grn3][i]); };
    return K;
  }

  /* ---------- free-standing props (sorted with people by their base line) ---------- */
  function prop(room, ax, ay, block, draw) { room.props.push({ y: ay * U, draw: draw }); if (block) room.blocks.push(block); }
  function anim(room, a) { room.anims.push(a); }

  /* ---------- the eight rooms ---------- */
  var BUILD = {
    blacksmith: function (K, room) {
      K.stoneWall(0, WB); K.beam(0); K.baseboard(); K.stoneFloor(WB, FB);
      // the forge: brick hearth, iron hood, coal bed
      K.R(22, 4, 50, 4, P.metal0); K.R(26, 8, 42, 14, P.metal1); K.R(26, 8, 42, 1, P.metal2); K.R(30, 20, 34, 3, P.metal0);
      var f = K.fireplace(18, 22, 58, 40); K.R(f.x, f.y + f.h - 6, f.w, 6, P.amb0); anim(room, { k: 'fire', x: f.x + 2, y: f.y + 6, w: f.w - 4, h: f.h - 8, hot: true }); anim(room, { k: 'glow', x: 47, y: 52, r: 60, c: '255,130,40', a: 0.5 }); anim(room, { k: 'sparks', x: 47, y: 46, w: 30 });
      room.blocks.push([16, 50, 80, 66]);
      // the weapon rack and the round shield
      K.R(94, 16, 60, 3, P.bark3); K.R(94, 40, 60, 3, P.bark3); [98, 108, 118, 128, 138].forEach(function (x, i) { K.R(x, 12, 2, 28, P.metal2); K.R(x, 12, 1, 28, P.metal3); K.R(x - 2, 34, 6, 2, P.gold); K.R(x, 36, 2, 6, P.bark4); if (i === 2) { K.R(x - 4, 14, 4, 7, P.metal2); } });
      K.R(148, 12, 3, 30, P.bark4); K.R(144, 12, 10, 8, P.metal2); K.R(144, 12, 10, 1, P.metal3);
      K.R(160, 12, 22, 22, P.ink); K.R(161, 13, 20, 20, P.red1); K.R(163, 15, 16, 16, P.red2); K.R(169, 13, 4, 20, P.gold); K.R(161, 21, 20, 4, P.gold); K.R(169, 21, 4, 4, P.metal3);
      // tool board with hammers and tongs
      K.R(190, 10, 40, 30, P.bark2); K.R(190, 10, 40, 1, P.bark4); [194, 203, 212, 221].forEach(function (x, i) { K.R(x + 1, 13, 1, 2, P.metal1); if (i % 2) { K.R(x, 15, 2, 14, P.bark4); K.R(x - 2, 15, 6, 4, P.metal2); } else { K.R(x, 15, 1, 18, P.metal2); K.R(x + 3, 15, 1, 18, P.metal2); K.R(x, 15, 4, 1, P.metal3); } });
      K.sign(92, 46, 60, 'BRANN\'S FORGE');
      K.lantern(88, 5, 30); anim(room, { k: 'glow', x: 88, y: 27, r: 40, c: '255,190,90', a: 0.35 }); K.lantern(186, 5, 30); anim(room, { k: 'glow', x: 186, y: 27, r: 40, c: '255,190,90', a: 0.35 });
      // the workbench against the wall
      K.counter(170, 50, 60, 14, P.bark4, P.bark2); K.R(176, 47, 10, 3, P.metal1); K.R(192, 46, 3, 4, P.metal2); K.R(200, 48, 14, 2, P.bark5); K.R(218, 45, 6, 5, P.metal1); room.blocks.push([168, 48, 232, 66]);
      // anvil on its stump, quench barrel, coal, a barrel of spears
      prop(room, 118, 100, [104, 90, 132, 102], function (k) { k.R(108, 92, 20, 8, P.ink); k.R(109, 93, 18, 6, P.bark3); k.R(111, 93, 3, 6, P.bark4); k.R(105, 84, 26, 3, P.ink); k.R(106, 84, 24, 2, P.metal2); k.R(106, 84, 24, 1, P.metal3); k.R(101, 84, 5, 2, P.metal2); k.R(112, 87, 12, 5, P.metal1); k.R(114, 82, 4, 2, P.amb2); });
      anim(room, { k: 'sparks', x: 116, y: 84, w: 8, rare: true });
      prop(room, 146, 102, [138, 90, 154, 104], function (k) { k.barrel(140, 102); k.R(141, 88, 10, 2, '#2a5a6a'); k.R(142, 88, 4, 1, '#5aa0b0'); });
      prop(room, 214, 128, [198, 116, 230, 130], function (k) { k.R(200, 120, 28, 8, P.ink); for (var i = 0; i < 26; i += 3) k.R(201 + i, 118 + (i % 4), 3, 3, i % 2 ? '#1c1c22' : '#2e2e36'); k.R(204, 117, 2, 1, P.amb1); });
      prop(room, 20, 116, [8, 104, 32, 118], function (k) { k.barrel(12, 116); [14, 17, 20].forEach(function (x, i) { k.R(x, 88 + i * 2, 1, 16, P.bark5); k.R(x - 1, 86 + i * 2, 3, 3, P.metal3); }); });
      room.keeper = { at: [118, 80] };
    },

    goods: function (K, room) {
      K.logWall(0, WB); K.beam(0); K.posts([0, 98, 136, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB);
      // shelves of everything
      [12, 26, 40].forEach(function (y, row) {
        K.shelf(8, y, 86); K.shelf(142, y, 88);
        for (var x = 11; x < 90; x += 7) { var t = (x + row * 3) % 4; if (t === 0) K.jar(x, y, [P.amb2, P.red2, P.grn2][row]); else if (t === 1) K.sackSmall(x, y, row === 1 ? '#a08a5a' : P.cream); else if (t === 2) K.bottle(x + 1, y, [P.teal, P.pur3, P.amb1][row]); else { K.R(x, y - 5, 6, 5, P.ink); K.R(x + 1, y - 4, 4, 4, P.bark4); } }
        for (x = 145; x < 226; x += 8) { var u = (x + row) % 3; if (u === 0) { K.R(x, y - 4, 7, 4, P.bark4); K.R(x + 1, y - 6, 5, 2, P.bark5); } else if (u === 1) { K.R(x + 1, y - 6, 6, 6, P.ink); K.R(x + 2, y - 5, 4, 4, '#a08a5a'); K.R(x + 3, y - 4, 2, 2, P.bark3); } else K.bottle(x + 2, y, row === 2 ? P.red1 : P.grn2, true); }
      });
      K.window(104, 10, 28, 24); K.banner(110, 38, 16, 14);
      K.lantern(60, 5, 52); anim(room, { k: 'glow', x: 60, y: 49, r: 50, c: '255,180,90', a: 0.4 }); K.lantern(182, 5, 52); anim(room, { k: 'glow', x: 182, y: 49, r: 50, c: '255,180,90', a: 0.4 });
      K.rug(84, 100, 72, 30, P.red1, P.red0);
      // the counter, with scale, ledger and a jar of sweets
      prop(room, 120, 86, [66, 70, 174, 88], function (k) { k.counter(68, 72, 104, 14, P.bark5, P.bark3); k.R(78, 66, 10, 1, P.metal2); k.R(82, 66, 2, 6, P.metal1); k.R(76, 68, 4, 2, P.gold); k.R(86, 68, 4, 2, P.gold); k.R(98, 69, 14, 3, P.cream); k.R(104, 69, 1, 3, P.bark1); k.jar(150, 72, P.red2); k.R(151, 68, 3, 1, P.amb3); k.candle(128, 72); k.R(160, 69, 8, 3, P.bark4); });
      anim(room, { k: 'flame', x: 129, y: 66 });
      prop(room, 20, 112, [8, 98, 44, 114], function (k) { k.barrel(9, 112); k.barrel(23, 112); k.R(10, 97, 10, 1, '#c9a860'); });
      prop(room, 30, 132, [12, 118, 52, 134], function (k) { k.sack(14, 132); k.sack(26, 133, '#9a8456'); k.sack(38, 132); k.sack(20, 125, '#a89060'); });
      prop(room, 212, 132, [194, 100, 232, 134], function (k) { k.crate(196, 132, 14); k.crate(212, 132, 16); k.crate(204, 118, 14); k.R(214, 104, 12, 3, '#7a2a3e'); k.R(214, 104, 12, 1, '#c9a860'); });
      prop(room, 186, 112, [178, 102, 196, 114], function (k) { k.R(180, 106, 14, 6, P.ink); k.R(181, 107, 12, 4, '#a89060'); k.R(184, 107, 6, 4, '#8a7448'); k.R(186, 108, 2, 2, P.bark2); });
      room.keeper = { at: [120, 68] };
    },

    inn: function (K, room) {
      K.logWall(0, WB); K.beam(0); K.posts([0, 88, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB);
      // the key board behind the desk
      K.R(20, 12, 46, 26, P.bark1); K.R(21, 13, 44, 24, P.bark3); K.text('ROOMS', 43, 17, P.gold2, 5); for (var i = 0; i < 6; i++) { var kx = 24 + i * 7; K.px(kx + 1, 22, P.metal2); K.R(kx, 24, 3, 3, P.gold); K.R(kx + 1, 27, 1, 5, P.gold); K.px(kx + 2, 31, P.gold); }
      // the staircase up to the rooms
      for (i = 0; i < 9; i++) { K.R(96 + i * 4, 50 - i * 5, 30 - i * 2, 5, i % 2 ? P.bark4 : P.bark3); K.R(96 + i * 4, 50 - i * 5, 30 - i * 2, 1, P.hi); }
      K.R(96, 8, 2, 50, P.bark1); for (i = 0; i < 9; i++) K.R(98 + i * 4, 44 - i * 5, 1, 8, P.bark5); K.R(96, 42, 38, 1, P.bark5);
      room.blocks.push([92, 30, 132, 60]);
      // the great hearth
      var f = K.fireplace(150, 12, 56, 46); anim(room, { k: 'fire', x: f.x + 2, y: f.y + 6, w: f.w - 4, h: f.h - 6 }); anim(room, { k: 'glow', x: 178, y: 44, r: 80, c: '255,140,50', a: 0.55 }); room.blocks.push([148, 50, 208, 60]);
      K.candle(156, 20); K.candle(198, 20); anim(room, { k: 'flame', x: 157, y: 14 }); anim(room, { k: 'flame', x: 199, y: 14 }); K.jar(174, 20, P.pur3); K.R(166, 2, 24, 6, P.bark4); K.R(170, 3, 16, 4, P.grn1);
      K.window(214, 16, 18, 22); K.banner(70, 14, 12, 14);
      K.lantern(130, 5, 22); anim(room, { k: 'glow', x: 130, y: 19, r: 45, c: '255,180,90', a: 0.35 });
      K.rug(52, 90, 84, 40, P.red1, P.pur1);
      // the desk
      prop(room, 48, 84, [14, 68, 84, 86], function (k) { k.counter(16, 70, 66, 14, P.bark5, P.bark3); k.R(24, 66, 12, 4, P.cream); k.R(29, 66, 1, 4, P.bark1); k.R(60, 65, 6, 5, P.metal1); k.R(61, 64, 4, 1, P.metal2); k.candle(72, 70); });
      anim(room, { k: 'flame', x: 73, y: 64 });
      // an armchair by the fire, and two tables
      prop(room, 196, 82, [184, 70, 208, 84], function (k) { k.R(186, 68, 20, 14, P.ink); k.R(187, 69, 18, 12, P.red1); k.R(187, 69, 18, 4, P.red2); k.R(184, 73, 4, 9, P.red1); k.R(204, 73, 4, 9, P.red1); k.R(189, 76, 14, 3, P.red2); });
      [[160, 108], [200, 126], [36, 124]].forEach(function (t) { prop(room, t[0], t[1], [t[0] - 13, t[1] - 10, t[0] + 13, t[1] + 1], function (k) { k.chair(t[0] - 15, t[1] - 1, true); k.chair(t[0] + 15, t[1] - 1, true); k.roundTable(t[0], t[1], 24); k.mug(t[0] - 6, t[1] - 10); k.candle(t[0] + 3, t[1] - 10); }); anim(room, { k: 'flame', x: t[0] + 4, y: t[1] - 16 }); });
      room.keeper = { at: [48, 66] };
    },

    restaurant: function (K, room) {
      K.logWall(0, WB, [P.bark3, P.bark3, P.bark4, P.bark3]); K.beam(0); K.posts([0, 112, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB, [P.plank2, P.plank3, P.plank2, '#7a5230']);
      // the menu board
      K.R(14, 10, 46, 32, P.bark1); K.R(16, 12, 42, 28, '#1f2e25'); K.text('TODAY', 37, 17, P.cream2, 5); ['Stew', 'Bread', 'Pie', 'Cider'].forEach(function (s, i) { K.R(20, 22 + i * 4, 14 + (i * 5) % 9, 1, '#9fb8a8'); K.R(46, 22 + i * 4, 6, 1, P.gold); });
      K.window(70, 10, 30, 26); K.banner(122, 12, 12, 14);
      // the kitchen: pan rack, stove with pots, shelf of plates
      K.R(146, 6, 86, 2, P.metal1); [150, 162, 176, 190, 204, 218].forEach(function (x, i) { K.R(x + 2, 8, 1, 4, P.metal1); if (i % 2) { K.R(x - 1, 12, 8, 8, P.ink); K.R(x, 13, 6, 6, P.metal1); K.R(x + 3, 9, 1, 4, P.bark4); } else { K.R(x, 12, 6, 2, P.bark4); K.R(x + 2, 14, 2, 6, P.bark4); } });
      K.R(150, 26, 54, 32, P.ink); K.R(151, 27, 52, 30, P.metal0); K.R(151, 27, 52, 2, P.metal1); K.R(156, 44, 42, 10, '#0d0805'); anim(room, { k: 'fire', x: 158, y: 46, w: 38, h: 8, low: true }); anim(room, { k: 'glow', x: 177, y: 48, r: 50, c: '255,140,50', a: 0.45 });
      K.R(156, 20, 16, 8, P.ink); K.R(157, 21, 14, 6, P.metal1); K.R(157, 21, 14, 1, P.metal2); K.R(178, 18, 20, 10, P.ink); K.R(179, 19, 18, 8, '#5a2a1a'); K.R(179, 19, 18, 1, P.amb1);
      anim(room, { k: 'steam', x: 164, y: 18 }); anim(room, { k: 'steam', x: 188, y: 16 }); anim(room, { k: 'bubbles', x: 180, y: 19, w: 16, c: '#a8502a' });
      K.shelf(208, 30, 24); for (var i = 0; i < 4; i++) K.R(210 + i * 5, 26, 4, 4, P.cream2); K.shelf(208, 44, 24); K.bottle(211, 44, P.red1, true); K.bottle(217, 44, P.grn2, true); K.jar(223, 44, P.amb2);
      room.blocks.push([148, 24, 234, 60]);
      K.lantern(60, 5, 50); anim(room, { k: 'glow', x: 60, y: 47, r: 50, c: '255,180,90', a: 0.4 }); K.lantern(128, 5, 44); anim(room, { k: 'glow', x: 128, y: 41, r: 45, c: '255,180,90', a: 0.35 });
      // the pass (serving counter) with bread and a pie
      prop(room, 176, 78, [124, 62, 232, 80], function (k) { k.counter(126, 64, 106, 14, P.bark5, P.bark3); k.R(132, 60, 10, 4, '#c9883a'); k.R(133, 60, 8, 1, '#e8b060'); k.R(150, 60, 12, 4, P.cream2); k.R(152, 59, 8, 2, '#a04a2a'); k.plate(176, 64, '#a8702a'); k.plate(190, 64, P.grn2); k.mug(204, 64); k.R(214, 60, 10, 4, P.bark4); });
      // three dining tables with checked cloths
      [[38, 98], [92, 120], [36, 132]].forEach(function (t, n) {
        prop(room, t[0], t[1], [t[0] - 16, t[1] - 10, t[0] + 16, t[1] + 1], function (k) {
          k.chair(t[0] - 19, t[1] - 1, true); k.chair(t[0] + 19, t[1] - 1, true);
          k.R(t[0] - 15, t[1] - 11, 30, 8, P.ink); k.R(t[0] - 14, t[1] - 10, 28, 6, P.cream); for (var i = 0; i < 28; i += 4) { k.R(t[0] - 14 + i, t[1] - 10, 2, 6, n === 1 ? P.red2 : P.red1); } k.R(t[0] - 14, t[1] - 5, 28, 2, P.red0); k.R(t[0] - 10, t[1] - 3, 2, 3, P.bark1); k.R(t[0] + 8, t[1] - 3, 2, 3, P.bark1);
          k.plate(t[0] - 6, t[1] - 9, n ? '#a8702a' : '#7a4a2a'); k.plate(t[0] + 7, t[1] - 9, P.grn2); k.candle(t[0], t[1] - 9);
        }); anim(room, { k: 'flame', x: t[0] + 1, y: t[1] - 15 });
      });
      prop(room, 214, 130, [200, 116, 230, 132], function (k) { k.barrel(202, 130); k.barrel(216, 130); k.R(204, 114, 8, 2, P.red1); });
      room.keeper = { at: [176, 60] };
    },

    magic: function (K, room) {
      K.panelWall(0, WB, P.pur0, P.pur1); K.beam(0); K.posts([0, 68, 166, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB, [P.plank0, P.plank1, P.plank1, '#3a2a30']);
      // tall bookcases
      [[8, 58], [176, 56]].forEach(function (b) { K.R(b[0], 4, b[1], 54, P.ink); K.R(b[0] + 1, 5, b[1] - 2, 52, P.bark1); for (var y = 14; y < 56; y += 11) { K.books(b[0] + 3, y, b[1] - 6); K.R(b[0] + 1, y, b[1] - 2, 2, P.bark4); } });
      room.blocks.push([6, 50, 68, 60]); room.blocks.push([174, 50, 234, 60]);
      // the crystal display: glowing bottles and crystals
      K.shelf(76, 18, 88); K.shelf(76, 34, 88);
      for (var x = 79; x < 160; x += 9) { K.bottle(x, 18, [P.pur3, P.pur4, '#6a5ad0', P.pur3][(x / 9 | 0) % 4], true); K.R(x + 4, 31, 3, 3, P.pur4); K.px(x + 5, 29, P.pur5); K.R(x + 4, 30, 1, 1, P.pur5); }
      anim(room, { k: 'twinkle', x: 76, y: 6, w: 88, h: 30, c: '226,204,255' }); anim(room, { k: 'glow', x: 120, y: 24, r: 70, c: '170,110,255', a: 0.45 });
      K.sign(92, 42, 56, 'ARCANA', P.pur5);
      // floating candles
      anim(room, { k: 'floatcandles', pts: [[30, 66], [70, 70], [170, 70], [210, 66], [118, 62]] });
      // the rune circle on the floor (it pulses)
      anim(room, { k: 'rune', x: 120, y: 116, rx: 30, ry: 12 });
      // the counter: crystal ball, open book, candles
      prop(room, 120, 84, [82, 68, 158, 86], function (k) { k.counter(84, 70, 72, 14, '#4a3058', P.pur1); k.R(94, 66, 16, 4, P.cream); k.R(101, 66, 2, 4, P.bark1); k.R(95, 67, 5, 1, P.bark2); k.R(104, 68, 5, 1, P.bark2); k.R(124, 68, 10, 2, P.gold); k.candle(146, 70); });
      anim(room, { k: 'orb', x: 129, y: 62, r: 5 }); anim(room, { k: 'flame', x: 147, y: 64 });
      prop(room, 210, 118, [200, 106, 220, 120], function (k) { k.R(206, 104, 8, 14, P.ink); k.R(207, 105, 6, 12, P.st3); k.R(204, 102, 12, 3, P.st4); k.R(203, 117, 14, 2, P.st2); });
      anim(room, { k: 'orb', x: 210, y: 96, r: 5, c: '120,220,255' });
      prop(room, 26, 128, [12, 118, 42, 130], function (k) { for (var i = 0; i < 4; i++) { k.R(14 + i, 126 - i * 3, 24 - i * 2, 3, [P.red1, P.pur2, P.grn1, P.teal][i]); k.R(14 + i, 126 - i * 3, 24 - i * 2, 1, 'rgba(255,255,255,0.18)'); } k.candle(26, 114); });
      anim(room, { k: 'flame', x: 27, y: 108 });
      room.keeper = { at: [120, 66] };
    },

    casino: function (K, room) {
      K.panelWall(0, WB, '#1c1226', '#2a1838'); K.beam(0); K.posts([0, 96, 150, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB, [P.plank0, P.plank1, '#3a2030', P.plank1]);
      K.R(0, 6, AW, 1, P.gold); anim(room, { k: 'lights', y: 8, step: 8 });
      K.sign(14, 10, 76, 'PRIZE ARCADE', P.pur5);
      // three prize machines against the wall
      [12, 40, 68].forEach(function (x, i) { K.R(x, 24, 24, 34, P.ink); K.R(x + 1, 25, 22, 32, ['#5a2a6a', '#2a4a6a', '#6a2a3a'][i]); K.R(x + 1, 25, 22, 2, P.gold); K.R(x + 4, 29, 16, 12, '#0a0a14'); K.R(x + 4, 44, 16, 4, P.metal0); K.R(x + 6, 45, 3, 2, P.red2); K.R(x + 11, 45, 3, 2, P.grn3); K.R(x + 16, 45, 2, 2, P.amb3); K.R(x + 2, 52, 20, 3, P.bark1); anim(room, { k: 'screen', x: x + 4, y: 29, w: 16, h: 12, seed: i }); });
      room.blocks.push([10, 52, 94, 60]);
      // the lucky wheel and its odds board (no real money: tokens only, odds on display)
      anim(room, { k: 'wheel', x: 116, y: 26, r: 15 }); K.R(115, 42, 3, 14, P.bark3);
      K.R(136, 10, 22, 40, P.bark1); K.R(137, 11, 20, 38, '#1f2e25'); K.text('ODDS', 147, 15, P.gold2, 5); ['1:2', '1:4', '1:8', '1:20'].forEach(function (s, i) { K.text(s, 147, 22 + i * 7, P.cream2, 5); });
      // prize shelf
      K.shelf(164, 18, 66); K.shelf(164, 34, 66); for (var x = 167; x < 226; x += 9) { K.R(x, 11, 7, 7, P.ink); K.R(x + 1, 12, 5, 5, [P.red2, P.pur3, P.grn3, P.amb2, '#5a8ad0', P.red1, P.pur4][(x / 9 | 0) % 7]); K.R(x + 2, 12, 3, 1, 'rgba(255,255,255,0.35)'); K.R(x, 27, 6, 7, P.cream); K.R(x + 1, 28, 4, 2, P.red1); }
      K.text('TOKENS ONLY', 197, 44, P.gold2, 5);
      anim(room, { k: 'glow', x: 120, y: 30, r: 80, c: '190,90,255', a: 0.4 });
      // the token counter
      prop(room, 192, 80, [150, 64, 232, 82], function (k) { k.counter(152, 66, 80, 14, P.gold, '#4a2a5a'); for (var i = 0; i < 5; i++) { k.R(160 + i * 4, 62 - i % 2, 3, 4, P.gold); k.R(160 + i * 4, 62 - i % 2, 3, 1, P.gold2); } k.R(204, 60, 12, 6, P.metal0); k.R(205, 61, 10, 3, '#3ad08a'); });
      // the card table (green felt) and the dice table
      prop(room, 92, 112, [66, 98, 118, 114], function (k) { k.chair(62, 110, true); k.chair(122, 110, true); k.R(68, 98, 48, 12, P.ink); k.R(69, 99, 46, 10, P.bark4); k.R(71, 100, 42, 8, '#1e5a3a'); k.R(71, 100, 42, 1, '#2e7a4e'); k.R(78, 102, 5, 4, P.cream2); k.R(84, 102, 5, 4, P.cream2); k.px(80, 103, P.red2); k.px(86, 104, P.ink); k.R(96, 103, 6, 2, P.gold); k.R(104, 101, 4, 3, P.pur3); k.R(76, 109, 2, 4, P.bark1); k.R(106, 109, 2, 4, P.bark1); });
      prop(room, 192, 126, [176, 114, 208, 128], function (k) { k.R(178, 114, 30, 10, P.ink); k.R(179, 115, 28, 8, '#5a1a2a'); k.R(180, 116, 26, 6, '#7a2a3e'); k.R(186, 117, 4, 4, P.cream2); k.px(187, 118, P.ink); k.px(188, 119, P.ink); k.R(194, 118, 4, 4, P.cream2); k.px(195, 119, P.ink); k.R(181, 123, 2, 4, P.bark1); k.R(203, 123, 2, 4, P.bark1); });
      room.keeper = { at: [192, 62] };
    },

    apothecary: function (K, room) {
      K.logWall(0, WB, [P.bark2, P.bark2, P.bark3, '#3a3a22']); K.beam(0); K.posts([0, 92, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB);
      // potion wall
      [14, 28, 42].forEach(function (y, row) { K.shelf(6, y, 84); for (var x = 9; x < 86; x += 6) K.bottle(x, y, [P.grn3, '#3ab0a0', P.red2, P.grn2, '#d0c040', P.pur3][(x / 6 + row) % 6 | 0], (x + row) % 3 === 0); });
      anim(room, { k: 'glow', x: 48, y: 28, r: 64, c: '110,230,120', a: 0.4 }); anim(room, { k: 'twinkle', x: 6, y: 6, w: 84, h: 36, c: '170,255,170' });
      // the seed drawers
      K.R(98, 22, 24, 36, P.ink); K.R(99, 23, 22, 34, P.bark3); for (var y = 25; y < 55; y += 6) for (var x = 101; x < 119; x += 6) { K.R(x, y, 5, 4, P.bark4); K.px(x + 2, y + 2, P.gold); }
      room.blocks.push([96, 50, 124, 60]);
      // herbs hanging from the beam
      for (x = 130; x < 232; x += 7) K.herbs(x, 5);
      K.window(206, 22, 22, 22); K.banner(132, 24, 14, 16); K.sign(150, 26, 48, 'REMEDIES', P.grn4);
      K.lantern(170, 5, 20); anim(room, { k: 'glow', x: 170, y: 17, r: 45, c: '255,190,90', a: 0.35 });
      // cauldron
      prop(room, 56, 108, [40, 94, 72, 110], function (k) { k.R(46, 108, 4, 2, P.ink); k.R(62, 108, 4, 2, P.ink); k.R(42, 94, 28, 14, P.ink); k.R(43, 95, 26, 12, P.metal0); k.R(44, 96, 4, 9, P.metal1); k.R(40, 93, 32, 3, P.metal1); k.R(41, 93, 30, 1, P.metal2); k.R(43, 91, 26, 2, '#3aa04a'); k.R(46, 106, 20, 3, P.amb1); k.R(48, 107, 16, 2, P.amb2); });
      anim(room, { k: 'bubbles', x: 44, y: 91, w: 24, c: '#7de08a' }); anim(room, { k: 'steam', x: 56, y: 86, c: '160,255,170' }); anim(room, { k: 'glow', x: 56, y: 96, r: 40, c: '110,230,120', a: 0.45 }); anim(room, { k: 'fire', x: 46, y: 104, w: 20, h: 5, low: true });
      // the counter: mortar and pestle, scales, jars
      prop(room, 160, 84, [120, 68, 200, 86], function (k) { k.counter(122, 70, 76, 14, P.bark5, P.bark3); k.R(130, 66, 8, 4, P.st3); k.R(131, 66, 6, 1, P.st4); k.R(136, 62, 2, 5, P.bark4); k.R(148, 64, 10, 1, P.metal2); k.R(152, 64, 2, 6, P.metal1); k.R(147, 66, 3, 1, P.gold); k.R(156, 66, 3, 1, P.gold); k.jar(168, 70, P.grn3); k.jar(176, 70, P.red2); k.jar(184, 70, '#d0c040'); });
      prop(room, 214, 116, [204, 104, 224, 118], function (k) { k.plant(214, 116); });
      prop(room, 226, 132, [216, 120, 234, 134], function (k) { k.plant(226, 132); });
      prop(room, 18, 132, [8, 118, 30, 134], function (k) { k.sack(8, 132, '#7a8a4a'); k.sack(18, 133, '#9a8456'); });
      room.keeper = { at: [160, 66] };
    },

    pub: function (K, room) {
      K.logWall(0, WB); K.beam(0); K.posts([0, 70, 118, 234], 5, WB); K.baseboard(); K.plankFloor(WB, FB);
      // the hearth
      var f = K.fireplace(12, 14, 50, 44); anim(room, { k: 'fire', x: f.x + 2, y: f.y + 6, w: f.w - 4, h: f.h - 6 }); anim(room, { k: 'glow', x: 37, y: 44, r: 75, c: '255,140,50', a: 0.55 }); room.blocks.push([10, 50, 64, 60]);
      K.R(20, 4, 30, 6, P.bark4); K.text('PUB', 35, 7, P.gold2, 5);
      // the dartboard
      K.R(80, 12, 16, 16, P.ink); K.R(81, 13, 14, 14, P.cream); K.R(83, 15, 10, 10, P.red1); K.R(85, 17, 6, 6, P.cream); K.R(87, 19, 2, 2, P.red2); K.px(84, 18, P.metal3); K.px(90, 22, P.metal3);
      K.banner(98, 12, 14, 16);
      // bottles and kegs behind the bar
      K.shelf(124, 14, 104); K.shelf(124, 28, 104); for (var x = 127; x < 224; x += 6) { K.bottle(x, 14, [P.grn2, P.amb1, P.red1, P.teal][(x / 6 | 0) % 4], (x / 6 | 0) % 2 === 0); if ((x / 6 | 0) % 3) K.mug(x, 28); }
      [132, 152, 172].forEach(function (x) { K.R(x, 36, 16, 14, P.ink); K.R(x + 1, 37, 14, 12, P.bark3); K.R(x + 1, 40, 14, 1, P.metal1); K.R(x + 1, 46, 14, 1, P.metal1); K.R(x + 6, 42, 4, 3, P.bark0); K.R(x + 7, 48, 2, 4, P.metal2); });
      room.blocks.push([120, 32, 232, 60]);
      K.lantern(96, 5, 40); anim(room, { k: 'glow', x: 96, y: 37, r: 50, c: '255,180,90', a: 0.4 }); K.lantern(200, 5, 34); anim(room, { k: 'glow', x: 200, y: 31, r: 50, c: '255,180,90', a: 0.35 });
      // the bar, with taps, mugs and stools
      prop(room, 176, 78, [120, 62, 232, 80], function (k) { k.counter(122, 64, 110, 14, P.bark5, P.bark3); [136, 146, 156].forEach(function (x) { k.R(x, 56, 2, 8, P.metal2); k.R(x - 1, 55, 4, 2, P.gold); }); k.mug(170, 64); k.mug(186, 64); k.mug(214, 64); k.R(196, 61, 10, 3, P.cream); });
      [[136, 92], [158, 92], [210, 92]].forEach(function (s) { prop(room, s[0], s[1], [s[0] - 4, s[1] - 6, s[0] + 4, s[1] + 1], function (k) { k.stool(s[0], s[1]); }); });
      // tables with regulars
      [[50, 102, 2], [92, 126, 1], [40, 134, 0]].forEach(function (t) {
        prop(room, t[0], t[1], [t[0] - 13, t[1] - 10, t[0] + 13, t[1] + 1], function (k) { k.stool(t[0] - 16, t[1]); k.stool(t[0] + 16, t[1]); k.roundTable(t[0], t[1], 24); k.mug(t[0] - 7, t[1] - 10); k.mug(t[0] + 4, t[1] - 10); });
      });
      room.patrons = [{ at: [34, 100], cloak: '#4a3a5a', hair: '#2a1e18' }, { at: [66, 100], cloak: '#5a4a2a', hair: '#8a6a3a' }, { at: [108, 124], cloak: '#2a4a3a', hair: '#1a1a1a' }, { at: [158, 90], cloak: '#6a3a2a', hair: '#5a3a22' }];
      prop(room, 216, 132, [204, 118, 232, 134], function (k) { k.barrel(206, 132); k.barrel(219, 132); k.barrel(212, 120); });
      room.keeper = { at: [176, 60] };
    }
  };

  /* ---------- animation (drawn each frame in art pixels) ---------- */
  function drawAnim(c, a, t, room) {
    var i, x, y, f;
    function R(x, y, w, h, col) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); }
    switch (a.k) {
      case 'fire': // flickering pixel flames
        for (i = 0; i < a.w; i += 2) {
          var hgt = (a.low ? 0.55 : 1) * a.h * (0.45 + 0.35 * Math.sin(t * 9 + i * 1.7) * Math.sin(t * 5.3 + i * 0.6) + 0.2 * Math.sin(t * 13 + i)), base = a.y + a.h;
          hgt = Math.max(2, hgt); R(a.x + i, base - hgt, 2, hgt, '#c0441a'); R(a.x + i, base - hgt * 0.72, 2, hgt * 0.72, '#f08a28'); R(a.x + i, base - hgt * 0.4, 2, hgt * 0.4, '#ffd060');
        }
        if (a.hot) R(a.x, a.y + a.h - 2, a.w, 2, '#ffe9a0');
        break;
      case 'flame': f = Math.sin(t * 12 + a.x) > 0 ? 1 : 0; R(a.x, a.y - f, 1, 2 + f, '#ffb648'); R(a.x, a.y + 1, 1, 1, '#fff0b0'); break;
      case 'sparks':
        for (i = 0; i < (a.rare ? 3 : 6); i++) { var ph = (t * (a.rare ? 0.6 : 1.3) + i * 0.37) % 1; if (a.rare && ph > 0.4) continue; x = a.x + Math.sin(i * 7.1 + Math.floor(t * (a.rare ? 0.6 : 1.3) + i * 0.37) * 3.3) * a.w * ph; y = a.y - ph * 26 + ph * ph * 10; R(x, y, 1, 1, ph < 0.5 ? '#fff0b0' : '#f09a2e'); }
        break;
      case 'steam': for (i = 0; i < 4; i++) { var s = (t * 0.45 + i / 4) % 1; c.fillStyle = 'rgba(' + (a.c || '230,230,240') + ',' + (0.35 * (1 - s)) + ')'; c.fillRect(Math.round(a.x + Math.sin(t * 2 + i * 2) * 3 * s - 1), Math.round(a.y - s * 20), 3 + Math.round(s * 3), 2 + Math.round(s * 2)); } break;
      case 'bubbles': for (i = 0; i < a.w; i += 4) { var b = (t * 1.4 + i * 0.37) % 1; if (b < 0.55) R(a.x + i + (b > 0.3 ? 1 : 0), a.y - b * 3, b > 0.4 ? 2 : 1, b > 0.4 ? 2 : 1, a.c); } break;
      case 'twinkle': for (i = 0; i < 7; i++) { var tw = Math.sin(t * 2.3 + i * 2.1); if (tw < 0.6) continue; x = a.x + ((i * 37 + Math.floor(t * 0.4 + i) * 13) % a.w); y = a.y + ((i * 23 + Math.floor(t * 0.4 + i) * 7) % a.h); c.fillStyle = 'rgba(' + a.c + ',' + ((tw - 0.6) * 2.5) + ')'; c.fillRect(x, y, 1, 1); c.fillRect(x - 1, y, 3, 0.5); } break;
      case 'floatcandles': a.pts.forEach(function (q, n) { var by = q[1] - 36 + Math.sin(t * 1.4 + n * 1.3) * 2; R(q[0], by, 2, 5, P.cream); R(q[0], by, 2, 1, P.cream2); R(q[0], by - 2 - (Math.sin(t * 11 + n) > 0 ? 1 : 0), 1, 2, '#ffb648'); c.fillStyle = 'rgba(255,190,90,0.12)'; c.fillRect(q[0] - 3, by - 5, 8, 8); }); break;
      case 'rune': // a pulsing circle of runes on the floor
        var pu = 0.45 + 0.35 * Math.sin(t * 1.8); c.save(); c.strokeStyle = 'rgba(180,140,255,' + pu + ')'; c.lineWidth = 1; c.beginPath(); c.ellipse(a.x, a.y, a.rx, a.ry, 0, 0, PI2); c.stroke(); c.beginPath(); c.ellipse(a.x, a.y, a.rx - 5, a.ry - 2, 0, 0, PI2); c.stroke();
        for (i = 0; i < 8; i++) { var an = i / 8 * PI2 + t * 0.3; R(a.x + Math.cos(an) * (a.rx - 2.5) - 1, a.y + Math.sin(an) * (a.ry - 1) - 1, 2, 2, 'rgba(226,204,255,' + pu + ')'); } c.restore(); break;
      case 'orb': var oc = a.c || '190,140,255', og = c.createRadialGradient(a.x, a.y, 0, a.x, a.y, a.r * 2.4); og.addColorStop(0, 'rgba(' + oc + ',0.55)'); og.addColorStop(1, 'rgba(' + oc + ',0)'); c.fillStyle = og; c.fillRect(a.x - a.r * 2.4, a.y - a.r * 2.4, a.r * 4.8, a.r * 4.8);
        R(a.x - a.r, a.y - a.r + 1, a.r * 2, a.r * 2 - 2, 'rgba(' + oc + ',0.85)'); R(a.x - a.r + 1, a.y - a.r, a.r * 2 - 2, a.r * 2, 'rgba(' + oc + ',0.85)'); R(a.x - a.r + 2, a.y - a.r + 1, 2, 2, '#ffffff'); R(a.x - 2 + Math.sin(t * 1.7) * 2, a.y - 1 + Math.cos(t * 1.3), 3, 2, 'rgba(255,255,255,0.5)'); break;
      case 'lights': for (x = 4; x < AW; x += a.step) { var on = Math.floor(t * 3 + x / a.step) % 3; R(x, a.y, 2, 2, ['#ff6a8a', '#ffd24a', '#8ad0ff'][on]); R(x, a.y + 2, 2, 1, 'rgba(0,0,0,0.4)'); } break;
      case 'screen': for (i = 0; i < 3; i++) R(a.x + 2 + i * 5, a.y + 3, 4, 6, ['#ff6a8a', '#ffd24a', '#8ad0ff', '#7de08a'][(Math.floor(t * 4) + i + a.seed) % 4]); R(a.x, a.y + 10, a.w, 1, 'rgba(255,255,255,' + (0.3 + 0.3 * Math.sin(t * 5 + a.seed)) + ')'); break;
      case 'wheel': // the lucky wheel turns slowly
        c.save(); c.translate(a.x, a.y); c.rotate(t * 0.6); var cols = ['#7a2a3e', '#d9a83a', '#563a7a', '#3c7a4a', '#a8414e', '#4a6aa8', '#d9a83a', '#563a7a'];
        for (i = 0; i < 8; i++) { c.fillStyle = cols[i]; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, a.r, i / 8 * PI2, (i + 1) / 8 * PI2); c.closePath(); c.fill(); }
        c.strokeStyle = P.gold2; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, a.r, 0, PI2); c.stroke(); c.restore(); R(a.x - 2, a.y - 2, 4, 4, P.gold2); R(a.x - 1, a.y - a.r - 3, 2, 4, P.cream2); break;
    }
  }
  function drawGlow(c, a, t) {
    var fl = a.a * (0.85 + 0.15 * Math.sin(t * 7 + a.x) * Math.sin(t * 3.1 + a.y)), g = c.createRadialGradient(a.x, a.y, 0, a.x, a.y, a.r);
    g.addColorStop(0, 'rgba(' + a.c + ',' + fl * 0.55 + ')'); g.addColorStop(1, 'rgba(' + a.c + ',0)'); c.fillStyle = g; c.fillRect(a.x - a.r, a.y - a.r, a.r * 2, a.r * 2);
  }

  /* ---------- people inside (keeper behind the counter, regulars in the pub) ---------- */
  function drawSitter(c, x, y, n) { // a seated person, in art pixels: hidden below the waist by the table or stool
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(x - 4, y, 8, 2); c.fillStyle = n.cloak; c.fillRect(x - 3, y - 7, 6, 7); c.fillStyle = '#d8aa84'; c.fillRect(x - 2, y - 11, 4, 4); c.fillStyle = n.hair; c.fillRect(x - 2, y - 12, 4, 2); c.fillStyle = '#1a1210'; c.fillRect(x - 1, y - 9, 1, 1);
  }

  /* ---------- build a room ---------- */
  function buildPicture(id, B) {
    var pic = PICS[id], T0 = CC.Town, sc = T0.makeScene({ id: id, iw: PIC_W, ih: PIC_H, s: PS, image: 'assets/town/interiors/' + id + '.webp', layout: 'assets/town/interiors/' + id + '_layout.json', draft: 'emberdeep-room-layout-' + id, floors: pic.floor });
    var room = { id: id, name: B ? B.name : id, W: sc.W, H: sc.H, scene: sc, props: [], anims: [], blocks: [], patrons: [], npcs: [], picture: true };
    var k = B && B.keeper; if (k) room.npcs.push(actor({ x: pic.keeper[0] * PS, y: pic.keeper[1] * PS, name: k.name, cloak: k.cloak, hair: k.hair, shop: k.shop, home: id, lvl: 0, seed: id.length, classId: k.classId }, ROUTINES[id]));
    (EXTRAS[id] || []).forEach(function (e) { var r = e.route; room.npcs.push(actor({ x: r[0][0] * PS, y: r[0][1] * PS, anchor: e.anchor, name: e.name, line: e.line, home: id + ':' + e.classId, lvl: 0, seed: e.seed, classId: e.classId, spd: e.spd }, r)); });
    room.walk = function (x, y) { return T0.sceneWalk(sc, x, y); };
    room.entry = { x: pic.entry[0] * PS, y: pic.entry[1] * PS };
    Object.defineProperty(room, 'heroScale', { get: function () { return sc.heroScale || pic.heroScale || 1; }, set: function (v) { sc.heroScale = v; }, enumerable: true }); // the F2 slider's saved size wins
    room.exit = { x: room.entry.x, y: sc.H - 4, line: sc.H - 10 };
    room.map = makeMap(room);
    T0.loadLayout(sc);
    return room;
  }
  function build(id) {
    var B = CC.Town && CC.Town.buildings ? CC.Town.buildings.filter(function (b) { return b.id === id; })[0] : null;
    if (PICS[id] && CC.Town && CC.Town.makeScene) return buildPicture(id, B);
    var room = { id: id, name: B ? B.name : id, W: RW, H: RH, props: [], anims: [], blocks: [], patrons: [], keeper: null, npcs: [], base: null };
    var cv = root.document ? root.document.createElement('canvas') : null, ctx = cv ? cv.getContext('2d') : null, K;
    if (cv) { cv.width = AW; cv.height = AH; } else ctx = stubCtx();
    K = Kit(ctx, id.length * 97 + id.charCodeAt(0));
    BUILD[id](K, room); K.frontWall();
    room.base = cv; room.kit = K;
    // a slightly darker, warmer edge (the corners of the room fall into shadow)
    if (cv) { var g = ctx.createRadialGradient(AW / 2, AH * 0.55, AW * 0.25, AW / 2, AH * 0.55, AW * 0.7); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(8,4,2,0.45)'); ctx.fillStyle = g; ctx.fillRect(0, 0, AW, AH); }
    // who is here
    var k = B && B.keeper; if (k && room.keeper) room.npcs.push({ x: room.keeper.at[0] * U, y: room.keeper.at[1] * U, name: k.name, cloak: k.cloak, hair: k.hair, shop: k.shop, home: id, lvl: 0, seed: id.length });
    // where the hero can walk: the floor, minus the furniture, plus the doorway
    room.walk = function (x, y) {
      var ax = x / U, ay = y / U, i, b;
      if (ay >= FB - 1) return ax > DOOR[0] + 2 && ax < DOOR[1] - 2 && ay < AH + 6;
      if (ax < 4 || ax > AW - 4 || ay < WB + 2) return false;
      for (i = 0; i < room.blocks.length; i++) { b = room.blocks[i]; if (ax >= b[0] && ax <= b[2] && ay >= b[1] && ay <= b[3]) return false; }
      return true;
    };
    room.entry = { x: (DOOR[0] + DOOR[1]) / 2 * U, y: (FB - 10) * U };
    room.exit = { x: (DOOR[0] + DOOR[1]) / 2 * U, y: (FB + 4) * U, line: (FB + 3) * U };
    room.map = makeMap(room);
    return room;
  }
  function stubCtx() { var f = function () {}; return { fillRect: f, save: f, restore: f, fillText: f, beginPath: f, ellipse: f, stroke: f, arc: f, moveTo: f, lineTo: f, closePath: f, fill: f, createLinearGradient: function () { return { addColorStop: f }; }, createRadialGradient: function () { return { addColorStop: f }; } }; }
  var RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  function makeMap(room) {
    var tw = Math.ceil(room.W / T), th = Math.ceil((room.H + 12) / T), N = tw * th;
    function ok(x, y, r) { var k = (r || 8) * 0.75, i; if (!room.walk(x, y)) return false; for (i = 0; i < 8; i++) if (!room.walk(x + RING[i][0] * k, y + RING[i][1] * k)) return false; return true; }
    room.heroOK = ok;
    var m = CC.Realm.create({ name: room.name, w: tw, h: th, kind: new Uint8Array(N), tiles: new Uint8Array(N), spawn: { x: room.entry.x, y: room.entry.y, tx: 0, ty: 0 }, props: [], lights: [], ambient: '0,0,0,0', playerLight: 0, viewR: 400, fog: 0, reveal: false, ground: function () { return '#0a0705'; }, drawSolid: function () {} });
    for (var q = 0; q < N; q++) m.explored[q] = 1;
    m.interior = room.id; m.npcs = room.npcs; m.doors = []; m.painted = true;
    m.isSolid = function (x, y) { return !room.walk(x, y); }; m.isSolidTile = function (tx, ty) { return !room.walk((Math.floor(tx) + 0.5) * T, (Math.floor(ty) + 0.5) * T); };
    m.isVisible = function () { return true; }; m.revealAt = function () { return 1; };
    m.moveWithCollision = function (e, dx, dy) {
      var r = e.r || e.radius || 8, sx0 = e.x, sy0 = e.y, steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2)), sx = dx / steps, sy = dy / steps, s;
      for (s = 0; s < steps; s++) { if (ok(e.x + sx, e.y + sy, r)) { e.x += sx; e.y += sy; } else if (sx && ok(e.x + sx, e.y, r)) e.x += sx; else if (sy && ok(e.x, e.y + sy, r)) e.y += sy; }
      return { x: e.x, y: e.y, hitX: Math.abs(e.x - sx0 - dx) > 0.01, hitY: Math.abs(e.y - sy0 - dy) > 0.01 };
    };
    m.draw = function () {}; m.drawFront = function () {}; m.drawLighting = function () {};
    return m;
  }
  I.pictures = Object.keys(PICS);
  I.room = function (id) { if (!BUILD[id]) return null; return I.rooms[id] || (I.rooms[id] = build(id)); };

  /* ---------- the people inside: each keeper's day behind the counter, the casino's staff and players, and townsfolk who walked in ----------
   * a routine is a list of stops in picture px: [x, y, pose, seconds, 'carry'|face]; they walk from stop to stop (the chef carries a plate) */
  var ROUTINES = {
    inn: [[430, 470, 'idle', 5], [430, 470, 'wipe', 4], [310, 488, 'raise', 3], [480, 462, 'cross', 5], [540, 452, 'drink', 4], [430, 470, 'laugh', 3], [430, 470, 'talk', 3]],
    restaurant: [[790, 360, 'idle', 4], [600, 360, 'bowl', 4], [900, 360, 'cross', 4, 'carry'], [1000, 360, 'wipe', 3], [790, 360, 'drink', 3], [560, 360, 'cheer', 2, 'carry'], [790, 360, 'talk', 3]],
    casino: [[835, 356, 'idle', 4], [835, 356, 'welcome', 3], [700, 356, 'cross', 5], [960, 356, 'bow', 3], [835, 356, 'talk', 3], [835, 356, 'cheer', 2]],
    magic: [[830, 445, 'idle', 4], [830, 445, 'read', 5], [760, 445, 'orb', 4], [900, 445, 'lantern', 4], [830, 445, 'wave', 3], [830, 445, 'cross', 4]],
    goods: [[770, 372, 'idle', 4], [700, 372, 'book', 4], [840, 372, 'bag', 4], [770, 372, 'coin', 3], [770, 372, 'think', 3], [770, 372, 'welcome', 3]],
    blacksmith: [[700, 560, 'idle', 4], [700, 560, 'cross', 4], [650, 560, 'think', 4], [750, 560, 'drink', 3], [700, 560, 'talk', 3]]
  };
  var EXTRAS = { // who else works or plays here
    casino: [
      { classId: 'npc_dealer', name: 'Corvin the Dealer', seed: 7.1, anchor: -14, line: 'Cards are dealt fair at this table. Mostly.', route: [[322, 560, 'deal', 5], [322, 560, 'chips', 4], [322, 560, 'table', 3], [322, 560, 'drink', 3], [322, 560, 'deal', 4], [322, 560, 'talk', 3]] },
      { classId: 'npc_gambler', name: 'Sable', seed: 8.3, anchor: -14, line: 'Shh. The dice are warm tonight.', route: [[1390, 558, 'table', 9]] },
      { classId: 'npc_banker', name: 'Marlo', seed: 9.2, spd: 30, line: 'Lost a fortune, won it back. Twice. Today.', route: [[420, 700, 'talk', 4], [1100, 700, null, 0], [1100, 480, null, 0], [1300, 470, 'laugh', 4, 'up'], [1100, 480, null, 0], [1050, 440, null, 0], [700, 440, null, 5, 'up'], [1100, 480, null, 0], [1100, 700, null, 0]] }
    ]
  };
  function actor(n, route) { // a person who follows a routine (or just stands, with none)
    n.npc = true; n.speed = 60; n.face = 'down';
    if (route) { n.route = route.map(function (s) { return { x: s[0] * PS, y: s[1] * PS, pose: s[2], dur: s[3], carry: s[4] === 'carry', face: s[4] && s[4] !== 'carry' ? s[4] : 'down' }; }); n.ri = 0; settle(n, n.route[0], 0); }
    return n;
  }
  function settle(n, s, t) { n.moving = false; n.walkAnim = null; n.face = s.face || 'down'; n.pose = s.pose && s.pose !== 'idle' ? { base: s.pose, t0: t, fps: 4, loop: true } : null; n.wait = s.dur; }
  function stepActor(n, dt, t, p, D, room) {
    n.anim = t + (n.seed || 0);
    if (D && D.npc === n && p) { n.moving = false; n.face = CC.HeroArt ? CC.HeroArt.dirOf(p.x - n.x, p.y - n.y) : 'down'; if (!n.pose || n.pose.base !== 'talk') n.pose = { base: 'talk', t0: t, fps: 5, loop: true }; n.talked = true; return; }
    if (n.talked) { n.talked = false; n.pose = null; n.wait = 0.8; }
    if (n.to) {
      var dx = n.to.x - n.x, dy = n.to.y - n.y, d = Math.hypot(dx, dy), mv = (n.spd || 26) * dt; n.moving = true;
      if (d <= mv) { n.x = n.to.x; n.y = n.to.y; var s = n.to.stop; n.to = null; if (s) settle(n, s, t); else { n.moving = false; n.wait = 2 + Math.random() * 4; } }
      else { n.x += dx / d * mv; n.y += dy / d * mv; }
      return;
    }
    if ((n.wait -= dt) > 0) return;
    if (n.route && n.route.length > 1) { n.ri = (n.ri + 1) % n.route.length; var st = n.route[n.ri]; n.pose = null; n.walkAnim = st.carry ? 'carry' : null; n.to = { x: st.x, y: st.y, stop: st }; return; }
    if (n.route) { settle(n, n.route[0], t); return; }
    if (n.roam) { // a visitor browses the room
      for (var k = 0; k < 10; k++) { var tx = room.entry.x + (Math.random() - 0.5) * 300, ty = room.entry.y - 20 - Math.random() * 120, ok = true;
        for (var j = 1; j <= 6 && ok; j++) ok = room.heroOK(n.x + (tx - n.x) * j / 6, n.y + (ty - n.y) * j / 6, 8);
        if (ok) { n.pose = null; n.to = { x: tx, y: ty }; return; } }
      n.wait = 2;
    }
  }
  function syncVisitors(room) { // townsfolk who walked into this shop are in here with you
    var T0 = CC.Town, folk = T0 && T0.map ? T0.map.npcs : [];
    folk.forEach(function (q) {
      if (q.inside === room.id && !q.visit) {
        var v = q.visit = Object.create(q); v.of = q; v._ha = null; v.x = room.entry.x + (q.seed % 2 - 1) * 60; v.y = room.entry.y - 30; v.pose = null; v.moving = false; v.face = 'up'; v.to = null; v.wait = 0.5; v.roam = true; v.route = null; v.spd = 30; v.speed = 60; v.walkAnim = null; v.talked = false; v.path = null; v.vanish = 0; v.appear = 0;
        room.npcs.push(v);
      } else if (q.visit && q.inside !== room.id) { var i = room.npcs.indexOf(q.visit); if (i >= 0 && !(T0.dialog && T0.dialog.npc === q.visit)) { room.npcs.splice(i, 1); q.visit = null; } }
    });
  }
  function stepPeople(room, t) {
    var dt = Math.max(0, Math.min(0.05, t - (room.peopleT || t))), p = CC.state && CC.state.player, D = CC.Town && CC.Town.dialog; room.peopleT = t;
    syncVisitors(room);
    for (var i = 0; i < room.npcs.length; i++) stepActor(room.npcs[i], dt, t, p, D, room);
  }
  I.stepPeople = stepPeople;

  /* ---------- picture-room life: breathing lamps, the inn mouse, the casino's slot machines ---------- */
  var GLOW = null; // one soft warm light, drawn many times
  function glowSprite() {
    if (GLOW || !root.document) return GLOW; var c = root.document.createElement('canvas'), g; c.width = c.height = 64; var x = c.getContext('2d');
    g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,214,140,1)'); g.addColorStop(0.25, 'rgba(255,170,80,0.55)'); g.addColorStop(0.6, 'rgba(230,110,40,0.16)'); g.addColorStop(1, 'rgba(200,80,30,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (GLOW = c);
  }
  // find every flame and lantern in the painting (bright warm pixels), once the picture has loaded: world-px spots with a size
  function findLamps(sc) {
    var im = sc.img; if (sc.lamps || !im || !im.complete || !im.naturalWidth || !root.document) return sc.lamps;
    var W = Math.round(sc.W), H = Math.round(sc.H), c = root.document.createElement('canvas'), x, d, i, n, lab, out = [], st, q, px, py, sx, sy, cnt;
    c.width = W; c.height = H; x = c.getContext('2d'); x.drawImage(im, 0, 0, W, H);
    try { d = x.getImageData(0, 0, W, H).data; } catch (e) { return (sc.lamps = []); }
    lab = new Uint8Array(W * H);
    for (i = 0; i < W * H; i++) { var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; if (r > 235 && g > 180 && b < 190 && r - b > 60) lab[i] = 1; }
    for (i = 0; i < W * H; i++) if (lab[i] === 1) {
      st = [i]; lab[i] = 2; sx = 0; sy = 0; cnt = 0;
      while (st.length) { q = st.pop(); px = q % W; py = (q - px) / W; sx += px; sy += py; cnt++;
        for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) { var nx = px + ox, ny = py + oy, k = ny * W + nx; if (nx >= 0 && ny >= 0 && nx < W && ny < H && lab[k] === 1) { lab[k] = 2; st.push(k); } } }
      if (cnt >= 3) out.push({ x: sx / cnt, y: sy / cnt, n: cnt });
    }
    // flames a few px apart are one lamp
    for (i = 0; i < out.length; i++) for (n = i + 1; n < out.length; n++) { var a = out[i], o = out[n]; if (a.n && o.n && Math.hypot(a.x - o.x, a.y - o.y) < 9) { var t = a.n + o.n; a.x = (a.x * a.n + o.x * o.n) / t; a.y = (a.y * a.n + o.y * o.n) / t; a.n = t; o.n = 0; } }
    out = out.filter(function (l) { return l.n; });
    out.forEach(function (l, j) { l.r = Math.min(48, 9 + Math.sqrt(l.n) * 3.2); l.ph = j * 2.399 + (l.x * 0.13) % 6.28; l.sp = 0.8 + ((j * 7919) % 100) / 160; });
    return (sc.lamps = out);
  }
  function drawLamps(ctx, cam, sc, t) {
    var L = findLamps(sc), G = glowSprite(); if (!L || !G) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < L.length; i++) {
      var l = L[i], s = t * l.sp, f = 0.5 * Math.sin(s * 7.3 + l.ph) + 0.3 * Math.sin(s * 13.7 + l.ph * 2.1) + 0.2 * Math.sin(s * 2.3 + l.ph * 3.3);
      if (Math.sin(s * 0.9 + l.ph * 5) > 0.93) f -= 0.9; // now and then a flame gutters
      f = Math.max(0, Math.min(1, 0.6 + 0.4 * f)); var R = l.r * (0.9 + 0.18 * f), x = l.x - cam.x, y = l.y - cam.y;
      if (x < -R || y < -R || x > cam.w + R || y > cam.h + R) continue;
      ctx.globalAlpha = 0.1 + 0.2 * f; ctx.drawImage(G, x - R, y - R, R * 2, R * 2);
      ctx.globalAlpha = 0.18 + 0.3 * f; ctx.drawImage(G, x - R * 0.3, y - R * 0.3 - 0.5, R * 0.6, R * 0.6);
    }
    ctx.restore();
  }

  // the inn mouse: noses about by the crates, scurries between spots, bolts into its hole when you come near (picture px)
  var MOUSE_SPOTS = [[262, 735], [300, 690], [322, 622], [240, 618], [150, 600], [410, 640], [345, 735]], MOUSE_HOLE = [250, 762];
  function stepMouse(room, hero, t) {
    var m = room.mouse || (room.mouse = { x: MOUSE_HOLE[0] * PS, y: MOUSE_HOLE[1] * PS, to: null, wait: 2, hid: 3, face: 1, t: t, sniff: 0 });
    var dt = Math.max(0, Math.min(0.05, t - m.t)); m.t = t;
    var near = hero && Math.hypot(hero.x - m.x, hero.y - m.y) < 46;
    if (m.hid > 0) { m.hid -= dt; if (m.hid <= 0 && hero && Math.hypot(hero.x - m.x, hero.y - m.y) < 70) m.hid = 0.5; // stays in while you stand close
      if (m.hid > 0) return m; m.to = null; m.wait = 0.8; }
    if (near && !m.flee) { m.flee = true; m.to = [MOUSE_HOLE[0] * PS, MOUSE_HOLE[1] * PS]; }
    if (!m.to) { m.wait -= dt; m.sniff += dt; if (m.wait <= 0) { var s = MOUSE_SPOTS[Math.floor(Math.random() * MOUSE_SPOTS.length)]; if (Math.random() < 0.18) s = MOUSE_HOLE; m.to = [s[0] * PS, s[1] * PS]; } return m; }
    var dx = m.to[0] - m.x, dy = m.to[1] - m.y, dd = Math.hypot(dx, dy), sp = (m.flee ? 95 : 38) * dt;
    if (Math.abs(dx) > 0.5) m.face = dx > 0 ? 1 : -1; m.ang = Math.atan2(dy, Math.abs(dx));
    if (dd <= sp) { m.x = m.to[0]; m.y = m.to[1]; var home = m.to[0] === MOUSE_HOLE[0] * PS && m.to[1] === MOUSE_HOLE[1] * PS; m.to = null; m.wait = 1 + Math.random() * 3; if (home) { m.hid = m.flee ? 4 + Math.random() * 3 : 2 + Math.random() * 4; } m.flee = false; m.moving = false; return m; }
    m.x += dx / dd * sp; m.y += dy / dd * sp; m.moving = true; m.run = (m.run || 0) + sp; return m;
  }
  function drawMouse(ctx, cam, m, t) {
    if (m.hid > 0) return;
    var x = m.x - cam.x, y = m.y - cam.y, f = m.face, step = m.moving ? Math.sin(m.run * 1.6) * 0.5 : 0, bob = m.moving ? 0 : Math.max(0, Math.sin(t * 9)) * 0.5 * (Math.sin(t * 1.3) > 0 ? 1 : 0);
    ctx.save(); ctx.translate(x, y); ctx.scale(f, 1); ctx.rotate((m.moving ? m.ang || 0 : 0) * 0.5);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0.6, 4, 1.1, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#8a6e62'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-3.2, -0.6); ctx.quadraticCurveTo(-6, -0.4 + Math.sin(t * 6 + m.x) * 1.4, -8, -1.6 + Math.sin(t * 4 + m.y) * 1.2); ctx.stroke(); // tail
    ctx.fillStyle = '#5f5650'; ctx.beginPath(); ctx.ellipse(-0.4, -1.5 + step * 0.4, 3.4, 1.9, 0, 0, 6.283); ctx.fill(); // body
    ctx.fillStyle = '#6e655e'; ctx.beginPath(); ctx.ellipse(2.6, -1.6 - bob, 1.7, 1.25, 0.25, 0, 6.283); ctx.fill(); // head
    ctx.fillStyle = '#b9897e'; ctx.beginPath(); ctx.arc(1.9, -3 - bob, 0.75, 0, 6.283); ctx.fill(); // ear
    ctx.fillStyle = '#d99a90'; ctx.fillRect(4.1, -1.5 - bob, 0.7, 0.6); // nose
    ctx.fillStyle = '#0d0907'; ctx.fillRect(2.9, -2.1 - bob, 0.55, 0.55); // eye
    ctx.fillStyle = '#4a423d'; ctx.fillRect(-2.2 + step, -0.3, 0.8, 0.7); ctx.fillRect(1 - step, -0.3, 0.8, 0.7); // feet
    ctx.restore();
  }

  // the three slot machines by the casino stairs (picture px): reel window, the arch of bulbs over it, the marquee strip, the button panel
  var SLOTS = [
    { reels: [1357, 322, 1397, 362], arch: [1356, 302, 1382, 256, 1408, 302], strip: [1357, 307, 1402, 315], btn: [1352, 371, 1395, 381], gem: [1380, 287], ph: 0 },
    { reels: [1422, 332, 1470, 375], arch: [1421, 312, 1450, 250, 1478, 312], strip: [1422, 316, 1465, 322], btn: [1417, 385, 1460, 392], gem: [1452, 295], ph: 2.7 },
    { reels: [1505, 347, 1557, 397], arch: [1505, 330, 1534, 268, 1562, 330], strip: [1512, 331, 1555, 339], btn: [1497, 405, 1545, 415], gem: [1535, 312], ph: 5.1 }
  ];
  function drawSlots(ctx, cam, t) {
    var G = glowSprite(); if (!G) return; var S = PS, ox = cam.x, oy = cam.y, j, i;
    var BULB = ['#ffe9a8', '#ff5a4a', '#fff6e0', '#ffc23a'];
    function dot(px, py, r, a, ci) { var x = px * S - ox, y = py * S - oy; ctx.globalAlpha = Math.min(1, a * 1.3); ctx.drawImage(G, x - r * 1.6, y - r * 1.6, r * 3.2, r * 3.2); if (a > 0.5 && ci !== undefined) { ctx.globalAlpha = a; ctx.fillStyle = BULB[ci % 4]; ctx.beginPath(); ctx.arc(x, y, 0.95, 0, 6.283); ctx.fill(); } }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (j = 0; j < SLOTS.length; j++) {
      var m = SLOTS[j], cyc = 7 + j * 1.3, u = ((t + m.ph) % cyc + cyc) % cyc, spin = u < 2.2, win = !spin && u < 3.4 && Math.floor((t + m.ph) / cyc) % 2 === 0, A = m.arch, chase = Math.floor(t * (spin ? 14 : 7));
      // the arch of bulbs chases round; on a win they all flash together
      for (i = 0; i <= 10; i++) {
        var k = i / 10, bx = (1 - k) * (1 - k) * A[0] + 2 * k * (1 - k) * A[2] + k * k * A[4], by = (1 - k) * (1 - k) * A[1] + 2 * k * (1 - k) * A[3] + k * k * A[5];
        var on = win ? Math.floor(t * 8) % 2 === 0 : (i + chase) % 3 === 0;
        dot(bx, by, on ? 3.2 : 1.6, on ? 0.95 : 0.25, i + j);
      }
      // the marquee strip: a running light
      for (i = 0; i < 7; i++) { var q = i / 6, sx = m.strip[0] + (m.strip[2] - m.strip[0]) * q, sy = m.strip[1] + (m.strip[3] - m.strip[1]) * q, lit = win || (i === chase % 7) || (i === (chase + 3) % 7); dot(sx, sy, lit ? 2.6 : 1.3, lit ? 0.85 : 0.2, i * 3 + 1); }
      // the crest jewel breathes
      dot(m.gem[0], m.gem[1], 5 + Math.sin(t * 3 + m.ph) * 1.5, 0.35 + 0.25 * Math.sin(t * 3 + m.ph));
      // the reels: spinning blur bands, each reel stopping in turn, then a lit window (gold on a win)
      var R = m.reels, rx = R[0] * S - ox, ry = R[1] * S - oy, rw = (R[2] - R[0]) * S, rh = (R[3] - R[1]) * S;
      for (i = 0; i < 3; i++) {
        var x0 = rx + rw * i / 3, still = !spin || u > 1.1 + i * 0.45;
        ctx.save(); ctx.beginPath(); ctx.rect(x0 + 0.5, ry, rw / 3 - 1, rh); ctx.clip();
        if (!still) { ctx.globalAlpha = 0.5; ctx.fillStyle = '#fff4d8'; for (var b = 0; b < 4; b++) { var yy = ry + (((t * 90 + b * rh / 4 + i * 5) % rh) + rh) % rh - 2; ctx.fillRect(x0, yy, rw / 3, 1.6); } ctx.globalAlpha = 0.18; ctx.fillRect(x0, ry, rw / 3, rh); }
        else { ctx.globalAlpha = win ? 0.22 + 0.2 * (Math.floor(t * 8) % 2) : 0.06 + 0.04 * Math.sin(t * 2 + i); ctx.fillStyle = win ? '#ffd36a' : '#fff0d0'; ctx.fillRect(x0, ry, rw / 3, rh); }
        ctx.restore();
      }
      dot((R[0] + R[2]) / 2, (R[1] + R[3]) / 2, rw * 0.9, win ? 0.45 : spin ? 0.25 : 0.1);
      // the button panel twinkles
      for (i = 0; i < 4; i++) { var p = (i + 0.5) / 4, on2 = Math.sin(t * (3 + i * 1.7) + m.ph * (i + 1)) > 0.2; dot(m.btn[0] + (m.btn[2] - m.btn[0]) * p, m.btn[1] + (m.btn[3] - m.btn[1]) * p, on2 ? 2.2 : 1.2, on2 ? 0.7 : 0.15, i + 1); }
    }
    ctx.restore();
  }

  /* ---------- draw a room: backdrop, flat animation, depth-sorted furniture and people, then the light ---------- */
  I.draw = function (ctx, cam, room, hero, drawPerson) {
    var t = Date.now() / 1000, i, items = [], ox = -cam.x, oy = -cam.y;
    if (room.scene) { // a picture room: the picture, then the people and the painted rails sorted by depth
      var TT = CC.Town; TT.drawBackdrop(ctx, cam, room.scene, '#070403');
      stepPeople(room, t);
      var hs = room.heroScale || 1; // people are drawn at the hero's size in this room, grown from their feet
      room.npcs.forEach(function (n) { items.push({ y: n.y, fn: function () { var fx = n.x - cam.x, fy = n.y - cam.y + (n.anchor !== undefined ? n.anchor : 10); /* someone seated at a table grows from the table's edge, so the room's size keeps them on it */ if (hs !== 1) { ctx.save(); ctx.translate(fx, fy); ctx.scale(hs, hs); ctx.translate(-fx, -fy); } drawPerson(ctx, n.x - cam.x, n.y - cam.y, t, n); if (hs !== 1) ctx.restore(); } }); });
      if (hero) items.push(hero); TT.occluderItems(ctx, cam, room.scene, items);
      var P = PICS[room.id] || {};
      if (P.mouse) { var mo = stepMouse(room, CC.state && CC.state.player, t); items.push({ y: mo.y, fn: function () { drawMouse(ctx, cam, mo, t); } }); }
      if (CC.Shops && CC.Shops.roomItems) CC.Shops.roomItems(ctx, cam, room, t, items); // Fortune's Edge in its case on the casino bar
      items.sort(function (a, b) { return a.y - b.y; }); for (i = 0; i < items.length; i++) items[i].fn();
      if (P.slots) drawSlots(ctx, cam, t);
      if (CC.Shops && CC.Shops.roomLight) CC.Shops.roomLight(ctx, cam, room, t); // the Crucible's runes round the wheel, the case's glow
      if (P.flicker) drawLamps(ctx, cam, room.scene, t);
      if (TT.debug) TT.drawDebug(ctx, cam, room.scene);
      return;
    }
    ctx.fillStyle = '#070403'; ctx.fillRect(0, 0, cam.w + 2, cam.h + 2);
    ctx.save(); ctx.translate(Math.round(ox), Math.round(oy));
    var sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
    if (room.base) ctx.drawImage(room.base, 0, 0, RW, RH);
    ctx.scale(U, U);
    for (i = 0; i < room.anims.length; i++) if (room.anims[i].k !== 'glow' && room.anims[i].k !== 'steam' && room.anims[i].k !== 'twinkle' && room.anims[i].k !== 'floatcandles') drawAnim(ctx, room.anims[i], t, room);
    ctx.restore();
    room.props.forEach(function (p) { items.push({ y: p.y, fn: function () { ctx.save(); ctx.translate(Math.round(ox), Math.round(oy)); ctx.scale(U, U); p.draw(Kit(ctx, 5)); /* a fresh kit with the same seed: the same pixels every frame */ ctx.restore(); } }); });
    room.patrons.forEach(function (n) { items.push({ y: n.at[1] * U - 1, fn: function () { ctx.save(); ctx.translate(Math.round(ox), Math.round(oy)); ctx.scale(U, U); drawSitter(ctx, n.at[0], n.at[1], n); ctx.restore(); } }); });
    room.npcs.forEach(function (n) { items.push({ y: n.y, fn: function () { drawPerson(ctx, n.x - cam.x, n.y - cam.y, t, n); } }); });
    if (hero) items.push(hero);
    items.sort(function (a, b) { return a.y - b.y; });
    for (i = 0; i < items.length; i++) items[i].fn();
    ctx.save(); ctx.translate(Math.round(ox), Math.round(oy)); ctx.scale(U, U);
    for (i = 0; i < room.anims.length; i++) { var a = room.anims[i]; if (a.k === 'steam' || a.k === 'twinkle' || a.k === 'floatcandles') drawAnim(ctx, a, t, room); }
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < room.anims.length; i++) if (room.anims[i].k === 'glow') drawGlow(ctx, room.anims[i], t);
    ctx.restore(); ctx.imageSmoothingEnabled = sm;
  };
})(window);
