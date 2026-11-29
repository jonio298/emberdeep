/* soulspear.js - SOUL SPEAR, the Necromancer's second charge attack (hold ATK, aim, release; unlocks at level 10).
 *
 * A spear of green soul-fire is thrown along your aim. It runs through up to THREE foes in its path and lodges in the last one, tying them all together
 * with writhing ropes of green smoke. For 4 seconds every impaled foe is held fast and drained: eight pulses, each one a flash of green through the
 * ropes, the foe's feet and the spear. Bosses cannot be held but are still drained.
 * A foe that DIES while it is impaled has its soul lifted out of its body: a smoky green wisp that rises, then hunts the nearest foes for 10 seconds,
 * striking whatever it can reach (and drifting back to you when nothing is near).
 *
 * API (CC.SoulSpear): cast(p, aim{x,y}, scale)  update(dt)  draw(ctx, cam)  clear()  active() -> {spears, souls}   TUNE (numbers, shared with balance.js)
 * charge.js calls cast() on release and update()/draw() every frame. Damage goes through CC.Classes.hitEnemy like every other hero attack.
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, SS = CC.SoulSpear = {}, TAU = Math.PI * 2;
  var TUNE = SS.TUNE = { impact: 1.0, tick: 0.4, ticks: 8, life: 4, range: 340, maxHit: 3, soulLife: 10, soulHit: 0.35, soulEvery: 0.8, soulCap: 14, soulRange: 300 };
  var spears = [], souls = [], world = '';

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function foes() { var l = CC.Enemies && CC.Enemies.list; return Array.isArray(l) ? l : []; }
  function alive(e) { return !!e && e.hp > 0 && !e.dead; }
  function hit(e, dmg, type) { return CC.Classes && CC.Classes.hitEnemy ? CC.Classes.hitEnemy(e, Math.max(1, dmg), type) : 0; }
  function burst(x, y, c, n, sp) { var f = CC.fx; if (f && f.burst) f.burst(x, y, c, n, sp); }
  function shake(v) { var f = CC.fx; if (f && f.shake) f.shake(v); }
  function hero() { var s = CC.state, p = s && s.player; return p && p.isHero !== false && p.stats && p.hp > 0 ? p : null; }
  function sfx(name, x, y, vol) { try { if (CC.Audio && CC.Audio.fx) CC.Audio.fx(name, { x: x, y: y, vol: vol, gap: 120 }); } catch (e) { /* silent */ } }
  function immune(e) { return !!(e.boss || e.miniBoss || e.stitched); } // cannot be held; still drained
  function emit(o) { if (CC.Vfx && CC.Vfx.emit) CC.Vfx.emit(o); }

  /* ---------- casting ---------- */
  SS.cast = function (p, a, scale) {
    world = worldKey(); // (a new area drops older spears and souls)
    var dmg = (p.stats && p.stats.dmg || 10) * (scale || 1), dx = a.x, dy = a.y, ang = Math.atan2(dy, dx), sx = p.x + dx * 10, sy = p.y - 4 + dy * 10, list = foes(), hits = [], i;
    for (i = 0; i < list.length; i++) {
      var e = list[i]; if (!alive(e)) continue;
      var rx = e.x - p.x, ry = e.y - p.y, along = rx * dx + ry * dy, perp = Math.abs(rx * dy - ry * dx);
      if (along > 0 && along < TUNE.range && perp <= (e.r || 8) + 10) hits.push([along, e]);
    }
    hits.sort(function (m, n) { return m[0] - n[0]; });
    var victims = hits.slice(0, TUNE.maxHit).map(function (h) { return { e: h[1], x: h[1].x, y: h[1].y, spd: h[1].spd, done: false, held: false }; });
    var last = victims.length ? victims[victims.length - 1] : null, tx = last ? last.x + dx * 22 : p.x + dx * TUNE.range, ty = last ? last.y + dy * 22 : p.y - 4 + dy * TUNE.range;
    var f = { a: ang, dx: dx, dy: dy, sx: sx, sy: sy, tx: tx, ty: ty, victims: victims, miss: !victims.length, life: TUNE.life, t: victims.length ? TUNE.life : 0.35, max: victims.length ? TUNE.life : 0.35,
      fly: 0.14, flyMax: 0.14, ticks: 0, dmg: dmg, flash: 1, seed: Math.random() * 100, landed: false };
    spears.push(f);
    burst(sx, sy, '#7dff9a', 10, 120); shake(3); sfx('ghost_moan', p.x, p.y, 0.55);
    return f;
  };
  function impactFx(f, x, y, big) { (f.hits = f.hits || []).push({ x: x, y: y, t: 0, max: big ? 0.8 : 0.5, big: !!big, seed: Math.random() * 10 }); if (f.hits.length > 24) f.hits.shift(); }
  function land(f) { // the spear arrives: every foe it ran through takes the impact and is held
    f.landed = true; f.flash = 1; impactFx(f, f.tx, f.ty, true);
    f.victims.forEach(function (q) {
      var e = q.e; if (!alive(e)) return;
      hit(e, f.dmg * TUNE.impact, 'drain');
      if (alive(e) && !immune(e) && !e._soulPinned) { e._soulPinned = f; q.held = true; q.x = e.x; q.y = e.y; q.spd = e.spd; e.spd = 0; }
      burst(e.x, e.y, '#7dff9a', 9, 100); impactFx(f, e.x, e.y, true);
    });
    shake(4); sfx('ghost_moan', f.tx, f.ty, 0.5);
  }
  function release(f) { f.victims.forEach(function (q) { var e = q.e; if (q.held && e._soulPinned === f) { e._soulPinned = null; if (alive(e)) e.spd = q.spd; } }); }
  function tick(f) { // one of the eight green pulses
    var p = hero();
    f.victims.forEach(function (q) {
      var e = q.e; if (!alive(e)) return;
      hit(e, f.dmg * TUNE.tick, 'drain'); burst(e.x, e.y, '#7dff9a', 4, 60); impactFx(f, e.x, e.y, false);
      if (p && CC.Classes && CC.Classes.heal) CC.Classes.heal(p, p.maxHp * 0.004);
    });
    f.flash = 1; sfx('ghost_moan', f.tx, f.ty, 0.25);
  }
  function spawnSoul(x, y, f) {
    if (souls.length >= TUNE.soulCap) souls.shift();
    souls.push({ x: x, y: y, z: 0, vx: 0, vy: 0, t: TUNE.soulLife, max: TUNE.soulLife, age: 0, rise: 0.9, cool: 1.0, dmg: f.dmg, seed: Math.random() * 100, trail: [], target: null, flash: 0, bobT: Math.random() * 6 });
    burst(x, y, '#9bffb4', 14, 110); sfx('ghost_moan', x, y, 0.7);
  }

  /* ---------- update ---------- */
  function worldKey() { var s = CC.state; return s ? s.mode + ':' + s.area + ':' + s.floor : ''; }
  function cleanWorld() { var key = worldKey(); if (key !== world) { world = key; SS.clear(); } }
  SS.update = function (dt) {
    cleanWorld();
    var i, j;
    for (i = spears.length - 1; i >= 0; i--) {
      var f = spears[i];
      if (f.fly > 0) { f.fly -= dt; if (f.fly <= 0 && !f.miss) land(f); continue; }
      f.t -= dt; f.flash = Math.max(0, f.flash - dt * 2.4); if (f.hits) { for (var hi = f.hits.length - 1; hi >= 0; hi--) { f.hits[hi].t += dt; if (f.hits[hi].t >= f.hits[hi].max) f.hits.splice(hi, 1); } }
      if (!f.miss) {
        f.victims.forEach(function (q) { if (q.held && alive(q.e)) { q.e.x = q.x; q.e.y = q.y; q.e.spd = 0; } }); // held fast
        var el = f.max - f.t, every = f.life / TUNE.ticks;
        while (f.ticks < TUNE.ticks && el >= (f.ticks + 1) * every - 1e-9) { tick(f); f.ticks++; }
        f.victims.forEach(function (q) { if (!q.done && !alive(q.e)) { q.done = true; spawnSoul(q.e.x, q.e.y, f); } }); // died impaled: the soul comes out
      }
      if (f.t <= 0) { release(f); if (!f.miss) burst((f.sx + f.tx) / 2, (f.sy + f.ty) / 2, '#7dff9a', 14, 120); spears.splice(i, 1); }
    }
    var p = hero(), l = foes();
    for (i = souls.length - 1; i >= 0; i--) {
      var s = souls[i]; s.t -= dt; s.age += dt; s.flash = Math.max(0, s.flash - dt * 4); s.cool -= dt; s.bobT += dt;
      if (s.t <= 0) { souls.splice(i, 1); continue; }
      if (s.age < s.rise) { s.z = 30 * (s.age / s.rise); s.y -= 6 * dt; s.x += Math.sin(s.bobT * 5 + s.seed) * 14 * dt; } // lifting out of the body
      else {
        if (!alive(s.target) || Math.hypot(s.target.x - s.x, s.target.y - s.y) > TUNE.soulRange + 40) { // choose the nearest foe
          var best = null, bd = TUNE.soulRange * TUNE.soulRange;
          for (j = 0; j < l.length; j++) { var e = l[j]; if (!alive(e) || e.asleep) continue; var d2 = (e.x - s.x) * (e.x - s.x) + (e.y - s.y) * (e.y - s.y); if (d2 < bd) { bd = d2; best = e; } }
          s.target = best;
        }
        var tx, ty, speed = 190;
        if (s.target) { tx = s.target.x; ty = s.target.y - 6; }
        else if (p) { tx = p.x + Math.cos(s.bobT * 1.3 + s.seed) * 46; ty = p.y - 18 + Math.sin(s.bobT * 1.7 + s.seed) * 24; speed = 120; }
        else { tx = s.x; ty = s.y; }
        var ddx = tx - s.x, ddy = ty - s.y, dd = Math.hypot(ddx, ddy) || 1;
        s.vx += (ddx / dd * speed - s.vx) * Math.min(1, dt * 5); s.vy += (ddy / dd * speed - s.vy) * Math.min(1, dt * 5);
        s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.target && s.cool <= 0 && dd <= (s.target.r || 8) + 10) { // a strike, then it swoops back out
          hit(s.target, s.dmg * TUNE.soulHit, 'drain'); s.cool = TUNE.soulEvery; s.flash = 1; burst(s.target.x, s.target.y, '#9bffb4', 6, 80);
          s.vx = -ddx / dd * 150 + rnd(-40, 40); s.vy = -ddy / dd * 150 - 40;
        }
      }
      s.trail.unshift({ x: s.x, y: s.y - s.z }); if (s.trail.length > 16) s.trail.pop();
    }
  };
  SS.clear = function () { spears.forEach(release); spears.length = 0; souls.length = 0; };
  SS.active = function () { return { spears: spears.length, souls: souls.length }; };
  SS.state = function () { return { spears: spears, souls: souls }; };

  /* ---------- drawing: ropes of smoke, pulsing feet, rising wisps, and the souls ---------- */
  function glow(ctx, x, y, r, a, col) { var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
  function strand(ctx, ax, ay, bx, by, amp, ph, w, al, col) { // a wavering rope of smoke between two points
    var dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, n = Math.max(8, Math.round(L / 10)), k;
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.globalAlpha = al; ctx.beginPath();
    for (k = 0; k <= n; k++) { var u = k / n, off = Math.sin(u * Math.PI * 3 + ph) * amp * Math.sin(u * Math.PI); k ? ctx.lineTo(ax + dx * u + nx * off, ay + dy * u + ny * off) : ctx.moveTo(ax, ay); }
    ctx.stroke();
  }
  function drawSpear(ctx, cam, f, t) {
    var cx = Math.cos(f.a), cy = Math.sin(f.a), fade = Math.min(1, f.t / 0.5), k, q;
    if (f.fly > 0) { // in flight: the head leads, a smoky tail streams behind it
      var pr = 1 - f.fly / f.flyMax, hx = f.sx + (f.tx - f.sx) * pr - cam.x, hy = f.sy + (f.ty - f.sy) * pr - cam.y, tl = Math.max(0, pr - 0.65), tx0 = f.sx + (f.tx - f.sx) * tl - cam.x, ty0 = f.sy + (f.ty - f.sy) * tl - cam.y;
      glow(ctx, f.sx - cam.x, f.sy - cam.y, 30, 0.8 * (1 - pr), '140,255,170');
      strand(ctx, tx0, ty0, hx, hy, 9, t * 18, 10, 0.25, '#33ff77'); strand(ctx, tx0, ty0, hx, hy, 5, t * 22 + 2, 4, 0.7, '#9bffb4'); strand(ctx, tx0, ty0, hx, hy, 2, t * 26, 2, 0.95, '#eafff0');
      head(ctx, hx, hy, cx, cy, 1.1); emit({ kind: 'smoke', x: hx + f.sx * 0 + cam.x, y: hy + cam.y, vx: rnd(-14, 14), vy: rnd(-24, -6), life: 0.55, size: 5, grow: 8, col: '#4dff8a', alpha: 0.5 });
      return;
    }
    if (f.miss) { var mf = Math.max(0, f.t / f.max); strand(ctx, f.sx - cam.x, f.sy - cam.y, f.tx - cam.x, f.ty - cam.y, 6, t * 14, 5, 0.6 * mf, '#7dff9a'); strand(ctx, f.sx - cam.x, f.sy - cam.y, f.tx - cam.x, f.ty - cam.y, 2, t * 18, 2, 0.9 * mf, '#eafff0'); return; }
    var live = f.victims.filter(function (v) { return alive(v.e); }), pts = f.victims.map(function (v) { return { x: (alive(v.e) ? v.e.x : v.x) - cam.x, y: (alive(v.e) ? v.e.y : v.y) - cam.y - (v.e.r || 8) * 0.3, r: v.e.r || 8, a: alive(v.e) }; });
    var pw = 1 + 0.9 * f.flash;
    // the shaft: from just behind the first foe to the head past the last
    var first = pts[0], tipx = f.tx - cam.x, tipy = f.ty - cam.y, tailx = first.x - cx * 36, taily = first.y - cy * 36;
    ctx.globalAlpha = fade; strand(ctx, tailx, taily, tipx - cx * 10, tipy - cy * 10, 1.5, t * 9, 8 * pw, 0.2 * fade, '#33ff77'); strand(ctx, tailx, taily, tipx - cx * 10, tipy - cy * 10, 0.6, t * 9, 3.5 * pw, 0.55 * fade, '#6dff9f'); strand(ctx, tailx, taily, tipx - cx * 10, tipy - cy * 10, 0, 0, 1.6, 0.85 * fade, '#dfffe9');
    ctx.globalAlpha = fade; head(ctx, tipx, tipy, cx, cy, 1.25 * pw);
    glow(ctx, tipx, tipy, 22 + 12 * f.flash, (0.3 + 0.3 * f.flash) * fade, '120,255,160');
    // smoke coils round the shaft: three strands in a helix that drift and fade, with puffs shed along it
    var SL = Math.hypot(tipx - tailx, tipy - tipy + (tipy - taily)) || 1, nx = -cy, ny = cx, len = Math.hypot(tipx - tailx, tipy - taily) || 1, ux = (tipx - tailx) / len, uy = (tipy - taily) / len;
    for (q = 0; q < 3; q++) {
      ctx.beginPath(); ctx.strokeStyle = q === 1 ? '#c8ffd8' : '#5dff94'; ctx.lineWidth = 3.2 - q * 0.6; ctx.globalAlpha = (0.5 - q * 0.08) * fade;
      for (k = 0; k <= 30; k++) { var u2 = k / 30, ph2 = u2 * 9 - t * 5 + q * 2.094 + f.seed, amp = 9 + 4 * Math.sin(u2 * 5 + t * 2) + 6 * f.flash, px2 = tailx + ux * len * u2 + nx * Math.sin(ph2) * amp, py2 = taily + uy * len * u2 + ny * Math.sin(ph2) * amp; k ? ctx.lineTo(px2, py2) : ctx.moveTo(px2, py2); }
      ctx.stroke();
    }
    for (q = 0; q < 16; q++) { // soft smoke blobs spiralling off the shaft
      var s2 = (t * 0.5 + q / 16) % 1, u3 = (q * 0.37 + 0.05) % 1, ang3 = u3 * 9 - t * 5 + q, rr3 = 8 + 20 * s2, bx3 = tailx + ux * len * u3 + nx * Math.sin(ang3) * rr3 + Math.sin(t * 2 + q) * 3, by3 = taily + uy * len * u3 + ny * Math.sin(ang3) * rr3 - s2 * 22;
      ctx.globalAlpha = (1 - s2) * 0.55 * fade; glow(ctx, bx3, by3, 7 + 9 * s2, 0.8, q % 3 ? '120,255,170' : '200,255,220');
    }
    // impacts: a shock ring, a burst of smoke blobs and sparks where the spear and each pulse land
    (f.hits || []).forEach(function (hq) {
      var u4 = hq.t / hq.max; if (u4 >= 1) return; var hx2 = hq.x - cam.x, hy2 = hq.y - cam.y, e4 = 1 - (1 - u4) * (1 - u4);
      ctx.globalAlpha = (1 - u4) * 0.9; ctx.strokeStyle = '#eafff0'; ctx.lineWidth = (hq.big ? 3.5 : 2) * (1 - u4) + 0.6; ctx.beginPath(); ctx.ellipse(hx2, hy2 + 4, (hq.big ? 46 : 28) * e4, (hq.big ? 46 : 28) * e4 * 0.55, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#5dff94'; ctx.lineWidth = 2; ctx.globalAlpha = (1 - u4) * 0.7; ctx.beginPath(); ctx.ellipse(hx2, hy2 + 4, (hq.big ? 30 : 18) * e4, (hq.big ? 30 : 18) * e4 * 0.55, 0, 0, TAU); ctx.stroke();
      for (var b = 0; b < (hq.big ? 10 : 5); b++) { var ab = b * TAU / (hq.big ? 10 : 5) + hq.seed, db = (hq.big ? 34 : 20) * e4; ctx.globalAlpha = (1 - u4) * 0.7; glow(ctx, hx2 + Math.cos(ab) * db, hy2 + Math.sin(ab) * db * 0.7 - 10 * u4, (hq.big ? 11 : 7) * (0.6 + u4), 0.85, '110,255,160'); }
      ctx.globalAlpha = (1 - u4) * 0.9; glow(ctx, hx2, hy2 - 6, (hq.big ? 30 : 18) * (1 - u4 * 0.5), 0.8, '210,255,225');
    });
    // ropes of smoke tie the foes to each other and to the spear
    for (k = 0; k < pts.length; k++) {
      var A = pts[k], B = k + 1 < pts.length ? pts[k + 1] : { x: tipx, y: tipy };
      for (q = 0; q < 3; q++) strand(ctx, A.x, A.y, B.x, B.y, 7 + 6 * f.flash, t * 3 + q * 2.1 + f.seed + k, q === 0 ? 3 : 2, (0.7 - q * 0.18) * fade * (0.7 + 0.3 * f.flash), q % 2 ? '#c8ffd8' : '#5dff94');
      for (q = 0; q < 3; q++) { var u = (t * 0.9 + q / 3 + k * 0.17) % 1; ctx.globalAlpha = 0.9 * fade; glow(ctx, A.x + (B.x - A.x) * u, A.y + (B.y - A.y) * u + Math.sin(u * 9 + t * 4) * 3, 6, 0.9, '210,255,225'); } // bright beads sliding along the rope
    }
    // each impaled foe: a pulsing green ring at its feet, and curls of soul-smoke rising off it
    for (k = 0; k < pts.length; k++) {
      var P = pts[k], pl = 0.5 + 0.5 * Math.sin(t * 7 + k), rr = (P.r + 9) * (1 + 0.1 * pl + 0.5 * (1 - f.flash) * 0), fy = P.y + P.r * 0.55;
      ctx.globalAlpha = fade; glow(ctx, P.x, P.y, P.r * 2 + 8 * f.flash, (0.18 + 0.2 * pl + 0.3 * f.flash) * fade, '60,255,120');
      ctx.strokeStyle = '#7dff9a'; ctx.lineWidth = 1.6 + 1.6 * f.flash; ctx.globalAlpha = (0.45 + 0.4 * pl + 0.4 * f.flash) * fade; ctx.beginPath(); ctx.ellipse(P.x, fy, rr, rr * 0.42, 0, 0, TAU); ctx.stroke();
      if (f.flash > 0.05) { ctx.globalAlpha = f.flash * 0.8 * fade; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(P.x, fy, rr + (1 - f.flash) * 40, (rr + (1 - f.flash) * 40) * 0.42, 0, 0, TAU); ctx.stroke(); }
      for (q = 0; q < 4; q++) { var ph = (t * 0.8 + q / 4 + k * 0.23) % 1, wx = P.x + Math.sin(ph * 8 + q * 1.7 + t) * (6 + 7 * ph), wy = P.y + P.r * 0.4 - ph * 46; ctx.globalAlpha = (1 - ph) * 0.8 * fade; ctx.strokeStyle = '#b9ffcf'; ctx.lineWidth = 3 * (1 - ph) + 0.5; ctx.beginPath(); ctx.moveTo(wx - 4, wy + 5); ctx.quadraticCurveTo(wx + Math.sin(ph * 6 + q) * 5, wy, wx + 3, wy - 6); ctx.stroke(); }
    }
    // wisps shed by the shaft
    for (q = 0; q < 6; q++) { var s = (t * 0.7 + q / 6) % 1, bx2 = tailx + (tipx - tailx) * ((q * 0.37 + 0.1) % 1) + Math.sin(s * 7 + q) * 6, by2 = taily + (tipy - taily) * ((q * 0.37 + 0.1) % 1) - s * 26; ctx.globalAlpha = (1 - s) * 0.6 * fade; glow(ctx, bx2, by2, 6 + 4 * s, 0.7, '170,255,200'); }
    ctx.globalAlpha = 1;
  }
  function head(ctx, x, y, ca, sa, sc) { // the spearhead: a long diamond of pale soul-fire
    var nx = -sa, ny = ca; ctx.save(); ctx.fillStyle = '#eafff0'; ctx.strokeStyle = '#3dff7a'; ctx.lineWidth = 1.4; ctx.beginPath();
    ctx.moveTo(x + ca * 18 * sc, y + sa * 18 * sc); ctx.lineTo(x + nx * 6 * sc - ca * 6 * sc, y + ny * 6 * sc - sa * 6 * sc); ctx.lineTo(x - ca * 8 * sc, y - sa * 8 * sc); ctx.lineTo(x - nx * 6 * sc - ca * 6 * sc, y - ny * 6 * sc - sa * 6 * sc); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  function drawSoul(ctx, cam, s, t) {
    var al = Math.min(1, s.t / 1.2) * Math.min(1, s.age / 0.25 + 0.2), x = s.x - cam.x, y = s.y - s.z - cam.y + Math.sin(s.bobT * 6 + s.seed) * 2, n = s.trail.length, k;
    for (k = n - 1; k > 0; k--) { // a tapering tail of smoke
      var A = s.trail[k], B = s.trail[k - 1], u = 1 - k / n;
      ctx.globalAlpha = al * u * 0.6; ctx.strokeStyle = k % 2 ? '#7dff9a' : '#c8ffd8'; ctx.lineWidth = 1 + 7 * u; ctx.beginPath(); ctx.moveTo(A.x - cam.x + Math.sin(t * 9 + k) * 1.5, A.y - cam.y); ctx.lineTo(B.x - cam.x, B.y - cam.y); ctx.stroke();
    }
    ctx.globalAlpha = al; glow(ctx, x, y, 20 + 10 * s.flash, 0.6, '90,255,150');
    ctx.globalAlpha = al; ctx.fillStyle = '#f2fff6'; ctx.beginPath(); ctx.ellipse(x, y, 5.5, 7, 0, 0, TAU); ctx.fill(); // the head
    ctx.fillStyle = 'rgba(12,60,30,0.9)'; ctx.beginPath(); ctx.arc(x - 2, y - 1.5, 1.4, 0, TAU); ctx.arc(x + 2, y - 1.5, 1.4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(x, y + 2.5, 1.3, 1.9, 0, 0, TAU); ctx.fill();
    for (k = 0; k < 3; k++) { ctx.strokeStyle = '#9bffb4'; ctx.lineWidth = 2; ctx.globalAlpha = al * 0.55; ctx.beginPath(); ctx.moveTo(x - 3 + k * 3, y + 5); ctx.quadraticCurveTo(x - 4 + k * 4 + Math.sin(t * 8 + k) * 3, y + 12, x - 2 + k * 2 + Math.sin(t * 6 + k * 2) * 4, y + 18); ctx.stroke(); } // trailing wisp-tails
    if (s.flash > 0.05) { ctx.globalAlpha = s.flash * al; ctx.strokeStyle = '#eafff0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8 + (1 - s.flash) * 30, 0, TAU); ctx.stroke(); }
  }
  SS.draw = function (ctx, cam) {
    if (!spears.length && !souls.length) return;
    var t = Date.now() / 1000, i;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalCompositeOperation = 'screen';
    for (i = 0; i < spears.length; i++) drawSpear(ctx, cam, spears[i], t);
    for (i = 0; i < souls.length; i++) drawSoul(ctx, cam, souls[i], t);
    ctx.restore();
  };
})(typeof window !== 'undefined' ? window : globalThis);
