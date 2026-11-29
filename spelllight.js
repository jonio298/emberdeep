/* spelllight.js - every spell, projectile and fire is a real LIGHT: it cuts a lit patch out of the darkness around it, like a torch or the hero's own field of view,
 * and tints the ground a little in its own colour. You watch a fireball or a bone spear light the dark as it travels.
 *   (This replaces the old additive glow, which blurred the picture: nothing is painted over the spell any more, the darkness just lets go of the ground round it.)
 *
 *   Sources, read live when a lighting pass asks (CC.SpellLight.pools(cam)):
 *     1. the hero's projectiles (CC.Classes.projectiles): a pool in the shot's colour; a PERFECT shot is a big yellow one;
 *     2. enemy shots (CC.Enemies.projectiles) and burning monsters: the shot's own colour / orange;
 *     3. every soft glow a spell draws (seen through main.js's capture calls round Skills, Charge, Vfx and SpellCharge, kept for a few frames):
 *        necromancer arts, Reaper, Soul Spear, frost, fire... new spells light up with no extra code;
 *     4. anything that calls add(x, y, r, colour, intensity).
 *   The lighting passes that use them: realm.js (open-air maps: a hole in the dark plus a colour wash), vfx.js drawEndlessDarkness (Survival's night),
 *   dungeon.js (cave tiles). By day there is no darkness to cut, so by day they do nothing.
 * API (CC.SpellLight): pools(cam) -> [{x,y,r,c,a,tint}] in world coordinates, begin(ctx, cam) / end(ctx) around a draw call to capture its glows,
 *   add(x, y, r, colour, a), clear(), TUNE
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, SL = CC.SpellLight = {};
  var TUNE = SL.TUNE = { max: 26, keep: 90, a: 0.85, tint: 0.1, perfect: '255,211,74', perfectR: 130, minR: 7, maxR: 230, capR: 120, shotR: 70 };
  var world = [], shots = [], pending = [], colCache = {}, nCol = 0, depth = 0, orig = null, hooked = null, base = null, baseCam = null;

  function q32(n) { return Math.min(255, Math.round(n / 32) * 32); }
  function rgb(col) { // '#ffd34a' / '#fc0' / 'rgb(...)' / 'rgba(...)' -> '224,224,64' (colours snap to 8 levels a channel; null when it is not a colour)
    if (typeof col !== 'string') return null;
    if (colCache[col] !== undefined) return colCache[col];
    var m, out = null;
    if ((m = /^#([0-9a-f]{6})$/i.exec(col))) out = parseInt(m[1].slice(0, 2), 16) + ',' + parseInt(m[1].slice(2, 4), 16) + ',' + parseInt(m[1].slice(4, 6), 16);
    else if ((m = /^#([0-9a-f]{3})$/i.exec(col))) out = parseInt(m[1][0] + m[1][0], 16) + ',' + parseInt(m[1][1] + m[1][1], 16) + ',' + parseInt(m[1][2] + m[1][2], 16);
    else if ((m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(col))) out = m[1] + ',' + m[2] + ',' + m[3];
    if (out) { var a = out.split(','); out = q32(+a[0]) + ',' + q32(+a[1]) + ',' + q32(+a[2]); }
    if (nCol++ > 600) { colCache = {}; nCol = 0; }
    return (colCache[col] = out);
  }
  function alphaOf(col) { var m = /^rgba\([^)]*,\s*([0-9.]+)\s*\)$/i.exec(col); return m ? parseFloat(m[1]) : 1; }
  function luma(c) { var a = c.split(','); return 0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2]; }
  function now() { return Date.now(); }

  SL.add = function (x, y, r, col, a) { var c = rgb(col) || col; if (typeof c !== 'string' || c.indexOf(',') < 0 || world.length >= TUNE.max) return; world.push({ x: x, y: y, r: r, c: c, a: a === undefined ? TUNE.a : a, t: now() }); };

  /* capture: while a spell is being drawn, remember every radial gradient it makes (position through the current transform, radius, first colour) */
  SL.begin = function (ctx, cam) {
    if (!ctx || depth++ > 0 || typeof ctx.createRadialGradient !== 'function' || typeof ctx.getTransform !== 'function') return;
    orig = ctx.createRadialGradient; hooked = ctx; baseCam = cam || null;
    try { base = ctx.getTransform(); } catch (e) { base = null; }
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
    var sc = base ? Math.hypot(base.a, base.b) || 1 : 1, t = now(), i, p, c, a;
    for (i = shots.length - 1; i >= 0; i--) if (t - shots[i].t > TUNE.keep) shots.splice(i, 1);
    for (i = 0; i < pending.length && shots.length < TUNE.max * 2; i++) {
      p = pending[i]; c = rgb(p.col); if (!c || p.r < TUNE.minR * sc || p.r > TUNE.maxR * sc || luma(c) < 70) continue; // too small, a screen-wide wash, or a shadow
      a = alphaOf(p.col); if (a < 0.1) continue;
      var wx = baseCam && base ? baseCam.x + (p.x - base.e) / sc : p.x, wy = baseCam && base ? baseCam.y + (p.y - base.f) / sc : p.y; // back to world coordinates
      shots.push({ x: wx, y: wy, r: Math.min(TUNE.capR, Math.max(30, (p.r / sc) * 1.5)), c: c, a: TUNE.a * (0.5 + 0.5 * a), t: t });
    }
    pending.length = 0; base = null; baseCam = null;
  };

  /* the lights for this frame, strongest first, stacked ones merged, off-screen ones skipped (cam omitted: nothing skipped) */
  SL.pools = function (cam) {
    var t = now(), list = [], i, p, c, T = TUNE, sec = (t % 100000) / 1000;
    for (i = world.length - 1; i >= 0; i--) { if (t - world[i].t > T.keep) world.splice(i, 1); else list.push(world[i]); }
    var pj = CC.Classes && CC.Classes.projectiles; // 1. the hero's shots
    if (pj) for (i = 0; i < pj.length && list.length < T.max * 3; i++) {
      p = pj[i]; if (!p || p.life <= 0) continue;
      if (p.perfect) list.push({ x: p.x, y: p.y, r: T.perfectR + 10 * Math.sin(sec * 9), c: T.perfect, a: 1 }); // the PERFECT shot: a big yellow light
      else { c = rgb(p.col); if (c && luma(c) > 60) list.push({ x: p.x, y: p.y, r: T.shotR + (p.r || 4) * 3, c: c, a: T.a }); }
    }
    var ep = CC.Enemies && CC.Enemies.projectiles; // 2. enemy shots
    if (ep) for (i = 0; i < ep.length && list.length < T.max * 3; i++) { p = ep[i]; c = p && (rgb(p.col) || rgb(p.color)); if (c && luma(c) > 60) list.push({ x: p.x, y: p.y, r: 56 + (p.r || 4) * 2, c: c, a: T.a * 0.8 }); }
    var el = CC.Enemies && CC.Enemies.list; // burning monsters
    if (el) for (i = 0; i < el.length && list.length < T.max * 3; i++) { p = el[i]; if (p && p.burn > 0 && !p.dead && !p.hidden) list.push({ x: p.x, y: p.y - 4, r: 64 + 6 * Math.sin(sec * 11 + i), c: '255,128,32', a: T.a * 0.8 }); }
    for (i = 0; i < shots.length; i++) if (t - shots[i].t <= T.keep) list.push(shots[i]); // 3. glows spells drew in the last few frames
    var buckets = {}, out = [];
    for (i = 0; i < list.length; i++) {
      p = list[i];
      if (cam && (p.x + p.r < cam.x || p.x - p.r > cam.x + (cam.w || 1e5) || p.y + p.r < cam.y || p.y - p.r > cam.y + (cam.h || 1e5))) continue;
      var key = Math.round(p.x / 18) + ',' + Math.round(p.y / 18) + ',' + p.c, b = buckets[key];
      if (b) { if (p.r > b.r) b.r = p.r; b.a = Math.min(1, Math.max(b.a, p.a)); } else { b = buckets[key] = { x: p.x, y: p.y, r: p.r, c: p.c, a: p.a, tint: T.tint }; out.push(b); }
    }
    out.sort(function (u, v) { return v.a * v.r - u.a * u.r; }); if (out.length > T.max) out.length = T.max;
    return out;
  };

  SL.draw = function () { /* nothing is painted over the picture any more: the lighting passes call pools() */ };
  SL.clear = function () { world.length = shots.length = pending.length = 0; };
  SL.lights = function () { return { world: world.slice(), shots: shots.slice() }; };
})(typeof window !== 'undefined' ? window : globalThis);
