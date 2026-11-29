/* skillscreen.js - the Skills screen, in the game's iron & leather look.
 *
 * Three tabs:
 *   ABILITIES  your four equipped buttons, the Hold Basic Attack choice, and every ability of your class (filter All / Unlocked / Equipped).
 *              Tap an ability to open its page: TAP and HOLD side by side with the real mana and cooldown, then its upgrades (Power, Reach, Haste,
 *              Effect, Mastery) and its synergy. Equip / Move / Clear are explicit buttons (assignment mode: choose a button, confirm a swap).
 *              A card can also be carried (hold it for a moment, then drag) onto a button. The Hold Basic Attack picker lives here too.
 *   TALENTS    the permanent tree: Offense, Defense, Utility and the class Mastery, with the prerequisite links drawn between skills.
 *   TRAINING   the repeatable improvements.
 * Wide screens split the Abilities tab (list left, page right); narrow ones show one at a time with a Back button. Everything below the tabs scrolls
 * (wheel, or drag); a tap fires on release so scrolling never buys anything. Ranks and levels are plain numbers.
 * Keys 1 / 2 / 3 switch tabs while the screen is open; Escape steps back (cancel equip, leave a page) before it closes.
 *
 * API (CC.SkillScreen): draw(c, addHit, x, y, w, h, p, U)  key(code)  back()  wheel(dy)  onOpen()  dragEnd(x,y,released)  title()  setTab(id)  state()
 *   icon(c, ability, cx, cy, R)  hubFrame / hubTab (plain fallback chrome)  rune()  RUNE_NAMES  roman(n) (the hub's fallback tabs only)
 * U (from ui.js): { mouse:{x,y}, clock:seconds, close:fn, say:fn }. Reads CC.SkillTree, CC.Skills, CC.SpellPairs and CC.SpellCharge.abilityInfo (real costs).
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, S = CC.SkillScreen = {}, TAU = Math.PI * 2;
  var FONT = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
  var GOLD = '#e8b04a', GOLD2 = '#ffd98a', LOCK = '#6f675a', RED = '#b0604f', GOOD = '#9be36b', DIM = '#8f8576', TEXT = '#e6dcc6';
  var st = { tab: 'abilities', view: 'list', ab: null, lastAb: null, sub: 'details', filter: 'all', mode: null, node: null, chgLook: null, sc: {}, hero: null, cls: null, drag: null, flash: {}, toast: null, mouse: null, narrow: false };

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
    var T = ST(), K = SK(), out = { abilities: false, talents: false, training: false };
    if (T.points(p) < 1) return out;
    T.nodes(p.classId).forEach(function (nd) { if (T.canBuy(p, nd.id).ok) out.talents = true; });
    if (K && K.TRAIN) K.TRAIN.forEach(function (t) { if (K.canTrain(p, t).ok) out.training = true; });
    if (K && K.list) K.list(p.classId).forEach(function (a) { K.KEYS.forEach(function (k) { if (K.canBuy(p, a.id, k).ok) out.abilities = true; }); });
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
    drop: [['f', 0, -1, 0.5, 0.1, 0.4, 0.7, 0, 1, -0.4, 0.7, -0.5, 0.1], ['o', -0.2, 0.2, -0.15, 0.5]],
    bone: [['o', -0.75, 0.75, 0.75, -0.75], ['d', -0.85, 0.55, 0.2], ['d', -0.55, 0.85, 0.2], ['d', 0.85, -0.55, 0.2], ['d', 0.55, -0.85, 0.2]],
    hex: [['o', 0, -1, 0.87, 0.5, -0.87, 0.5, 0, -1], ['o', 0, 1, 0.87, -0.5, -0.87, -0.5, 0, 1], ['d', 0, 0, 0.14]],
    maw: [['o', -0.9, -0.1, -0.6, -0.8, -0.3, -0.1, 0, -0.8, 0.3, -0.1, 0.6, -0.8, 0.9, -0.1], ['o', -0.9, 0.2, -0.6, 0.9, -0.3, 0.2, 0, 0.9, 0.3, 0.2, 0.6, 0.9, 0.9, 0.2]],
    stitch: [['o', -0.95, 0, 0.95, 0], ['o', -0.7, -0.4, -0.5, 0.4], ['o', -0.2, -0.4, 0, 0.4], ['o', 0.3, -0.4, 0.5, 0.4], ['o', -0.5, -0.4, -0.7, 0.4], ['o', 0, -0.4, -0.2, 0.4], ['o', 0.5, -0.4, 0.3, 0.4]],
    cannon: [['o', -0.9, 0.7, 0.9, -0.55], ['o', -0.9, 0.7, 0.95, 0.05], ['o', -0.9, 0.7, 0.45, -0.95], ['d', -0.85, 0.7, 0.2]],
    bell: [['f', -0.18, -0.9, 0.18, -0.9, 0.3, -0.35, 0.75, 0.5, -0.75, 0.5, -0.3, -0.35], ['d', 0, 0.78, 0.17]],
    hand: [['o', -0.6, 0.15, -0.55, -0.85], ['o', -0.2, 0.1, -0.2, -1], ['o', 0.2, 0.1, 0.2, -0.95], ['o', 0.6, 0.15, 0.5, -0.75], ['o', -0.7, 0.15, 0.7, 0.15, 0.5, 0.95, -0.5, 0.95, -0.7, 0.15]],
    serpent: [['o', -0.9, 0.55, -0.5, -0.25, -0.05, 0.4, 0.4, -0.35, 0.8, 0.1], ['d', 0.85, 0.05, 0.17]],
    twin: [['c', -0.25, 0, 0.55], ['c', 0.25, 0, 0.55]],
    echo: [['c', 0, 0, 0.28], ['c', 0, 0, 0.62], ['a', 0, 0, 0.95, -1, 1], ['a', 0, 0, 0.95, 2.1, 4.2]],
    puppet: [['o', -0.7, -1, -0.7, -0.15], ['o', 0, -1, 0, -0.25], ['o', 0.7, -1, 0.7, -0.15], ['o', -0.9, -0.15, 0.9, -0.15], ['c', 0, 0.2, 0.28], ['o', 0, 0.48, 0, 0.9], ['o', -0.4, 0.62, 0.4, 0.62]],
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
    necromancer_spell1: 'skull', necromancer_spell2: 'drop', spear: 'bone', blast: 'burst', curse: 'hex',
    maw: 'maw', stitch: 'stitch', cannon: 'cannon', bell: 'bell', unbury: 'hand', serpent: 'serpent', borrowed: 'twin', echo: 'echo', puppet: 'puppet', undertaker: 'shovel',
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
      if (g.opts && g.opts.drag && now() - g.t0 >= HOLD) { st.drag = { id: g.opts.drag.id, from: g.opts.drag.from, x: px, y: py }; return; } // held, then moved: pick the card up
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
  function pane(c, hit, U, id, x, y, w, h, fn) {
    var s = st.sc[id] || (st.sc[id] = { v: 0, max: 0 });
    s.v = clamp(s.v, 0, s.max);
    var env = makeEnv(hit, U, id, x, y, w, h, s.v);
    panes.push({ id: id, x: x, y: y, w: w, h: h });
    gest(hit, x, y, w, h, null, id, null); // empty space scrolls too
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

  /* ---------- equipping: assign, move, swap, clear ---------- */
  var lastU = null;
  function equipTo(p, slot, id) { // CC.Skills.assign keeps its swap rules: an ability already on another button trades places
    var Sk = SK(), a = Sk && Sk.AB[id]; if (!a || !p.slots) return false;
    if (p.slots[slot] === id) { say(lastU, a.name.toUpperCase() + ' IS ALREADY ON BUTTON ' + (slot + 1)); return false; }
    if (!Sk.assign(p, slot, id)) { say(lastU, a.name.toUpperCase() + ' UNLOCKS AT LEVEL ' + a.lvl); return false; }
    st.ab = id; markFlash('slot' + slot); say(lastU, a.name.toUpperCase() + ' EQUIPPED ON BUTTON ' + (slot + 1)); queueSave(); return true;
  }
  function clearSlot(p, slot) {
    var a = SK().AB[p.slots[slot]]; if (!a) return false;
    p.slots[slot] = null; markFlash('slot' + slot); say(lastU, 'BUTTON ' + (slot + 1) + ' CLEARED  ·  ' + a.name.toUpperCase() + ' STAYS UNLOCKED'); queueSave(); return true;
  }
  // four big buttons: tap one to choose it, or (while a card is carried) drop onto one
  function slotTargets(c, env, x, y, w, h, p, AB, o) {
    var gap = 6, bw = (w - gap * 3) / 4, k, t = now();
    for (k = 0; k < 4; k++) {
      var bx = x + k * (bw + gap), id = p.slots[k], a = AB[id], picked = st.mode && st.mode.pick === k, hv = hov(env, bx, y, bw, h);
      slab(c, bx, y, bw, h, 7, 'inset', picked ? 'rgba(232,176,74,0.28)' : hv ? 'rgba(255,230,160,0.1)' : null);
      c.save(); c.globalAlpha = picked ? 1 : 0.45 + 0.35 * Math.sin(t * 5 + k); c.strokeStyle = GOLD; c.lineWidth = picked ? 2.2 : 1.4; rrPath(c, bx + 2, y + 2, bw - 4, h - 4, 6); c.stroke(); c.restore();
      carve(c, String(k + 1), bx + 11, y + 12, 14, GOLD2, 'left', 'bold', 0);
      carve(c, KEYCAPS[k], bx + bw - 8, y + 12, 11, '#8a7c6c', 'right', 'bold', 0);
      if (a) { iconBadge(c, bx + bw / 2, y + 28, 12, a, lv(p) < a.lvl ? 'lock' : 'own', false, t); carve(c, fit(c, a.name, bw - 8, 11.5), bx + bw / 2, y + h - 10, 11.5, TEXT, 'center', 'bold', 0); }
      else carve(c, 'EMPTY', bx + bw / 2, y + h / 2 + 3, 12, '#8a7c6c', 'center', 'bold', 0.6);
      flashRing(c, 'slot' + k, bx + bw / 2, y + h / 2, 16);
      if (o.tap) (function (kk) { env.tap(bx, y, bw, h, function () { o.tap(kk); }); })(k);
      if (o.drop) dropRects.push({ slot: k, x: bx, y: y, w: bw, h: h });
    }
  }
  // the bar above the panes while an equip / fill / clear is under way, or a card is being carried; returns its height
  function modeBar(c, hit, U, x, y, w, p) {
    var Sk = SK(), AB = Sk.AB, m = st.mode, env = fixedEnv(hit, U), pad = 8, tH = 58, hh;
    if (st.drag) { // carrying a card: drop it on a button
      var da = AB[st.drag.id]; hh = 22 + tH + pad * 2;
      slab(c, x, y, w, hh, 8, 'raised', 'rgba(232,176,74,0.1)');
      carve(c, 'DROP ' + (da ? da.name.toUpperCase() : '') + ' ON A BUTTON  ·  LET GO ELSEWHERE TO CANCEL', x + w / 2, y + 14, 11.5, GOLD2, 'center', 'bold', 0.6);
      slotTargets(c, env, x + pad, y + 24, w - pad * 2, tH, p, AB, { drop: true });
      return hh + 6;
    }
    var a = m.id && AB[m.id], title, sub = null, btns;
    if (m.type === 'assign') {
      if (!a || lv(p) < a.lvl) { st.mode = null; return 0; }
      if (m.pick == null) { title = 'Choose a button for ' + a.name; btns = [['CANCEL', function () { st.mode = null; }]]; }
      else {
        var occ = AB[p.slots[m.pick]], from = p.slots.indexOf(m.id);
        title = from >= 0 && occ ? occ.name + ' trades to button ' + (from + 1) + '; ' + a.name + ' takes button ' + (m.pick + 1) + '.' : a.name + ' replaces ' + (occ ? occ.name : 'nothing') + ' on button ' + (m.pick + 1) + (occ ? '. ' + occ.name + ' stays unlocked.' : '.');
        btns = [['CONFIRM', function () { equipTo(p, m.pick, m.id); st.mode = null; }, true], ['BACK', function () { m.pick = null; }]];
      }
    } else if (m.type === 'fill') { title = 'Choose an ability for button ' + (m.slot + 1); btns = [['CANCEL', function () { st.mode = null; }]]; }
    else if (m.type === 'clear') {
      var k0 = p.slots.indexOf(m.id), ca = AB[m.id]; if (k0 < 0 || !ca) { st.mode = null; return 0; }
      title = 'Clear button ' + (k0 + 1) + '? ' + ca.name + ' stays unlocked and can be equipped again.'; btns = [['CLEAR', function () { clearSlot(p, k0); st.mode = null; }, true], ['KEEP', function () { st.mode = null; }]];
    } else { st.mode = null; return 0; }
    var bw = 92, bwTot = btns.length * (bw + 6), tl = lines(c, title, w - pad * 2 - bwTot - 6, 13.5, 'bold'), top = Math.max(46, tl.length * 18 + 14);
    hh = top + (m.type === 'assign' && m.pick == null ? tH + pad : 0) + pad;
    slab(c, x, y, w, hh, 8, 'raised', 'rgba(232,176,74,0.1)');
    var i; for (i = 0; i < tl.length && i < 3; i++) plain(c, tl[i], x + pad + 4, y + 9 + i * 18 + 9, 13.5, TEXT, 'left', 'bold');
    btns.forEach(function (b, j) { button(c, env, x + w - pad - (btns.length - j) * (bw + 6) + 6, y + (top - 40) / 2 + 1, bw, 40, b[0], b[1], { tint: b[2] ? GOOD : null, col: b[2] ? '#d6ffbe' : GOLD2 }); });
    if (m.type === 'assign' && m.pick == null) slotTargets(c, env, x + pad, y + top, w - pad * 2, tH, p, AB, { tap: function (k) {
      var cur = p.slots[k];
      if (cur === m.id) { say(U, a.name.toUpperCase() + ' IS ALREADY ON BUTTON ' + (k + 1)); st.mode = null; }
      else if (!cur) { equipTo(p, k, m.id); st.mode = null; }
      else m.pick = k;
    } });
    return hh + 6;
  }

  /* ---------- the thumb-button cluster, as it is on the real HUD ---------- */
  var CLUSTER = [[0, -80, 8, 25], [1, -62, -56, 25], [2, -140, -22, 23], [3, -126, -88, 23]]; // slot, dx, dy, radius: main.js layout(), relative to the ATK button
  function cluster(c, env, x, y, w, p, AB, sel) { // returns its height; tapping a button begins equipping the selected ability there
    var h = 150, ox = x + w / 2 + 62, oy = y + 118, t = now();
    slab(c, x, y, w, h, 8, 'inset');
    carve(c, 'YOUR BUTTONS', x + 12, y + 14, 11.5, DIM, 'left', 'bold', 1);
    [['ATK', 0, 0, 34, '#7a5ad0'], ['DASH', 2, -76, 20, '#5a8aa8']].forEach(function (b) {
      var bx = ox + b[1], by = oy + b[2], br = b[3]; c.save(); c.globalAlpha = 0.55;
      c.beginPath(); c.arc(bx, by, br, 0, TAU); c.fillStyle = 'rgba(16,10,24,0.85)'; c.fill(); c.strokeStyle = b[4]; c.lineWidth = 1.6; c.stroke();
      carve(c, b[0], bx, by + 0.5, Math.max(8, br * 0.4), b[4], 'center', 'bold', 0.4); c.restore();
    });
    CLUSTER.forEach(function (d) {
      var k = d[0], cx = ox + d[1], cy = oy + d[2], R = d[3], id = p.slots[k], a = AB[id], here = a && sel && a.id === sel.id;
      c.save(); c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.arc(cx + 1, cy + 3, R + 1, 0, TAU); c.fill();
      c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fillStyle = a ? hex(a.col, 0.3) : 'rgba(46,38,30,0.95)'; c.fill();
      c.lineWidth = here ? 3 : 2; c.strokeStyle = here ? GOLD2 : a ? a.col : '#4f463a'; c.stroke(); c.restore();
      if (a) iconBadge(c, cx, cy + 2, R * 0.66, a, lv(p) < a.lvl ? 'lock' : 'own', false, t); else carve(c, '+', cx, cy + 1, 16, '#8a7c6c', 'center', 'bold', 0);
      carve(c, String(k + 1), cx - R * 0.72, cy - R * 0.72, 12, here ? GOLD2 : '#d6c9ae', 'center', 'bold', 0);
      flashRing(c, 'slot' + k, cx, cy, R);
      if (sel && lv(p) >= sel.lvl) env.tap(cx - R - 4, cy - R - 4, 2 * R + 8, 2 * R + 8, function () { if (p.slots[k] === sel.id) { say(lastU, sel.name.toUpperCase() + ' IS ALREADY ON BUTTON ' + (k + 1)); return; } if (!p.slots[k]) { equipTo(p, k, sel.id); return; } st.mode = { type: 'assign', id: sel.id, pick: k }; });
    });
    plain(c, 'Tap a button to put', x + 14, y + 40, 12, DIM); plain(c, (sel ? sel.name : 'an ability') + ' there.', x + 14, y + 56, 12, DIM);
    plain(c, 'Q E R T on a keyboard.', x + 14, y + 80, 11.5, '#6f675a');
    return h;
  }

  /* ---------- the ability list (left side, or the whole screen when narrow) ---------- */
  function slotCard(c, env, x, y, w, h, k, p, AB) {
    var id = p.slots[k], a = AB[id], on = a && st.ab === id, hv = hov(env, x, y, w, h), t = now(), filling = st.mode && st.mode.type === 'fill' && st.mode.slot === k;
    slab(c, x, y, w, h, 8, on ? 'raised' : 'inset', filling ? 'rgba(232,176,74,0.25)' : on ? hex(a.col, 0.14) : hv ? 'rgba(255,230,160,0.08)' : null);
    c.save(); c.fillStyle = 'rgba(0,0,0,0.5)'; c.beginPath(); c.arc(x + 15, y + 15, 10.5, 0, TAU); c.fill(); c.lineWidth = 1.2; c.strokeStyle = on ? GOLD2 : '#6a5f4e'; c.stroke(); c.restore();
    carve(c, String(k + 1), x + 15, y + 15.5, 13, GOLD2, 'center', 'bold', 0);
    carve(c, KEYCAPS[k], x + w - 8, y + 12, 10.5, '#8a7c6c', 'right', 'bold', 0);
    if (a) {
      iconBadge(c, x + 20, y + h - 20, 14, a, lv(p) < a.lvl ? 'lock' : 'own', false, t);
      carve(c, fit(c, a.name, w - 48, 12.5), x + 40, y + h / 2 + 2, 12.5, on ? GOLD2 : TEXT, 'left', 'bold', 0.2);
      var inf = SC() && SC().abilityInfo ? SC().abilityInfo(p, a.id) : null, mana = inf && inf.tap.mana != null ? f1(inf.tap.mana) + ' mana' : '';
      plain(c, mana, x + 40, y + h - 12, 11.5, DIM, 'left', 'bold');
    } else {
      c.save(); c.globalAlpha = 0.5; c.setLineDash && c.setLineDash([4, 4]); c.strokeStyle = '#8a7c6c'; c.lineWidth = 1.2; rrPath(c, x + 5, y + 5, w - 10, h - 10, 6); c.stroke(); c.restore();
      carve(c, 'EMPTY', x + w / 2 + 6, y + h / 2 - 1, 13, '#8a7c6c', 'center', 'bold', 0.6);
      plain(c, 'tap to choose', x + w / 2 + 6, y + h - 12, 11, '#6f675a', 'center');
    }
    flashRing(c, 'slot' + k, x + w / 2, y + h / 2, 20);
    env.tap(x, y, w, h, function () {
      if (a) { st.ab = id; st.mode = null; if (st.narrow) st.view = 'detail'; }
      else st.mode = { type: 'fill', slot: k };
    }, a ? { drag: { id: id, from: k } } : null);
  }
  function abCard(c, env, x, y, w, h, a, p) {
    var lk = lv(p) < a.lvl, slot = p.slots.indexOf(a.id), on = st.ab === a.id, hv = hov(env, x, y, w, h), filling = st.mode && st.mode.type === 'fill' && !lk, t = now();
    slab(c, x, y, w, h, 8, on ? 'raised' : 'inset', on ? hex(a.col, 0.16) : hv ? 'rgba(255,230,160,0.08)' : null);
    if (on) { c.fillStyle = a.col; c.fillRect(x + 3, y + 8, 3, h - 16); }
    if (filling) { c.save(); c.globalAlpha = 0.5 + 0.3 * Math.sin(t * 5); c.strokeStyle = GOLD; c.lineWidth = 1.6; rrPath(c, x + 2, y + 2, w - 4, h - 4, 6); c.stroke(); c.restore(); }
    iconBadge(c, x + 30, y + h / 2, 19, a, lk ? 'lock' : slot >= 0 ? 'own' : 'avail', false, t);
    var cw = w < 330 ? 80 : 98, tw = w - 58 - cw - 6;
    carve(c, fit(c, a.name, tw, 14.5), x + 56, y + h / 2 - 9, 14.5, lk ? '#9a8a78' : on ? GOLD2 : TEXT, 'left', 'bold', 0.2);
    plain(c, fit(c, a.desc, tw, 12, 'normal'), x + 56, y + h / 2 + 10, 12, DIM);
    var cx = x + w - cw - 6, cy = y + h / 2 - 11;
    if (slot >= 0) { chip(c, cx, cy, cw, 22, 'SLOT ' + (slot + 1), GOOD, true); checkMark(c, cx + 11, cy + 11, 8, GOOD); }
    else if (lk) { chip(c, cx, cy, cw, 22, 'LEVEL ' + a.lvl, '#d98a6a', false); lockIcon(c, cx + 11, cy + 10, 9, '#d98a6a'); }
    else chip(c, cx, cy, cw, 22, 'AVAILABLE', GOLD, false);
    env.tap(x, y, w, h, function () {
      if (st.mode && st.mode.type === 'fill') {
        if (lk) { say(lastU, a.name.toUpperCase() + ' UNLOCKS AT LEVEL ' + a.lvl); return; }
        equipTo(p, st.mode.slot, a.id); st.mode = null; return;
      }
      if (st.mode && st.mode.id !== a.id) st.mode = null;
      st.ab = a.id; if (st.narrow) st.view = 'detail';
    }, lk ? null : { drag: { id: a.id, from: -1 } });
  }
  function basicCard(c, env, x, y, w, p) { // the hold-ATK charge: not one of the four spell slots
    var T = ST(), cl = T.chargeSkills(p.classId), cur = T.chargeSelected(p), cs = cl[cur], h = 70, t = now();
    slab(c, x, y, w, h, 8, 'inset');
    carve(c, 'HOLD BASIC ATTACK', x + 12, y + 14, 11.5, DIM, 'left', 'bold', 1);
    medal(c, x + 30, y + 46, 15, { state: 'own', rune: runeFor(cs.id), col: classColor(p), t: t });
    carve(c, fit(c, cs.name, w - 130, 14.5), x + 54, y + 38, 14.5, GOLD2, 'left', 'bold', 0.3);
    plain(c, fit(c, cs.desc, w - 130, 11.5, 'normal'), x + 54, y + 56, 11.5, DIM);
    button(c, env, x + w - 82, y + 20, 72, 44, 'CHANGE', function () { st.view = 'charge'; st.chgLook = cur; }, { px: 12 });
    return h;
  }
  function listPane(c, hit, U, x, y, w, h, p) {
    var Sk = SK(), AB = Sk.AB, lst = Sk.list(p.classId);
    pane(c, hit, U, 'list', x, y, w, h, function (env, px, py, pw) {
      var yy = py + 2, gap = 6, k, inner = pw - 8;
      carve(c, 'EQUIPPED', px + 4, yy + 8, 12, GOLD, 'left', 'bold', 1.2); yy += 20;
      var cols = inner >= 540 ? 4 : 2, cw = (inner - gap * (cols - 1)) / cols, ch = 62;
      for (k = 0; k < 4; k++) slotCard(c, env, px + (k % cols) * (cw + gap), yy + Math.floor(k / cols) * (ch + gap), cw, ch, k, p, AB);
      yy += Math.ceil(4 / cols) * (ch + gap) + 4;
      yy += basicCard(c, env, px, yy, inner, p) + gap;
      var da = SC() && SC().heldInfo ? SC().heldInfo(p.classId, 'dash') : null;
      slab(c, px, yy, inner, 40, 8, 'flat');
      carve(c, 'DASH', px + 12, yy + 14, 12, '#7fb0c8', 'left', 'bold', 1);
      plain(c, fit(c, 'Its own button, not a spell slot' + (da ? '  ·  hold: ' + da.name.toLowerCase() : ''), inner - 70, 11.5, 'normal'), px + 12, yy + 29, 11.5, DIM);
      yy += 40 + 12;
      var unl = lst.filter(function (q) { return lv(p) >= q.lvl; }).length;
      carve(c, 'ABILITIES', px + 4, yy + 8, 12, GOLD, 'left', 'bold', 1.2);
      plain(c, unl + ' of ' + lst.length + ' unlocked', px + inner - 4, yy + 8, 12, DIM, 'right', 'bold'); yy += 20;
      var fw = (inner - gap * 2) / 3;
      [['all', 'ALL'], ['unlocked', 'UNLOCKED'], ['equipped', 'EQUIPPED']].forEach(function (f, i) {
        var on = st.filter === f[0], fx = px + i * (fw + gap);
        button(c, env, fx, yy, fw, 40, f[1], function () { st.filter = f[0]; }, { px: 11.5, tint: on ? classColor(p) : null, col: on ? '#fff3d6' : DIM });
        if (on) checkMark(c, fx + 11, yy + 20, 8, '#fff3d6');
      });
      yy += 40 + gap + 2;
      var shown = lst.filter(function (a) { return st.filter === 'unlocked' ? lv(p) >= a.lvl : st.filter === 'equipped' ? p.slots.indexOf(a.id) >= 0 : true; });
      var gcols = inner >= 700 ? 2 : 1, gw = (inner - gap * (gcols - 1)) / gcols, rh = 62;
      if (!shown.length) { plain(c, st.filter === 'equipped' ? 'Nothing is equipped yet.' : 'Nothing unlocked yet.', px + inner / 2, yy + 24, 13, DIM, 'center'); yy += 48; }
      shown.forEach(function (a, i) { abCard(c, env, px + (i % gcols) * (gw + gap), yy + Math.floor(i / gcols) * (rh + gap), gw, rh, a, p); });
      yy += Math.ceil(shown.length / gcols) * (rh + gap);
      return yy + 4;
    });
  }

  /* ---------- ability details: TAP and HOLD together, upgrades, synergy ---------- */
  function titleCase(s) { s = String(s || ''); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)(\w)/g, function (m, a, b) { return a + b.toUpperCase(); }) : s; }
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
  function valText(v, suffix) { return v == null || v !== v ? '—' : f1(v) + (suffix || ''); }
  function detailsBody(c, env, x, y, w, p, a) {
    var Sk = SK(), AB = Sk.AB, inf = SC() && SC().abilityInfo ? SC().abilityInfo(p, a.id) : null, iw = w - 8, yy = y, lk = lv(p) < a.lvl;
    if (lk) { var mh = 36; slab(c, x + 4, yy, iw, mh, 7, 'flat', 'rgba(217,138,106,0.14)'); lockIcon(c, x + 20, yy + mh / 2 - 1, 12, '#d98a6a'); carve(c, 'LOCKED  ·  UNLOCKS AT LEVEL ' + a.lvl + '  ·  YOU ARE LEVEL ' + lv(p), x + 36, yy + mh / 2 + 0.5, 12, '#e0a890', 'left', 'bold', 0.4); yy += mh + 8; }
    var r = Sk.effRank(p, a.id), er = Sk.rank(p, a.id, 'eff'), effLine = 'Effect — ' + a.eff.name + ' (rank ' + er + ' of ' + Sk.NODE.eff.max + '): ' + a.eff.desc + '.';
    var tapMana = inf && inf.tap.mana, tapCd = inf && inf.tap.cd, baseCd = inf && inf.tap.baseCd;
    yy += castCard(c, env, x + 4, yy, iw, { label: 'TAP', col: GOLD2, name: a.name, desc: (inf && inf.tapDesc) || a.desc,
      stats: [['MANA', valText(tapMana), tapMana == null ? 'unavailable' : ''], ['COOLDOWN', valText(tapCd, 's'), tapCd == null ? 'unavailable' : baseCd != null && Math.abs(baseCd - tapCd) > 0.05 ? 'base ' + f1(baseCd) + 's' : '']],
      extra: [[effLine, r > 0 ? '#bfe9a8' : DIM]] }) + 8;
    var hd = inf && inf.hold;
    if (hd) {
      yy += castCard(c, env, x + 4, yy, iw, { label: 'HOLD', col: a.col, name: titleCase(hd.name), desc: hd.desc || 'A stronger, aimed version of this ability.',
        stats: [['MANA', valText(hd.mana), hd.mana == null ? 'unavailable' : tapMana != null ? 'tap ' + f1(tapMana) : ''], ['COOLDOWN', valText(hd.cd, 's'), hd.cd == null ? 'unavailable' : tapCd != null ? 'tap ' + f1(tapCd) + 's' : '']],
        extra: [['Hold the same ability button, aim, then release to cast the charged version. It is not a separate ability: there is nothing extra to equip.', DIM]] }) + 8;
    } else if (inf) {
      yy += castCard(c, env, x + 4, yy, iw, { label: 'HOLD', col: a.col, name: 'No charged version', desc: 'This ability has no separate charged cast. Holding its button does not add anything.' }) + 8;
    }
    // what your upgrades add up to
    var dm = Sk.dmgMul(p, a.id), rm = Sk.radMul(p, a.id), cm = Sk.cdMul(p, a.id), uh = 36 + 44 + Sk.KEYS.length * 28 + 56;
    slab(c, x + 4, yy, iw, uh, 8, 'inset');
    carve(c, 'YOUR UPGRADES', x + 16, yy + 14, 12, GOLD, 'left', 'bold', 1.2);
    var sw = (iw - 24 - 12) / 3, sy = yy + 28;
    stat(c, x + 16, sy, sw, 44, 'DAMAGE', '×' + dm.toFixed(2), '', GOLD2); stat(c, x + 16 + sw + 6, sy, sw, 44, 'REACH', '×' + rm.toFixed(2), '', GOLD2); stat(c, x + 16 + (sw + 6) * 2, sy, sw, 44, 'COOLDOWN', cm >= 1 ? 'normal' : '−' + Math.round((1 - cm) * 100) + '%', '', GOLD2);
    var ry = sy + 54;
    Sk.KEYS.forEach(function (key) {
      var nd = Sk.NODE[key], rk2 = Sk.rank(p, a.id, key), nm = key === 'eff' ? a.eff.name : nd.name;
      plain(c, fit(c, nm, iw * 0.4, 13, 'bold'), x + 16, ry + 12, 13, rk2 > 0 ? TEXT : DIM, 'left', 'bold');
      pips(c, x + 16 + iw * 0.42, ry + 6, iw * 0.3, 11, rk2, nd.max, rk2 >= nd.max ? GOLD : a.col);
      plain(c, rk2 + '/' + nd.max, x + iw - 8, ry + 12, 13, rk2 > 0 ? GOLD2 : DIM, 'right', 'bold'); ry += 28;
    });
    button(c, env, x + 16, ry + 4, iw - 24, 44, 'OPEN UPGRADES', function () { st.sub = 'upgrades'; if (st.sc.detail) st.sc.detail.v = 0; }, { px: 13 });
    yy += uh + 8;
    // where it sits on the real buttons
    yy += cluster(c, env, x + 4, yy, iw, p, AB, a) + 8;
    return yy;
  }
  function nextText(p, a, key, r) {
    var Sk = SK(), nd = Sk.NODE[key]; if (r >= nd.max) return 'Fully upgraded.';
    if (key === 'pow') { var d = Sk.dmgMul(p, a.id); return 'Damage ×' + d.toFixed(2) + ' → ×' + (d + 0.1).toFixed(2) + '  (+10% of base).'; }
    if (key === 'rad') { var m = Sk.radMul(p, a.id); return 'Reach ×' + m.toFixed(2) + ' → ×' + (m + 0.08).toFixed(2) + '.'; }
    if (key === 'cdr') return 'Cooldown reduction ' + 5 * r + '% → ' + 5 * (r + 1) + '%.';
    if (key === 'eff') return a.eff.name + ' rank ' + r + ' → ' + (r + 1) + ': ' + a.eff.desc + '.';
    return '+60% damage and +2 Effect ranks.';
  }
  function reqList(p, a, key) { // the real gates, each with whether you meet it
    var Sk = SK(), nd = Sk.NODE[key], r = Sk.rank(p, a.id, key), out = [], need = nd.need(a, r);
    out.push([lv(p) >= a.lvl, 'Ability unlocked (level ' + a.lvl + ')']);
    out.push([lv(p) >= need, 'Character level ' + need + (lv(p) < need ? '  (you are ' + lv(p) + ')' : '')]);
    if (key === 'ult') { var pw = Sk.rank(p, a.id, 'pow'), ef = Sk.rank(p, a.id, 'eff'); out.push([pw >= 5, 'Power rank 5  (you have ' + pw + ')']); out.push([ef >= 2, 'Effect rank 2  (you have ' + ef + ')']); }
    out.push([ST().points(p) >= 1, '1 skill point  (you have ' + ST().points(p) + ')']);
    return out;
  }
  function upgradeCard(c, env, x, y, w, p, a, key) {
    var Sk = SK(), nd = Sk.NODE[key], r = Sk.rank(p, a.id, key), cb = Sk.canBuy(p, a.id, key), maxed = r >= nd.max, t = now();
    var name = key === 'eff' ? a.eff.name : nd.name, desc = key === 'eff' ? a.eff.desc : nd.desc, iw = w - 24;
    var rq = maxed ? [] : reqList(p, a, key), nxt = nextText(p, a, key, r);
    var h = 14 + 40 + 20 + blockH(c, desc, iw, 13, 18) + 4 + blockH(c, 'Next rank: ' + nxt, iw, 12.5, 17) + 6 + rq.length * 19 + 10;
    slab(c, x, y, w, h, 8, cb.ok ? 'raised' : 'inset', cb.ok ? 'rgba(155,227,107,0.07)' : null);
    medal(c, x + 28, y + 32, 16, { state: maxed ? 'max' : r > 0 ? 'own' : cb.ok ? 'avail' : 'lock', rune: runeFor(a.id + key), col: a.col, shape: key === 'ult' ? 'diamond' : 'round', t: t });
    flashRing(c, 'u' + a.id + key, x + 28, y + 32, 16);
    carve(c, fit(c, name, w - 190, 15), x + 54, y + 24, 15, r > 0 ? GOLD2 : TEXT, 'left', 'bold', 0.3);
    var st2 = maxed ? ['MAXED', GOLD] : cb.ok ? ['READY', GOOD] : ['LOCKED', '#d98a6a'];
    chip(c, x + 54, y + 38, 74, 20, st2[0], st2[1], true); if (maxed) checkMark(c, x + 63, y + 48, 7, GOLD); else if (!cb.ok) lockIcon(c, x + 63, y + 47, 8, '#d98a6a');
    carve(c, r + ' / ' + nd.max, x + w - 76, y + 24, 16, r > 0 ? GOLD2 : DIM, 'right', 'bold', 0.2);
    button(c, env, x + w - 66, y + 8, 58, 52, maxed ? 'MAX' : '+1', function () { if (Sk.buy(p, a.id, key)) { markFlash('u' + a.id + key); say(lastU, name.toUpperCase() + ' RANK ' + Sk.rank(p, a.id, key) + '  ·  ' + ST().points(p) + ' POINTS LEFT'); queueSave(); } }, { on: cb.ok, px: maxed ? 12 : 20, sub: maxed ? null : '1 pt' });
    var yy = y + 66; pips(c, x + 12, yy, iw, 10, r, nd.max, maxed ? GOLD : a.col); yy += 20;
    yy += block(c, desc, x + 12, yy, iw, 13, TEXT, 18) + 4;
    yy += block(c, 'Next rank: ' + nxt, x + 12, yy, iw, 12.5, maxed ? DIM : GOLD2, 17) + 6;
    rq.forEach(function (q) { if (q[0]) checkMark(c, x + 18, yy + 8, 9, GOOD); else crossMark(c, x + 18, yy + 8, 9, '#d98a6a'); plain(c, fit(c, q[1], iw - 24, 12.5, 'normal'), x + 32, yy + 8, 12.5, q[0] ? '#bfe9a8' : '#e0a890'); yy += 19; });
    return h;
  }
  function upgradesBody(c, env, x, y, w, p, a) {
    var Sk = SK(), AB = Sk.AB, iw = w - 8, yy = y, lk = lv(p) < a.lvl, pts = ST().points(p);
    slab(c, x + 4, yy, iw, 38, 7, 'flat');
    carve(c, 'SKILL POINTS', x + 16, yy + 19.5, 12, DIM, 'left', 'bold', 1);
    carve(c, String(pts), x + iw - 8, yy + 19.5, 18, pts > 0 ? GOOD : DIM, 'right', 'bold', 0);
    yy += 46;
    if (lk) { slab(c, x + 4, yy, iw, 36, 7, 'flat', 'rgba(217,138,106,0.14)'); lockIcon(c, x + 20, yy + 17, 12, '#d98a6a'); carve(c, fit(c, 'LOCKED  ·  UPGRADES OPEN AT LEVEL ' + a.lvl, iw - 40, 12), x + 36, yy + 18.5, 12, '#e0a890', 'left', 'bold', 0.4); yy += 44; }
    Sk.KEYS.forEach(function (key) { yy += upgradeCard(c, env, x + 4, yy, iw, p, a, key) + 8; });
    var q = AB[a.syn], sb = Sk.synBonus(p, a.id), n = Math.round(sb / 0.05);
    if (q) {
      var qlock = lv(p) < q.lvl, txt1 = 'Every Power or Effect rank you put into ' + q.name + ' adds +5% damage to ' + a.name + '. Right now: +' + pct(sb) + ' from ' + n + ' rank' + (n === 1 ? '' : 's') + '.', txt2 = qlock ? q.name + ' unlocks at level ' + q.lvl + '.' : 'To raise it, spend points on ' + q.name + '’s Power or Effect.', iw2 = iw - 24;
      var sh = 14 + 22 + blockH(c, txt1, iw2, 13, 18) + 4 + blockH(c, txt2, iw2, 12.5, 17) + (qlock ? 10 : 56);
      slab(c, x + 4, yy, iw, sh, 8, 'inset');
      carve(c, 'SYNERGY  ·  ' + q.name.toUpperCase(), x + 16, yy + 18, 12, '#8fb8d8', 'left', 'bold', 1);
      var sy = yy + 32; sy += block(c, txt1, x + 16, sy, iw2, 13, TEXT, 18) + 4; sy += block(c, txt2, x + 16, sy, iw2, 12.5, DIM, 17);
      if (!qlock) button(c, env, x + 16, sy + 6, iw2, 44, 'INSPECT ' + q.name.toUpperCase(), function () { st.ab = q.id; if (st.sc.detail) st.sc.detail.v = 0; }, { px: 12.5 });
      yy += sh + 8;
    }
    return yy;
  }
  function detailHead(c, hit, U, x, y, w, p, a) { // fixed: name, status, Equip / Move / Clear, and Back when the list is not beside it
    var env = fixedEnv(hit, U), lk = lv(p) < a.lvl, slot = p.slots.indexOf(a.id), narrow = st.narrow, t = now(), hh = narrow ? 104 : 64;
    slab(c, x, y, w, hh, 8, 'raised', hex(a.col, 0.1));
    var top = y + (narrow ? 4 : 0), nx = x + 58;
    if (narrow) { button(c, env, x + 6, y + 4, 78, 44, 'BACK', function () { st.view = 'list'; st.mode = null; }, { px: 12.5 }); chevron(c, x + 20, y + 26, 11, -1, GOLD2); iconBadge(c, x + 108, y + 26, 19, a, lk ? 'lock' : slot >= 0 ? 'own' : 'avail', false, t); nx = x + 136; }
    else iconBadge(c, x + 32, y + 32, 20, a, lk ? 'lock' : slot >= 0 ? 'own' : 'avail', false, t);
    var bw = 100, cw = 76, btnY = narrow ? y + 54 : y + 10, right = x + w - 8, bx = right - bw;
    var label = lk ? 'LOCKED' : slot >= 0 ? 'MOVE' : 'EQUIP';
    button(c, env, bx, btnY, bw, 44, label, function () { st.mode = { type: 'assign', id: a.id, pick: null }; }, { on: !lk, px: 13.5, tint: lk ? null : classColor(p) });
    if (slot >= 0) button(c, env, bx - cw - 6, btnY, cw, 44, 'CLEAR', function () { st.mode = { type: 'clear', id: a.id }; }, { px: 12, col: '#e0a890' });
    var nameW = narrow ? w - 136 - 8 : bx - (slot >= 0 ? cw + 6 : 0) - nx - 8;
    carve(c, fit(c, a.name, nameW, 17), nx, top + (narrow ? 26 : 24), 17, lk ? '#a89c88' : TEXT, 'left', 'bold', 0.3);
    var sy = narrow ? y + 76 : y + 47, sx = narrow ? x + 14 : nx;
    var stW = narrow ? bx - (slot >= 0 ? cw + 6 : 0) - sx - 24 : nameW - 20;
    if (lk) { lockIcon(c, sx + 5, sy - 1, 11, '#d98a6a'); plain(c, fit(c, 'LOCKED  ·  LEVEL ' + a.lvl, stW, 12.5), sx + 18, sy, 12.5, '#e0a890', 'left', 'bold'); }
    else if (slot >= 0) { checkMark(c, sx + 5, sy, 9, GOOD); plain(c, fit(c, stW > 150 ? 'EQUIPPED  ·  BUTTON ' + (slot + 1) : 'BUTTON ' + (slot + 1), stW, 12.5), sx + 18, sy, 12.5, GOOD, 'left', 'bold'); }
    else plain(c, fit(c, stW > 190 ? 'UNLOCKED  ·  NOT EQUIPPED' : 'NOT EQUIPPED', stW + 14, 12.5), sx, sy, 12.5, GOLD2, 'left', 'bold');
    return hh + 6;
  }
  function detailPane(c, hit, U, x, y, w, h, p) {
    var Sk = SK(), a = Sk.AB[st.ab];
    var hh = detailHead(c, hit, U, x, y, w, p, a);
    pane(c, hit, U, 'detail', x, y + hh, w, h - hh, function (env, px, py, pw) {
      var yy = py + 2, half = (pw - 8 - 6) / 2;
      [['details', 'DETAILS'], ['upgrades', 'UPGRADES']].forEach(function (s2, i) {
        var on = st.sub === s2[0], aff = s2[0] === 'upgrades' && anyAffordable(p).abilities;
        button(c, env, px + 4 + i * (half + 6), yy, half, 44, s2[1], function () { st.sub = s2[0]; }, { px: 13, tint: on ? classColor(p) : null, col: on ? '#fff3d6' : DIM });
        if (on) checkMark(c, px + 4 + i * (half + 6) + 14, yy + 22, 8, '#fff3d6');
        if (aff && !on) { c.fillStyle = 'rgba(155,227,107,' + (0.6 + 0.4 * Math.sin(now() * 4)) + ')'; c.beginPath(); c.arc(px + 4 + i * (half + 6) + half - 12, yy + 12, 4, 0, TAU); c.fill(); }
      });
      yy += 52;
      return (st.sub === 'upgrades' ? upgradesBody : detailsBody)(c, env, px, yy, pw, p, a) + 4;
    });
  }

  /* ---------- the basic attack charge picker ---------- */
  function chargePane(c, hit, U, x, y, w, h, p) {
    var T = ST(), cl = T.chargeSkills(p.classId), cur = T.chargeSelected(p), env0 = fixedEnv(hit, U), hh = 62;
    slab(c, x, y, w, hh, 8, 'raised');
    button(c, env0, x + 6, y + 9, 78, 44, 'BACK', function () { st.view = st.narrow ? 'list' : 'detail'; }, { px: 12.5 }); chevron(c, x + 20, y + 31, 11, -1, GOLD2);
    carve(c, 'HOLD BASIC ATTACK', x + 98, y + 24, 16, TEXT, 'left', 'bold', 0.4);
    plain(c, fit(c, 'Hold the attack button, aim, release. Not a spell slot.', w - 108, 12, 'normal'), x + 98, y + 46, 12, DIM);
    pane(c, hit, U, 'charge', x, y + hh + 6, w, h - hh - 6, function (env, px, py, pw) {
      var yy = py + 2, iw = pw - 8;
      if (st.chgLook == null || !cl[st.chgLook]) st.chgLook = cur;
      cl.forEach(function (cs, k) {
        var open = T.chargeUnlocked(p, k), on = cur === k, look = st.chgLook === k, dh = blockH(c, cs.desc, iw - 24, 13, 18);
        var h2 = 52 + dh + (look ? 56 : 0) + 6;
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
    if (st.lastAb !== st.ab) { st.lastAb = st.ab; if (st.sc.detail) st.sc.detail.v = 0; }
    if (wide && st.view === 'detail') st.view = 'list';
    var used = 0;
    dropRects = [];
    if (st.drag || st.mode) used = modeBar(c, hit, U, x, y, w, p);
    var by = y + used, bh = h - used;
    if (bh < 60 || (st.mode && st.mode.type !== 'fill' && bh < 150)) return; // on a short screen the equip bar takes the whole body
    if (wide) {
      var lw = clamp(Math.round(w * 0.4), 250, 360), gap = 8;
      listPane(c, hit, U, x, by, lw, bh, p);
      if (st.view === 'charge') chargePane(c, hit, U, x + lw + gap, by, w - lw - gap, bh, p);
      else detailPane(c, hit, U, x + lw + gap, by, w - lw - gap, bh, p);
    } else if (st.view === 'detail') detailPane(c, hit, U, x, by, w, bh, p);
    else if (st.view === 'charge') chargePane(c, hit, U, x, by, w, bh, p);
    else listPane(c, hit, U, x, by, w, bh, p);
  }

  /* ---------- TALENTS: the permanent tree, four branches ---------- */
  function nodeCard(c, env, x, y, w, p, nd, byId) {
    var T = ST(), rk = T.rank(p, nd.id), cb = T.canBuy(p, nd.id), maxed = rk >= nd.max, open = st.node === nd.id, t = now(), cc = classColor(p), lk = lv(p) < nd.lvl, pts = T.points(p), iw = w - 24;
    var state = maxed ? 'max' : rk > 0 ? 'own' : cb.ok ? 'avail' : 'lock';
    var reqs = [[lv(p) >= nd.lvl, 'Character level ' + nd.lvl + (lk ? '  (you are ' + lv(p) + ')' : '')]];
    if (nd.parent) reqs.push([T.rank(p, nd.parent) >= 1, 'Learn ' + byId[nd.parent].name + ' first']);
    reqs.push([pts >= 1, '1 skill point  (you have ' + pts + ')']);
    var dh = open ? blockH(c, nd.desc, iw, 12.5, 17) : 0, h = 58 + (open ? 8 + dh + 4 + (maxed ? 0 : reqs.length * 19) + 8 + 48 : 0);
    slab(c, x, y, w, h, 8, open ? 'raised' : 'inset', open ? hex(cc, 0.12) : hov(env, x, y, w, h) ? 'rgba(255,230,160,0.07)' : cb.ok ? 'rgba(155,227,107,0.06)' : null);
    medal(c, x + 27, y + 29, 15, { state: state, rune: runeFor(nd.id), col: cc, shape: nd.capstone ? 'diamond' : 'round', ring: nd.mastery ? cc : null, sel: open, t: t });
    flashRing(c, nd.id, x + 27, y + 29, 15);
    var small = w < 240, chipW = small ? 50 : 64, ix = small ? 9 : 10, tw = w - 54 - chipW - 10;
    carve(c, fit(c, nd.name, tw, 13.5), x + 52, y + 19, 13.5, rk > 0 ? GOLD2 : TEXT, 'left', 'bold', 0.2);
    var cx0 = x + w - chipW - 6, sz = small ? 6 : 8;
    if (maxed) { chip(c, cx0, y + 8, chipW, 22, 'MAX', GOLD, true); if (!small) checkMark(c, cx0 + ix, y + 19, sz, GOLD); }
    else if (lk) { chip(c, cx0, y + 8, chipW, 22, small ? 'LV' + nd.lvl : 'LV ' + nd.lvl, '#d98a6a', false); lockIcon(c, cx0 + ix, y + 18, small ? 8 : 9, '#d98a6a'); }
    else { chip(c, cx0, y + 8, chipW, 22, small ? 'LV' + nd.lvl : 'LV ' + nd.lvl, GOOD, false); checkMark(c, cx0 + ix, y + 19, sz, GOOD); }
    if (rk === 0 && nd.parent && T.rank(p, nd.parent) < 1) plain(c, fit(c, 'Needs ' + byId[nd.parent].name, w - 62, 11.5, 'bold'), x + 52, y + 42, 11.5, '#e0a890', 'left', 'bold');
    else { plain(c, 'RANK ' + rk + '/' + nd.max, x + 52, y + 42, 11.5, rk > 0 ? GOLD2 : DIM, 'left', 'bold'); pips(c, x + 52 + 66, y + 37, Math.min(70, w - 52 - 66 - 12), 10, rk, nd.max, maxed ? GOLD : cc); }
    if (open) {
      var yy = y + 58 + 4; yy += block(c, nd.desc, x + 12, yy, iw, 12.5, TEXT, 17) + 4;
      if (!maxed) reqs.forEach(function (q) { if (q[0]) checkMark(c, x + 18, yy + 8, 9, GOOD); else crossMark(c, x + 18, yy + 8, 9, '#d98a6a'); plain(c, fit(c, q[1], iw - 24, 12.5, 'normal'), x + 32, yy + 8, 12.5, q[0] ? '#bfe9a8' : '#e0a890'); yy += 19; });
      button(c, env, x + 12, y + h - 52, iw, 44, maxed ? 'FULLY LEARNED' : rk > 0 ? 'UPGRADE  ·  1 POINT' : 'LEARN  ·  1 POINT', function () { if (T.buy(p, nd.id)) { markFlash(nd.id); say(lastU, nd.name.toUpperCase() + ' RANK ' + T.rank(p, nd.id) + '  ·  ' + T.points(p) + ' POINTS LEFT'); queueSave(); } }, { on: cb.ok, px: 13, tint: cc });
    }
    env.tap(x, y, w, open ? 58 : h, function () { st.node = open ? null : nd.id; });
    return h;
  }
  function branch(c, env, x, y, w, col, p, byId) {
    var T = ST(), cc = classColor(p), list = T.nodes(p.classId).filter(function (n) { return n.col === col; }).sort(function (a, b) { return a.tier - b.tier; });
    var learned = 0, total = 0; list.forEach(function (n) { learned += T.rank(p, n.id); total += n.max; });
    var title = col === 3 ? 'CLASS MASTERY' : T.colTitle(p.classId, col).toUpperCase(), sub = col === 3 ? T.colTitle(p.classId, 3) : null;
    slab(c, x, y, w, 40, 8, 'flat');
    carve(c, title, x + 12, y + (sub ? 14 : 20), 14, col === 3 ? cc : GOLD2, 'left', 'bold', 1);
    if (sub) plain(c, sub, x + 12, y + 30, 11.5, DIM, 'left', 'bold');
    plain(c, learned + '/' + total, x + w - 10, y + 20, 12.5, learned ? GOLD2 : DIM, 'right', 'bold');
    var yy = y + 40 + 8;
    list.forEach(function (nd, i) {
      var hh = nodeCard(c, env, x, yy, w, p, nd, byId);
      if (i < list.length - 1) { // the prerequisite link down to the next skill
        var nxt = list[i + 1], on = T.rank(p, nd.id) > 0; c.save(); c.strokeStyle = on ? GOLD : 'rgba(255,240,205,0.28)'; c.lineWidth = on ? 3 : 2; if (!on && c.setLineDash) c.setLineDash([3, 3]);
        c.beginPath(); c.moveTo(x + 27, yy + hh); c.lineTo(x + 27, yy + hh + 12); c.stroke(); c.restore();
        c.fillStyle = on ? GOLD : 'rgba(255,240,205,0.4)'; c.beginPath(); c.moveTo(x + 22, yy + hh + 8); c.lineTo(x + 32, yy + hh + 8); c.lineTo(x + 27, yy + hh + 13); c.closePath(); c.fill();
        yy += hh + 12;
      } else yy += hh;
    });
    return yy - y;
  }
  function talentsTab(c, hit, U, x, y, w, h, p) {
    var T = ST(), byId = {}; T.nodes(p.classId).forEach(function (n) { byId[n.id] = n; });
    if (st.node && !byId[st.node]) st.node = null;
    pane(c, hit, U, 'talents', x, y, w, h, function (env, px, py, pw) {
      var inner = pw - 8, cols = inner >= 700 ? 4 : inner >= 400 ? 2 : 1, gap = 8, bw = (inner - gap * (cols - 1)) / cols, yy = py + 2, b0, i;
      for (b0 = 0; b0 < 4; b0 += cols) { var rowH = 0; for (i = 0; i < cols && b0 + i < 4; i++) rowH = Math.max(rowH, branch(c, env, px + i * (bw + gap), yy, bw, b0 + i, p, byId)); yy += rowH + 12; }
      return yy;
    });
  }

  /* ---------- TRAINING: repeatable improvements ---------- */
  function trainingTab(c, hit, U, x, y, w, h, p) {
    var K = SK(); if (!K || !K.TRAIN) { plain(c, 'Training unavailable', x + w / 2, y + h / 2, 14, DIM, 'center'); return; }
    pane(c, hit, U, 'training', x, y, w, h, function (env, px, py, pw) {
      var inner = pw - 8, yy = py + 2, cc = classColor(p), gap = 8;
      yy += block(c, 'Each rank costs 1 skill point and can be bought again and again. How many ranks you may own grows with your character level.', px + 6, yy, inner - 8, 12.5, DIM, 17) + 8;
      var cols = inner >= 700 ? 2 : 1, rw = (inner - gap * (cols - 1)) / cols, rh = 92;
      K.TRAIN.forEach(function (tr, i) {
        var rx = px + (i % cols) * (rw + gap), ry = yy + Math.floor(i / cols) * (rh + gap), r = (p.skills && p.skills.ranks['t:' + tr.id]) || 0, cb = K.canTrain(p, tr), allowed = K.trainMax(p, tr), maxed = r >= tr.max;
        slab(c, rx, ry, rw, rh, 8, cb.ok ? 'raised' : 'inset', cb.ok ? 'rgba(155,227,107,0.07)' : null);
        medal(c, rx + 28, ry + 30, 16, { state: maxed ? 'max' : r > 0 ? 'own' : cb.ok ? 'avail' : 'lock', rune: runeFor('t:' + tr.id), col: cc, t: now() });
        flashRing(c, 't:' + tr.id, rx + 28, ry + 30, 16);
        carve(c, fit(c, tr.name, rw - 190, 15), rx + 54, ry + 20, 15, r > 0 ? GOLD2 : TEXT, 'left', 'bold', 0.3);
        plain(c, fit(c, tr.desc, rw - 150, 12.5, 'normal'), rx + 54, ry + 40, 12.5, DIM);
        carve(c, r + ' / ' + allowed, rx + rw - 76, ry + 20, 16, r > 0 ? GOLD2 : DIM, 'right', 'bold', 0.2);
        button(c, env, rx + rw - 66, ry + 8, 58, 52, maxed ? 'MAX' : '+1', function () { if (K.train(p, tr)) { markFlash('t:' + tr.id); say(lastU, tr.name.toUpperCase() + ' RANK ' + ((p.skills.ranks['t:' + tr.id]) || 0) + '  ·  ' + ST().points(p) + ' POINTS LEFT'); queueSave(); } }, { on: cb.ok, px: maxed ? 12 : 20, sub: maxed ? null : '1 pt' });
        pips(c, rx + 54, ry + 54, rw - 54 - 76, 9, r, tr.max, maxed ? GOLD : cc);
        // where the level cap sits on that bar
        c.save(); c.fillStyle = '#fff3d6'; var capX = rx + 54 + (rw - 54 - 76) * Math.min(1, allowed / tr.max); c.fillRect(Math.min(capX, rx + rw - 76) - 1, ry + 51, 2, 15); c.restore();
        var note = maxed ? 'Fully trained (' + tr.max + ' ranks).' : r >= allowed ? 'Level cap reached.  ' + cb.reason + '.' : cb.ok ? 'Ready to train.' : cb.reason + '.';
        plain(c, fit(c, note + (maxed ? '' : '   Most ranks ' + tr.max + '.'), rw - 24, 11.5, 'normal'), rx + 14, ry + rh - 12, 11.5, cb.ok ? '#bfe9a8' : '#c9b89c');
      });
      return yy + Math.ceil(K.TRAIN.length / cols) * (rh + gap);
    });
  }

  /* ---------- header, tabs and the screen ---------- */
  function idBlock(c, x, y, p, two) { // class and level; two lines in the compact header
    var t = now(), cc = classColor(p), cls = String(p.classId || 'hero').toUpperCase();
    if (two) {
      medal(c, x + 18, y + 22, 13, { state: 'own', rune: CLASS_RUNE[p.classId] || 'othala', col: cc, t: t });
      carve(c, cls, x + 40, y + 14, 11.5, cc, 'left', 'bold', 0.3); plain(c, 'LEVEL ' + lv(p), x + 40, y + 32, 13.5, TEXT, 'left', 'bold'); return;
    }
    medal(c, x + 16, y + 14, 11, { state: 'own', rune: CLASS_RUNE[p.classId] || 'othala', col: cc, t: t });
    carve(c, cls, x + 36, y + 14, 14.5, cc, 'left', 'bold', 1.2);
    plain(c, 'LEVEL ' + lv(p), x + 36 + textW(c, cls, 14.5) + cls.length * 1.2 + 14, y + 14, 13.5, TEXT, 'left', 'bold');
  }
  function pointsChip(c, x, y, w, h, p, two) { // the shared skill point pool, on every tab
    var t = now(), pts = ST().points(p), r = Math.min(13, h / 2);
    rrPath(c, x, y, w, h, r); c.fillStyle = pts > 0 ? hex(GOOD, 0.16) : 'rgba(0,0,0,0.35)'; c.fill(); c.lineWidth = 1.4; c.strokeStyle = pts > 0 ? hex(GOOD, 0.4 + 0.4 * Math.sin(t * 4)) : 'rgba(255,240,205,0.2)'; c.stroke();
    if (two) { carve(c, String(pts), x + w / 2, y + 14, 17, pts > 0 ? '#d6ffbe' : DIM, 'center', 'bold', 0); carve(c, pts === 1 ? 'SKILL POINT' : 'SKILL POINTS', x + w / 2, y + h - 10, 10.5, pts > 0 ? '#d6ffbe' : DIM, 'center', 'bold', 0.3); return; }
    carve(c, w < 130 ? (pts > 0 ? pts + (pts === 1 ? ' POINT' : ' POINTS') : 'NO POINTS') : pts > 0 ? pts + (pts === 1 ? ' SKILL POINT' : ' SKILL POINTS') : 'NO SKILL POINTS', x + w / 2, y + h / 2 + 0.5, 12.5, pts > 0 ? '#d6ffbe' : DIM, 'center', 'bold', 0.6);
  }
  var TABS = [['abilities', 'ABILITIES'], ['talents', 'TALENTS'], ['training', 'TRAINING']];
  function tabRow(c, hit, U, x, y, w, p) {
    var tw = (w - 8) / 3, mark = anyAffordable(p), t = now(), env = fixedEnv(hit, U), cc = classColor(p);
    TABS.forEach(function (tb, i) {
      var tx = x + i * (tw + 4), on = st.tab === tb[0], hv = hov(env, tx, y, tw, 44);
      slab(c, tx, y + (on ? 0 : 3), tw, on ? 44 : 41, 7, on ? 'raised' : 'inset', hv && !on ? 'rgba(255,230,160,0.1)' : null);
      if (on) { c.save(); c.fillStyle = cc; c.shadowColor = cc; c.shadowBlur = 8; c.fillRect(tx + 10, y + 40, tw - 20, 3); c.restore(); }
      carve(c, tb[1], tx + tw / 2, y + (on ? 21 : 24), tw < 120 ? 12 : 14, on ? GOLD2 : DIM, 'center', 'bold', tw < 120 ? 0.2 : 1);
      if (mark[tb[0]] && !on) { c.fillStyle = 'rgba(155,227,107,' + (0.6 + 0.4 * Math.sin(t * 4)) + ')'; c.beginPath(); c.arc(tx + tw - 12, y + 14, 4.5, 0, TAU); c.fill(); }
      env.tap(tx, y, tw, 44, function () { st.tab = tb[0]; st.mode = null; });
    });
  }
  function ensureHero(p) {
    if (st.hero === p && st.cls === p.classId) return;
    st.hero = p; st.cls = p.classId; st.view = 'list'; st.ab = null; st.mode = null; st.node = null; st.chgLook = null; st.sub = 'details'; st.sc = {}; st.drag = null; st.lastAb = null; G = null;
  }
  S.draw = function (c, hit, x, y, w, h, p, U) {
    if (!p) { plain(c, 'No hero yet', x + w / 2, y + h / 2, 14, DIM, 'center'); return; }
    if (!ST() || !SK()) { plain(c, 'Skills unavailable', x + w / 2, y + h / 2, 14, DIM, 'center'); return; }
    hit = hit || function () {}; U = U || {}; lastU = U; st.mouse = U.mouse || null; panes = [];
    ensureHero(p); SK().ensure(p);
    c.save();
    var compact = h < 380, by; // short landscape phones: one row holds who you are, the tabs and your points
    if (compact) {
      var lw = 150, rw = 108;
      idBlock(c, x, y, p, true); tabRow(c, hit, U, x + lw, y, w - lw - rw, p); pointsChip(c, x + w - rw + 4, y + 3, rw - 4, 40, p, true);
      by = y + 50;
    } else {
      idBlock(c, x, y, p, false); var cw0 = w < 430 ? 112 : 150; pointsChip(c, x + w - cw0, y + 1, cw0, 26, p, false); tabRow(c, hit, U, x, y + 32, w, p);
      by = y + 32 + 50;
    }
    var bh = y + h - by;
    c.save();
    if (st.tab === 'talents') talentsTab(c, hit, U, x, by, w, bh, p);
    else if (st.tab === 'training') trainingTab(c, hit, U, x, by, w, bh, p);
    else abilitiesTab(c, hit, U, x, by, w, bh, p);
    c.restore();
    if (st.drag && SK().AB[st.drag.id]) { // the carried card follows the finger
      var ab = SK().AB[st.drag.id]; c.save(); c.globalAlpha = 0.95; c.shadowColor = ab.col; c.shadowBlur = 14; iconBadge(c, st.drag.x, st.drag.y - 10, 22, ab, 'max', true, now()); c.shadowBlur = 0;
      carve(c, ab.name.toUpperCase(), st.drag.x, st.drag.y + 22, 12, GOLD2, 'center', 'bold', 0.5); c.restore();
    }
    if (st.toast && now() - st.toast.t < 2.2) { // a short message that fades
      var al = Math.min(1, (2.2 - (now() - st.toast.t)) / 0.5), tw2 = Math.min(w - 20, 380); c.save(); c.globalAlpha = al; slab(c, x + (w - tw2) / 2, y + h - 52, tw2, 38, 8, 'raised'); carve(c, fit(c, st.toast.s, tw2 - 20, 12.5), x + w / 2, y + h - 32, 12.5, GOLD2, 'center', 'bold', 0.6); c.restore();
    }
    c.restore();
  };
  S.key = function (code) { // 1 / 2 / 3 switch Abilities / Talents / Training
    var i = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].indexOf(code);
    if (i < 0) return false;
    st.tab = TABS[i % 3][0]; st.mode = null; return true;
  };
  S.back = function () { // Escape / back: step out of what is open before the screen closes. true when it did something
    if (st.drag) { st.drag = null; G = null; return true; }
    if (st.mode) { st.mode = null; return true; }
    if (st.tab === 'abilities' && st.view !== 'list') { st.view = st.narrow || st.view === 'detail' ? 'list' : 'detail'; return true; }
    return false;
  };
  S.onOpen = function () { st.tab = 'abilities'; st.mode = null; st.drag = null; G = null; if (st.narrow) st.view = 'list'; }; // Skills always opens on Abilities; the selection and scroll stay
  S.title = function () { return st.tab === 'talents' ? 'TALENTS' : st.tab === 'training' ? 'TRAINING' : 'ABILITIES'; };
  S.setTab = function (id) { if (TABS.some(function (t) { return t[0] === id; })) st.tab = id; };
  S.state = function () { return st; };
  S.icon = function (c, a, cx, cy, R, state) { iconBadge(c, cx, cy, R, a, state || 'own', false, now()); }; // the ability's pictogram, for other screens
  S.roman = roman; S.rune = rune; S.RUNE_NAMES = RUNE_NAMES;
})(typeof window !== 'undefined' ? window : globalThis);
