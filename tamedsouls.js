/* tamedsouls.js - the Necromancer's TAMED SOULS and the two FRENZY hold-spells.
 *
 *   SUMMON TAMED SOULS (second spell, tap; 2 minute cooldown): three smoky green souls that last one minute (+10 s per Lingering Souls rank) and then fade away.
 *     They orbit you and fight the foes near you, dashing in to strike. They cannot be hurt and have no health bars; summoning again fills the missing places and
 *     renews the time on the rest. A soul tamed by Soul Harvest lasts 40 seconds.
 *   SOUL FRENZY (hold the same button, aim a circle, release): every tamed soul is teleported into the circle (missing ones are summoned there). Green light
 *     rises from the earth in wisps round glowing runes, and for 5 seconds the souls dash about frantically, running through every foe they cross.
 *   SKELETON FRENZY (hold Raise Skeleton): your skeletons are teleported into the circle and for 5 seconds dash and sword-slash at double damage and
 *     double attack speed, then go back to normal.
 *   SOUL HARVEST passive (Masteries tab, 4 ranks): when a Soul Harvest happens (every fifth kill raises a free skeleton) there is a 3 / 5 / 7 / 10% chance
 *     that a Tamed Soul is summoned too. (Passive souls count towards a cap of six.)
 *
 * API (CC.TamedSouls): canSummon(p) summon(p) frenzy(p,x,y,r) skeletonFrenzy(p,x,y,r) skeletonStep(m,dt,p) onHarvest(p,e) update(dt) draw(ctx,cam) clear() state() TUNE
 * Damage goes through CC.Classes.hitEnemy like every other hero attack.
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, TS = CC.TamedSouls = {}, TAU = Math.PI * 2;
  var TUNE = TS.TUNE = { count: 3, cap: 6, passiveCap: 3, frenzyTime: 5, frenzyDash: 430, strike: 0.5, strikeEvery: 0.75, frenzyHit: 0.65, chance: [0, 0.03, 0.05, 0.07, 0.10], follow: 54, leash: 360, range: 250, skelHit: 1.3, skelEvery: 0.35, skelDash: 400, spawnRise: 0.8, life: 60, lifeRank: 10, passiveLife: 40, fadeTime: 3 };
  var souls = [], circles = [], slashes = [], owner = null, world = '';

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function foes() { var l = CC.Enemies && CC.Enemies.list; return Array.isArray(l) ? l : []; }
  function alive(e) { return !!e && e.hp > 0 && !e.dead; }
  function hit(e, dmg, type, opts) { return CC.Classes && CC.Classes.hitEnemy ? CC.Classes.hitEnemy(e, Math.max(1, dmg), type, opts) : 0; }
  function burst(x, y, c, n, sp) { var f = CC.fx; if (f && f.burst) f.burst(x, y, c, n, sp); }
  function note(x, y, s, col, sz) { var f = CC.fx; if (f && f.text) f.text(x, y, s, col, sz || 11); }
  function hero() { var s = CC.state, p = s && s.player; return p && p.stats && p.hp > 0 && !p.stub && s.mode === 'dungeon' ? p : null; }
  function sfx(name, x, y, vol) { try { if (CC.Audio && CC.Audio.fx) CC.Audio.fx(name, { x: x, y: y, vol: vol, gap: 150 }); } catch (e) { /* silent */ } }
  function spellMul(p) { return CC.Skills && CC.Skills.dmgMul ? CC.Skills.dmgMul(p, 'necromancer_spell2') : 1; }
  function baseDmg(p) { return (p.stats && p.stats.dmg || 10) * spellMul(p) * (1 + (p.mods && p.mods.spell2Pct || 0)); } // (Soul Mastery adds to it)
  function skelMul(p0) { var p = p0 || hero(); return p && CC.Skills && CC.Skills.dmgMul ? CC.Skills.dmgMul(p, 'necromancer_spell1') : 1; } // Skeleton Frenzy grows with Raise Skeleton's level (+10% a level at first), so it keeps up late
  function soulLife(p, passive) { var r = CC.Skills && CC.Skills.effRank ? CC.Skills.effRank(p, 'necromancer_spell2') : 0; return passive ? TUNE.passiveLife : TUNE.life + TUNE.lifeRank * r; }
  
  function mv(e, dx, dy) { var D = CC.Dungeon; if (D && D.moveWithCollision) { try { D.moveWithCollision(e, dx, dy); return; } catch (err) { /* fall through */ } } e.x += dx; e.y += dy; }
  function clampCircle(e, cx, cy, r) { var d = Math.hypot(e.x - cx, e.y - cy); if (d > r) { e.x = cx + (e.x - cx) / d * r; e.y = cy + (e.y - cy) / d * r; } }

  /* the real numbers for the Skills screen */
  TS.facts = function (p) {
    var d = baseDmg(p);
    return [['Souls', TUNE.count], ['Lasts', Math.round(soulLife(p, false)) + ' s, then fades'], ['Damage', Math.round(d * TUNE.strike) + ' per strike, every ' + TUNE.strikeEvery + ' s'], ['Frenzy', TUNE.frenzyTime + ' s, ' + Math.round(d * TUNE.frenzyHit) + ' per pass']];
  };
  TS.skeletonFacts = function (p) {
    var f = p.flags || {}, m = p.mods || {}, cap = 2 + Math.floor((p.level || 1) / 5) + 2 * (f.legion || 0) + 2 * (f.legionLeg || 0);
    var hp = Math.round((28 + (p.level || 1) * 2.7) * (1 + 0.4 * (f.sturdy || 0))), mul = (1 + (m.spell1Pct || 0)) * (CC.Skills && CC.Skills.dmgMul ? CC.Skills.dmgMul(p, 'spell1') : 1);
    var dmg = Math.round((5 + (p.stats && p.stats.dmg || 10) * 0.42) * (1 + 0.35 * (f.deadly || 0)) * mul), life = Math.round(16 * (1 + 0.5 * (f.linger || 0)));
    return [['Skeletons', '2 per cast, up to ' + cap + '; the hold raises ' + TS.summonCount(p) + ' in its circle'], ['Skeleton health', String(hp)], ['Damage', dmg + ' per hit, every 0.7 s'], ['Lasts', life + ' s'], ['Frenzy', TUNE.frenzyTime + ' s, ' + dmg * TUNE.skelHit + ' every ' + TUNE.skelEvery + ' s']];
  };

  /* ---------- souls ---------- */
  function addSoul(p, x, y, passive, rise) {
    var life = soulLife(p, passive), s = { x: x, y: y, z: rise ? 26 : 0, vx: 0, vy: 0, life: life, passive: !!passive, mode: 'follow', rise: rise ? TUNE.spawnRise : 0, age: 0, seed: Math.random() * 100, orbit: Math.random() * TAU, trail: [], target: null,
      cool: rnd(0.2, 0.7), flash: 0, ft: 0, dest: null, hitSet: [], dashT: 0, bob: Math.random() * 6 };
    souls.push(s); burst(x, y, '#9bffb4', 14, 110); sfx('ghost_moan', x, y, 0.6); return s;
  }
  function adopt(p) { if (p !== owner) { owner = p; souls.forEach(dropLight); souls.length = 0; circles.length = 0; slashes.length = 0; } var st = CC.state; world = st ? st.mode + ':' + st.area + ':' + st.floor : ''; } // a new hero starts with no souls
  /* each soul carries a light: it cuts the dark round it (a map light, like the hero's own) and, drawn on top, a soft green pool shows even in full daylight */
  function dropLight(s) { var m = s.lmap; if (m && m.lights && s.light) { var k = m.lights.indexOf(s.light); if (k >= 0) m.lights.splice(k, 1); } s.lmap = null; }
  function updateLight(s) {
    var map = CC.state && CC.state.map; if (!map || !map.lights) return;
    if (!s.light) s.light = { x: 0, y: 0, r: 0, color: '120,255,170', inten: 1, flicker: 0.07, flat: 1, glow: 0.22 };
    if (s.lmap !== map) { dropLight(s); s.lmap = map; map.lights.push(s.light); }
    var fren = s.mode === 'frenzy', fade = Math.min(1, s.age / 0.4);
    s.light.x = s.x; s.light.y = s.y - s.z - 4; s.light.r = (fren ? 105 : 84) * fade; s.light.inten = (fren ? 0.67 : 0.53) * fade;
  }
  function spellSouls() { return souls.filter(function (s) { return !s.passive; }).length; }
  TS.canSummon = function (p) { return true; };
  TS.summon = function (p) {
    adopt(p); var n = spellSouls(), i, made = 0;
    for (i = n; i < TUNE.count; i++) { var a = TAU * i / TUNE.count + Math.random(), d = 34; addSoul(p, p.x + Math.cos(a) * d, p.y - 6 + Math.sin(a) * d * 0.6, false, true); made++; }
    souls.forEach(function (s) { if (!s.passive) s.life = Math.max(s.life, soulLife(p, false)); }); // a summon renews the time on every spell soul
    circles.push({ x: p.x, y: p.y, r: 46, t: 1.1, max: 1.1, kind: 'summon', seed: Math.random() * 100 });
    note(p.x, p.y - 28, made ? 'TAMED SOULS' : 'SOULS RENEWED', '#9bffb4', 12);
    return true;
  };
  TS.onHarvest = function (p, e) { // a Soul Harvest just happened (every fifth kill)
    adopt(p);
    var rank = Math.min(4, p && p.flags && p.flags.soulTame | 0); if (rank < 1 || souls.length >= TUNE.cap) return false;
    if (souls.filter(function (s) { return s.passive; }).length >= TUNE.passiveCap) return false;
    if (Math.random() >= TUNE.chance[rank]) return false;
    addSoul(p, e ? e.x : p.x, e ? e.y : p.y, true, true); note(p.x, p.y - 40, 'A SOUL IS TAMED', '#9bffb4', 11); return true;
  };
  TS.frenzy = function (p, cx, cy, r) {
    adopt(p); var n = spellSouls(), i;
    for (i = n; i < TUNE.count; i++) addSoul(p, cx, cy, false, false);
    var list = souls.slice();
    list.forEach(function (s, k) {
      var a = TAU * k / list.length + Math.random() * 0.6, d = r * rnd(0.3, 0.75);
      burst(s.x, s.y, '#9bffb4', 8, 90); s.x = cx + Math.cos(a) * d; s.y = cy + Math.sin(a) * d; s.z = 0; s.trail.length = 0; s.rise = 0;
      s.mode = 'frenzy'; s.ft = TUNE.frenzyTime; s.dest = null; s.hitSet = []; s.dashT = 0; s.cx = cx; s.cy = cy; s.cr = r; burst(s.x, s.y, '#eafff0', 12, 130);
    });
    circles.push({ x: cx, y: cy, r: r, t: TUNE.frenzyTime + 0.6, max: TUNE.frenzyTime + 0.6, kind: 'souls', seed: Math.random() * 100 });
    sfx('ghost_moan', cx, cy, 0.9); note(cx, cy - r - 8, 'SOUL FRENZY', '#9bffb4', 13);
    return true;
  };
  // how many skeletons the charged Raise Skeleton raises in its circle: 1 / 2 / 3 at spell levels 1-3, then on to 6 at level 10 (further levels only toughen and strengthen them)
  TS.summonCount = function (p) {
    var L = CC.Skills && CC.Skills.level ? Math.max(1, CC.Skills.level(p, 'spell1')) : 1;
    return L <= 3 ? L : Math.min(6, 3 + Math.floor((L - 3) * 3 / 7));
  };
  TS.skeletonFrenzy = function (p, cx, cy, r) {
    adopt(p); var ms = CC.Classes && CC.Classes.minions || [], n = TS.summonCount(p);
    if (CC.Classes && CC.Classes.raiseAt) CC.Classes.raiseAt(p, n, cx, cy, r * 0.8); // fresh skeletons rise inside the circle first
    if (!ms.length) { note(p.x, p.y - 22, 'NO SKELETONS', '#d8d4c0', 10); return false; }
    ms.forEach(function (m, k) {
      var a = TAU * k / ms.length + Math.random() * 0.6, d = r * rnd(0.3, 0.75); burst(m.x, m.y, '#e8e6d0', 6, 80);
      m.x = cx + Math.cos(a) * d; m.y = cy + Math.sin(a) * d; burst(m.x, m.y, '#eafff0', 10, 120);
      m.frenzy = { t: TUNE.frenzyTime, cx: cx, cy: cy, r: r, dest: null, hit: [], trail: [], dash: 0 };
    });
    circles.push({ x: cx, y: cy, r: r, t: TUNE.frenzyTime + 0.6, max: TUNE.frenzyTime + 0.6, kind: 'skeletons', seed: Math.random() * 100 });
    sfx('ghost_moan', cx, cy, 0.7); note(cx, cy - r - 8, 'SKELETON FRENZY', '#e8e6d0', 13);
    return true;
  };
  // a frenzied skeleton: dash across the circle, slash everything it crosses for double damage, re-aim twice as often
  TS.skeletonStep = function (m, dt, owner) {
    var f = m.frenzy; if (!f) return false;
    f.t -= dt; if (f.t <= 0) { m.frenzy = null; burst(m.x, m.y, '#e8e6d0', 8, 80); return false; }
    f.dash -= dt;
    if (!f.dest || f.dash <= 0) {
      var best = null, bd = 1e9, l = foes(), i;
      for (i = 0; i < l.length; i++) { var e = l[i]; if (!alive(e) || e.asleep) continue; var d0 = Math.hypot(e.x - f.cx, e.y - f.cy); if (d0 > f.r + 30) continue; var d1 = Math.hypot(e.x - m.x, e.y - m.y); if (d1 < bd) { bd = d1; best = e; } }
      var tx, ty;
      if (best) { var ang = Math.atan2(best.y - m.y, best.x - m.x); tx = best.x + Math.cos(ang) * 40; ty = best.y + Math.sin(ang) * 40; } else { var a2 = Math.random() * TAU, d2 = f.r * Math.sqrt(Math.random()); tx = f.cx + Math.cos(a2) * d2; ty = f.cy + Math.sin(a2) * d2; }
      f.dest = { x: tx, y: ty }; f.dash = TUNE.skelEvery * 1.6; f.hit = [];
    }
    var dx = f.dest.x - m.x, dy = f.dest.y - m.y, d = Math.hypot(dx, dy) || 1, step = Math.min(d, TUNE.skelDash * dt);
    mv(m, dx / d * step, dy / d * step); clampCircle(m, f.cx, f.cy, f.r); m.face = dx >= 0 ? 1 : -1;
    if (d < 6) f.dash = 0;
    f.trail.unshift({ x: m.x, y: m.y }); if (f.trail.length > 8) f.trail.pop();
    var l2 = foes(), j;
    for (j = 0; j < l2.length; j++) {
      var en = l2[j]; if (!alive(en) || f.hit.indexOf(en) >= 0) continue;
      if (Math.hypot(en.x - m.x, en.y - m.y) <= (en.r || 8) + (m.r || 6) + 8) {
        f.hit.push(en); hit(en, (m.dmg || 8) * TUNE.skelHit * skelMul(owner), 'bone', { minion: true, noCrit: true });
        slashes.push({ x: en.x, y: en.y, a: Math.atan2(dy, dx), t: 0.28, max: 0.28, r: (en.r || 8) + 12 }); burst(en.x, en.y, '#e8e6d0', 4, 70);
      }
    }
    return true;
  };

  /* ---------- update ---------- */
  function cleanWorld(p) {
    var s = CC.state, key = s ? s.mode + ':' + s.area + ':' + s.floor : '';
    if (p !== owner) { owner = p; souls.forEach(dropLight); souls.length = 0; circles.length = 0; slashes.length = 0; world = key; return; }
    if (key !== world) { world = key; circles.length = 0; slashes.length = 0; souls.forEach(function (s2, i) { s2.x = p.x + Math.cos(i) * 30; s2.y = p.y + Math.sin(i) * 20; s2.trail.length = 0; if (s2.mode === 'frenzy') s2.mode = 'follow'; }); } // souls follow you through every door
  }
  TS.update = function (dt) {
    var p = hero(); if (!p) { if (!CC.state || CC.state.mode !== 'dungeon') { /* paused outside dungeons */ } return; }
    cleanWorld(p);
    var i, j, l = foes(), base = baseDmg(p);
    for (i = circles.length - 1; i >= 0; i--) { circles[i].t -= dt; if (circles[i].t <= 0) circles.splice(i, 1); }
    for (i = slashes.length - 1; i >= 0; i--) { slashes[i].t -= dt; if (slashes[i].t <= 0) slashes.splice(i, 1); }
    for (i = souls.length - 1; i >= 0; i--) {
      var s = souls[i]; s.age += dt; s.flash = Math.max(0, s.flash - dt * 4); s.cool -= dt; s.bob += dt; s.life -= dt;
      if (s.life <= 0) { burst(s.x, s.y, '#9bffb4', 14, 110); note(s.x, s.y - 14, 'A SOUL FADES', '#9bffb4', 9); dropLight(s); souls.splice(i, 1); continue; } // its time is up
      if (s.rise > 0) { s.rise -= dt; s.z = 26 * Math.max(0, s.rise / TUNE.spawnRise); s.y -= 4 * dt; s.trail.unshift({ x: s.x, y: s.y - s.z }); if (s.trail.length > 16) s.trail.pop(); continue; }
      if (s.mode === 'frenzy') {
        s.ft -= dt; s.dashT -= dt;
        if (s.ft <= 0) { s.mode = 'follow'; s.dest = null; burst(s.x, s.y, '#9bffb4', 8, 90); }
        else {
          if (!s.dest || s.dashT <= 0) {
            var best = null, bd = 1e9;
            for (j = 0; j < l.length; j++) { var e = l[j]; if (!alive(e) || e.asleep) continue; if (Math.hypot(e.x - s.cx, e.y - s.cy) > s.cr + 30) continue; var dd = Math.hypot(e.x - s.x, e.y - s.y); if (dd < bd && dd > 14) { bd = dd; best = e; } }
            var tx, ty; if (best) { var ang = Math.atan2(best.y - s.y, best.x - s.x); tx = best.x + Math.cos(ang) * 50; ty = best.y + Math.sin(ang) * 50; } else { var a2 = Math.random() * TAU, d2 = s.cr * Math.sqrt(Math.random()); tx = s.cx + Math.cos(a2) * d2; ty = s.cy + Math.sin(a2) * d2; }
            s.dest = { x: tx, y: ty }; s.dashT = 0.5; s.hitSet = [];
          }
          var ddx = s.dest.x - s.x, ddy = s.dest.y - s.y, dl = Math.hypot(ddx, ddy) || 1, stp = Math.min(dl, TUNE.frenzyDash * dt);
          s.x += ddx / dl * stp; s.y += ddy / dl * stp; clampCircle(s, s.cx, s.cy, s.cr); if (dl < 8) s.dashT = 0;
          for (j = 0; j < l.length; j++) { var en = l[j]; if (!alive(en) || s.hitSet.indexOf(en) >= 0) continue; if (Math.hypot(en.x - s.x, en.y - s.y) <= (en.r || 8) + 12) { s.hitSet.push(en); hit(en, base * TUNE.frenzyHit, 'drain'); s.flash = 1; burst(en.x, en.y, '#9bffb4', 5, 90); } }
          s.trail.unshift({ x: s.x, y: s.y }); if (s.trail.length > 22) s.trail.pop();
          continue;
        }
      }
      // the ordinary life of a tamed soul: orbit the hero, dash at foes near the hero, strike, swoop back
      s.z = Math.sin(s.bob * 3 + s.seed) * 4 + 6;
      var home = { x: p.x + Math.cos(s.orbit + s.bob * 0.7) * TUNE.follow, y: p.y - 14 + Math.sin(s.orbit + s.bob * 0.7) * TUNE.follow * 0.55 };
      if (!alive(s.target) || Math.hypot(s.target.x - p.x, s.target.y - p.y) > TUNE.leash) {
        var pick = null, pd = TUNE.range * TUNE.range;
        for (j = 0; j < l.length; j++) { var e2 = l[j]; if (!alive(e2) || e2.asleep) continue; var q = (e2.x - p.x) * (e2.x - p.x) + (e2.y - p.y) * (e2.y - p.y); if (q < pd) { pd = q; pick = e2; } }
        s.target = pick;
      }
      var gx = home.x, gy = home.y, speed = 150;
      if (s.target) { gx = s.target.x; gy = s.target.y - 6; speed = 230; }
      if (Math.hypot(s.x - p.x, s.y - p.y) > 420) { s.x = home.x; s.y = home.y; s.trail.length = 0; } // lost: catch up at once
      var gdx = gx - s.x, gdy = gy - s.y, gd = Math.hypot(gdx, gdy) || 1;
      s.vx += (gdx / gd * speed - s.vx) * Math.min(1, dt * 5); s.vy += (gdy / gd * speed - s.vy) * Math.min(1, dt * 5);
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.target && s.cool <= 0 && gd <= (s.target.r || 8) + 12) { hit(s.target, base * TUNE.strike, 'drain'); s.cool = TUNE.strikeEvery; s.flash = 1; burst(s.target.x, s.target.y, '#9bffb4', 5, 80); s.vx = -gdx / gd * 160 + rnd(-40, 40); s.vy = -gdy / gd * 160 - 30; }
      s.trail.unshift({ x: s.x, y: s.y - s.z }); if (s.trail.length > 16) s.trail.pop();
    }
    for (i = 0; i < souls.length; i++) updateLight(souls[i]); // the lights follow where the souls ended up
  };
  TS.clear = function () { souls.forEach(dropLight); souls.length = 0; circles.length = 0; slashes.length = 0; var ms = CC.Classes && CC.Classes.minions; if (ms) ms.forEach(function (m) { m.frenzy = null; }); };
  TS.state = function () { return { souls: souls, circles: circles, slashes: slashes }; };

  /* ---------- drawing ---------- */
  /* Drawing is kept cheap (Soul Frenzy used to lag): every soft glow is one cached sprite blitted with drawImage instead of a new radial gradient, the frenzy
     circle's rings, runes and glow are baked once into two sprites (one turns), the wisps are plain strokes and a soul's tail is three batched paths. */
  var spriteCache = {}, circleCache = {};
  function mkCanvas(w, h) { var cv = root.document && root.document.createElement ? root.document.createElement('canvas') : null; if (!cv) return null; cv.width = w; cv.height = h; return cv; }
  function glowSprite(col) {
    if (spriteCache[col] !== undefined) return spriteCache[col];
    var cv = null; try { cv = mkCanvas(64, 64); var g = cv && cv.getContext('2d'); if (g) { var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(' + col + ',1)'); gr.addColorStop(1, 'rgba(' + col + ',0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } else cv = null; } catch (e) { cv = null; }
    return (spriteCache[col] = cv);
  }
  function glow(ctx, x, y, r, a, col) {
    var sp = glowSprite(col), prev = ctx.globalAlpha;
    if (sp) { ctx.globalAlpha = prev * a; ctx.drawImage(sp, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = prev; return; }
    var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  var RUNES = ['ansuz', 'hagalaz', 'algiz', 'raido', 'othala', 'eihwaz', 'tiwaz', 'dagaz'];
  function paintStatic(g, x, y, r, bone) { // the glow, the rings and the great central letter
    var col = bone ? '230,240,200' : '110,255,160', line = bone ? '#e8f0cf' : '#7dff9a', hot = bone ? '#fffbe0' : '#eafff0', SSR = CC.SkillScreen && CC.SkillScreen.rune;
    glow(g, x, y, r * 1.15, 0.35, col); glow(g, x, y, r * 0.5, 0.45, col);
    g.strokeStyle = line; g.lineWidth = 2.2; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    g.lineWidth = 1.2; g.globalAlpha = 0.7; g.beginPath(); g.arc(x, y, r * 0.82, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, r * 0.3, 0, TAU); g.stroke();
    g.globalAlpha = 0.55; if (g.setLineDash) g.setLineDash([6, 8]); g.beginPath(); g.arc(x, y, r * 0.92, 0, TAU); g.stroke(); if (g.setLineDash) g.setLineDash([]); g.globalAlpha = 1;
    if (SSR) SSR(g, bone ? 'tiwaz' : 'hagalaz', x, y, r * 0.2, hot, line, 2.4);
  }
  function paintRunes(g, x, y, r, bone) { var SSR = CC.SkillScreen && CC.SkillScreen.rune, line = bone ? '#e8f0cf' : '#7dff9a', k; if (!SSR) return; for (k = 0; k < 8; k++) { var ang = k * TAU / 8; SSR(g, RUNES[k], x + Math.cos(ang) * r * 0.67, y + Math.sin(ang) * r * 0.67, 7, line, line, 1.4); } }
  function circleSprites(kind, r) {
    var key = kind + ':' + Math.round(r / 4); if (circleCache[key] !== undefined) return circleCache[key];
    var S = Math.ceil(r * 2.5), res = null;
    try { var a = mkCanvas(S, S), b = mkCanvas(S, S), ga = a && a.getContext('2d'), gb = b && b.getContext('2d'); if (ga && gb) { var bone = kind === 'skeletons'; paintStatic(ga, S / 2, S / 2, r, bone); paintRunes(gb, S / 2, S / 2, r, bone); res = { a: a, b: b, S: S }; } } catch (e) { res = null; }
    return (circleCache[key] = res);
  }
  function drawCircle(ctx, cam, c, t) {
    var age = c.max - c.t, al = Math.min(1, age / 0.35) * Math.min(1, c.t / 0.6), x = c.x - cam.x, y = c.y - cam.y, r = c.r, k, bone = c.kind === 'skeletons', col = bone ? '230,240,200' : '110,255,160', sp = circleSprites(c.kind, r);
    ctx.save(); ctx.globalAlpha = al * (0.9 + 0.1 * Math.sin(t * 5));
    if (sp) { ctx.drawImage(sp.a, x - sp.S / 2, y - sp.S / 2); ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.5); ctx.globalAlpha = al * (0.7 + 0.3 * Math.sin(t * 4)); ctx.drawImage(sp.b, -sp.S / 2, -sp.S / 2); ctx.restore(); }
    else { paintStatic(ctx, x, y, r, bone); ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.5); paintRunes(ctx, 0, 0, r, bone); ctx.restore(); } // (no canvas to bake on: draw live)
    ctx.globalAlpha = al; ctx.lineWidth = 3; ctx.strokeStyle = bone ? '#f0f6d8' : '#b9ffcf';
    for (k = 0; k < 8; k++) { // light and wisps rising out of the earth
      var ph = (t * 0.55 + k / 8 + c.seed) % 1, ra = ((k * 0.6180339 + c.seed) % 1) * TAU, rd = r * (0.15 + 0.8 * ((k * 0.37 + 0.1) % 1)), wx = x + Math.cos(ra) * rd + Math.sin(ph * 7 + k) * 5, wy = y + Math.sin(ra) * rd * 0.8 - ph * 70;
      ctx.globalAlpha = al * (1 - ph) * 0.8; ctx.lineWidth = 3 * (1 - ph) + 0.6; ctx.beginPath(); ctx.moveTo(wx - 3, wy + 9); ctx.quadraticCurveTo(wx + Math.sin(ph * 6 + k) * 6, wy, wx + 3, wy - 9); ctx.stroke();
      if (age < 0.7) { ctx.globalAlpha = al * 0.5 * (1 - age / 0.7); ctx.fillStyle = 'rgba(' + col + ',0.6)'; ctx.fillRect(x + Math.cos(ra) * rd - 1.5, y + Math.sin(ra) * rd * 0.8 - 90, 3, 90); } // the first flash: pillars of light
    }
    ctx.restore();
  }
  function trailPath(ctx, cam, tr, from, to, w, col, al) { ctx.globalAlpha = al; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); for (var k = from; k < to && k < tr.length; k++) { var px = tr[k].x - cam.x, py = tr[k].y - cam.y; k === from ? ctx.moveTo(px, py) : ctx.lineTo(px, py); } ctx.stroke(); }
  function drawSoul(ctx, cam, s, t) {
    var x = s.x - cam.x, y = s.y - s.z - cam.y, n = s.trail.length, k, fren = s.mode === 'frenzy', al = Math.min(1, s.age / 0.3 + 0.2) * (s.life < TUNE.fadeTime ? Math.max(0, s.life / TUNE.fadeTime) * (0.75 + 0.25 * Math.sin(s.life * 22)) : 1), sz = s.passive ? 0.9 : 1;
    if (n > 1) { // the tail: three batched paths, thick near the head and thin at the end
      var a = n / 3 | 0; trailPath(ctx, cam, s.trail, 0, a + 2, fren ? 9 : 6, '#d6ffe2', al * (fren ? 0.8 : 0.5)); trailPath(ctx, cam, s.trail, a, 2 * a + 2, fren ? 5 : 3.5, '#7dff9a', al * (fren ? 0.7 : 0.45)); trailPath(ctx, cam, s.trail, 2 * a, n, fren ? 2.5 : 1.6, '#7dff9a', al * 0.4);
    }
    ctx.globalAlpha = al; glow(ctx, x, y + 6, fren ? 78 : 59, fren ? 0.17 : 0.12, '90,255,150'); // a wide pool of green light, bright even by day
    ctx.globalAlpha = al; glow(ctx, x, y, (fren ? 20 : 15) * sz + 6 * s.flash, fren ? 0.56 : 0.42, '90,255,150');
    ctx.globalAlpha = al; ctx.fillStyle = '#f2fff6'; ctx.beginPath(); ctx.ellipse(x, y, 5.5 * sz, 7 * sz, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(12,60,30,0.9)'; ctx.beginPath(); ctx.arc(x - 2, y - 1.5, 1.4, 0, TAU); ctx.arc(x + 2, y - 1.5, 1.4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(x, y + 2.5, 1.3, 1.9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#9bffb4'; ctx.lineWidth = 2; ctx.globalAlpha = al * 0.55; ctx.beginPath(); for (k = 0; k < 3; k++) { ctx.moveTo(x - 3 + k * 3, y + 5); ctx.quadraticCurveTo(x - 4 + k * 4 + Math.sin(t * 8 + k) * 3, y + 12, x - 2 + k * 2 + Math.sin(t * 6 + k * 2) * 4, y + 18); } ctx.stroke(); // wisp-tails, one path
    if (s.flash > 0.05) { ctx.globalAlpha = s.flash * al; ctx.strokeStyle = '#eafff0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8 + (1 - s.flash) * 26, 0, TAU); ctx.stroke(); }
  }
  TS.visualState = function () {
    return {
      souls: souls.map(function (s) { return { x:s.x,y:s.y,z:s.z,life:s.life,age:s.age,mode:s.mode,passive:s.passive,flash:s.flash,trail:s.trail }; }),
      circles: circles,
      slashes: slashes
    };
  };
  TS.draw = function (ctx, cam) {
    var remote = CC.Multiplayer?.spellView?.('TamedSouls');
    var paintedSouls = remote ? souls.concat(remote.data.souls) : souls;
    var paintedCircles = remote ? circles.concat(remote.data.circles) : circles;
    var paintedSlashes = remote ? slashes.concat(remote.data.slashes) : slashes;
    var ms = CC.Classes && CC.Classes.minions || [], frenzied = ms.filter(function (m) { return m.frenzy; });
    if (!paintedSouls.length && !paintedCircles.length && !paintedSlashes.length && !frenzied.length) return;
    var t = Date.now() / 1000, i, k;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'screen';
    for (i = 0; i < paintedCircles.length; i++) drawCircle(ctx, cam, paintedCircles[i], t);
    for (i = 0; i < frenzied.length; i++) { // a streak behind each frenzied skeleton
      var f = frenzied[i].frenzy, tr = f.trail, m = frenzied[i];
      for (k = tr.length - 1; k > 0; k--) { ctx.globalAlpha = (1 - k / tr.length) * 0.7; ctx.strokeStyle = '#e8f0cf'; ctx.lineWidth = 1 + 5 * (1 - k / tr.length); ctx.beginPath(); ctx.moveTo(tr[k].x - cam.x, tr[k].y - cam.y - 4); ctx.lineTo(tr[k - 1].x - cam.x, tr[k - 1].y - cam.y - 4); ctx.stroke(); }
      glow(ctx, m.x - cam.x, m.y - cam.y - 4, 18, 0.45, '230,245,200');
    }
    for (i = 0; i < paintedSlashes.length; i++) { // sword slashes: bright crescents
      var sl = paintedSlashes[i], u = 1 - sl.t / sl.max, sx = sl.x - cam.x, sy = sl.y - cam.y;
      ctx.globalAlpha = 1 - u; ctx.strokeStyle = '#f4ffe0'; ctx.lineWidth = 3 * (1 - u) + 1; ctx.beginPath(); ctx.arc(sx, sy, sl.r * (0.7 + 0.5 * u), sl.a - 1.1, sl.a + 1.1); ctx.stroke();
      ctx.strokeStyle = '#9bffb4'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, sl.r * (0.5 + 0.5 * u), sl.a - 0.9, sl.a + 0.9); ctx.stroke();
    }
    for (i = 0; i < paintedSouls.length; i++) drawSoul(ctx, cam, paintedSouls[i], t);
    ctx.restore();
  };

  // ride along with the spell-charge loop, like the other necromancer spell modules
  var shell = CC.SpellCharge;
  if (shell && shell.update && shell.draw) {
    var tick = shell.update, paint = shell.draw;
    shell.update = function (dt) { tick.apply(this, arguments); try { TS.update(dt); } catch (e) { if (root.console) console.error(e); } };
    shell.draw = function (ctx, cam) { paint.apply(this, arguments); try { TS.draw(ctx, cam); } catch (e) { if (root.console) console.error(e); } };
  }
})(typeof window !== 'undefined' ? window : globalThis);
