/* spelllight.js - every spell, projectile and fire gives off light: a soft pool in its own colour that shows in the dark AND, fainter, in daylight.
 *
 *   Sources, gathered every frame:
 *     1. the hero's projectiles (CC.Classes.projectiles): a pool in the shot's colour; a PERFECT shot glows a big, pulsing gold;
 *     2. enemy shots (CC.Enemies.projectiles) and burning monsters: orange / the shot's own colour;
 *     3. every soft glow a spell draws while it is drawn through main.js's capture calls (Skills, Charge, Vfx, SpellCharge: the necromancer arts,
 *        Soul Spear, Reaper, Nether Rift, frost, fireballs...). The canvas's radial gradients are watched, so a new spell lights up with no extra code.
 *   The pools are drawn additively AFTER the darkness, so they cut a lit patch into night; by day they are a light tint (a third of the strength).
 * API (CC.SpellLight): begin(ctx) / end(ctx) around a draw call to capture its glows, add(x, y, r, colour, alpha) for a world light, draw(ctx, cam), clear(), TUNE
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, SL = CC.SpellLight = {};
  var TUNE = SL.TUNE = { max: 70, scale: 1.7, alpha: 0.4, day: 0.34, night: 1.0, perfect: '255,211,74', minR: 7, maxR: 230 };
  var world = [], shots = [], pending = [], colCache = {}, sprites = {}, depth = 0, orig = null, hooked = null;

  function rgb(col) { // '#ffd34a' / '#fc0' / 'rgb(...)' / 'rgba(...)' -> '255,211,74' (null when it is not a colour)
    if (typeof col !== 'string') return null;
    if (colCache[col] !== undefined) return colCache[col];
    var m, out = null;
    if ((m = /^#([0-9a-f]{6})$/i.exec(col))) out = parseInt(m[1].slice(0, 2), 16) + ',' + parseInt(m[1].slice(2, 4), 16) + ',' + parseInt(m[1].slice(4, 6), 16);
    else if ((m = /^#([0-9a-f]{3})$/i.exec(col))) out = parseInt(m[1][0] + m[1][0], 16) + ',' + parseInt(m[1][1] + m[1][1], 16) + ',' + parseInt(m[1][2] + m[1][2], 16);
    else if ((m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(col))) out = m[1] + ',' + m[2] + ',' + m[3];
    return (colCache[col] = out);
  }
  function alphaOf(col) { var m = /^rgba\([^)]*,\s*([0-9.]+)\s*\)$/i.exec(col); return m ? parseFloat(m[1]) : 1; }
  function luma(c) { var a = c.split(','); return 0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2]; }
  function mkCanvas() { return root.document && root.document.createElement ? root.document.createElement('canvas') : null; }
  function sprite(c) { // one soft round sprite per colour, blitted with drawImage
    if (sprites[c] !== undefined) return sprites[c];
    var cv = null; try { cv = mkCanvas(); if (cv) { cv.width = cv.height = 64; var g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(' + c + ',0)'); gr.addColorStop(0.22, 'rgba(' + c + ',0.06)'); gr.addColorStop(0.5, 'rgba(' + c + ',0.5)'); gr.addColorStop(0.75, 'rgba(' + c + ',0.22)'); gr.addColorStop(1, 'rgba(' + c + ',0)'); /* a halo: clear in the middle so the spell's own sprite stays visible, brightest round it, fading out */ g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } } catch (e) { cv = null; }
    return (sprites[c] = cv);
  }

  SL.add = function (x, y, r, col, a) { var c = rgb(col) || col; if (typeof c !== 'string' || c.indexOf(',') < 0 || world.length >= TUNE.max) return; world.push({ x: x, y: y, r: r, c: c, a: a === undefined ? TUNE.alpha : a, wx: 1 }); };

  /* capture: while a spell is being drawn, remember every radial gradient it makes (position through the current transform, radius, first colour) */
  SL.begin = function (ctx) {
    if (!ctx || depth++ > 0 || typeof ctx.createRadialGradient !== 'function' || typeof ctx.getTransform !== 'function') return;
    orig = ctx.createRadialGradient; hooked = ctx;
    ctx.createRadialGradient = function (x0, y0, r0, x1, y1, r1) {
      var g = orig.call(ctx, x0, y0, r0, x1, y1, r1), M = null;
      try { M = ctx.getTransform(); } catch (e) { M = null; }
      if (!M || pending.length > 160) return g;
      var rec = { x: M.a * x1 + M.c * y1 + M.e, y: M.b * x1 + M.d * y1 + M.f, r: r1 * Math.hypot(M.a, M.b), o: 9, col: null }, add = g.addColorStop;
      g.addColorStop = function (o, col) { if (o < rec.o) { rec.o = o; rec.col = col; } return add.call(g, o, col); };
      pending.push(rec); return g;
    };
  };
  SL.end = function (ctx) {
    if (depth <= 0) return; if (--depth > 0) return;
    if (hooked) { try { delete hooked.createRadialGradient; } catch (e) { /* ignore */ } if (hooked.createRadialGradient !== orig && orig) hooked.createRadialGradient = orig; }
    hooked = null; orig = null;
    for (var i = 0; i < pending.length && shots.length < TUNE.max; i++) {
      var p = pending[i], c = rgb(p.col); if (!c || p.r < TUNE.minR || p.r > TUNE.maxR || luma(c) < 70) continue; // too small, a screen-wide wash, or a shadow
      var a = alphaOf(p.col); if (a < 0.1) continue;
      shots.push({ x: p.x, y: p.y, r: p.r * TUNE.scale * 1.2, c: c, a: Math.min(0.4, TUNE.alpha * (0.4 + 0.6 * a)) });
    }
    pending.length = 0;
  };

  function nightK() { var m = CC.state && CC.state.map, amb = m && typeof m.ambient === 'string' ? parseFloat(m.ambient.split(',')[3]) : 0; return TUNE.day + (TUNE.night - TUNE.day) * Math.max(0, Math.min(1, (amb || 0) / 0.7)); }

  SL.draw = function (ctx, cam) {
    var t = (Date.now() % 100000) / 1000, k = nightK(), list = world.slice(), i, p;
    var pj = CC.Classes && CC.Classes.projectiles; // 1. the hero's shots
    if (pj) for (i = 0; i < pj.length && list.length < TUNE.max; i++) {
      p = pj[i]; if (!p || p.life <= 0) continue;
      if (p.perfect) list.push({ x: p.x - cam.x, y: p.y - cam.y, r: 96 + 12 * Math.sin(t * 9), c: TUNE.perfect, a: 0.62, wx: 1 }); // the PERFECT shot: a big golden glow
      else { var c = rgb(p.col); if (c && luma(c) > 60) list.push({ x: p.x - cam.x, y: p.y - cam.y, r: 46 + (p.r || 4) * 5, c: c, a: 0.36, wx: 1 }); }
    }
    var ep = CC.Enemies && CC.Enemies.projectiles; // 2. enemy shots
    if (ep) for (i = 0; i < ep.length && list.length < TUNE.max; i++) { p = ep[i]; var ec = p && (rgb(p.col) || rgb(p.color)); if (ec && luma(ec) > 60) list.push({ x: p.x - cam.x, y: p.y - cam.y, r: 38 + (p.r || 4) * 3, c: ec, a: 0.3, wx: 1 }); }
    var el = CC.Enemies && CC.Enemies.list; // burning monsters
    if (el) for (i = 0; i < el.length && list.length < TUNE.max; i++) { p = el[i]; if (p && p.burn > 0 && !p.dead && !p.hidden) list.push({ x: p.x - cam.x, y: p.y - cam.y - 4, r: 46, c: '255,140,50', a: 0.3 + 0.08 * Math.sin(t * 14 + i), wx: 1 }); }
    for (i = 0; i < shots.length && list.length < TUNE.max * 2; i++) list.push(shots[i]); // 3. captured glows (already in pixels)
    world.length = 0; shots.length = 0;
    if (!list.length) return;
    var M = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < list.length; i++) {
      p = list[i]; var sp = sprite(p.c), x = p.x, y = p.y, r = p.r;
      if (M) { if (p.wx) ctx.setTransform(M.a, M.b, M.c, M.d, M.e, M.f); else ctx.setTransform(1, 0, 0, 1, 0, 0); } // captured glows are in canvas pixels, the rest in the world view
      ctx.globalAlpha = Math.min(0.9, p.a * k);
      if (sp) ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
      else { var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + p.c + ',1)'); g.addColorStop(1, 'rgba(' + p.c + ',0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    }
    ctx.restore();
  };
  SL.clear = function () { world.length = shots.length = pending.length = 0; };
  SL.lights = function () { return { world: world.slice(), shots: shots.slice() }; };
})(typeof window !== 'undefined' ? window : globalThis);
