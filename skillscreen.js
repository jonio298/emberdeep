/* skillscreen.js - the Skills screen, in the game's iron & leather look. Three TREES in the same space (Diablo II style): SPELLS, PASSIVES, MASTERIES.
 *
 *   SPELLS     your four buttons (and the attack charge) along the top; below, the SPELL TREE: icons joined by arrows to the spells they unlock, forking
 *              where a spell opens two others. Every spell has a level 1-99: click the green + on an icon (or LEVEL UP in its page) to spend one skill
 *              point. A spell needs its character level and a level in each spell with an arrow into it. Tap an icon to read its page; hold it and drag
 *              it onto a button 1-4. The page has TAP and HOLD costs, what each level adds, synergies and what it needs.
 *   PASSIVES   the shared talents and repeatable training skills as an icon tree under OFFENSE, DEFENSE and UTILITY, with arrows where one needs another.
 *   MASTERIES  the class's own skills (the necromancer's include Soul Harvest) as an icon tree.
 *              Passives and masteries are bought with training points (one per character level, separate from skill points) with the same + on the icon.
 * Wide screens put the tree beside the page; narrow or short ones give the tree the whole height and raise a bar from the bottom (DETAILS slides the page
 * over the tree). The tree zooms to fit. Tap blank ground to deselect. Everything scrolls and a tap fires on release, so a scroll never buys anything.
 * Keys 1 / 2 / 3 switch trees; Escape closes the page or the attack picker before the window closes. Ranks and levels are plain numbers.
 *
 * API (CC.SkillScreen): draw(c, addHit, x, y, w, h, p, U)  key(code)  back()  wheel(dy)  onOpen()  dragEnd(x,y,released)  title()  setTab(id)  state()
 *   icon(c, spell, cx, cy, R)  hubFrame / hubTab (plain fallback chrome)  rune()  RUNE_NAMES  roman(n) (the hub's fallback tabs only)
 * U (from ui.js): { mouse:{x,y}, clock:seconds, close:fn, say:fn }. Reads CC.SkillTree, CC.Skills, CC.SpellPairs and CC.SpellCharge.abilityInfo (real costs).
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, S = CC.SkillScreen = {}, TAU = Math.PI * 2;
  var FONT = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
  var GOLD = '#e8b04a', GOLD2 = '#ffd98a', LOCK = '#6f675a', RED = '#b0604f', GOOD = '#9be36b', DIM = '#8f8576', TEXT = '#e6dcc6';
  var st = { tab: 'abilities', view: 'tree', ab: null, picked: false, psel: { passives: null, masteries: null }, sheet: 0, sheetT: 0, sheetAt: 0, chgLook: null, sc: {}, hero: null, cls: null, drag: null, flash: {}, toast: null, mouse: null, narrow: false };

  /* ---------- small helpers ---------- */
  var ROMANS = [[90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  function roman(n) {
    n = Math.floor(+n || 0);
    if (n <= 0) return '0';
    var out = '', i;
    while (n >= 100) { out += 'C'; n -= 100; }
    for (i = 0; i < ROMANS.length; i++) while (n >= ROMANS[i][0]) { out += ROMANS[i][1]; n -= ROMANS[i][0]; }
    return out;
  }
  function hash(s) { var h = 7; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function now() { return Date.now() / 1000; }
  function rrPath(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  function hovering(U, x, y, w, h) { var m = U && U.mouse; return !!(m && m.x >= x && m.x < x + w && m.y >= y && m.y < y + h); }
  function hex(col, a) { // '#rrggbb' -> rgba(); any other string passes through
    if (typeof col !== 'string' || col.charAt(0) !== '#' || col.length !== 7) return col;
    return 'rgba(' + parseInt(col.slice(1, 3), 16) + ',' + parseInt(col.slice(3, 5), 16) + ',' + parseInt(col.slice(5, 7), 16) + ',' + a + ')';
  }

  /* ---------- stone: a cached grain tile, bevelled slabs, chiselled lettering ---------- */
  var grain = null, veins = null;
  function lcg(seed) { return function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
  function canvasOf(n) { var cv = root.document && root.document.createElement('canvas'); if (!cv) return null; cv.width = cv.height = n; return cv; }
  // gritty speckle: neutral grey with hard light and dark flecks, blended with 'overlay' so it adds texture without washing the stone out
  function grainTile() {
    if (grain !== null) return grain;
    grain = false;
    try {
      var cv = canvasOf(96), g = cv && cv.getContext('2d'); if (!g) return grain;
      var rnd = lcg(12345), i;
      g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, 96, 96);
      for (i = 0; i < 1100; i++) { var v = rnd() < 0.55 ? 0 : 255; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.1 + rnd() * 0.3) + ')'; g.fillRect(rnd() * 96, rnd() * 96, 0.8 + rnd() * 2, 0.8 + rnd() * 1.6); }
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
      for (i = 0; i < 6; i++) { var px = rnd() * 96, py = rnd() * 96; g.beginPath(); g.moveTo(px, py); for (var s2 = 0; s2 < 4; s2++) { px += (rnd() - 0.5) * 26; py += (rnd() - 0.2) * 20; g.lineTo(px, py); } g.stroke(); }
      grain = cv;
    } catch (e) { grain = false; }
    return grain;
  }
  // marble: pale veins that wander and branch (drawn three times shifted so the tile repeats without a seam) over dark cloudy patches
  function veinTile() {
    if (veins !== null) return veins;
    veins = false;
    try {
      var N = 192, cv = canvasOf(N), g = cv && cv.getContext('2d'); if (!g) return veins;
      var rnd = lcg(777), i, ox, oy, k;
      for (i = 0; i < 9; i++) { // dark cloudy patches
        var cx = rnd() * N, cy = rnd() * N, r = 28 + rnd() * 46;
        for (ox = -N; ox <= N; ox += N) for (oy = -N; oy <= N; oy += N) {
          var gr = g.createRadialGradient(cx + ox, cy + oy, 1, cx + ox, cy + oy, r); gr.addColorStop(0, 'rgba(0,0,0,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
        }
      }
      function vein(x, y, ang, len, w, a, depth) {
        var pts = [[x, y]], steps = 9, j;
        for (j = 0; j < steps; j++) { ang += (rnd() - 0.5) * 0.9; x += Math.cos(ang) * len / steps; y += Math.sin(ang) * len / steps; pts.push([x, y]); }
        for (ox = -N; ox <= N; ox += N) for (oy = -N; oy <= N; oy += N) {
          g.lineCap = 'round'; g.lineJoin = 'round';
          g.strokeStyle = 'rgba(0,0,0,' + a * 0.9 + ')'; g.lineWidth = w + 1.2; g.beginPath(); // a dark shadow edge under the pale vein
          for (k = 0; k < pts.length; k++) { if (k) g.lineTo(pts[k][0] + ox + 0.8, pts[k][1] + oy + 0.8); else g.moveTo(pts[k][0] + ox + 0.8, pts[k][1] + oy + 0.8); } g.stroke();
          g.strokeStyle = 'rgba(214,208,196,' + a + ')'; g.lineWidth = w; g.beginPath();
          for (k = 0; k < pts.length; k++) { if (k) g.lineTo(pts[k][0] + ox, pts[k][1] + oy); else g.moveTo(pts[k][0] + ox, pts[k][1] + oy); } g.stroke();
        }
        if (depth < 2) for (j = 2; j < pts.length - 1; j += 3) if (rnd() < 0.8) vein(pts[j][0], pts[j][1], ang + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.8), len * 0.45, w * 0.6, a * 0.8, depth + 1);
      }
      for (i = 0; i < 5; i++) vein(rnd() * N, rnd() * N, rnd() * TAU, 150 + rnd() * 90, 0.9 + rnd() * 1.1, 0.16 + rnd() * 0.16, 0);
      veins = cv;
    } catch (e) { veins = false; }
    return veins;
  }
  // kind: 'raised' (a proud slab), 'inset' (cut into the stone), 'flat'
  function slab(c, x, y, w, h, r, kind, tint) {
    if (CC.LeatherUI && CC.LeatherUI.plate) { CC.LeatherUI.plate(c, x, y, w, h, r, kind, tint); return; } // iron & leather
    var raised = kind === 'raised', inset = kind === 'inset', g;
    rrPath(c, x, y, w, h, r);
    g = c.createLinearGradient(0, y, 0, y + h);
    if (inset) { g.addColorStop(0, '#0b0a09'); g.addColorStop(1, '#171512'); }
    else if (raised) { g.addColorStop(0, '#3c3934'); g.addColorStop(0.55, '#262421'); g.addColorStop(1, '#171614'); }
    else { g.addColorStop(0, '#272521'); g.addColorStop(1, '#161513'); }
    c.fillStyle = g; c.fill();
    var tile = grainTile(), vt = veinTile();
    if (tile || vt) {
      c.save(); rrPath(c, x, y, w, h, r); c.clip();
      if (tile) { try { c.globalCompositeOperation = 'overlay'; c.globalAlpha = inset ? 0.9 : 0.75; c.fillStyle = c.createPattern(tile, 'repeat'); c.fillRect(x, y, w, h); c.globalCompositeOperation = 'source-over'; } catch (e) { /* plain slab */ } }
      if (vt) { try { c.globalAlpha = inset ? 0.55 : 0.85; c.save(); c.translate(x * 0.37, y * 0.37); c.fillStyle = c.createPattern(vt, 'repeat'); c.fillRect(x - x * 0.37, y - y * 0.37, w, h); c.restore(); } catch (e) { /* no veins */ } }
      c.restore();
    }
    if (tint) { rrPath(c, x, y, w, h, r); c.fillStyle = tint; c.fill(); }
    // bevel: light on the top-left edge, shadow on the bottom-right (reversed for an inset)
    var b = c.createLinearGradient(x, y, x + w, y + h);
    b.addColorStop(0, inset ? 'rgba(0,0,0,0.8)' : 'rgba(235,228,214,0.26)'); b.addColorStop(0.5, 'rgba(0,0,0,0.15)'); b.addColorStop(1, inset ? 'rgba(235,228,214,0.14)' : 'rgba(0,0,0,0.85)');
    rrPath(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r); c.lineWidth = 1.6; c.strokeStyle = b; c.stroke();
  }
  function setSpacing(c, px) { if ('letterSpacing' in c) c.letterSpacing = px ? px + 'px' : '0px'; }
  // chiselled text: a dark cut above, a pale lip below, then the paint
  function carve(c, s, x, y, px, col, align, weight, spacing) {
    c.save(); c.font = (weight || 'bold') + ' ' + px + 'px ' + FONT; c.textAlign = align || 'left'; c.textBaseline = 'middle'; setSpacing(c, spacing || 0);
    c.fillStyle = 'rgba(255,238,205,0.16)'; c.fillText(s, x, y + 1);
    c.fillStyle = 'rgba(0,0,0,0.75)'; c.fillText(s, x, y - 0.5);
    c.fillStyle = col; c.fillText(s, x, y + 0.2);
    c.restore();
  }
  function plain(c, s, x, y, px, col, align, weight) { c.save(); c.font = (weight || 'normal') + ' ' + px + 'px ' + FONT; c.textAlign = align || 'left'; c.textBaseline = 'middle'; setSpacing(c, 0); c.fillStyle = col; c.fillText(s, x, y); c.restore(); }
  function wrap(c, s, maxW, px, weight) {
    c.save(); c.font = (weight || 'normal') + ' ' + px + 'px ' + FONT;
    var words = String(s).split(' '), line = '', out = [], i, t;
    for (i = 0; i < words.length; i++) { t = line ? line + ' ' + words[i] : words[i]; if (c.measureText(t).width > maxW && line) { out.push(line); line = words[i]; } else line = t; }
    out.push(line); c.restore(); return out;
  }
  function paragraph(c, s, x, y, maxW, lh, px, col, maxLines) {
    var lines = wrap(c, s, maxW, px), i;
    if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '...'; }
    for (i = 0; i < lines.length; i++) plain(c, lines[i], x, y + i * lh, px, col);
    return lines.length;
  }
  function fit(c, s, maxW, px, weight) {
    c.save(); c.font = (weight || 'bold') + ' ' + px + 'px ' + FONT;
    var out = String(s);
    while (out.length > 2 && c.measureText(out).width > maxW) out = out.slice(0, -2);
    c.restore();
    return out.length < String(s).length ? out + '.' : out;
  }

  /* ---------- runes: Elder Futhark line art in a unit box (x -0.5..0.5, y -1..1) ---------- */
  var RUNES = {
    fehu: [[0, -1, 0, 1], [0, -0.45, 0.5, -0.95], [0, 0, 0.5, -0.5]],
    uruz: [[-0.35, 1, -0.35, -1, 0.35, -0.5, 0.35, 1]],
    thurisaz: [[-0.1, -1, -0.1, 1], [-0.1, -0.5, 0.45, 0, -0.1, 0.5]],
    ansuz: [[-0.2, -1, -0.2, 1], [-0.2, -0.8, 0.4, -0.4], [-0.2, -0.2, 0.4, 0.2]],
    raido: [[-0.25, -1, -0.25, 1], [-0.25, -1, 0.35, -0.45, -0.25, 0, 0.35, 1]],
    kenaz: [[0.35, -0.6, -0.25, 0, 0.35, 0.6]],
    gebo: [[-0.4, -0.9, 0.4, 0.9], [0.4, -0.9, -0.4, 0.9]],
    wunjo: [[-0.2, -1, -0.2, 1], [-0.2, -1, 0.35, -0.5, -0.2, 0]],
    hagalaz: [[-0.3, -1, -0.3, 1], [0.3, -1, 0.3, 1], [-0.3, -0.3, 0.3, 0.3]],
    nauthiz: [[0, -1, 0, 1], [-0.4, -0.35, 0.4, 0.35]],
    isa: [[0, -1, 0, 1]],
    jera: [[-0.3, -0.7, 0.1, -0.3, -0.3, 0.1], [0.3, 0.1, -0.1, 0.5, 0.3, 0.9]],
    eihwaz: [[0, -1, 0, 1], [0, -1, 0.35, -0.6], [0, 1, -0.35, 0.6]],
    perthro: [[-0.3, -1, -0.3, 1], [-0.3, -1, 0.3, -0.55, -0.3, -0.1], [-0.3, 0.1, 0.3, 0.55, -0.3, 1]],
    algiz: [[0, -1, 0, 1], [0, -0.1, -0.45, -0.7], [0, -0.1, 0.45, -0.7]],
    sowilo: [[0.3, -1, -0.3, -0.35, 0.3, 0.35, -0.3, 1]],
    tiwaz: [[0, 1, 0, -1], [-0.4, -0.5, 0, -1, 0.4, -0.5]],
    berkano: [[-0.3, -1, -0.3, 1], [-0.3, -1, 0.3, -0.5, -0.3, 0, 0.3, 0.5, -0.3, 1]],
    ehwaz: [[-0.35, -1, -0.35, 1], [0.35, -1, 0.35, 1], [-0.35, -1, 0, -0.45, 0.35, -1]],
    mannaz: [[-0.35, -1, -0.35, 1], [0.35, -1, 0.35, 1], [-0.35, -1, 0.35, 0], [0.35, -1, -0.35, 0]],
    laguz: [[-0.2, -1, -0.2, 1], [-0.2, -1, 0.3, -0.5]],
    ingwaz: [[0, -0.9, 0.45, 0, 0, 0.9, -0.45, 0, 0, -0.9]],
    dagaz: [[-0.4, -0.8, -0.4, 0.8, 0.4, -0.8, 0.4, 0.8, -0.4, -0.8]],
    othala: [[0, -1, 0.45, -0.3, 0, 0.3, -0.45, -0.3, 0, -1], [-0.45, 0.9, 0, 0.3, 0.45, 0.9]]
  };
  var RUNE_NAMES = Object.keys(RUNES);
  var CLASS_RUNE = { swordsman: 'tiwaz', wizard: 'ansuz', necromancer: 'hagalaz', thief: 'sowilo' };
  function rune(c, name, cx, cy, size, color, glow, lw) {
    var g = RUNES[name] || RUNES[RUNE_NAMES[hash(name) % RUNE_NAMES.length]], i, j, pts;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = color; c.lineWidth = lw || Math.max(1.4, size * 0.11);
    if (glow) { c.shadowColor = glow; c.shadowBlur = Math.max(4, size * 0.6); }
    for (i = 0; i < g.length; i++) {
      pts = g[i]; c.beginPath(); c.moveTo(cx + pts[0] * size * 0.7, cy + pts[1] * size);
      for (j = 2; j < pts.length; j += 2) c.lineTo(cx + pts[j] * size * 0.7, cy + pts[j + 1] * size);
      c.stroke();
    }
    c.restore();
  }
  function runeFor(id) { return RUNE_NAMES[hash(id) % RUNE_NAMES.length]; }
  // a band of small runes: the carved border of the tablet
  function runeBand(c, x, y, w, size, color, seedKey) {
    var n = Math.max(3, Math.floor(w / (size * 1.5))), step = w / n, i;
    for (i = 0; i < n; i++) rune(c, RUNE_NAMES[(hash(seedKey) + i * 7) % RUNE_NAMES.length], x + step * (i + 0.5), y, size * 0.5, color, null, 1);
  }

  /* ---------- the medallion: one rune set in a stone ring ---------- */
  function shapePath(c, cx, cy, R, shape) {
    c.beginPath();
    if (shape === 'diamond') { c.moveTo(cx, cy - R * 1.18); c.lineTo(cx + R * 1.18, cy); c.lineTo(cx, cy + R * 1.18); c.lineTo(cx - R * 1.18, cy); c.closePath(); }
    else c.arc(cx, cy, R, 0, TAU);
  }
  // o: state 'lock' | 'avail' | 'own' | 'max', shape, rune, col (class colour), sel, ring (extra coloured ring), t
  function medal(c, cx, cy, R, o) {
    var state = o.state, g, col = o.col || GOLD2, t = o.t || 0, shape = o.shape || 'round';
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.38)'; shapePath(c, cx + 1, cy + 2.5, R + 1.5, shape); c.fill(); // cast shadow
    g = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R); g.addColorStop(0, '#8d949d'); g.addColorStop(0.5, '#51575f'); g.addColorStop(1, '#25292e');
    shapePath(c, cx, cy, R + 1.5, shape); c.fillStyle = g; c.fill(); // the ring
    c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.65)'; c.stroke();
    var inner = R * 0.76;
    g = c.createRadialGradient(cx, cy - inner * 0.3, 1, cx, cy, inner * 1.2);
    if (state === 'own' || state === 'max') { g.addColorStop(0, hex(col, 0.55)); g.addColorStop(1, '#17120f'); }
    else if (state === 'avail') { g.addColorStop(0, 'rgba(232,176,74,0.28)'); g.addColorStop(1, '#171410'); }
    else { g.addColorStop(0, '#26231e'); g.addColorStop(1, '#12100d'); }
    shapePath(c, cx, cy, inner, shape); c.fillStyle = g; c.fill(); // the recess
    c.lineWidth = 1.2; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.stroke();
    shapePath(c, cx, cy, inner + 1, shape); c.lineWidth = 0.8; c.strokeStyle = 'rgba(255,240,205,0.16)'; c.stroke();
    var rc = state === 'max' ? GOLD2 : state === 'own' ? '#fff3d6' : state === 'avail' ? GOLD : LOCK;
    var glowCol = state === 'max' ? GOLD : state === 'own' ? col : state === 'avail' ? GOLD : null;
    var pulse = state === 'avail' ? 0.65 + 0.35 * Math.sin(t * 4) : 1;
    c.globalAlpha = state === 'lock' ? 0.75 : pulse;
    rune(c, o.rune, cx, cy, inner * 0.62, rc, glowCol, Math.max(1.4, R * 0.11));
    c.globalAlpha = 1;
    if (o.ring) { shapePath(c, cx, cy, R + 3, shape); c.lineWidth = 1.4; c.strokeStyle = hex(o.ring, 0.85); c.stroke(); }
    if (state === 'avail') { c.globalAlpha = 0.3 + 0.35 * Math.sin(t * 4); shapePath(c, cx, cy, R + 4.5, shape); c.lineWidth = 2; c.strokeStyle = GOLD; c.stroke(); c.globalAlpha = 1; }
    if (o.sel) { // a turning ring of dashes
      c.strokeStyle = '#fff3d6'; c.lineWidth = 1.6; c.setLineDash && c.setLineDash([4, 4]); c.lineDashOffset = -t * 14;
      shapePath(c, cx, cy, R + 6.5, shape); c.stroke(); c.setLineDash && c.setLineDash([]);
    }
    c.restore();
  }
  function flashRing(c, id, cx, cy, R) {
    var f = st.flash[id]; if (!f) return;
    var u = (now() - f) / 0.7; if (u >= 1) { delete st.flash[id]; return; }
    c.save(); c.globalAlpha = 1 - u; c.strokeStyle = '#fff3d6'; c.lineWidth = 2.5 * (1 - u) + 0.5; c.beginPath(); c.arc(cx, cy, R + 4 + u * 28, 0, TAU); c.stroke(); c.restore();
  }
  function markFlash(id) { st.flash[id] = now(); }

  /* ---------- carved grooves between runes ---------- */
  function groove(c, x1, y1, x2, y2, level, col, t) { // level 0 dormant, 1 reachable, 2 inscribed
    c.save(); c.lineCap = 'round';
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 4; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    c.strokeStyle = 'rgba(255,240,205,0.12)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x1 + 1.6, y1); c.lineTo(x2 + 1.6, y2); c.stroke();
    if (level > 0) {
      c.strokeStyle = level === 2 ? hex(col, 0.95) : 'rgba(232,176,74,0.55)'; c.lineWidth = level === 2 ? 2 : 1.4;
      if (level === 2) { c.shadowColor = col; c.shadowBlur = 6; }
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.shadowBlur = 0;
      if (level === 2) { var u = (t * 0.7) % 1; c.fillStyle = '#fff3d6'; c.beginPath(); c.arc(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, 1.6, 0, TAU); c.fill(); }
    }
    c.restore();
  }

  /* ---------- the stone button ---------- */
  function stoneButton(c, hit, U, x, y, w, h, label, enabled, cb, glow) {
    var hov = enabled && hovering(U, x, y, w, h);
    slab(c, x, y, w, h, 6, enabled ? 'raised' : 'inset', hov ? 'rgba(255,230,160,0.13)' : null);
    if (enabled) { c.save(); c.globalAlpha = 0.35 + 0.25 * Math.sin(now() * 3.2); c.strokeStyle = glow || GOLD; c.lineWidth = 1.4; rrPath(c, x + 2, y + 2, w - 4, h - 4, 4); c.stroke(); c.restore(); }
    carve(c, label, x + w / 2, y + h / 2 + 0.5, 11, enabled ? (glow || GOLD2) : '#5e574c', 'center', 'bold', 1);
    if (enabled && hit) hit(x, y, w, h, cb);
  }
  /* ---------- hub frame and tabs (used by ui.js for the whole character window) ---------- */
  S.hubFrame = function (c, x, y, w, h) {
    slab(c, x, y, w, h, 10, 'raised');
    c.save(); rrPath(c, x + 5, y + 5, w - 10, h - 10, 7); c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.stroke(); // the chiselled inner margin
    rrPath(c, x + 6.5, y + 6.5, w - 13, h - 13, 6); c.strokeStyle = 'rgba(255,240,205,0.12)'; c.stroke(); c.restore();
    var i, pts = [[x + 9, y + 9], [x + w - 9, y + 9], [x + 9, y + h - 9], [x + w - 9, y + h - 9]];
    for (i = 0; i < 4; i++) { c.fillStyle = '#17140f'; c.beginPath(); c.arc(pts[i][0], pts[i][1], 2.6, 0, TAU); c.fill(); c.fillStyle = 'rgba(255,225,160,0.4)'; c.beginPath(); c.arc(pts[i][0] - 0.6, pts[i][1] - 0.6, 1, 0, TAU); c.fill(); } // rivets
  };
  S.hubTab = function (c, x, y, w, h, on, hover, label, numeral) {
    slab(c, x, y + (on ? 0 : 2), w, h - (on ? 0 : 2), 5, on ? 'raised' : 'inset', hover && !on ? 'rgba(255,230,160,0.1)' : null);
    if (on) { c.fillStyle = GOLD; c.fillRect(x + 6, y + h - 3, w - 12, 2); c.save(); c.shadowColor = GOLD; c.shadowBlur = 6; c.fillRect(x + 6, y + h - 3, w - 12, 1); c.restore(); }
    var cy = y + h / 2 + (on ? 0 : 1);
    var px = clamp((w - 8) / (label.length * 0.66), 6.5, 10);
    if (w > 78 && numeral) { carve(c, numeral, x + 7, cy, 8, on ? GOLD : '#5e574c', 'left', 'bold', 0); carve(c, label, x + w / 2 + 5, cy, Math.min(px, 9.5), on ? GOLD2 : DIM, 'center', 'bold', 0.4); }
    else carve(c, label, x + w / 2, cy, px, on ? GOLD2 : DIM, 'center', 'bold', 0.2);
  };

  /* ---------- shared data ---------- */
  function ST() { return CC.SkillTree; }
  function SK() { return CC.Skills; }
  function SC() { return CC.SpellCharge; }
  var CLASS_ACCENT = { swordsman: '#6ea8ff', thief: '#d8485a', wizard: '#a67cff', necromancer: '#7fae82' };
  function classColor(p) { return CLASS_ACCENT[p && p.classId] || (p && p.color) || GOLD2; }
  function lv(p) { return p.level || 1; }
  function f1(n) { return String(Math.round(n * 10) / 10); }
  function pct(n) { return Math.round(n * 100) + '%'; }
  var KEYCAPS = ['Q', 'E', 'R', 'T'];
  var HOLD = 0.24; // seconds a finger rests on a card before it can be dragged (a quicker drag scrolls)
  var G = null, panes = [], dropRects = [], saveT = 0;
  function queueSave() { // the normal save path, a moment after the last change
    if (saveT) return;
    var f = function () { saveT = 0; try { if (CC.SaveGame && CC.SaveGame.save) CC.SaveGame.save(); } catch (e) { /* the autosave will catch up */ } };
    saveT = (typeof setTimeout === 'function') ? setTimeout(f, 500) : 0; if (saveT && saveT.unref) saveT.unref();
  }
  function clickFx() { try { if (CC.Audio && CC.Audio.fx) CC.Audio.fx('click', { vol: 0.6, gap: 60 }); } catch (e) { /* silent */ } }
  function anyAffordable(p) {
    var T = ST(), K = SK(), out = { abilities: false, passives: false, masteries: false };
    if (K && K.list && K.points(p) > 0) K.list(p.classId).forEach(function (a) { if (K.canBuy(p, a.id).ok) out.abilities = true; });
    if (T.points(p) < 1) return out;
    var cols = trainItems(p); out.passives = [0, 1, 2].some(function (i) { return cols[i].some(function (it) { return itemOk(p, it); }); }); out.masteries = cols[3].some(function (it) { return itemOk(p, it); });
    return out;
  }

  /* ---------- small symbols (drawn, so no font has to carry them) ---------- */
  function checkMark(c, x, y, s, col) { c.save(); c.strokeStyle = col; c.lineWidth = Math.max(1.6, s * 0.2); c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(x - s * 0.5, y); c.lineTo(x - s * 0.12, y + s * 0.4); c.lineTo(x + s * 0.55, y - s * 0.42); c.stroke(); c.restore(); }
  function crossMark(c, x, y, s, col) { c.save(); c.strokeStyle = col; c.lineWidth = Math.max(1.6, s * 0.2); c.lineCap = 'round'; c.beginPath(); c.moveTo(x - s * 0.4, y - s * 0.4); c.lineTo(x + s * 0.4, y + s * 0.4); c.moveTo(x + s * 0.4, y - s * 0.4); c.lineTo(x - s * 0.4, y + s * 0.4); c.stroke(); c.restore(); }
  function lockIcon(c, x, y, s, col) { c.save(); c.fillStyle = col; c.strokeStyle = col; c.lineWidth = Math.max(1.4, s * 0.16); c.fillRect(x - s * 0.45, y - s * 0.05, s * 0.9, s * 0.62); c.beginPath(); c.arc(x, y - s * 0.05, s * 0.3, Math.PI, 0); c.stroke(); c.restore(); }
  function chevron(c, x, y, s, dir, col) { c.save(); c.strokeStyle = col; c.lineWidth = Math.max(1.8, s * 0.2); c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(x - dir * s * 0.25, y - s * 0.45); c.lineTo(x + dir * s * 0.25, y); c.lineTo(x - dir * s * 0.25, y + s * 0.45); c.stroke(); c.restore(); }
  function chip(c, x, y, w, h, label, col, filled) { // a small label plate: always text, never only colour
    c.save(); rrPath(c, x, y, w, h, h / 2); c.fillStyle = filled ? hex(col, 0.22) : 'rgba(0,0,0,0.35)'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = hex(col, 0.8); c.stroke(); c.restore();
    carve(c, label, x + w / 2, y + h / 2 + 0.5, 11.5, col, 'center', 'bold', 0.5);
  }

  /* ---------- ability icons: tiny line pictograms that stay readable at 30 px ---------- */
  // o: stroked polyline, f: filled polygon, c: stroked circle, d: filled disc, a: arc (cx, cy, r, from, to)
  var GL = {
    flame: [['f', 0, -1, 0.55, -0.1, 0.5, 0.5, 0, 1, -0.5, 0.5, -0.55, -0.1], ['o', 0, 0.2, 0.18, 0.55, 0, 0.75, -0.18, 0.55, 0, 0.2]],
    frost: [['o', 0, -1, 0, 1], ['o', -0.87, -0.5, 0.87, 0.5], ['o', -0.87, 0.5, 0.87, -0.5], ['o', -0.25, -0.8, 0, -0.55, 0.25, -0.8], ['o', -0.25, 0.8, 0, 0.55, 0.25, 0.8]],
    icicle: [['f', 0.1, -1, 0.34, 0, 0.1, 0.95, -0.14, 0, -0.1, -1], ['o', -0.9, 0.5, -0.4, 0.2], ['o', -0.9, -0.2, -0.45, -0.05]],
    orb: [['c', 0, 0, 0.7], ['d', 0, 0, 0.3], ['a', 0, 0, 0.95, 0.4, 1.9]],
    shield: [['f', -0.7, -0.75, 0.7, -0.75, 0.7, 0, 0, 1, -0.7, 0], ['o', 0, -0.5, 0, 0.5]],
    whirl: [['a', 0, 0, 0.8, 0.3, 5.4], ['a', 0, 0, 0.45, 3.4, 8.4], ['o', 0.55, 0.35, 0.85, 0.7, 0.45, 0.8]],
    leap: [['o', 0, -0.95, 0, 0.45], ['o', -0.6, -0.1, 0, 0.7, 0.6, -0.1], ['o', -0.9, 0.95, 0.9, 0.95]],
    wave: [['a', -0.35, 0, 1.0, -1.0, 1.0], ['a', -0.35, 0, 0.62, -1.0, 1.0]],
    burst: [['o', 0, -1, 0, -0.45], ['o', 0, 1, 0, 0.45], ['o', -1, 0, -0.45, 0], ['o', 1, 0, 0.45, 0], ['o', -0.7, -0.7, -0.32, -0.32], ['o', 0.7, -0.7, 0.32, -0.32], ['o', -0.7, 0.7, -0.32, 0.32], ['o', 0.7, 0.7, 0.32, 0.32], ['d', 0, 0, 0.2]],
    skull: [['c', 0, -0.15, 0.68], ['d', -0.27, -0.2, 0.16], ['d', 0.27, -0.2, 0.16], ['o', -0.3, 0.45, -0.3, 0.95, 0.3, 0.95, 0.3, 0.45], ['o', 0, 0.55, 0, 0.95]],
    ghost: [['f', -0.55, 0.9, -0.6, -0.1, -0.35, -0.75, 0, -0.95, 0.35, -0.75, 0.6, -0.1, 0.55, 0.9, 0.3, 0.6, 0, 0.95, -0.3, 0.6], ['d', -0.2, -0.2, 0.1], ['d', 0.2, -0.2, 0.1]],
    drop: [['f', 0, -1, 0.5, 0.1, 0.4, 0.7, 0, 1, -0.4, 0.7, -0.5, 0.1], ['o', -0.2, 0.2, -0.15, 0.5]],
    bone: [['o', -0.75, 0.75, 0.75, -0.75], ['d', -0.85, 0.55, 0.2], ['d', -0.55, 0.85, 0.2], ['d', 0.85, -0.55, 0.2], ['d', 0.55, -0.85, 0.2]],
    hex: [['o', 0, -1, 0.87, 0.5, -0.87, 0.5, 0, -1], ['o', 0, 1, 0.87, -0.5, -0.87, -0.5, 0, 1], ['d', 0, 0, 0.14]],
    maw: [['o', -0.9, -0.1, -0.6, -0.8, -0.3, -0.1, 0, -0.8, 0.3, -0.1, 0.6, -0.8, 0.9, -0.1], ['o', -0.9, 0.2, -0.6, 0.9, -0.3, 0.2, 0, 0.9, 0.3, 0.2, 0.6, 0.9, 0.9, 0.2]],
    stitch: [['o', -0.95, 0, 0.95, 0], ['o', -0.7, -0.4, -0.5, 0.4], ['o', -0.2, -0.4, 0, 0.4], ['o', 0.3, -0.4, 0.5, 0.4], ['o', -0.5, -0.4, -0.7, 0.4], ['o', 0, -0.4, -0.2, 0.4], ['o', 0.5, -0.4, 0.3, 0.4]],
    cannon: [['o', -0.9, 0.7, 0.9, -0.55], ['o', -0.9, 0.7, 0.95, 0.05], ['o', -0.9, 0.7, 0.45, -0.95], ['d', -0.85, 0.7, 0.2]],
    bell: [['f', -0.18, -0.9, 0.18, -0.9, 0.3, -0.35, 0.75, 0.5, -0.75, 0.5, -0.3, -0.35], ['d', 0, 0.78, 0.17]],
    hand: [['o', -0.6, 0.15, -0.55, -0.85], ['o', -0.2, 0.1, -0.2, -1], ['o', 0.2, 0.1, 0.2, -0.95], ['o', 0.6, 0.15, 0.5, -0.75], ['o', -0.7, 0.15, 0.7, 0.15, 0.5, 0.95, -0.5, 0.95, -0.7, 0.15]],
    serpent: [['o', -0.9, 0.55, -0.5, -0.25, -0.05, 0.4, 0.4, -0.35, 0.8, 0.1], ['d', 0.85, 0.05, 0.17]],
    portal: [['c', 0, 0, 0.92], ['c', 0, 0, 0.6], ['a', 0, 0, 0.3, 0.3, 4.7], ['o', 0.15, -0.85, 0.5, -1.15], ['o', -0.2, 0.9, -0.55, 1.15]],
    twin: [['c', -0.25, 0, 0.55], ['c', 0.25, 0, 0.55]],
    echo: [['c', 0, 0, 0.28], ['c', 0, 0, 0.62], ['a', 0, 0, 0.95, -1, 1], ['a', 0, 0, 0.95, 2.1, 4.2]],
    puppet: [['o', -0.7, -1, -0.7, -0.15], ['o', 0, -1, 0, -0.25], ['o', 0.7, -1, 0.7, -0.15], ['o', -0.9, -0.15, 0.9, -0.15], ['c', 0, 0.2, 0.28], ['o', 0, 0.48, 0, 0.9], ['o', -0.4, 0.62, 0.4, 0.62]],
    scythe: [['o', -0.85, 0.9, 0.35, -0.65], ['f', 0.3, -0.7, 0.62, -0.98, 1.0, -0.6, 0.98, -0.1, 0.72, -0.5, 0.4, -0.55]],
    shovel: [['o', -0.85, 0.85, 0.2, -0.2], ['f', 0.05, -0.35, 0.65, -0.95, 0.95, -0.65, 0.35, -0.05]],
    step: [['o', -0.95, 0.5, -0.3, 0.5], ['o', -0.65, -0.05, 0.1, -0.05], ['o', 0.1, -0.6, 0.9, 0, 0.1, 0.6]],
    wire: [['o', -0.95, 0.1, -0.5, -0.4, 0, 0.1, 0.5, -0.4, 0.95, 0.1], ['o', -0.5, -0.4, -0.5, -0.8], ['o', 0.5, -0.4, 0.5, -0.8], ['o', 0, 0.1, 0, 0.5]],
    flask: [['f', -0.2, -0.95, 0.2, -0.95, 0.2, -0.3, 0.8, 0.8, -0.8, 0.8, -0.2, -0.3], ['o', -0.5, 0.35, 0.5, 0.35]],
    knife: [['f', 0.85, -0.85, 0.15, 0.0, -0.05, -0.2], ['o', -0.55, 0.75, 0.05, 0.15], ['o', -0.25, 0.25, 0.25, 0.75], ['o', -0.9, 1, -0.55, 0.75]],
    smoke: [['c', -0.4, 0.25, 0.42], ['c', 0.4, 0.25, 0.42], ['c', 0, -0.3, 0.5]]
  };
  var ICONS = {
    swordsman_spell1: 'shield', swordsman_spell2: 'whirl', leap: 'leap', wave: 'wave', cry: 'burst',
    wizard_spell1: 'flame', wizard_spell2: 'frost', bolt: 'icicle', orb: 'orb', arcaneward: 'shield',
    necromancer_spell1: 'skull', necromancer_spell2: 'ghost', spear: 'bone', blast: 'burst', curse: 'hex',
    maw: 'maw', stitch: 'stitch', cannon: 'cannon', bell: 'bell', unbury: 'hand', serpent: 'serpent', rift: 'portal', echo: 'echo', puppet: 'puppet', undertaker: 'scythe',
    thief_spell1: 'knife', thief_spell2: 'smoke', step: 'step', razorwire: 'wire', venom: 'flask'
  };
  function glyph(c, name, cx, cy, s, col, lw) {
    var g = GL[name]; if (!g) return false;
    c.save(); c.translate(cx, cy); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = lw || Math.max(1.4, s * 0.13); c.lineCap = 'round'; c.lineJoin = 'round';
    g.forEach(function (sh) {
      var t = sh[0], i;
      if (t === 'c') { c.beginPath(); c.arc(sh[1] * s, sh[2] * s, sh[3] * s, 0, TAU); c.stroke(); }
      else if (t === 'd') { c.beginPath(); c.arc(sh[1] * s, sh[2] * s, sh[3] * s, 0, TAU); c.fill(); }
      else if (t === 'a') { c.beginPath(); c.arc(sh[1] * s, sh[2] * s, sh[3] * s, sh[4], sh[5]); c.stroke(); }
      else { c.beginPath(); c.moveTo(sh[1] * s, sh[2] * s); for (i = 3; i < sh.length; i += 2) c.lineTo(sh[i] * s, sh[i + 1] * s); if (t === 'f') { c.closePath(); c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1; c.stroke(); } else c.stroke(); }
    });
    c.restore(); return true;
  }
  // the ability's badge: a riveted ring around its pictogram; state 'lock' | 'avail' | 'own' | 'max'
  function iconBadge(c, cx, cy, R, a, state, sel, t) {
    var g = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R); g.addColorStop(0, '#8d949d'); g.addColorStop(0.5, '#51575f'); g.addColorStop(1, '#25292e');
    c.save(); c.fillStyle = 'rgba(0,0,0,0.38)'; c.beginPath(); c.arc(cx + 1, cy + 2, R + 1, 0, TAU); c.fill();
    c.beginPath(); c.arc(cx, cy, R + 1.2, 0, TAU); c.fillStyle = g; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.stroke();
    var rg = c.createRadialGradient(cx, cy - R * 0.3, 1, cx, cy, R); rg.addColorStop(0, state === 'lock' ? '#2a2620' : hex(a.col, 0.5)); rg.addColorStop(1, '#14100c');
    c.beginPath(); c.arc(cx, cy, R * 0.84, 0, TAU); c.fillStyle = rg; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.stroke();
    var col = state === 'lock' ? '#6f675a' : '#fff3d6', name = ICONS[a.id];
    c.globalAlpha = state === 'lock' ? 0.8 : 1;
    if (!name || !glyph(c, name, cx, cy, R * 0.52, col)) rune(c, runeFor(a.id), cx, cy, R * 0.55, col, null, Math.max(1.4, R * 0.1));
    c.globalAlpha = 1;
    if (state === 'lock') lockIcon(c, cx + R * 0.62, cy + R * 0.62, R * 0.6, '#d9a08a');
    if (sel) { c.strokeStyle = GOLD2; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R + 3.5, 0, TAU); c.stroke(); }
    c.restore();
  }

  /* ---------- gestures: a tap fires on release, a drag scrolls, a held card can be dragged ---------- */
  // main.js calls a hit's callback on press and again on every move while it is held (hit(..., true)); each press gets its own closure.
  function gest(hit, sx, sy, sw, sh, cb, pane, opts) {
    var started = false;
    hit(sx, sy, sw, sh, function (px, py) {
      if (!started) { started = true; G = { cb: cb, pane: pane, sx: px, sy: py, x: px, y: py, t0: now(), v0: pane && st.sc[pane] ? st.sc[pane].v : 0, moved: false, opts: opts || null }; return; }
      gMove(px, py);
    }, true);
  }
  function gMove(px, py) {
    var g = G; if (!g) return;
    g.x = px; g.y = py;
    if (st.drag) { st.drag.x = px; st.drag.y = py; return; }
    if (!g.moved && Math.hypot(px - g.sx, py - g.sy) > 9) {
      if (g.opts && g.opts.drag) { st.drag = { id: g.opts.drag.id, from: g.opts.drag.from, x: px, y: py }; return; } // press and drag: pick the spell up at once (no long press)
      g.moved = true; // moved at once: a scroll
    }
    if (g.moved && g.pane && st.sc[g.pane]) { var s = st.sc[g.pane]; s.v = clamp(g.v0 + g.sy - py, 0, s.max); }
  }
  S.dragEnd = function (x, y, released) { // main.js: a pointer that began on a UI hit was lifted (or cancelled)
    var g = G, d = st.drag; G = null; st.drag = null;
    if (!g) return false;
    var p = CC.state && CC.state.player;
    if (d) { // dropped a card: only a button can take it; anywhere else nothing changes
      if (released && p) { var i; for (i = 0; i < dropRects.length; i++) { var r = dropRects[i]; if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) { equipTo(p, r.slot, d.id); break; } } }
      return true;
    }
    if (g.moved || !released) return true;
    if (g.cb) { clickFx(); try { g.cb(); } catch (e) { if (root.console) console.error(e); } }
    return true;
  };
  function hov(env, x, y, w, h) { var m = env.mouse; return !!(m && m.x >= x && m.x < x + w && m.y >= y && m.y < y + h); }
  // an environment for drawing: pane-aware tap registration (clipped to the viewport) and the mouse in content coordinates
  function makeEnv(hit, U, pane, vx, vy, vw, vh, v) {
    var m = U.mouse, inside = !!(m && m.x >= vx && m.x < vx + vw && m.y >= vy && m.y < vy + vh);
    return {
      pane: pane, x: vx, y: vy, w: vw, h: vh, v: v || 0, mouse: inside ? { x: m.x, y: m.y + (v || 0) } : null,
      tap: function (x, y, w, h, cb, opts) {
        var y1 = Math.max(y - (v || 0), vy), y2 = Math.min(y - (v || 0) + h, vy + vh), x1 = Math.max(x, vx), x2 = Math.min(x + w, vx + vw);
        if (y2 <= y1 || x2 <= x1) return;
        gest(hit, x1, y1, x2 - x1, y2 - y1, cb, pane, opts);
      }
    };
  }
  function fixedEnv(hit, U) { return makeEnv(hit, U, null, -1e5, -1e5, 2e5, 2e5, 0); }
  // a clipped, scrolling region; fn(env, x, y, w) draws from y and returns the bottom of its content
  function pane(c, hit, U, id, x, y, w, h, fn, onBlank) { // onBlank: a tap (not a scroll) on empty space
    var s = st.sc[id] || (st.sc[id] = { v: 0, max: 0 });
    s.v = clamp(s.v, 0, s.max);
    var env = makeEnv(hit, U, id, x, y, w, h, s.v);
    panes.push({ id: id, x: x, y: y, w: w, h: h });
    gest(hit, x, y, w, h, onBlank || null, id, null); // empty space scrolls too
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(0, -s.v);
    var end = fn(env, x, y, w);
    c.restore();
    s.max = Math.max(0, Math.ceil((end || y) - (y + h) + 10));
    s.v = clamp(s.v, 0, s.max);
    if (s.max > 0) {
      var th = Math.max(26, h * h / (h + s.max)), ty = y + 2 + (h - 4 - th) * (s.v / s.max);
      c.save(); rrPath(c, x + w - 5, y + 2, 3, h - 4, 1.5); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill(); rrPath(c, x + w - 5, ty, 3, th, 1.5); c.fillStyle = '#b8bfc7'; c.fill();
      if (s.v < s.max - 4) { var fg = c.createLinearGradient(0, y + h - 18, 0, y + h); fg.addColorStop(0, 'rgba(20,10,6,0)'); fg.addColorStop(1, 'rgba(20,10,6,0.85)'); c.fillStyle = fg; c.fillRect(x, y + h - 18, w - 7, 18); c.strokeStyle = '#d6c9ae'; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + w / 2 - 6, y + h - 11); c.lineTo(x + w / 2, y + h - 6); c.lineTo(x + w / 2 + 6, y + h - 11); c.stroke(); }
      c.restore();
    }
    return env;
  }
  S.wheel = function (dy) { // mouse wheel: scroll the pane under the pointer
    var m = st.mouse, i;
    if (!m) return false;
    for (i = panes.length - 1; i >= 0; i--) { var q = panes[i]; if (m.x >= q.x && m.x < q.x + q.w && m.y >= q.y && m.y < q.y + q.h) { var s = st.sc[q.id]; if (s) { s.v = clamp(s.v + dy * 0.6, 0, s.max); return true; } } }
    return false;
  };

  /* ---------- buttons and text blocks ---------- */
  // a leather button; returns nothing. opts: {on (enabled), tint, px, sub}
  function button(c, env, x, y, w, h, label, cb, opts) {
    opts = opts || {}; var on = opts.on !== false, hv = on && hov(env, x, y, w, h);
    slab(c, x, y, w, h, 7, on ? 'raised' : 'inset', on && opts.tint ? hex(opts.tint, 0.28) : hv ? 'rgba(255,230,160,0.1)' : null);
    if (on) { c.save(); c.globalAlpha = hv ? 0.9 : 0.5; c.strokeStyle = opts.tint || GOLD; c.lineWidth = 1.3; rrPath(c, x + 2.5, y + 2.5, w - 5, h - 5, 5); c.stroke(); c.restore(); }
    var px = opts.px || 13, col = on ? (opts.col || GOLD2) : '#6a6256';
    if (opts.sub) { carve(c, label, x + w / 2, y + h / 2 - 7, px, col, 'center', 'bold', 0.6); plain(c, opts.sub, x + w / 2, y + h / 2 + 9, 11, on ? DIM : '#5a5248', 'center', 'bold'); }
    else carve(c, fit(c, label, w - 10, px), x + w / 2, y + h / 2 + 0.5, px, col, 'center', 'bold', 0.6);
    if (on && cb) env.tap(x, y, w, h, cb);
  }
  function textW(c, s, px, weight) { c.save(); c.font = (weight || 'bold') + ' ' + px + 'px ' + FONT; var w = c.measureText ? c.measureText(String(s)).width : String(s).length * px * 0.6; c.restore(); return w; }
  function lines(c, s, maxW, px, weight) { return wrap(c, s, maxW, px, weight); }
  // draws wrapped text from y (its top); returns the height used
  function block(c, s, x, y, maxW, px, col, lh, weight) {
    lh = lh || Math.round(px * 1.32); var ls = lines(c, s, maxW, px, weight), i;
    for (i = 0; i < ls.length; i++) plain(c, ls[i], x, y + lh * i + lh / 2, px, col, 'left', weight);
    return ls.length * lh;
  }
  function blockH(c, s, maxW, px, lh, weight) { return lines(c, s, maxW, px, weight).length * (lh || Math.round(px * 1.32)); }
  function say(U, s) { st.toast = { s: s, t: now() }; if (U && U.say) U.say(s); }
  function pips(c, x, y, w, h, r, max, col) { // rank progress: little blocks up to 8 ranks, a smooth bar beyond
    c.save(); var i;
    if (max <= 8) { var gap = 3, bw = (w - gap * (max - 1)) / max; for (i = 0; i < max; i++) { rrPath(c, x + i * (bw + gap), y, bw, h, 2); c.fillStyle = i < r ? col : 'rgba(0,0,0,0.55)'; c.fill(); c.lineWidth = 1; c.strokeStyle = i < r ? 'rgba(255,255,255,0.35)' : 'rgba(255,240,205,0.16)'; c.stroke(); } }
    else { rrPath(c, x, y, w, h, h / 2); c.fillStyle = 'rgba(0,0,0,0.55)'; c.fill(); if (r > 0) { rrPath(c, x, y, Math.max(h, w * r / max), h, h / 2); c.fillStyle = col; c.fill(); } rrPath(c, x, y, w, h, h / 2); c.lineWidth = 1; c.strokeStyle = 'rgba(255,240,205,0.18)'; c.stroke(); }
    c.restore();
  }

  /* ---------- helpers for spells ---------- */
  var lastU = null;
  function equipTo(p, slot, id) { // CC.Skills.assign keeps its swap rules: a spell already on another button trades places
    var Sk = SK(), a = Sk && Sk.AB[id]; if (!a || !p.slots) return false;
    if (Sk.level(p, id) < 1) { say(lastU, 'LEARN ' + a.name.toUpperCase() + ' FIRST'); return false; }
    if (p.slots[slot] === id) { say(lastU, a.name.toUpperCase() + ' IS ALREADY ON BUTTON ' + (slot + 1)); return false; }
    var out = Sk.AB[p.slots[slot]];
    if (!Sk.assign(p, slot, id)) { say(lastU, a.name.toUpperCase() + ' UNLOCKS AT LEVEL ' + a.lvl); return false; }
    st.ab = id; markFlash('slot' + slot);
    say(lastU, a.name.toUpperCase() + ' ON BUTTON ' + (slot + 1) + (out && p.slots.indexOf(out.id) >= 0 ? '  ·  ' + out.name.toUpperCase() + ' SWAPPED' : out ? '  ·  ' + out.name.toUpperCase() + ' TAKEN OFF' : ''));
    queueSave(); return true;
  }
  function clearSlot(p, slot) {
    var a = SK().AB[p.slots[slot]]; if (!a) return false;
    p.slots[slot] = null; markFlash('slot' + slot); say(lastU, a.name.toUpperCase() + ' TAKEN OFF BUTTON ' + (slot + 1)); queueSave(); return true;
  }
  function learn(p, id) {
    var Sk = SK(), a = Sk.AB[id]; if (!a || !Sk.buy(p, id)) return false;
    markFlash('n' + id); say(lastU, a.name.toUpperCase() + (Sk.level(p, id) === 1 ? ' LEARNED' : ' LEVEL ' + Sk.level(p, id)) + '  ·  ' + Sk.points(p) + ' SKILL POINTS LEFT'); queueSave(); return true;
  }
  function titleCase(s) { s = String(s || ''); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)(\w)/g, function (m, a, b) { return a + b.toUpperCase(); }) : s; }
  function valText(v, suffix) { return v == null || v !== v ? '—' : f1(v) + (suffix || ''); }
  function stat(c, x, y, w, h, label, value, note, col) {
    slab(c, x, y, w, h, 6, 'flat');
    plain(c, label, x + 9, y + 12, 11, DIM, 'left', 'bold');
    carve(c, value, x + 9, y + 31, 17, col || GOLD2, 'left', 'bold', 0.2);
    if (note) plain(c, note, x + 9, y + h - 10, 11, '#8a7c6c', 'left');
  }
  function castCard(c, env, x, y, w, o) { // one cast mode: a label plate, its name, plain description, real mana and cooldown, extra lines
    var iw = w - 24, dh = blockH(c, o.desc, iw, 13, 18), hasStats = !!o.stats, sh = hasStats ? 56 : 0, ex = 0, i;
    o.extra = o.extra || [];
    for (i = 0; i < o.extra.length; i++) ex += blockH(c, o.extra[i][0], iw, 12.5, 17) + 4;
    var h = 40 + dh + (hasStats ? sh + 10 : 0) + ex + 10;
    slab(c, x, y, w, h, 8, 'inset');
    c.save(); c.fillStyle = o.col; c.globalAlpha = 0.9; c.fillRect(x + 3, y + 8, 3, h - 16); c.restore();
    chip(c, x + 12, y + 10, 52, 22, o.label, o.col, true);
    carve(c, fit(c, o.name, w - 90, 15), x + 74, y + 21, 15, TEXT, 'left', 'bold', 0.3);
    var yy = y + 40; yy += block(c, o.desc, x + 12, yy, iw, 13, TEXT, 18);
    if (hasStats) {
      yy += 6; var n = o.stats.length, gw = (iw - 8 * (n - 1)) / n;
      o.stats.forEach(function (s2, k) { stat(c, x + 12 + k * (gw + 8), yy, gw, sh, s2[0], s2[1], s2[2], s2[3]); }); yy += sh + 4;
    }
    for (i = 0; i < o.extra.length; i++) yy += block(c, o.extra[i][0], x + 12, yy + 4, iw, 12.5, o.extra[i][1] || DIM, 17) + 4;
    return h;
  }
  function section(c, x, y, w, h, title) { slab(c, x, y, w, h, 8, 'inset'); carve(c, title, x + 14, y + 17, 12, GOLD, 'left', 'bold', 1.2); }
  function arrow(c, a, b, R, on) {
    var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, sx = a.x + ux * (R + 6), sy = a.y + uy * (R + 6), ex = b.x - ux * (R + 9), ey = b.y - uy * (R + 9), col = on ? GOLD : 'rgba(255,240,205,0.32)';
    c.save(); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = on ? 3 : 2; c.lineCap = 'round'; if (!on && c.setLineDash) c.setLineDash([4, 4]);
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke(); if (c.setLineDash) c.setLineDash([]);
    c.beginPath(); c.moveTo(ex + ux * 9, ey + uy * 9); c.lineTo(ex - uy * 6, ey + ux * 6); c.lineTo(ex + uy * 6, ey - ux * 6); c.closePath(); c.fill(); c.restore();
  }

  /* ---------- ABILITIES: your buttons, the spell tree and the spell's page ---------- */
  function strip(c, hit, U, x, y, w, p, small) { // the four buttons and the attack charge, always in view
    var Sk = SK(), AB = Sk.AB, env = fixedEnv(hit, U), gap = 6, h = small ? 40 : 52, cw = (w - gap * 4) / 5, t = now(), T = ST(), k;
    for (k = 0; k < 5; k++) {
      var bx = x + k * (cw + gap), wideChip = cw >= 100;
      if (k < 4) {
        var id = p.slots[k], a = AB[id], on = a && st.ab === id, hv = hov(env, bx, y, cw, h);
        slab(c, bx, y, cw, h, 8, on ? 'raised' : 'inset', on ? hex(a.col, 0.16) : hv ? 'rgba(255,230,160,0.08)' : null);
        if (st.drag) { // a spell is being carried: this button can take it
          dropRects.push({ slot: k, x: bx, y: y, w: cw, h: h }); var over = st.drag.x >= bx && st.drag.x < bx + cw && st.drag.y >= y && st.drag.y < y + h;
          c.save(); c.globalAlpha = over ? 1 : 0.45 + 0.35 * Math.sin(t * 6 + k); c.strokeStyle = GOLD2; c.lineWidth = over ? 3 : 1.6; rrPath(c, bx + 1, y + 1, cw - 2, h - 2, 7); c.stroke(); if (over) { c.fillStyle = 'rgba(255,217,138,0.2)'; c.fill(); } c.restore();
        }
        c.save(); c.fillStyle = 'rgba(0,0,0,0.5)'; c.beginPath(); c.arc(bx + 12, y + 12, 9.5, 0, TAU); c.fill(); c.lineWidth = 1; c.strokeStyle = on ? GOLD2 : '#6a5f4e'; c.stroke(); c.restore();
        carve(c, String(k + 1), bx + 12, y + 12.5, 12, GOLD2, 'center', 'bold', 0);
        if (a) {
          var unl = Sk.level(p, id) < 1;
          iconBadge(c, wideChip ? bx + 38 : bx + cw / 2, y + h / 2 + (small ? 2 : 3), small ? 12 : 15, a, unl || lv(p) < a.lvl ? 'lock' : 'own', false, t);
          if (wideChip) carve(c, fit(c, a.name, cw - 62, 11.5), bx + 58, y + h / 2 + (small ? 2 : 3), 11.5, on ? GOLD2 : TEXT, 'left', 'bold', 0);
        } else carve(c, 'EMPTY', bx + cw / 2 + (wideChip ? 8 : 0), y + h / 2 + 4, 11, '#8a7c6c', 'center', 'bold', 0.4);
        flashRing(c, 'slot' + k, bx + cw / 2, y + h / 2, 18);
        (function (kk, idd, aa) { env.tap(bx, y, cw, h, function () { if (aa) { st.ab = idd; st.picked = true; } else say(U, 'BUTTON ' + (kk + 1) + ' IS EMPTY  ·  PICK A LEARNED SPELL AND PRESS ' + (kk + 1)); st.view = 'tree'; }); })(k, id, a);
      } else {
        var cl = T.chargeSkills(p.classId), cs = cl[T.chargeSelected(p)], hv2 = hov(env, bx, y, cw, h), onC = st.view === 'charge';
        slab(c, bx, y, cw, h, 8, onC ? 'raised' : 'inset', onC ? hex(classColor(p), 0.16) : hv2 ? 'rgba(255,230,160,0.08)' : null);
        carve(c, 'ATK HOLD', bx + cw / 2, y + (small ? 11 : 12), 10.5, DIM, 'center', 'bold', 0.5);
        if (wideChip) carve(c, fit(c, cs.name, cw - 10, 12), bx + cw / 2, y + (small ? 27 : 33), 12, GOLD2, 'center', 'bold', 0);
        else medal(c, bx + cw / 2, y + (small ? 28 : 32), small ? 9 : 11, { state: 'own', rune: runeFor(cs.id), col: classColor(p), t: t });
        env.tap(bx, y, cw, h, function () { st.view = st.view === 'charge' ? 'tree' : 'charge'; st.chgLook = T.chargeSelected(p); });
      }
    }
    return h + 6;
  }

  function label(c, str, x, y, px, col) { c.save(); c.font = 'bold ' + px + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3.4; c.strokeStyle = 'rgba(8,3,2,0.92)'; c.strokeText(str, x, y); c.fillStyle = col; c.fillText(str, x, y); c.restore(); }
  var TREE_ZOOM = 0.7, TREE_ZOOM_MIN = 0.5; // the spell tree is drawn smaller than full size and shrinks only as far as it must to fit the window without scrolling
  function treePane(c, hit, U, x, y, w, h, p, padBottom) {
    var Sk = SK(), AB = Sk.AB, TR = Sk.TREE[p.classId] || {}, ids = Object.keys(TR), t = now();
    var cols = 1, rows = 1; ids.forEach(function (id) { cols = Math.max(cols, TR[id].c + 1); rows = Math.max(rows, TR[id].r + 1); });
    pane(c, hit, U, 'tree', x, y, w, h, function (env, px, py, pw) {
      var Z = clamp((h - 18 - (padBottom || 0)) / (rows * 122), TREE_ZOOM_MIN, TREE_ZOOM), base = clamp((pw - 12) / cols, 66, 124), cellW = base, rowH = 122 * Z, R = (base < 82 ? 20 : 24) * Z, ox = px + Math.max(6, (pw - cols * cellW) / 2), fs = Math.max(11, 12 * Z + 4), lh = fs + 2.5;
      function pos(id) { var n = TR[id]; return { x: ox + (n.c + 0.5) * cellW, y: py + 10 + n.r * rowH + R + 6 }; }
      ids.forEach(function (id) { TR[id].req.forEach(function (q) { arrow(c, pos(q), pos(id), R, Sk.level(p, q) > 0); }); }); // the arrows first, so icons sit on top
      ids.forEach(function (id) {
        var a = AB[id], ps = pos(id), L = Sk.level(p, id), can = Sk.canBuy(p, id), lk = lv(p) < a.lvl, sel = st.ab === id && (st.picked || !st.sheetMode), slot = p.slots.indexOf(id), cx = ps.x - cellW / 2 + 1, cy = ps.y - R - 6;
        var state = lk ? 'lock' : L > 0 ? 'own' : can.ok ? 'avail' : 'lock';
        if (sel) slab(c, cx, cy, cellW - 2, rowH - 4, 8, 'raised', hex(a.col, 0.14)); else if (hov(env, cx, cy, cellW - 2, rowH - 4)) slab(c, cx, cy, cellW - 2, rowH - 4, 8, 'flat', 'rgba(255,230,160,0.06)');
        if (state === 'avail') { c.save(); c.globalAlpha = 0.35 + 0.3 * Math.sin(t * 4); c.strokeStyle = GOOD; c.lineWidth = 2; c.beginPath(); c.arc(ps.x, ps.y, R + 4, 0, TAU); c.stroke(); c.restore(); }
        iconBadge(c, ps.x, ps.y, R, a, state, sel, t);
        flashRing(c, 'n' + id, ps.x, ps.y, R);
        if (slot >= 0) { c.save(); c.fillStyle = '#1b130c'; c.beginPath(); c.arc(ps.x - R, ps.y - R + 2, 7.5, 0, TAU); c.fill(); c.lineWidth = 1.2; c.strokeStyle = GOLD2; c.stroke(); c.restore(); carve(c, String(slot + 1), ps.x - R, ps.y - R + 2.5, 10, GOLD2, 'center', 'bold', 0); }
        var nl = wrap(c, a.name, cellW - 2, fs, 'bold'); if (nl.length > 2) nl = [fit(c, nl[0], cellW - 2, fs), fit(c, nl.slice(1).join(' '), cellW - 2, fs)];
        nl.forEach(function (ln, i) { label(c, ln, ps.x, ps.y + R + 12 + i * lh, fs, L > 0 ? '#fff6e0' : '#e6dcc6'); });
        var ly = ps.y + R + 12 + nl.length * lh + 4;
        if (L > 0) label(c, 'LV ' + L, ps.x, ly, fs + 1, '#ffd98a');
        else if (can.ok) label(c, 'LEARN', ps.x, ly, fs, '#9be36b');
        else if (lk) label(c, 'LV ' + a.lvl, ps.x, ly, fs, '#ff9f86');
        else label(c, 'LOCKED', ps.x, ly, fs, '#ff9f86');
        env.tap(cx, cy, cellW - 2, rowH - 4, function () { st.ab = id; st.picked = true; st.view = 'tree'; if (st.sc.detail) st.sc.detail.v = 0; }, L >= 1 && !lk ? { drag: { id: id, from: -1 } } : null); // hold, then drag a learned spell onto a button 1-4 at the top
        if (can.ok) { // the Diablo-style + on the icon: one click, one level
          var qx = ps.x + R - 1, qy = ps.y - R + 2;
          c.save(); c.fillStyle = '#2f7a3a'; c.beginPath(); c.arc(qx, qy, 8.5, 0, TAU); c.fill(); c.lineWidth = 1.3; c.strokeStyle = '#d6ffbe'; c.stroke(); c.restore();
          carve(c, '+', qx, qy + 0.5, 13, '#fff', 'center', 'bold', 0);
          env.tap(qx - 12, qy - 12, 24, 24, function () { st.ab = id; st.picked = true; learn(p, id); });
        }
      });
      return py + 10 + rows * rowH + 8 + (padBottom || 0);
    }, function () { st.picked = false; st.sheet = 0; }); // a tap on blank ground deselects: the bottom bar goes away
  }

  function detailBody(c, env, x, y, w, p, a) {
    var Sk = SK(), AB = Sk.AB, inf = SC() && SC().abilityInfo ? SC().abilityInfo(p, a.id) : null, iw = w - 8, yy = y + 2, L = Sk.level(p, a.id), can = Sk.canBuy(p, a.id), slot = p.slots.indexOf(a.id), pts = Sk.points(p);
    // why you can or cannot level it, and what the next level gives
    var line = L >= Sk.MAXLV ? ['Maxed.', DIM, 0] : can.ok ? [L < 1 ? 'Learn it for 1 skill point  (you have ' + pts + ').' : 'Next level: damage ×' + (Sk.dmgMul(p, a.id) + Sk.nextDmgBonus(L)).toFixed(2) + ', for 1 skill point  (you have ' + pts + ').', '#bfe9a8', 1] : [can.reason + '.', '#e0a890', 2];
    var lh = blockH(c, line[0], iw - 36, 13, 18) + 14;
    slab(c, x + 4, yy, iw, lh, 7, 'flat');
    if (line[2] === 1) checkMark(c, x + 20, yy + lh / 2, 9, GOOD); else if (line[2] === 2) crossMark(c, x + 20, yy + lh / 2, 9, '#d98a6a');
    block(c, line[0], x + 36, yy + 7, iw - 36, 13, line[1], 18, 'bold'); yy += lh + 8;
    // one tap puts it on a button
    var bh = L < 1 ? 70 : slot >= 0 ? 134 : 80;
    section(c, x + 4, yy, iw, bh, 'PUT ON A BUTTON');
    var gap = 6, bw2 = (iw - 24 - gap * 3) / 4, k;
    if (L < 1) plain(c, 'Learn it first, then it can go on a button.', x + 16, yy + 46, 13, DIM);
    else {
      for (k = 0; k < 4; k++) (function (kk) {
        var o = AB[p.slots[kk]], here = p.slots[kk] === a.id, bx = x + 16 + kk * (bw2 + gap);
        button(c, env, bx, yy + 28, bw2, 46, '', function () { equipTo(p, kk, a.id); }, { on: true, tint: here ? GOOD : null });
        carve(c, String(kk + 1), bx + bw2 / 2, yy + 44, 16, here ? '#d6ffbe' : GOLD2, 'center', 'bold', 0);
        plain(c, here ? 'HERE' : o ? fit(c, o.name, bw2 - 6, 10.5, 'bold') : 'empty', bx + bw2 / 2, yy + 62, 10.5, here ? '#d6ffbe' : o ? TEXT : '#8a7c6c', 'center', 'bold');
        if (here) checkMark(c, bx + 10, yy + 38, 7, '#d6ffbe');
      })(k);
      if (slot >= 0) button(c, env, x + 16, yy + 82, iw - 24, 44, 'TAKE OFF BUTTON ' + (slot + 1), function () { clearSlot(p, slot); }, { px: 12.5, col: '#e0a890' });
    }
    yy += bh + 8;
    // tap and hold
    var tapMana = inf && inf.tap.mana, tapCd = inf && inf.tap.cd, baseCd = inf && inf.tap.baseCd, er = Sk.effRank(p, a.id);
    yy += castCard(c, env, x + 4, yy, iw, { label: 'TAP', col: GOLD2, name: a.name, desc: (inf && inf.tapDesc) || a.desc,
      stats: [['MANA', valText(tapMana), tapMana == null ? 'unavailable' : ''], ['COOLDOWN', valText(tapCd, 's'), tapCd == null ? 'unavailable' : baseCd != null && Math.abs(baseCd - tapCd) > 0.05 ? 'base ' + f1(baseCd) + 's' : '']] }) + 8;
    var hd = inf && inf.hold;
    if (hd) yy += castCard(c, env, x + 4, yy, iw, { label: 'HOLD', col: a.col, name: titleCase(hd.name), desc: hd.desc || 'A stronger, aimed version of this spell.',
      stats: [['MANA', valText(hd.mana), hd.mana == null ? 'unavailable' : tapMana != null ? 'tap ' + f1(tapMana) : ''], ['COOLDOWN', valText(hd.cd, 's'), hd.cd == null ? 'unavailable' : tapCd != null ? 'tap ' + f1(tapCd) + 's' : '']],
      extra: [['Hold the same button, aim, then release to cast the charged version. It is not a separate spell.', DIM]] }) + 8;
    // what levels do
    var dm = Sk.dmgMul(p, a.id), rm = Sk.radMul(p, a.id), cm = Sk.cdMul(p, a.id), nextEff = er >= 5 ? null : (Math.floor(L / 10) + 1) * 10;
    var facts = a.id === 'necromancer_spell2' && CC.TamedSouls && CC.TamedSouls.facts ? CC.TamedSouls.facts(p) : a.id === 'necromancer_spell1' && CC.TamedSouls && CC.TamedSouls.skeletonFacts ? CC.TamedSouls.skeletonFacts(p) : [];
    var effTxt = a.eff.name + ': ' + a.eff.desc + '.', eh = blockH(c, effTxt, iw - 28, 12.5, 17), lvH = 34 + (facts.length + 3) * 26 + 12 + eh + 22;
    section(c, x + 4, yy, iw, lvH, 'DETAILS');
    var ry = yy + 34;
    facts.forEach(function (f) { plain(c, f[0], x + 16, ry + 11, 13, TEXT, 'left', 'bold'); plain(c, fit(c, f[1], iw - 130, 13.5, 'bold'), x + 120, ry + 11, 13.5, '#8fe07a', 'left', 'bold'); ry += 26; }); // summons: how many, health, damage, how long
    [['Damage', '×' + dm.toFixed(2), L < Sk.MAXLV ? 'next level +' + Math.round(Sk.nextDmgBonus(L) * 100) + '%' : ''], ['Reach', '×' + rm.toFixed(2), rm < 1.4 ? '+2% a level, up to +40%' : 'at its limit'], ['Cooldown', cm >= 1 ? 'normal' : '−' + Math.round((1 - cm) * 100) + '%', cm > 0.75 ? '−1% a level, up to −25%' : 'at its limit']].forEach(function (r) {
      plain(c, r[0], x + 16, ry + 11, 13, TEXT, 'left', 'bold'); plain(c, r[1], x + 100, ry + 11, 14, GOLD2, 'left', 'bold'); plain(c, fit(c, r[2], iw - 190, 11.5, 'normal'), x + iw - 6, ry + 11, 11.5, DIM, 'right'); ry += 26;
    });
    ry += 6; block(c, effTxt, x + 16, ry, iw - 28, 12.5, er > 0 ? '#bfe9a8' : DIM, 17);
    plain(c, 'Effect rank ' + er + ' of 5' + (nextEff ? '  ·  next rank at spell level ' + nextEff : '  ·  fully grown'), x + 16, ry + eh + 12, 12, er > 0 ? GOLD2 : DIM, 'left', 'bold');
    yy += lvH + 8;
    // synergies, both ways
    var q = AB[a.syn], sb = Sk.synBonus(p, a.id), boosts = Sk.list(p.classId).filter(function (o2) { return o2.syn === a.id; });
    var s1 = q ? q.name + ' boosts ' + a.name + ': +5% damage for every level it has above 1. Now +' + pct(sb) + ' (level ' + Sk.level(p, q.id) + ').' : '', s2 = boosts.length ? a.name + ' boosts ' + boosts.map(function (o2) { return o2.name; }).join(' and ') + ' the same way.' : '';
    var syH = 34 + (s1 ? blockH(c, s1, iw - 28, 13, 18) + 6 : 0) + (s2 ? blockH(c, s2, iw - 28, 13, 18) + 6 : 0) + (q ? 52 : 0);
    section(c, x + 4, yy, iw, syH, 'SYNERGY');
    var sy = yy + 32; if (s1) sy += block(c, s1, x + 16, sy, iw - 28, 13, TEXT, 18) + 6; if (s2) sy += block(c, s2, x + 16, sy, iw - 28, 13, DIM, 18) + 6;
    if (q) button(c, env, x + 16, sy + 2, iw - 24, 44, 'SHOW ' + q.name.toUpperCase(), function () { st.ab = q.id; if (st.sc.detail) st.sc.detail.v = 0; }, { px: 12.5 });
    yy += syH + 8;
    // what it needs
    var reqs = [[lv(p) >= a.lvl, 'Character level ' + a.lvl + (lv(p) < a.lvl ? '  (you are ' + lv(p) + ')' : '')]].concat(Sk.req(p, a.id).map(function (rid) { return [Sk.level(p, rid) >= 1, 'Learn ' + AB[rid].name + (Sk.level(p, rid) >= 1 ? '  (level ' + Sk.level(p, rid) + ')' : '')]; }));
    var rqH = 34 + reqs.length * 24 + 4;
    section(c, x + 4, yy, iw, rqH, 'TO LEARN IT');
    reqs.forEach(function (r, i) { if (r[0]) checkMark(c, x + 24, yy + 42 + i * 24, 9, GOOD); else crossMark(c, x + 24, yy + 42 + i * 24, 9, '#d98a6a'); plain(c, fit(c, r[1], iw - 56, 13, 'normal'), x + 40, yy + 42 + i * 24, 13, r[0] ? '#bfe9a8' : '#e0a890'); });
    yy += rqH + 8;
    return yy;
  }
  var BAR_H = 106; // the bottom bar: the name row plus two lines (what it is, and the numbers or the unlock level)
  function vchev(c, x, y, sz, up, col) { c.save(); c.strokeStyle = col; c.lineWidth = Math.max(2, sz * 0.22); c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(x - sz * 0.5, y + (up ? 1 : -1) * sz * 0.25); c.lineTo(x, y - (up ? 1 : -1) * sz * 0.25); c.lineTo(x + sz * 0.5, y + (up ? 1 : -1) * sz * 0.25); c.stroke(); c.restore(); }
  function detailPane(c, hit, U, x, y, w, h, p, o) { // o.sheet: the bottom bar / slide-up page of the stacked layout
    var Sk = SK(), a = Sk.AB[st.ab], env = fixedEnv(hit, U), L = Sk.level(p, a.id), can = Sk.canBuy(p, a.id), lk = lv(p) < a.lvl, slot = p.slots.indexOf(a.id), t = now(), hh = o && o.sheet ? BAR_H : 66;
    slab(c, x, y, w, hh, 8, 'raised', hex(a.col, 0.1));
    iconBadge(c, x + 32, y + 33, 20, a, lk || L < 1 ? (can.ok ? 'avail' : 'lock') : 'own', false, t);
    var bw = o && o.sheet ? 98 : 112, tgW = o && o.sheet ? 80 : 0, nameW = w - 60 - bw - 18 - (tgW ? tgW + 6 : 0);
    carve(c, fit(c, a.name, nameW, 17), x + 60, y + 22, 17, lk ? '#a89c88' : TEXT, 'left', 'bold', 0.3);
    if (L > 0) plain(c, 'LEVEL ' + L + ' / ' + Sk.MAXLV + (slot >= 0 ? '  ·  BUTTON ' + (slot + 1) : ''), x + 60, y + 46, 13, GOLD2, 'left', 'bold');
    else plain(c, fit(c, lk ? 'LOCKED  ·  CHARACTER LEVEL ' + a.lvl : 'NOT LEARNED', nameW, 12.5), x + 60, y + 46, 12.5, lk ? '#e0a890' : DIM, 'left', 'bold');
    button(c, env, x + w - bw - 8, y + 9, bw, 48, L >= Sk.MAXLV ? 'MAX' : L < 1 ? 'LEARN' : 'LEVEL UP', function () { learn(p, a.id); }, { on: can.ok, px: 14, tint: can.ok ? GOOD : null, col: can.ok ? '#d6ffbe' : GOLD2, sub: can.ok ? '+1 · 1 point' : null });
    if (tgW) { // DETAILS with an arrow: up slides the page over the tree, down puts it back
      var tx0 = x + w - bw - 8 - tgW - 6, openNow = st.sheet === 1;
      button(c, env, tx0, y + 9, tgW, 48, '', function () { st.sheet = openNow ? 0 : 1; }, { on: true });
      vchev(c, tx0 + tgW / 2, y + 22, 12, !openNow, GOLD2); carve(c, 'DETAILS', tx0 + tgW / 2, y + 41, 11.5, GOLD2, 'center', 'bold', 0.4);
    }
    if (o && o.sheet) { // two neat lines under the name: what the spell is, then its numbers - or when it unlocks
      var inf0 = SC() && SC().abilityInfo ? SC().abilityInfo(p, a.id) : null, desc0 = (inf0 && inf0.tapDesc) || a.desc, lw0 = w - 28;
      carve(c, fit(c, desc0, lw0, 12.5), x + 14, y + 76, 12.5, TEXT, 'left', 'normal', 0);
      if (lk) { lockIcon(c, x + 20, y + 94, 11, '#d98a6a'); plain(c, fit(c, 'Unlocks at character level ' + a.lvl + '  (you are level ' + lv(p) + ')', lw0 - 24, 12.5, 'bold'), x + 36, y + 94, 12.5, '#e0a890', 'left', 'bold'); }
      else {
        var bits = ['Damage ×' + Sk.dmgMul(p, a.id).toFixed(2)]; if (inf0 && inf0.tap.mana != null) bits.push('Mana ' + f1(inf0.tap.mana)); if (inf0 && inf0.tap.cd != null) bits.push('Cooldown ' + f1(inf0.tap.cd) + 's');
        if (L < 1 && !can.ok) bits = [can.reason]; else if (a.id === 'necromancer_spell2' && CC.TamedSouls && CC.TamedSouls.facts) bits = ['3 souls', 'Lasts ' + CC.TamedSouls.facts(p)[1][1].split(',')[0], 'Cooldown ' + f1(inf0.tap.cd) + 's'];
        plain(c, fit(c, bits.join('   ·   '), lw0, 12.5, 'bold'), x + 14, y + 94, 12.5, L < 1 && !can.ok ? '#e0a890' : '#8fe07a', 'left', 'bold');
      }
    }
    if (h - hh - 6 > 40) pane(c, hit, U, 'detail', x, y + hh + 6, w, h - hh - 6, function (env2, px, py, pw) { return detailBody(c, env2, px, py, pw, p, a) + 4; });
  }

  /* ---------- the basic attack charge picker ---------- */
  function chargePane(c, hit, U, x, y, w, h, p) {
    var T = ST(), cl = T.chargeSkills(p.classId), cur = T.chargeSelected(p), env0 = fixedEnv(hit, U), hh = 62;
    slab(c, x, y, w, hh, 8, 'raised');
    button(c, env0, x + 6, y + 9, 78, 44, 'BACK', function () { st.view = 'tree'; }, { px: 12.5 }); chevron(c, x + 20, y + 31, 11, -1, GOLD2);
    carve(c, 'HOLD BASIC ATTACK', x + 98, y + 24, 16, TEXT, 'left', 'bold', 0.4);
    plain(c, fit(c, 'Hold the attack button, aim, release. Not a spell.', w - 108, 12, 'normal'), x + 98, y + 46, 12, DIM);
    pane(c, hit, U, 'charge', x, y + hh + 6, w, h - hh - 6, function (env, px, py, pw) {
      var yy = py + 2, iw = pw - 8;
      if (st.chgLook == null || !cl[st.chgLook]) st.chgLook = cur;
      cl.forEach(function (cs, k) {
        var open = T.chargeUnlocked(p, k), on = cur === k, look = st.chgLook === k, dh = blockH(c, cs.desc, iw - 24, 13, 18), h2 = 52 + dh + (look ? 56 : 0) + 6;
        slab(c, px + 4, yy, iw, h2, 8, look ? 'raised' : 'inset', on ? hex(classColor(p), 0.14) : hov(env, px + 4, yy, iw, h2) ? 'rgba(255,230,160,0.07)' : null);
        medal(c, px + 4 + 28, yy + 28, 16, { state: !open ? 'lock' : on ? 'max' : 'own', rune: runeFor(cs.id), col: classColor(p), shape: k === 3 ? 'diamond' : 'round', sel: look, t: now() });
        carve(c, fit(c, cs.name, iw - 190, 15), px + 4 + 54, yy + 20, 15, open ? (on ? GOLD2 : TEXT) : '#a89c88', 'left', 'bold', 0.3);
        var cx = px + 4 + iw - 128;
        if (on) { chip(c, cx, yy + 10, 120, 22, 'SELECTED', GOOD, true); checkMark(c, cx + 12, yy + 21, 8, GOOD); }
        else if (!open) { chip(c, cx, yy + 10, 120, 22, 'LEVEL ' + cs.lvl, '#d98a6a', false); lockIcon(c, cx + 12, yy + 20, 9, '#d98a6a'); }
        else chip(c, cx, yy + 10, 120, 22, 'AVAILABLE', GOLD, false);
        block(c, cs.desc, px + 16, yy + 46, iw - 24, 13, TEXT, 18);
        if (look) {
          var by = yy + 46 + dh + 6;
          if (on) plain(c, 'This is the attack you release when you hold ATK.', px + 16, by + 24, 12.5, GOOD, 'left', 'bold');
          else if (!open) plain(c, 'Unlocks at character level ' + cs.lvl + '  (you are ' + lv(p) + ').', px + 16, by + 24, 12.5, '#e0a890', 'left', 'bold');
          else button(c, env, px + 16, by, iw - 24, 44, 'SELECT ' + cs.name.toUpperCase(), function () { if (T.selectCharge(p, k)) { markFlash('chg' + k); say(lastU, cs.name.toUpperCase() + ' SELECTED'); queueSave(); } }, { px: 13, tint: classColor(p) });
        }
        env.tap(px + 4, yy, iw, look ? 52 + dh : h2, function () { st.chgLook = k; });
        yy += h2 + 8;
      });
      return yy;
    });
  }

  function abilitiesTab(c, hit, U, x, y, w, h, p) {
    var Sk = SK(), AB = Sk.AB, lst = Sk.list(p.classId), wide = w >= 600;
    st.narrow = !wide;
    if (!st.ab || !AB[st.ab] || AB[st.ab].cls !== p.classId) st.ab = (p.slots.filter(function (id) { return AB[id]; })[0]) || lst[0].id;
    if (st.view !== 'tree' && st.view !== 'charge') st.view = 'tree';
    dropRects = [];
    var used = h >= 200 ? strip(c, hit, U, x, y, w, p, h < 300) : 0, by = y + used, bh = h - used;
    if (bh < 80) return;
    var sheetMode = !wide || bh < 330; // phones: the tree gets the whole height and the spell's page slides up from a bar
    st.sheetMode = sheetMode;
    if (!sheetMode) {
      var lw = clamp(Math.round(w * 0.5), 260, 520), gap = 8;
      treePane(c, hit, U, x, by, lw, bh, p);
      if (st.view === 'charge') chargePane(c, hit, U, x + lw + gap, by, w - lw - gap, bh, p); else detailPane(c, hit, U, x + lw + gap, by, w - lw - gap, bh, p);
    } else if (st.view === 'charge') chargePane(c, hit, U, x, by, w, bh, p);
    else {
      var barH = BAR_H, tgt = st.picked && st.sheet ? 1 : 0, tn = now(), dt = Math.min(0.1, tn - (st.sheetAt || tn));
      st.sheetAt = tn; st.sheetT += (tgt - st.sheetT) * Math.min(1, dt * 14); if (Math.abs(tgt - st.sheetT) < 0.01) st.sheetT = tgt;
      treePane(c, hit, U, x, by, w, bh, p, st.picked ? barH + 12 : 6);
      if (st.picked) {
        var top = by + (bh - barH) * (1 - st.sheetT), ph = by + bh - top;
        slab(c, x, top - 3, w, ph + 3, 9, 'flat'); slab(c, x, top - 3, w, ph + 3, 9, 'raised');
        gest(hit, x, top - 3, w, ph + 3, null, null, null); // the page covers the tree: taps on it never reach the icons below
        detailPane(c, hit, U, x, top, w, ph, p, { sheet: true });
      }
    }
  }

  /* ---------- TRAINING: talents and training together, in four categories ---------- */
  function trainItems(p) { // [{kind, id, name, desc, ...}] per category 0..3
    var T = ST(), K = SK(), cols = [[], [], [], []], byId = {};
    var trainBy = {}; K.TRAIN.forEach(function (t) { trainBy[t.id] = t; });
    T.nodes(p.classId).forEach(function (nd) { byId[nd.id] = nd; });
    function tr(id) { return { kind: 'train', id: id, t: trainBy[id] }; }
    function tl(id) { return { kind: 'talent', id: id, nd: byId[id] }; }
    cols[0] = [tr('might'), tr('ferocity'), tr('accuracy'), tr('sorcery'), tl('bloodlust')];
    cols[1] = [tr('vigor'), tr('bulwark'), tl('mending'), tl('unbreakable')];
    cols[2] = [tr('tempo'), tl('swift'), tl('focus'), tl('scholar'), tl('quickening')];
    T.nodes(p.classId).filter(function (n) { return n.mastery; }).forEach(function (n) { cols[3].push(tl(n.id)); });
    [['might', 0], ['precision', 0], ['executioner', 0], ['tough', 1], ['plating', 1]].forEach(function (r) { var nd = byId[r[0]]; if (nd && T.rank(p, nd.id) > 0) cols[r[1]].push(tl(nd.id)); }); // retired talents a hero already owns
    return cols;
  }
  /* ---------- PASSIVES and MASTERIES: icon trees, like the spell tree ---------- */
  function itemKey(it) { return it.kind + ':' + it.id; }
  function itemOk(p, it) { return it.kind === 'train' ? SK().canTrain(p, it.t).ok : ST().canBuy(p, it.id).ok; }
  function itemInfo(p, it) { // everything the tree and its page need to know about one passive
    var T = ST(), K = SK(), o = { it: it, key: itemKey(it), reqs: [], note: '' }, pts = T.points(p), nd, tr;
    if (it.kind === 'train') {
      tr = it.t; o.name = tr.name; o.desc = tr.desc; o.rank = (p.skills && p.skills.ranks['t:' + tr.id]) || 0; o.max = tr.max; o.cap = K.trainMax(p, tr); o.cb = K.canTrain(p, tr); o.rune = runeFor('t:' + tr.id); o.shape = 'round';
      o.buy = function () { if (K.train(p, tr)) { markFlash(o.key); say(lastU, tr.name.toUpperCase() + ' RANK ' + ((p.skills.ranks['t:' + tr.id]) || 0) + '  ·  ' + T.points(p) + ' TRAINING POINTS LEFT'); queueSave(); } };
      if (o.rank < o.max) o.reqs.push([o.rank < o.cap, o.rank < o.cap ? 'Rank ' + (o.rank + 1) + ' is open at your level' : 'Rank ' + (o.rank + 1) + ' opens at character level ' + K.trainNext(tr, o.rank)]);
      o.note = 'You may own ' + o.cap + ' ranks at your level, up to ' + o.max + ' as you grow.';
    } else {
      nd = it.nd; o.name = nd.name; o.desc = nd.desc; o.rank = T.rank(p, nd.id); o.max = nd.max; o.cap = nd.max; o.cb = T.canBuy(p, nd.id); o.rune = runeFor(nd.id); o.shape = nd.capstone ? 'diamond' : 'round'; o.retired = !!nd.retired;
      o.buy = function () { if (T.buy(p, nd.id)) { markFlash(o.key); say(lastU, nd.name.toUpperCase() + ' RANK ' + T.rank(p, nd.id) + '  ·  ' + T.points(p) + ' TRAINING POINTS LEFT'); queueSave(); } };
      if (o.retired) o.note = 'Replaced by Training. You keep what you bought.';
      else {
        o.reqs.push([lv(p) >= nd.lvl, 'Character level ' + nd.lvl + (lv(p) < nd.lvl ? '  (you are ' + lv(p) + ')' : '')]);
        if (nd.parent) { var pn = T.node(p.classId, nd.parent); o.reqs.push([T.rank(p, nd.parent) >= 1, 'Learn ' + (pn ? pn.name : nd.parent) + ' first']); }
        if (nd.req) o.reqs.push([T.rank(p, 't:' + nd.req.t) >= nd.req.r, nd.req.name + ' rank ' + nd.req.r + ' in Passives  (you have ' + T.rank(p, 't:' + nd.req.t) + ')']);
      }
    }
    if (!o.retired && o.rank < o.max) o.reqs.push([pts >= 1, '1 training point  (you have ' + pts + ')']);
    o.current = o.retired ? '' : curText(p, it.kind === 'talent' ? 'talent:' + it.id.replace(/^m_/, 'm_') : o.key, o.rank, o.desc);
    return o;
  }
  // "+4% max health per rank" -> what you have right now, from the real stats (green)
  function curText(p, key, r, desc) {
    var m = p.mods || {}, st2 = p.stats || {}, baseHp = (p.maxHp || 0) / (1 + (m.hpPct || 0)), baseDmg = (st2.dmg || 0) / (1 + (m.dmgPct || 0)), n = function (v) { return String(Math.round(v * 10) / 10); };
    switch (key) {
      case 'train:might': return '+' + n(3 * r) + '% damage  ·  +' + Math.round(baseDmg * 0.03 * r) + ' damage';
      case 'train:vigor': return '+' + n(4 * r) + '% max health  ·  +' + Math.round(baseHp * 0.04 * r) + ' Health';
      case 'train:ferocity': return '+' + n(4 * r) + '% crit damage';
      case 'train:accuracy': return '+' + n(0.6 * r) + '% crit chance';
      case 'train:tempo': return '+' + n(r) + '% cooldown reduction';
      case 'train:sorcery': return '+' + n(3 * r) + '% damage on all spells';
      case 'train:bulwark': return '+' + n(r) + ' armor';
      case 'talent:bloodlust': return r ? '+10% damage  ·  heal 4% of damage dealt' : '+0% damage';
      case 'talent:mending': return '+' + n(1.5 * r) + ' health per second';
      case 'talent:unbreakable': return r ? '+20% max health  ·  +' + Math.round(baseHp * 0.2) + ' Health  ·  +3 armor' : '+0 Health';
      case 'talent:swift': return '+' + n(5 * r) + '% move speed';
      case 'talent:focus': return '-' + n(5 * r) + '% cooldowns  ·  +' + n(35 * r) + '% dash landing damage';
      case 'talent:scholar': return r ? '+15% experience' : '+0% experience';
      case 'talent:quickening': return r ? '-10% cooldowns  ·  +10% speed  ·  +30% dash landing damage' : '';
      case 'talent:m_harvest': return [0, 3, 5, 7, 10][Math.min(4, r)] + '% chance per Soul Harvest';
      case 'talent:m_bone': return '+' + n(25 * r) + '% skeleton damage';
      case 'talent:m_drain': return '+' + n(25 * r) + '% tamed soul damage';
      case 'talent:m_legion': return '+' + 2 * r + ' skeleton cap';
      case 'talent:m_deadly': return '+' + n(50 * r) + '% skeleton damage';
      case 'talent:m_rhythm': case 'talent:m_tempo': case 'talent:m_flow': return '-' + n(10 * r) + '% spell cooldowns';
    }
    var pm = /([+-]?)(\d+(?:\.\d+)?)%/.exec(desc || '');
    if (pm && /per rank/.test(desc)) return desc.replace(/ per rank/, '').replace(pm[0], pm[1] + n(parseFloat(pm[2]) * r) + '%'); // any other "X% per rank" line, scaled to your rank
    return '';
  }
  var PASSIVE_POS = { 'train:might': [0, 0], 'train:ferocity': [1, 0], 'talent:bloodlust': [0, 1], 'train:accuracy': [1, 1], 'train:sorcery': [1, 2],
    'train:vigor': [2, 0], 'train:bulwark': [3, 0], 'talent:mending': [2, 1], 'talent:unbreakable': [2, 2],
    'talent:swift': [4, 0], 'train:tempo': [5, 0], 'talent:focus': [4, 1], 'talent:scholar': [4, 2], 'talent:quickening': [4, 3],
    'talent:might': [0, 3], 'talent:precision': [1, 3], 'talent:executioner': [0, 4], 'talent:tough': [2, 3], 'talent:plating': [3, 3] }; // (the last five are retired talents a hero already owns)
  var MASTERY_SNAKE = [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]]; // the class chain winds through three columns
  function pModel(p, mode) {
    var cols = trainItems(p), T = ST(), nodes = [], byKey = {}, heads = [], k = 0;
    var list = mode === 'masteries' ? cols[3] : cols[0].concat(cols[1], cols[2]);
    list.forEach(function (it) {
      var key = itemKey(it), pos = mode === 'masteries' ? (it.id === 'm_harvest' ? [1, 2] : (MASTERY_SNAKE[k++] || [k, 2])) : PASSIVE_POS[key] || [0, 5];
      var n = { key: key, it: it, c: pos[0], r: pos[1], req: [], info: itemInfo(p, it) };
      if (it.kind === 'talent') { if (it.nd.parent) n.req.push('talent:' + it.nd.parent); if (it.nd.req) n.req.push('train:' + it.nd.req.t); }
      nodes.push(n); byKey[key] = n;
    });
    if (mode === 'masteries') heads.push({ c0: 0, c1: 2, label: T.colTitle(p.classId, 3).toUpperCase() });
    else heads.push({ c0: 0, c1: 1, label: 'OFFENSE' }, { c0: 2, c1: 3, label: 'DEFENSE' }, { c0: 4, c1: 5, label: 'UTILITY' });
    return { nodes: nodes, byKey: byKey, heads: heads };
  }
  function ptreePane(c, hit, U, x, y, w, h, p, M, mode, padBottom) {
    var t = now(), cc = classColor(p), cols = 1, rows = 1; M.nodes.forEach(function (n) { cols = Math.max(cols, n.c + 1); rows = Math.max(rows, n.r + 1); });
    pane(c, hit, U, 'ptree-' + mode, x, y, w, h, function (env, px, py, pw) {
      var headH = 22, Z = clamp((h - 18 - headH - (padBottom || 0)) / (rows * 122), TREE_ZOOM_MIN, TREE_ZOOM), base = clamp((pw - 12) / cols, 66, 124), cellW = base, rowH = 122 * Z, R = (base < 82 ? 20 : 24) * Z, ox = px + Math.max(6, (pw - cols * cellW) / 2), fs = Math.max(11, 12 * Z + 4), lh = fs + 2.5;
      function pos(n) { return { x: ox + (n.c + 0.5) * cellW, y: py + headH + 8 + n.r * rowH + R + 6 }; }
      M.heads.forEach(function (hd) { var x0 = ox + hd.c0 * cellW + 4, x1 = ox + (hd.c1 + 1) * cellW - 4; slab(c, x0, py + 2, x1 - x0, 18, 6, 'flat'); carve(c, hd.label, (x0 + x1) / 2, py + 11.5, 11, GOLD2, 'center', 'bold', 1); });
      M.nodes.forEach(function (n) { n.req.forEach(function (rk) { var q = M.byKey[rk]; if (q) arrow(c, pos(q), pos(n), R, q.info.rank > 0); }); });
      M.nodes.forEach(function (n) {
        var o = n.info, ps = pos(n), maxed = o.rank >= o.max, sel = st.psel[mode] === n.key && (st.picked || !st.sheetMode), cx = ps.x - cellW / 2 + 1, cy = ps.y - R - 6;
        var state = maxed ? 'max' : o.rank > 0 ? 'own' : o.cb.ok ? 'avail' : 'lock';
        if (sel) slab(c, cx, cy, cellW - 2, rowH - 4, 8, 'raised', hex(cc, 0.14)); else if (hov(env, cx, cy, cellW - 2, rowH - 4)) slab(c, cx, cy, cellW - 2, rowH - 4, 8, 'flat', 'rgba(255,230,160,0.06)');
        if (state === 'avail') { c.save(); c.globalAlpha = 0.35 + 0.3 * Math.sin(t * 4); c.strokeStyle = GOOD; c.lineWidth = 2; c.beginPath(); c.arc(ps.x, ps.y, R + 4, 0, TAU); c.stroke(); c.restore(); }
        medal(c, ps.x, ps.y, R, { state: state, rune: o.rune, col: cc, shape: o.shape, sel: sel, t: t });
        flashRing(c, o.key, ps.x, ps.y, R);
        var nl = wrap(c, o.name, cellW - 2, fs, 'bold'); if (nl.length > 2) nl = [fit(c, nl[0], cellW - 2, fs), fit(c, nl.slice(1).join(' '), cellW - 2, fs)];
        nl.forEach(function (ln, i) { label(c, ln, ps.x, ps.y + R + 12 + i * lh, fs, o.rank > 0 ? '#fff6e0' : '#e6dcc6'); });
        var ly = ps.y + R + 12 + nl.length * lh + 4;
        label(c, maxed ? 'MAX' : o.rank + ' / ' + (n.it.kind === 'train' ? o.cap : o.max), ps.x, ly, fs + 1, o.rank > 0 ? '#ffd98a' : (o.cb.ok ? '#9be36b' : '#c9bda4'));
        env.tap(cx, cy, cellW - 2, rowH - 4, function () { st.psel[mode] = n.key; st.picked = true; if (st.sc.pdetail) st.sc.pdetail.v = 0; });
        if (o.cb.ok) { // the + on the icon: one click, one rank
          var qx = ps.x + R - 1, qy = ps.y - R + 2;
          c.save(); c.fillStyle = '#2f7a3a'; c.beginPath(); c.arc(qx, qy, 8.5, 0, TAU); c.fill(); c.lineWidth = 1.3; c.strokeStyle = '#d6ffbe'; c.stroke(); c.restore();
          carve(c, '+', qx, qy + 0.5, 13, '#fff', 'center', 'bold', 0);
          env.tap(qx - 12, qy - 12, 24, 24, function () { st.psel[mode] = n.key; st.picked = true; o.buy(); });
        }
      });
      return py + headH + 8 + rows * rowH + 8 + (padBottom || 0);
    }, function () { st.picked = false; st.sheet = 0; });
  }
  function pDetailPane(c, hit, U, x, y, w, h, p, o, sheet) { // the passive's page: bar (name, rank, button) and below it what it does and what it needs
    var env = fixedEnv(hit, U), cc = classColor(p), hh = sheet ? BAR_H : 66, maxed = o.rank >= o.max, bw = sheet ? 98 : 112, tgW = sheet ? 80 : 0, nameW = w - 60 - bw - 18 - (tgW ? tgW + 6 : 0), t = now();
    slab(c, x, y, w, hh, 8, 'raised', hex(cc, 0.1));
    medal(c, x + 32, y + 33, 20, { state: maxed ? 'max' : o.rank > 0 ? 'own' : o.cb.ok ? 'avail' : 'lock', rune: o.rune, col: cc, shape: o.shape, t: t });
    carve(c, fit(c, o.name, nameW, 17), x + 60, y + 22, 17, o.rank > 0 ? GOLD2 : TEXT, 'left', 'bold', 0.3);
    plain(c, 'RANK ' + o.rank + ' / ' + (o.it.kind === 'train' ? o.cap : o.max) + (o.it.kind === 'train' && o.cap < o.max ? '  (max ' + o.max + ')' : ''), x + 60, y + 46, 13, o.rank > 0 ? GOLD2 : DIM, 'left', 'bold');
    button(c, env, x + w - bw - 8, y + 9, bw, 48, maxed ? 'MAX' : o.rank < 1 ? 'LEARN' : 'UPGRADE', o.buy, { on: o.cb.ok, px: 14, tint: o.cb.ok ? GOOD : null, col: o.cb.ok ? '#d6ffbe' : GOLD2, sub: o.cb.ok ? '+1 · 1 point' : null });
    if (tgW) { var tx0 = x + w - bw - 8 - tgW - 6, open = st.sheet === 1; button(c, env, tx0, y + 9, tgW, 48, '', function () { st.sheet = open ? 0 : 1; }, { on: true }); vchev(c, tx0 + tgW / 2, y + 22, 12, !open, GOLD2); carve(c, 'DETAILS', tx0 + tgW / 2, y + 41, 11.5, GOLD2, 'center', 'bold', 0.4); }
    if (sheet) { // under the name: the description, then what you have now in green, or why it is locked
      var why0 = !o.retired && o.rank < o.max && !o.cb.ok ? o.cb.reason + '.' : '', lock0 = why0 && /level/i.test(why0);
      carve(c, fit(c, o.desc, w - 28, 12.5), x + 14, y + 76, 12.5, TEXT, 'left', 'normal', 0);
      if (lock0) { lockIcon(c, x + 20, y + 94, 11, '#d98a6a'); plain(c, fit(c, why0, w - 52, 12.5, 'bold'), x + 36, y + 94, 12.5, '#e0a890', 'left', 'bold'); }
      else if (o.current) plain(c, fit(c, o.current, w - 28, 12.5, 'bold'), x + 14, y + 94, 12.5, '#8fe07a', 'left', 'bold');
      else if (why0) plain(c, fit(c, why0, w - 28, 12.5, 'bold'), x + 14, y + 94, 12.5, '#e0a890', 'left', 'bold');
    }
    if (h - hh - 6 > 40) pane(c, hit, U, 'pdetail', x, y + hh + 6, w, h - hh - 6, function (env2, px, py, pw) { // just the details: what it does, then what you have now (green), and why it is locked if it is
      var iw = pw - 8, yy = py + 2, why = !o.retired && o.rank < o.max && !o.cb.ok ? o.cb.reason + '.' : '';
      var dh = blockH(c, o.desc, iw - 24, 14, 20), ch = o.current ? blockH(c, o.current, iw - 24, 14, 20) + 6 : 0, wh = why ? blockH(c, why, iw - 24, 12.5, 17) + 8 : 0, bh = 16 + dh + ch + wh + 10;
      slab(c, px + 4, yy, iw, bh, 8, 'inset'); var ty = yy + 14;
      ty += block(c, o.desc, px + 16, ty, iw - 24, 14, TEXT, 20) + 6;
      if (o.current) ty += block(c, o.current, px + 16, ty, iw - 24, 14, '#8fe07a', 20, 'bold') + 6;
      if (why) block(c, why, px + 16, ty + 2, iw - 24, 12.5, '#e0a890', 17);
      return yy + bh + 8;
    });
  }
  function passiveTab(c, hit, U, x, y, w, h, p, mode) {
    var M = pModel(p, mode), wide = w >= 600, sheetMode = !wide || h < 330;
    st.narrow = !wide; st.sheetMode = sheetMode;
    var key = st.psel[mode]; if (!key || !M.byKey[key]) key = st.psel[mode] = M.nodes[0].key;
    var o = M.byKey[key].info;
    if (!sheetMode) {
      var lw = clamp(Math.round(w * 0.5), 260, 520), gap = 8;
      ptreePane(c, hit, U, x, y, lw, h, p, M, mode, 0); pDetailPane(c, hit, U, x + lw + gap, y, w - lw - gap, h, p, o, false);
      return;
    }
    var barH = BAR_H, tgt = st.picked && st.sheet ? 1 : 0, tn = now(), dt = Math.min(0.1, tn - (st.sheetAt || tn));
    st.sheetAt = tn; st.sheetT += (tgt - st.sheetT) * Math.min(1, dt * 14); if (Math.abs(tgt - st.sheetT) < 0.01) st.sheetT = tgt;
    ptreePane(c, hit, U, x, y, w, h, p, M, mode, st.picked ? barH + 12 : 6);
    if (st.picked) {
      var top = y + (h - barH) * (1 - st.sheetT), ph = y + h - top;
      slab(c, x, top - 3, w, ph + 3, 9, 'flat'); slab(c, x, top - 3, w, ph + 3, 9, 'raised');
      gest(hit, x, top - 3, w, ph + 3, null, null, null);
      pDetailPane(c, hit, U, x, top, w, ph, p, o, true);
    }
  }

  /* ---------- header, tabs and the screen ---------- */
  function idBlock(c, x, y, p, two) { // class and level
    var t = now(), cc = classColor(p), cls = String(p.classId || 'hero').toUpperCase();
    medal(c, x + 18, y + 22, 13, { state: 'own', rune: CLASS_RUNE[p.classId] || 'othala', col: cc, t: t });
    carve(c, cls, x + 40, y + 15, 12, cc, 'left', 'bold', 0.4); plain(c, 'LEVEL ' + lv(p), x + 40, y + 33, 14, TEXT, 'left', 'bold');
  }
  function poolChip(c, env, x, y, w, h, n, label, on, cb) { // one of the two point pools; tap to go to the tab that spends it
    var t = now(), r = 10;
    rrPath(c, x, y, w, h, r); c.fillStyle = n > 0 ? hex(GOOD, 0.16) : 'rgba(0,0,0,0.35)'; c.fill(); c.lineWidth = on ? 2 : 1.3; c.strokeStyle = n > 0 ? hex(GOOD, 0.45 + 0.4 * Math.sin(t * 4)) : on ? GOLD : 'rgba(255,240,205,0.2)'; c.stroke();
    carve(c, String(n), x + w / 2, y + 14, 17, n > 0 ? '#d6ffbe' : DIM, 'center', 'bold', 0);
    carve(c, label, x + w / 2, y + h - 9, 10, n > 0 ? '#d6ffbe' : DIM, 'center', 'bold', 0.3);
    env.tap(x, y, w, h, cb);
  }
  var TABS = [['abilities', 'SPELLS'], ['passives', 'PASSIVES'], ['masteries', 'MASTERIES']];
  function goTab(id) { if (st.tab !== id) { st.tab = id; st.picked = false; st.sheet = 0; st.sheetT = 0; } }
  function tabRow(c, hit, U, x, y, w, p) {
    var tw = (w - 8) / 3, mark = anyAffordable(p), t = now(), env = fixedEnv(hit, U), cc = classColor(p);
    TABS.forEach(function (tb, i) {
      var tx = x + i * (tw + 4), on = st.tab === tb[0], hv = hov(env, tx, y, tw, 44);
      slab(c, tx, y + (on ? 0 : 3), tw, on ? 44 : 41, 7, on ? 'raised' : 'inset', hv && !on ? 'rgba(255,230,160,0.1)' : null);
      if (on) { c.save(); c.fillStyle = cc; c.shadowColor = cc; c.shadowBlur = 8; c.fillRect(tx + 10, y + 40, tw - 20, 3); c.restore(); }
      carve(c, tb[1], tx + tw / 2, y + (on ? 21 : 24), tw < 130 ? 12 : 14, on ? GOLD2 : DIM, 'center', 'bold', tw < 130 ? 0.2 : 1);
      if (mark[tb[0]] && !on) { c.fillStyle = 'rgba(155,227,107,' + (0.6 + 0.4 * Math.sin(t * 4)) + ')'; c.beginPath(); c.arc(tx + tw - 12, y + 14, 4.5, 0, TAU); c.fill(); }
      env.tap(tx, y, tw, 44, function () { goTab(tb[0]); });
    });
  }
  function ensureHero(p) {
    if (st.hero === p && st.cls === p.classId) return;
    st.hero = p; st.cls = p.classId; st.view = 'tree'; st.ab = null; st.psel = { passives: null, masteries: null }; st.picked = false; st.sheet = 0; st.sheetT = 0; st.chgLook = null; st.sc = {}; G = null;
  }
  S.draw = function (c, hit, x, y, w, h, p, U) {
    if (!p) { plain(c, 'No hero yet', x + w / 2, y + h / 2, 14, DIM, 'center'); return; }
    if (!ST() || !SK()) { plain(c, 'Skills unavailable', x + w / 2, y + h / 2, 14, DIM, 'center'); return; }
    hit = hit || function () {}; U = U || {}; lastU = U; st.mouse = U.mouse || null; panes = [];
    ensureHero(p); SK().ensure(p);
    c.save();
    var compact = h < 380, by, env = fixedEnv(hit, U), sp = SK().points(p), tp = ST().points(p);
    if (compact) { // short landscape phones: one row holds who you are, the tabs and both point pools
      var lw = 150, rw = 168;
      idBlock(c, x, y, p, true); tabRow(c, hit, U, x + lw, y, w - lw - rw, p);
      poolChip(c, env, x + w - rw + 4, y + 3, 78, 40, sp, 'SKILL POINTS', st.tab === 'abilities', function () { goTab('abilities'); });
      poolChip(c, env, x + w - 82, y + 3, 82, 40, tp, 'TRAINING', st.tab !== 'abilities', function () { goTab('passives'); });
      by = y + 50;
    } else {
      idBlock(c, x, y, p, false);
      poolChip(c, env, x + w - 192, y, 94, 42, sp, 'SKILL POINTS', st.tab === 'abilities', function () { goTab('abilities'); });
      poolChip(c, env, x + w - 94, y, 94, 42, tp, 'TRAINING POINTS', st.tab !== 'abilities', function () { goTab('passives'); });
      tabRow(c, hit, U, x, y + 48, w, p);
      by = y + 48 + 50;
    }
    var bh = y + h - by;
    c.save();
    if (st.tab === 'passives' || st.tab === 'masteries') passiveTab(c, hit, U, x, by, w, bh, p, st.tab); else abilitiesTab(c, hit, U, x, by, w, bh, p);
    c.restore();
    if (st.drag && SK().AB[st.drag.id]) { var dab = SK().AB[st.drag.id]; c.save(); c.globalAlpha = 0.95; c.shadowColor = dab.col; c.shadowBlur = 14; iconBadge(c, st.drag.x, st.drag.y - 14, 22, dab, 'own', true, now()); c.shadowBlur = 0; carve(c, dab.name.toUpperCase(), st.drag.x, st.drag.y + 20, 12, GOLD2, 'center', 'bold', 0.4); c.restore(); }
    if (st.toast && now() - st.toast.t < 2.4) { // a short message that fades
      var al = Math.min(1, (2.4 - (now() - st.toast.t)) / 0.5), tw2 = Math.min(w - 20, 420); c.save(); c.globalAlpha = al; slab(c, x + (w - tw2) / 2, y + h - 52, tw2, 38, 8, 'raised'); carve(c, fit(c, st.toast.s, tw2 - 20, 12.5), x + w / 2, y + h - 32, 12.5, GOLD2, 'center', 'bold', 0.6); c.restore();
    }
    c.restore();
  };
  S.key = function (code) { // 1 / 2 / 3 switch Abilities / Passives / Masteries
    var i = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].indexOf(code);
    if (i < 0) return false;
    goTab(TABS[i % 3][0]); return true;
  };
  S.back = function () { // Escape: close the details sheet, or leave the attack picker, before the window closes
    if (st.tab === 'abilities' && st.view === 'charge') { st.view = 'tree'; return true; }
    if (st.sheet) { st.sheet = 0; return true; }
    return false;
  };
  S.onOpen = function () { st.tab = 'abilities'; st.picked = false; st.sheet = 0; st.sheetT = 0; G = null; }; // Skills always opens on Abilities; the selection and scroll stay
  S.title = function () { return st.tab === 'passives' ? 'PASSIVES' : st.tab === 'masteries' ? 'MASTERIES' : 'SPELLS'; };
  S.setTab = function (id) { if (id === 'training') id = 'passives'; if (TABS.some(function (t) { return t[0] === id; })) goTab(id); };
  S.state = function () { return st; };
  S.dragEnd = S.dragEnd; // (taps fire on release; see gest above)
  S.icon = function (c, a, cx, cy, R, state) { iconBadge(c, cx, cy, R, a, state || 'own', false, now()); }; // the spell's pictogram, for other screens
  S.roman = roman; S.rune = rune; S.RUNE_NAMES = RUNE_NAMES;
})(typeof window !== 'undefined' ? window : globalThis);
