/* Emberdeep charge attacks: hold Space (or the ATK button) past a short tap window to charge, release to unleash.
 * A tap still performs the normal attack (the shell fires that on press). Each class has its own charge look and release:
 *   swordsman   Earthsplitter  - a travelling shockwave that hurls foes back and stuns them
 *   wizard      Meteor Call    - a telegraphed meteor drops on the nearest foe (or ahead) and explodes
 *   necromancer Bone Tide      - a draining nova that heals you and raises skeletons
 *   thief       Shadow Flurry  - lock one foe with a red circle; skill/perk upgrades chain to more
 * API (CC.Charge): update(dt, holding), draw(ctx, cam), cancel(), state. The shell calls update after Classes.update.
 * Uses only public APIs: CC.Classes.hitEnemy/status/heal/minions, CC.Enemies.list, CC.Dungeon.moveWithCollision, CC.fx.
 * Cost: 30% of max mana (min 12) paid on release, plus an 8s cooldown. Release before ARM seconds fizzles for free.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;
  var CC = root.CC = root.CC || {};

  var TAP = 0.22;   // seconds held before a press counts as charging (shorter = just the normal attack)
  var FULL = 1.1;   // seconds of charging for full power
  var ARM = 0.4;    // minimum charge time for the release to fire
  var COOLDOWN = 8;
  var st = { hold: 0, on: false, t: 0, cool: 0, coolMax: COOLDOWN, anim: 0, warned: false, flashed: false };
  var effects = [];
  var PI2 = Math.PI * 2;

  var NAMES = { swordsman: 'Earthsplitter', wizard: 'Meteor Call', necromancer: 'Bone Tide', thief: 'Shadow Flurry' };
  var COLORS = { swordsman: '#ff8a4a', wizard: '#8fd8ff', necromancer: '#7dff9a', thief: '#b9a6ff' };

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function fx() { return CC.fx || null; }
  function text(x, y, s, c, size) { var f = fx(); if (f && f.text) f.text(x, y, s, c, size); }
  function burst(x, y, c, n, sp) { var f = fx(); if (f && f.burst) f.burst(x, y, c, n, sp); }
  function shake(v) { var f = fx(); if (f && f.shake) f.shake(v); }
  function player() {
    var s = CC.state, p = s && s.player;
    return p && p.isHero && p.stats && s.mode === 'dungeon' ? p : null;
  }
  function foes() { var l = CC.Enemies && CC.Enemies.list; return Array.isArray(l) ? l : []; }
  function alive(e) { return !!e && e.hp > 0 && !e.dead; }
  function cost(p) { return Math.max(12, Math.round(p.maxMana * 0.3)); }
  function hit(e, dmg, type) { return CC.Classes && CC.Classes.hitEnemy ? CC.Classes.hitEnemy(e, dmg, type) : 0; }
  function status(e, k, t, m) { if (CC.Classes && CC.Classes.status) CC.Classes.status(e, k, t, m); }

  function move(e, dx, dy) {
    var D = CC.Dungeon;
    if (D && typeof D.moveWithCollision === 'function') { try { D.moveWithCollision(e, dx, dy); return; } catch (err) { /* fall through */ } }
    e.x += dx; e.y += dy;
  }
  function knock(e, fx0, fy0, dist) {
    var dx = e.x - fx0, dy = e.y - fy0, l = Math.sqrt(dx * dx + dy * dy) || 1;
    move(e, dx / l * dist, dy / l * dist);
  }
  function nearest(x, y, range) {
    var best = null, bd = range * range, l = foes();
    for (var i = 0; i < l.length; i++) {
      var e = l[i]; if (!alive(e)) continue;
      var dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
      if (d <= bd) { bd = d; best = e; }
    }
    return best;
  }
  function aim(p) {
    var t = CC.Classes && CC.Classes.autoTarget ? CC.Classes.autoTarget(p, 170) : nearest(p.x, p.y, 170), dx, dy;
    if (t) { dx = t.x - p.x; dy = t.y - p.y; }
    else if (CC.Difficulty && !CC.Difficulty.autoAim()) { var ma = spearAim(p); dx = ma.x; dy = ma.y; } // HARD: no auto-aim
    else { dx = p.aimX || p.face || 1; dy = p.aimY || 0; }
    var l = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: dx / l, y: dy / l, target: t };
  }

  /* ---------- release effects ---------- */
  function ccls(p) { return p.testChargeCls || p.classId; } // test mode can borrow another class's charge attack
  function skillIndex(p) { if (p.testChargeCls) return p.chargeSel | 0; return CC.SkillTree && CC.SkillTree.chargeSelected ? CC.SkillTree.chargeSelected(p) : 0; }
  function skillName(p) { var l = CC.SkillTree && CC.SkillTree.chargeSkills(ccls(p)); var i = skillIndex(p); return l && l[i] ? l[i].name : NAMES[ccls(p)]; }
  function within(p, r) { return foes().filter(function (f) { return alive(f) && Math.hypot(f.x - p.x, f.y - p.y) <= r + (f.r || 8); }); }
  function flurryCap(p) {
    var cutthroat = CC.SkillTree && CC.SkillTree.rank ? CC.SkillTree.rank(p, 'm_cutthroat') : 0;
    return Math.min(5, 1 + cutthroat + (p.flags && p.flags.shadowchain ? 2 : 0));
  }
  // Keep a stable marked target throughout the hold, reacquiring only dead/out-of-range foes.
  // The release uses this same list, rather than unexpectedly picking a different enemy.
  function flurryTargets(p) {
    var pool = within(p, 150).filter(function (e) { return !e.airborne && !e.collapsed; });
    pool.sort(function (a, b) {
      var da = Math.hypot(a.x - p.x, a.y - p.y), db = Math.hypot(b.x - p.x, b.y - p.y);
      return da - db;
    });
    var cap = flurryCap(p), selected = [], prior = st.targets || [];
    for (var i = 0; i < prior.length; i++) if (selected.length < cap && pool.indexOf(prior[i]) >= 0 && selected.indexOf(prior[i]) < 0) selected.push(prior[i]);
    for (var j = 0; j < pool.length && selected.length < cap; j++) if (selected.indexOf(pool[j]) < 0) selected.push(pool[j]);
    st.targets = selected;
    return selected;
  }
  function later(t, fn) { effects.push({ kind: 'later', t: t, max: t, fn: fn, x: 0, y: 0 }); }
  function ring(x, y, rad, col, t) { effects.push({ kind: 'ring', x: x, y: y, rad: rad, col: col, t: t, max: t }); }
  function beam(x, y, x2, y2, col, t) { effects.push({ kind: 'beam', x: x, y: y, x2: x2, y2: y2, col: col, t: t, max: t }); }

  // The charge attacks unlocked at levels 10, 20 and 30 (CC.SkillTree.CHARGE, index 1-3); index 0 is each class's original attack in release().
  function releaseSkill(p, cls, idx, pow, a, scale) {
    var dmg = p.stats.dmg, i, l, e;
    if (cls === 'swordsman') {
      if (idx === 1) { // Blade Storm: three spinning cuts around the hero
        for (i = 0; i < 3; i++) (function (n) {
          later(0.14 * n, function () {
            within(p, 62).forEach(function (f) { hit(f, dmg * 1.7 * scale, 'slash'); knock(f, p.x, p.y, 6); });
            if (CC.Vfx) CC.Vfx.spawn('bladeStorm', p.x, p.y, 62, {}); else ring(p.x, p.y, 62, '#ffffff', 0.25);
            burst(p.x, p.y, '#ffd36b', 14, 130); shake(3);
          });
        })(i);
      } else if (idx === 2) { // Dragon Rush: a long cutting dash
        var len = 130 + 40 * pow, steps = 10, hitList = [], sx = p.x, sy = p.y;
        p.iframes = Math.max(p.iframes || 0, 0.5);
        for (i = 0; i < steps; i++) {
          move(p, a.x * len / steps, a.y * len / steps);
          within(p, 14).forEach(function (f) { if (hitList.indexOf(f) < 0) { hitList.push(f); hit(f, dmg * 4.5 * scale, 'slash'); burst(f.x, f.y, '#ffd36b', 10, 120); } });
        }
        if (CC.Vfx) CC.Vfx.spawn('rush', sx, sy, 0, { x2: p.x, y2: p.y }); else beam(sx, sy, p.x, p.y, '#ffffff', 0.4);
        shake(6);
      } else { // Sky Cleaver: three huge shockwaves
        [-0.5, 0, 0.5].forEach(function (off) {
          var ca = Math.atan2(a.y, a.x) + off;
          effects.push({ kind: 'wave', x: p.x, y: p.y, dx: Math.cos(ca), dy: Math.sin(ca), run: 0, range: 240 + 80 * pow, w: 26, dmg: dmg * 4.2 * scale, hit: [], trail: [] });
        });
        shake(9); burst(p.x, p.y, '#ff8a4a', 30, 160); ring(p.x, p.y, 50, '#ffd0a0', 0.4);
        if (CC.Vfx) [-0.5, 0, 0.5].forEach(function (off) { CC.Vfx.spawn('earthSpikes', p.x, p.y, 240 + 80 * pow, { a: Math.atan2(a.y, a.x) + off }); });
      }
    } else if (cls === 'wizard') {
      if (idx === 1) { // Lightning Spear: a bolt shaped into a spear. It drives INTO the first foe in line and stays there, shocking and wounding for 4 s (a pulse every second);
        // the part of the shaft that sticks out the far side also skewers any foe standing along its length, and every pulse splashes the foes around the spear.
        a = spearAim(p); var SL = (96 + 24 * pow) * 0.7, hitE = null, hd = 1e9, list = foes(), RANGE = 330; // 30% shorter than before
        for (i = 0; i < list.length; i++) { var f0 = list[i]; if (!alive(f0)) continue; var rx = f0.x - p.x, ry = f0.y - p.y, along = rx * a.x + ry * a.y, perp = Math.abs(rx * a.y - ry * a.x); if (along > 0 && along < RANGE && perp <= (f0.r || 8) + 8 && along < hd) { hd = along; hitE = f0; } }
        var fl = fx(); if (fl && fl.flash) fl.flash('#ffe27a', 0.1); // the flash of light on release
        burst(p.x + a.x * 10, p.y - 4 + a.y * 10, '#ffe27a', 10, 130); shake(4);
        var sp0 = { x: p.x + a.x * 10, y: p.y - 4 + a.y * 10 };
        if (hitE) effects.push({ kind: 'lspear', x: hitE.x, y: hitE.y, a: Math.atan2(a.y, a.x), len: SL, ref: hitE, t: (CC.Legendary && CC.Legendary.has('vael') ? 8 : 4), max: (CC.Legendary && CC.Legendary.has('vael') ? 8 : 4), pulse: 0, dmg: dmg * 1.8 * scale, flash: 1, seed: Math.random() * 100, sx: sp0.x, sy: sp0.y, fly: 0.13, flyMax: 0.13, born: 0 });
        else effects.push({ kind: 'lspear', miss: true, x: p.x + a.x * RANGE, y: p.y - 4 + a.y * RANGE, a: Math.atan2(a.y, a.x), len: SL, ref: null, t: 0.3, max: 0.3, pulse: 9, dmg: 0, flash: 0, seed: Math.random() * 100, sx: sp0.x, sy: sp0.y, fly: 0.13, flyMax: 0.13 });
      } else if (idx === 2) { // Blizzard: cast OUT and away (aim it like the other ranged charge spells); a storm that rages for about 3.6 s
        var bp = blizzPoint(p), bx = bp.x, by = bp.y, glac = !!(CC.Legendary && CC.Legendary.has('glacier')), brad = (BLIZ_R + 20 * pow) * (glac ? 1.3 : 1), rolled = [];
        if (CC.Vfx) CC.Vfx.spawn('blizzard', bx, by, brad, { life: glac ? 5.7 : 3.8 }); else ring(bx, by, brad, '#9fe3ff', 0.7);
        var inStorm = function () { return foes().filter(function (f) { return alive(f) && Math.hypot(f.x - bx, f.y - by) <= brad + (f.r || 8); }); };
        for (i = 0; i < (glac ? 12 : 8); i++) (function (k) { // eight freezing pulses (twelve with Glacier's Heart)
          later(0.45 * k, function () {
            inStorm().forEach(function (f) {
              hit(f, dmg * 0.45 * scale, 'frost'); status(f, 'slow', 3, 0.4);
              if (CC.Frost && rolled.indexOf(f) < 0) { rolled.push(f); CC.Frost.freezeRoll(f, 0.1); } // one 1-in-10 chance per target to freeze (never bosses)
            });
            burst(bx, by, '#cfefff', 14, 150);
          });
        })(i);
        for (i = 0; i < (glac ? 8 : 5); i++) (function (k) { // and glacial spikes crash onto foes in the storm
          later(0.5 + 0.7 * k, function () {
            var pool = inStorm(); pool.sort(function () { return Math.random() - 0.5; });
            pool.slice(0, 3).forEach(function (f) { hit(f, dmg * 0.8 * scale, 'frost'); burst(f.x, f.y, '#e8fbff', 10, 140); if (CC.Frost) CC.Frost.coldProc(f); });
            shake(2);
          });
        })(i);
        shake(5);
      } else { // Meteor Storm
        var tg = foes().filter(function (f) { return alive(f) && Math.hypot(f.x - p.x, f.y - p.y) <= 200; });
        for (i = 0; i < 5; i++) (function (k) {
          later(0.22 * k, function () {
            var f = tg.length ? tg[k % tg.length] : null, live = f && alive(f);
            var tx = live ? f.x : p.x + a.x * (50 + k * 20) + rnd(-30, 30), ty = live ? f.y : p.y + a.y * (50 + k * 20) + rnd(-30, 30);
            effects.push({ kind: 'meteor', x: tx, y: ty, t: 0.6, max: 0.6, rad: 52, dmg: dmg * 3 * scale });
          });
        })(i);
      }
    } else if (cls === 'necromancer') {
      if (idx === 1 && CC.SoulSpear) { // Soul Spear (soulspear.js): a thrown spear through up to three foes, wisps tying them together, 4 s of draining, souls from those who die impaled
        CC.SoulSpear.cast(p, spearAim(p), scale);
      } else if (idx === 1) { // fallback: a piercing drain along a line
        var healed = 0, reach = 190 + 40 * pow;
        if (CC.Vfx) CC.Vfx.spawn('soulSpear', p.x, p.y, 0, { x2: p.x + a.x * reach, y2: p.y + a.y * reach }); else beam(p.x, p.y, p.x + a.x * reach, p.y + a.y * reach, '#7dff9a', 0.45);
        foes().forEach(function (f) {
          if (!alive(f)) return;
          var px = f.x - p.x, py = f.y - p.y, along = px * a.x + py * a.y, off = Math.abs(px * -a.y + py * a.x);
          if (along > 0 && along < reach && off < 18 + (f.r || 8)) {
            hit(f, dmg * 4.5 * scale, 'drain');
            if (healed < 5) { healed++; if (CC.Classes.heal) CC.Classes.heal(p, p.maxHp * 0.025); }
            burst(f.x, f.y, '#7dff9a', 8, 100);
          }
        });
        shake(4);
      } else if (idx === 2) { // Plague Nova
        var pr = 120 + 30 * pow; if (CC.Vfx) CC.Vfx.spawn('plagueNova', p.x, p.y, pr, {}); else ring(p.x, p.y, pr, '#9acd32', 0.7);
        within(p, pr).forEach(function (f) { hit(f, dmg * 4 * scale, 'poison'); status(f, 'slow', 3.5, 0.55); burst(f.x, f.y, '#9acd32', 8, 90); });
        shake(5);
      } else { // Army of the Dead
        var mm = CC.Classes.minions, cap = 9;
        for (i = 0; i < 4 && mm && mm.length < cap; i++) {
          var ang = rnd(0, 6.28), hp = 40 + p.level * 4;
          mm.push({ x: p.x + Math.cos(ang) * 24, y: p.y + Math.sin(ang) * 24, r: 6, hp: hp, maxHp: hp, life: 18, dmg: 5 + dmg * 0.54, atkCd: 0, anim: rnd(0, 6), face: 1, spawn: 0.35 });
        }
        within(p, 90).forEach(function (f) { hit(f, dmg * 2.0 * scale, 'drain'); status(f, 'stun', 0.8); });
        if (CC.Vfx) { CC.Vfx.spawn('boneNova', p.x, p.y, 90, {}); for (i = 0; i < 4; i++) CC.Vfx.spawn('raise', p.x + Math.cos(i * 1.57 + 0.7) * 30, p.y + Math.sin(i * 1.57 + 0.7) * 22, 16, { local: true }); }
        else { ring(p.x, p.y, 90, '#7dff9a', 0.6); burst(p.x, p.y, '#7dff9a', 30, 150); }
        shake(8);
      }
    } else { // thief
      if (idx === 1) { // Venom Burst
        if (CC.Vfx) CC.Vfx.spawn('venom', p.x, p.y, 80, {}); else ring(p.x, p.y, 80, '#7dff5a', 0.6);
        within(p, 80).forEach(function (f) { hit(f, dmg * 4 * scale, 'poison'); status(f, 'slow', 3, 0.5); burst(f.x, f.y, '#7dff5a', 8, 90); });
        shake(3);
      } else if (idx === 2) { // Phantom Blades: up to five foes, two strikes each
        l = foes().filter(function (f) { return alive(f) && Math.hypot(f.x - p.x, f.y - p.y) <= 160; })
          .sort(function (u, v) { return Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y); }).slice(0, 5);
        p.iframes = Math.max(p.iframes || 0, 1.0); p.ambushT = 2;
        l.forEach(function (f, n) {
          later(0.12 * n, function () {
            if (!alive(f)) return;
            var fx0 = p.x, fy0 = p.y, ddx = f.x - p.x, ddy = f.y - p.y, d = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
            move(p, ddx / d * Math.max(0, d - 12), ddy / d * Math.max(0, d - 12)); if (CC.Vfx) CC.Vfx.spawn('slash', fx0, fy0, 0, { x2: p.x, y2: p.y }); else beam(fx0, fy0, p.x, p.y, '#d8ccff', 0.3);
            hit(f, dmg * 2 * scale, 'shadow'); if (alive(f)) hit(f, dmg * 2 * scale, 'shadow');
            burst(f.x, f.y, '#b9a6ff', 10, 110);
          });
        });
        shake(3);
      } else { // Deathmark
        l = within(p, 210); p.iframes = Math.max(p.iframes || 0, 0.8);
        l.forEach(function (f) { if (CC.Vfx) CC.Vfx.spawn('mark', f.x, f.y, 14, { life: 1.0 }); else ring(f.x, f.y, 14, '#ff5a6a', 1.0); });
        later(1.0, function () { l.forEach(function (f) { if (!alive(f)) return; hit(f, dmg * 7 * scale, 'shadow'); burst(f.x, f.y, '#ff5a6a', 16, 140); }); shake(8); });
      }
    }
  }

  function release(p, pow) {
    var cls = ccls(p), dmg = p.stats.dmg, a = aim(p), i, e, l;
    var scale = 0.6 + 0.6 * pow; // a partial charge is weaker, a full one hits hardest
    var sidx = skillIndex(p);
    if (sidx > 0) {
      releaseSkill(p, cls, sidx, pow, a, scale);
      text(p.x, p.y - 26, skillName(p) + (pow >= 0.99 ? '!' : ''), COLORS[cls] || '#fff', pow >= 0.99 ? 13 : 10);
      return;
    }
    if (cls === 'swordsman') {
      effects.push({ kind: 'wave', x: p.x, y: p.y, dx: a.x, dy: a.y, run: 0, range: 190 + 90 * pow, w: 20 + 10 * pow,
        dmg: dmg * 3.2 * scale, hit: [], trail: [] });
      shake(5); burst(p.x, p.y, '#ff8a4a', 14, 120);
      if (CC.Vfx) CC.Vfx.spawn('earthSpikes', p.x, p.y, 190 + 90 * pow, { a: Math.atan2(a.y, a.x) });
    } else if (cls === 'wizard') {
      var tx = a.target ? a.target.x : p.x + a.x * 90, ty = a.target ? a.target.y : p.y + a.y * 90;
      effects.push({ kind: 'meteor', x: tx, y: ty, t: 0.7, max: 0.7, rad: 48 + 22 * pow, dmg: dmg * 4 * scale });
    } else if (cls === 'necromancer') {
      var rad = 70 + 30 * pow, healed = 0;
      l = foes();
      for (i = 0; i < l.length; i++) {
        e = l[i]; if (!alive(e)) continue;
        var dx = e.x - p.x, dy = e.y - p.y;
        if (dx * dx + dy * dy > (rad + (e.r || 8)) * (rad + (e.r || 8))) continue;
        hit(e, dmg * 1.85 * scale, 'drain');
        if (healed < 4) { healed++; if (CC.Classes.heal) CC.Classes.heal(p, p.maxHp * 0.025); }
      }
      var n = 1 + Math.round(2 * pow), mm = CC.Classes.minions;
      for (i = 0; i < n && mm && mm.length < 8; i++) {
        var ang = rnd(0, 6.28), hp = 30 + p.level * 3;
        mm.push({ x: p.x + Math.cos(ang) * 20, y: p.y + Math.sin(ang) * 20, r: 6, hp: hp, maxHp: hp, life: 18,
          dmg: 5 + dmg * 0.44, atkCd: 0, anim: rnd(0, 6), face: 1, spawn: 0.35 });
      }
      if (CC.Vfx) CC.Vfx.spawn('boneNova', p.x, p.y, rad, {}); else effects.push({ kind: 'nova', x: p.x, y: p.y, t: 0.55, max: 0.55, rad: rad });
      shake(4); burst(p.x, p.y, '#7dff9a', 22, 130);
    } else { // thief: one marked foe by default; explicit upgrades increase the chain
      var targets = flurryTargets(p).slice();
      p.iframes = Math.max(p.iframes || 0, 0.7);
      p.ambushT = 2; // the first strike is a guaranteed backstab crit
      for (i = 0; i < targets.length; i++) {
        e = targets[i];
        var fx0 = p.x, fy0 = p.y;
        var ddx = e.x - p.x, ddy = e.y - p.y, d = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
        move(p, ddx / d * Math.max(0, d - 12), ddy / d * Math.max(0, d - 12));
        if (CC.Vfx) CC.Vfx.spawn('slash', fx0, fy0, 0, { x2: p.x, y2: p.y, col:'#ff5164' }); else effects.push({ kind: 'slash', x: fx0, y: fy0, x2: p.x, y2: p.y, t: 0.35 + 0.08 * i, max: 0.35 + 0.08 * i });
        // Two real, fast knife projectiles spring out of the landing position.
        // They do not repeat the full backstab's damage or consume extra mana.
        if(CC.Classes && CC.Classes._h && CC.Classes._h.shoot){
          var ka=Math.atan2(e.y-p.y,e.x-p.x);
          CC.Classes._h.shoot(p,ka-.16,420,.32,.34*scale,4,'shard','knife','#ff6474');
          CC.Classes._h.shoot(p,ka+.16,420,.32,.34*scale,4,'shard','knife','#ff6474');
        }
        hit(e, dmg * 1.8 * scale, 'shadow');
        burst(e.x, e.y, '#ff5164', 11, 115);
      }
      shake(3);
    }
    text(p.x, p.y - 26, NAMES[cls] + (pow >= 0.99 ? '!' : ''), COLORS[cls] || '#fff', pow >= 0.99 ? 13 : 10);
  }

  function aimDrag(x, y) { st.aimDrag = x === null || x === undefined ? null : { x: x, y: y }; } // touch: the thumb on the ATK button is dragged to turn the arrow (independent of the movement stick)
  function aimWorld(x, y) { st.aimW = { x: x, y: y, t: Date.now() }; } // PC: the mouse cursor in the world
  function spearAim(p) { // the spear goes where YOU aim, never where you walk: the ATK thumb drag, else the mouse, else the last aim
    if (st.aimDrag) return st.aimDrag;
    if (st.aimW && Date.now() - st.aimW.t < 8000) { var mx = st.aimW.x - p.x, my = st.aimW.y - p.y, ml = Math.sqrt(mx * mx + my * my); if (ml > 8) return { x: mx / ml, y: my / ml }; }
    var dx = Number.isFinite(p.aimX) ? p.aimX : (CC.input && CC.input.aimX) || p.face || 1, dy = Number.isFinite(p.aimY) ? p.aimY : (CC.input && CC.input.aimY) || 0, l = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: dx / l, y: dy / l };
  }
  function isSpear(p) { return ccls(p) === 'wizard' && skillIndex(p) === 1; }
  function isBlizzard(p) { return ccls(p) === 'wizard' && skillIndex(p) === 2; }
  var BLIZ_R = 118, BLIZ_RANGE = 200;
  function blizzPoint(p) { // where the storm lands: out along your aim, pulled back in if a wall is in the way
    var a = spearAim(p), D = CC.Dungeon, d = BLIZ_RANGE, x = p.x + a.x * d, y = p.y + a.y * d;
    for (var k = 0; k < 8 && D && typeof D.isSolid === 'function' && D.isSolid(x, y); k++) { d -= 22; x = p.x + a.x * d; y = p.y + a.y * d; }
    return { x: x, y: y };
  }
  function ready(p) {
    if (ccls(p) !== 'thief') return true;
    return skillIndex(p) === 0 ? flurryTargets(p).length > 0 : within(p, 150).length > 0;
  }

  /* ---------- the Lightning Spear's sprite sheet (assets/fx/lightning_spear.png: 5 x 2 frames of 300 px) ----------
     frame 0 is the spear lodged in a foe; frames 8 and 9 flicker while it flies; frame 7 is the starburst of the final blast. Each frame carries the spear's tip and its own angle. */
  var LSM = [{x:0,y:0,tip:[253,74],ang:-0.63,len:264.8},{x:300,y:0,tip:[266,73],ang:-0.599,len:278.5},{x:600,y:0,tip:[274,70],ang:-0.596,len:300.9},{x:900,y:0,tip:[284,53],ang:-0.601,len:330.9},{x:1200,y:0,tip:[288,44],ang:-0.615,len:345.1},{x:0,y:300,tip:[299,76],ang:-0.476,len:320.7},{x:300,y:300,tip:[299,43],ang:-0.542,len:349},{x:600,y:300,tip:[299,75],ang:-0.443,len:331,burst:[258,100]},{x:900,y:300,tip:[288,93],ang:-0.39,len:308.1},{x:1200,y:300,tip:[278,98],ang:-0.392,len:293.2}];
  var LSI = { img: null, ok: false };
  try { var lsImg = new Image(); lsImg.onload = function () { LSI.ok = true; }; lsImg.src = 'assets/fx/lightning_spear.png'; LSI.img = lsImg; } catch (err) { /* sprites are optional: a drawn bolt is the fallback */ }
  // draw frame i with its tip at (tx,ty), turned to point along ang, scaled so its spear length becomes `length` pixels
  function lsDraw(ctx, i, tx, ty, ang, length, alpha) {
    var m = LSM[i], sc = length / m.len; ctx.save(); ctx.translate(tx, ty); ctx.rotate(ang - m.ang); ctx.scale(sc, sc); ctx.globalAlpha = alpha;
    ctx.drawImage(LSI.img, m.x, m.y, 300, 300, -m.tip[0], -m.tip[1], 300, 300); ctx.restore();
  }
  function lsBurst(ctx, cx, cy, ang, size, alpha) { // the starburst frame, centred on its glowing heart
    var m = LSM[7], sc = size / 300; ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang - m.ang); ctx.scale(sc, sc); ctx.globalAlpha = alpha;
    ctx.drawImage(LSI.img, m.x, m.y, 300, 300, -m.burst[0], -m.burst[1], 300, 300); ctx.restore();
  }

  function spearSeg(f) { return { x0: f.x, y0: f.y, x1: f.x + Math.cos(f.a) * f.len, y1: f.y + Math.sin(f.a) * f.len }; }
  function distSeg(px, py, g) { var dx = g.x1 - g.x0, dy = g.y1 - g.y0, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - g.x0) * dx + (py - g.y0) * dy) / l2)); return Math.hypot(px - (g.x0 + dx * t), py - (g.y0 + dy * t)); }
  // Everything the spear is stuck in is held fast (it cannot move) until the spell is over. Bosses and the Patchwork Horror shrug it off.
  function immune(e) { return !!(e.boss || e.miniBoss || e.stitched); }
  function pin(f, e) { if (immune(e) || e._pinnedBy) return; e._pinnedBy = f; (f.pins = f.pins || []).push({ e: e, x: e.x, y: e.y, spd: e.spd }); e.spd = 0; }
  function holdPins(f) { if (!f.pins) return; for (var i = 0; i < f.pins.length; i++) { var q = f.pins[i]; if (alive(q.e)) { q.e.x = q.x; q.e.y = q.y; q.e.spd = 0; } } }
  function unpin(f) { if (!f.pins) return; for (var i = 0; i < f.pins.length; i++) { var q = f.pins[i]; if (q.e._pinnedBy === f) { q.e._pinnedBy = null; if (alive(q.e)) q.e.spd = q.spd; } } f.pins = null; }
  // death by electrocution: the body flickers to a shaking, X-rayed skeleton in a storm of arcs, then the bones come apart and fall, still crackling
  function zapDeath(e, x, y, col, r) {
    if (e.boss) return; e._finisher = true; // the corpse is drawn by this effect instead
    effects.push({ kind: 'zapdeath', x: x, y: y, col: col, r: r, t: 2.0, max: 2.0, seed: Math.random() * 100 });
    if (CC.Audio) { CC.Audio.fx('zap', { x: x, y: y, vol: 1, gap: 0 }); CC.Audio.fx('crunch', { x: x, y: y, vol: 0.5, gap: 0, delay: 1.0 }); }
  }
  function spearPulse(f) { // damage and wound everything the spear runs through; splash the rest nearby
    var g = spearSeg(f), l = foes(), i, e, pierced = [];
    for (i = 0; i < l.length; i++) {
      e = l[i]; if (!alive(e)) continue; var along = (e.x - g.x0) * Math.cos(f.a) + (e.y - g.y0) * Math.sin(f.a), perp = Math.abs((e.x - g.x0) * Math.sin(f.a) - (e.y - g.y0) * Math.cos(f.a));
      if (e === f.ref || (along > -(e.r || 8) && along < f.len + (e.r || 8) && perp <= (e.r || 8) + 8)) pierced.push(e);
    }
    for (i = 0; i < pierced.length; i++) pin(f, pierced[i]);
    for (i = 0; i < pierced.length; i++) {
      e = pierced[i]; var zx = e.x, zy = e.y, zc = e.color || '#7a2a2a', zr = e.r || 9; hit(e, f.dmg, 'arcane'); if (!alive(e)) { zapDeath(e, zx, zy, zc, zr); continue; } if (alive(e) && CC.Wounds && CC.Wounds.apply) CC.Wounds.apply(e, { dur: 2.2, dps: Math.max(1, f.dmg * 0.12), src: f }); burst(e.x, e.y, '#ffe27a', 9, 110);
    }
    for (i = 0; i < l.length; i++) { e = l[i]; if (!alive(e) || pierced.indexOf(e) >= 0) continue; if (distSeg(e.x, e.y, g) <= 56 + (e.r || 8)) { var sx0 = e.x, sy0 = e.y, sc0 = e.color || '#7a2a2a', sr0 = e.r || 9; hit(e, f.dmg * 0.5, 'arcane'); if (!alive(e)) zapDeath(e, sx0, sy0, sc0, sr0); else burst(e.x, e.y, '#ffe27a', 5, 80); } }
    f.flash = 1; shake(3); if (CC.Audio) { CC.Audio.fx('zap', { x: f.x, y: f.y, vol: 0.9, gap: 0 }); CC.Audio.fx('plasma' + (1 + Math.floor(Math.random() * 3)), { x: f.x, y: f.y, vol: 0.6, gap: 0 }); }
  }

  // After the last pulse the spear bursts: everything it ran through takes a heavy final hit, nearby foes a lighter one. A foe killed by the blast is blown apart into
  // electrified pieces that fly far out in every direction.
  function spearExplode(f) {
    var g = spearSeg(f), l = foes(), i, e, mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2, victims = [];
    for (i = 0; i < l.length; i++) {
      e = l[i]; if (!alive(e)) continue; var along = (e.x - g.x0) * Math.cos(f.a) + (e.y - g.y0) * Math.sin(f.a), perp = Math.abs((e.x - g.x0) * Math.sin(f.a) - (e.y - g.y0) * Math.cos(f.a)), dist = distSeg(e.x, e.y, g);
      if (e === f.ref || (along > -(e.r || 8) && along < f.len + (e.r || 8) && perp <= (e.r || 8) + 8)) victims.push([e, 1.2]); else if (dist <= 70 + (e.r || 8)) victims.push([e, 0.6]);
    }
    for (i = 0; i < victims.length; i++) { e = victims[i][0]; var ex = e.x, ey = e.y, col = e.color || '#7a2a2a', er = e.r || 9; hit(e, f.dmg * victims[i][1], 'arcane'); if (!alive(e)) gibs(ex, ey, col, er, Math.atan2(ey - my, ex - mx)); else knock(e, mx, my, 12); }
    shake(8); if (CC.Audio) { CC.Audio.play('explosion', { x: mx, y: my, vol: 0.7, gap: 0 }); CC.Audio.fx('zap', { x: mx, y: my, vol: 1, gap: 0 }); CC.Audio.fx('crunch', { x: mx, y: my, vol: 0.6, gap: 0 }); }
    var fl = fx(); if (fl && fl.flash) fl.flash('#fff2a0', 0.1); burst(mx, my, '#ffe27a', 22, 200);
  }
  function gibs(x, y, col, r, baseAng) { // body parts, electrified, thrown far in all directions
    var n = 9 + Math.floor(Math.random() * 3), k;
    for (k = 0; k < n; k++) {
      var a = Math.random() * 6.2832, sp = 170 + Math.random() * 260, kind = k % 4 === 3 ? 'bone' : k % 4 === 2 ? 'limb' : 'chunk';
      effects.push({ kind: 'gib', x: x + Math.cos(a) * 3, y: y + Math.sin(a) * 3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.8, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 16, size: Math.max(3, r * (0.28 + Math.random() * 0.32)), col: kind === 'bone' ? '#e4dcc0' : (k % 3 === 0 ? '#8a1018' : col), gk: kind, t: 1.25, max: 1.25, seed: Math.random() * 50 });
    }
    burst(x, y, '#8a1018', 14, 170);
  }

  /* ---------- update ---------- */
  function updateEffects(dt) {
    for (var k = effects.length - 1; k >= 0; k--) {
      var f = effects[k], i, l, e;
      if (f.kind === 'wave') {
        var step = 330 * dt;
        f.run += step; f.x += f.dx * step; f.y += f.dy * step;
        f.trail.push({ x: f.x, y: f.y, a: 1 }); if (f.trail.length > 14) f.trail.shift();
        if (CC.Vfx) { // dust and flying rock behind the shockwave
          CC.Vfx.emit({ kind: 'smoke', x: f.x, y: f.y + 4, vx: rnd(-12, 12), vy: rnd(-20, -5), life: 0.5, size: 5, grow: 9, col: '#8a7355', alpha: 0.7 });
          if (Math.random() < 0.5) CC.Vfx.emit({ kind: 'dot', x: f.x, y: f.y, vx: rnd(-40, 40), vy: -rnd(60, 130), ay: 480, life: 0.5, size: rnd(1.4, 2.6), col: '#7a5a3a' });
        }
        l = foes();
        for (i = 0; i < l.length; i++) {
          e = l[i];
          if (!alive(e) || f.hit.indexOf(e) >= 0) continue;
          var dx = e.x - f.x, dy = e.y - f.y;
          if (dx * dx + dy * dy > (f.w + (e.r || 8)) * (f.w + (e.r || 8))) continue;
          f.hit.push(e);
          hit(e, f.dmg, 'physical');
          if (alive(e)) { knock(e, f.x - f.dx * 10, f.y - f.dy * 10, 16); status(e, 'stun', 0.7); }
          burst(e.x, e.y, '#ffb070', 8, 100);
        }
        if (f.run >= f.range) effects.splice(k, 1);
      } else if (f.kind === 'lspear') {
        if (f.fly > 0) { f.fly -= dt; f.born += dt; if (alive(f.ref)) { f.x = f.ref.x; f.y = f.ref.y; } } // the bolt streaks out from the wizard
        else {
          f.t -= dt; f.flash = Math.max(0, f.flash - dt * 3.2); holdPins(f); if (alive(f.ref)) { f.x = f.ref.x; f.y = f.ref.y; }
          var el = f.max - f.t; while (f.pulse < 4 && el >= f.pulse) { spearPulse(f); f.pulse++; }
        }
        if (f.miss) { if (f.t <= 0 && !(f.fly > 0)) effects.splice(k, 1); }
        else if (f.t <= 0 && !f.exploded) { f.exploded = true; f.ex = 0.65; spearExplode(f); } // the blast after the last pulse
        else if (f.exploded) { f.ex -= dt; holdPins(f); if (f.ex <= 0) { unpin(f); effects.splice(k, 1); } }
      } else if (f.kind === 'zapdeath') {
        f.t -= dt; if (f.t <= 0) effects.splice(k, 1);
      } else if (f.kind === 'gib') {
        f.t -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= Math.pow(0.5, dt * 1.6); f.vy *= Math.pow(0.5, dt * 1.6); f.rot += f.vr * dt; if (f.t <= 0) effects.splice(k, 1);
      } else if (f.kind === 'later') {
        f.t -= dt;
        if (f.t <= 0) { effects.splice(k, 1); try { f.fn(); } catch (err) { /* a skill step never breaks the loop */ } }
      } else if (f.kind === 'meteor') {
        f.t -= dt;
        if (f.t <= 0) {
          l = foes();
          for (i = 0; i < l.length; i++) {
            e = l[i]; if (!alive(e)) continue;
            var ex = e.x - f.x, ey = e.y - f.y;
            if (ex * ex + ey * ey > (f.rad + (e.r || 8)) * (f.rad + (e.r || 8))) continue;
            hit(e, f.dmg, 'fire'); status(e, 'stun', 0.5);
          }
          burst(f.x, f.y, '#ffb04a', 30, 170); shake(8);
          if (CC.Vfx) { CC.Vfx.spawn('meteorBoom', f.x, f.y, f.rad, {}); effects.splice(k, 1); }
          else effects[k] = { kind: 'boom', x: f.x, y: f.y, t: 0.4, max: 0.4, rad: f.rad };
        }
      } else {
        f.t -= dt;
        if (f.t <= 0) effects.splice(k, 1);
      }
    }
  }

  function update(dt, holding) {
    var p = player();
    st.anim += dt;
    st.cool = Math.max(0, st.cool - dt);
    updateEffects(dt);
    if (CC.SoulSpear) CC.SoulSpear.update(dt);
    if (!p || p.hp <= 0) { cancel(); return; }
    if (holding) {
      if (!st.on) {
        st.hold += dt;
        if (st.hold >= TAP) {
          if (st.cool > 0 || p.mana < cost(p)) {
            if (!st.warned) {
              st.warned = true;
              text(p.x, p.y - 22, st.cool > 0 ? 'Charge ' + st.cool.toFixed(1) + 's' : 'No mana', '#9aa8c8', 9);
            }
          } else { st.on = true; st.t = 0; st.targets = []; st.flashed = false; if (CC.Audio) CC.Audio.chargeStart(false, 0.6); } // the main attack's charge-up is 40% quieter
        }
      } else {
        st.t = Math.min(FULL, st.t + dt);
        if (ccls(p) === 'thief' && skillIndex(p) === 0) flurryTargets(p);
        if (CC.Audio) CC.Audio.chargeSet(st.t / FULL);
        if (st.t >= FULL && !st.flashed) { st.flashed = true; burst(p.x, p.y, COLORS[p.classId] || '#fff', 16, 110); shake(2); }
      }
    } else {
      if (st.on) {
        if (st.t < ARM) text(p.x, p.y - 22, 'Fizzle', '#9aa8c8', 9);
        else if (!ready(p)) text(p.x, p.y - 22, 'No targets', '#9aa8c8', 9);
        else {
          p.mana -= cost(p);
          if (CC.Audio) CC.Audio.chargeEnd(true);
          release(p, st.t / FULL);
          st.cool = st.coolMax = COOLDOWN;
        }
      }
      cancel();
    }
  }

  function cancel() { if (st.on && CC.Audio) CC.Audio.chargeEnd(false); st.aimDrag = null; st.hold = 0; st.on = false; st.t = 0; st.targets = []; st.warned = false; st.flashed = false; }

  /* ---------- drawing ---------- */
  function arc(ctx, x, y, r, a0, a1, col, w, alpha) {
    ctx.globalAlpha = alpha; ctx.strokeStyle = col; ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke();
  }

  function drawCharge(ctx, cam, p) {
    var px = p.x - cam.x, py = p.y - cam.y, f = st.t / FULL, col = COLORS[p.classId] || '#fff', T = st.anim, i, a;
    var full = f >= 1, pulse = 0.65 + 0.35 * Math.sin(T * (full ? 20 : 9));
    ctx.save();
    ctx.lineCap = 'round';
    if (p.classId === 'swordsman') { // cracks spread across the ground as the blow winds up
      for (i = 0; i < 7; i++) {
        a = i * 0.9 + 0.3;
        ctx.globalAlpha = 0.55 * pulse; ctx.strokeStyle = '#ff6a2a'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(px + Math.cos(a) * 8, py + 6 + Math.sin(a) * 4);
        ctx.lineTo(px + Math.cos(a) * (10 + 26 * f), py + 6 + Math.sin(a) * (5 + 13 * f)); ctx.stroke();
      }
    } else if (p.classId === 'wizard' && isSpear(p)) { // Lightning Spear: a ring of turning runes round the wizard and a rune-lined arrow you aim with the thumb or mouse
      var ad = spearAim(p), aa = Math.atan2(ad.y, ad.x), len = 70 + 170 * f, ox0 = px, oy0 = py - 2, ca2 = ad.x, sa2 = ad.y, nx2 = -sa2, ny2 = ca2, BL = '#58b4ff', BH = '#d6efff', BD = '#1d5fd0';
      var rune = function (x, y, sz, k, al) { // a small angular mystic glyph: a few strokes picked by k
        ctx.save(); ctx.translate(x, y); ctx.globalAlpha = al; ctx.strokeStyle = BH; ctx.lineWidth = 1.1; ctx.beginPath();
        switch (k % 6) { case 0: ctx.moveTo(-sz, sz); ctx.lineTo(0, -sz); ctx.lineTo(sz, sz); ctx.moveTo(-sz * 0.5, 0); ctx.lineTo(sz * 0.5, 0); break;
          case 1: ctx.moveTo(0, -sz); ctx.lineTo(0, sz); ctx.moveTo(-sz, -sz * 0.3); ctx.lineTo(0, sz * 0.2); ctx.lineTo(sz, -sz * 0.3); break;
          case 2: ctx.moveTo(-sz, -sz); ctx.lineTo(sz, sz); ctx.moveTo(sz, -sz); ctx.lineTo(-sz, sz); ctx.moveTo(0, -sz); ctx.lineTo(0, sz); break;
          case 3: ctx.moveTo(-sz, 0); ctx.lineTo(0, -sz); ctx.lineTo(sz, 0); ctx.lineTo(0, sz); ctx.closePath(); ctx.moveTo(0, -sz * 0.4); ctx.lineTo(0, sz * 0.4); break;
          case 4: ctx.moveTo(-sz, sz); ctx.lineTo(-sz, -sz); ctx.lineTo(sz, 0); ctx.lineTo(-sz, 0); break;
          default: ctx.arc(0, 0, sz * 0.8, 0.4, 5.9); ctx.moveTo(sz * 0.2, -sz * 1.1); ctx.lineTo(sz * 0.2, sz * 1.1); }
        ctx.stroke(); ctx.restore();
      };
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      // the ring: two thin circles with runes turning between them, brightening as the charge fills
      for (i = 0; i < 2; i++) { ctx.globalAlpha = 0.45 + 0.3 * pulse; ctx.strokeStyle = i ? BD : BL; ctx.lineWidth = i ? 2.6 : 1.2; ctx.beginPath(); ctx.ellipse(ox0, oy0 + 8, 25 - i * 5, 11.5 - i * 2.2, 0, 0, 6.3); ctx.stroke(); }
      for (i = 0; i < 8; i++) { var ra = T * (0.9 + f) + i * 0.7854; rune(ox0 + Math.cos(ra) * 21.5, oy0 + 8 + Math.sin(ra) * 9.5, 2.6, i, 0.55 + 0.4 * pulse); }
      // the arrow: a glowing blue path with runes set along it, ending in a spearhead with a sigil
      var gA = ctx.createLinearGradient(ox0, oy0, ox0 + ca2 * len, oy0 + sa2 * len); gA.addColorStop(0, 'rgba(88,180,255,.55)'); gA.addColorStop(1, 'rgba(160,220,255,.95)');
      ctx.strokeStyle = gA; ctx.lineWidth = 3; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.moveTo(ox0 + ca2 * 16, oy0 + sa2 * 16); ctx.lineTo(ox0 + ca2 * len, oy0 + sa2 * len); ctx.stroke();
      ctx.strokeStyle = BH; ctx.lineWidth = 0.8; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(ox0 + ca2 * 16, oy0 + sa2 * 16); ctx.lineTo(ox0 + ca2 * len, oy0 + sa2 * len); ctx.stroke();
      var nr = Math.max(2, Math.floor((len - 24) / 17));
      for (i = 0; i < nr; i++) { var d0 = 28 + i * 17 + ((T * 14) % 17) * 0.0, px3 = ox0 + ca2 * d0, py3 = oy0 + sa2 * d0, tw = 0.5 + 0.5 * Math.sin(T * 6 - i * 0.9); ctx.strokeStyle = BL; ctx.globalAlpha = 0.5 * tw; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px3 + nx2 * 6, py3 + ny2 * 6); ctx.lineTo(px3 - nx2 * 6, py3 - ny2 * 6); ctx.stroke(); rune(px3 + nx2 * 10, py3 + ny2 * 10, 2.6, i + 2, 0.6 + 0.4 * tw); rune(px3 - nx2 * 10, py3 - ny2 * 10, 2.6, i + 5, 0.6 + 0.4 * tw); }
      var hx3 = ox0 + ca2 * len, hy3 = oy0 + sa2 * len, hs = 1 + 0.18 * pulse;
      ctx.globalAlpha = 0.95; ctx.fillStyle = BL; ctx.strokeStyle = BH; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(hx3 + ca2 * 22 * hs, hy3 + sa2 * 22 * hs); ctx.lineTo(hx3 + nx2 * 9 * hs, hy3 + ny2 * 9 * hs); ctx.lineTo(hx3 - ca2 * 5, hy3 - sa2 * 5); ctx.lineTo(hx3 - nx2 * 9 * hs, hy3 - ny2 * 9 * hs); ctx.closePath(); ctx.fill(); ctx.stroke(); // the spearhead
      ctx.globalAlpha = 0.9; ctx.strokeStyle = BD; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hx3 + ca2 * 12, hy3 + sa2 * 12); ctx.lineTo(hx3 - ca2 * 2, hy3 - sa2 * 2); ctx.stroke(); rune(hx3 + ca2 * 3, hy3 + sa2 * 3, 3.2, 3, 0.95); // a sigil cut into it
      var gl = ctx.createRadialGradient(hx3, hy3, 0, hx3, hy3, 20); gl.addColorStop(0, 'rgba(120,200,255,' + (0.4 + 0.25 * pulse) + ')'); gl.addColorStop(1, 'rgba(60,140,255,0)'); ctx.globalAlpha = 1; ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(hx3, hy3, 20, 0, 6.3); ctx.fill();
      ctx.restore();
    } else if (p.classId === 'wizard' && isBlizzard(p)) { // Blizzard: the same stylised rune circle as the other ranged charge spells, where the storm will land
      var bq = blizzPoint(p), bsx = bq.x - cam.x, bsy = bq.y - cam.y, bR = (BLIZ_R + 20 * f) * (0.57 + 0.43 * Math.min(1, f)), bcol = '#83cbff', SCm = CC.SpellCharge;
      ctx.save(); ctx.globalAlpha = 0.23 + 0.69 * Math.min(1, f);
      ctx.fillStyle = 'rgba(45,112,183,.18)'; ctx.beginPath(); ctx.arc(bsx, bsy, bR, 0, 6.2832); ctx.fill();
      if (SCm && SCm.sigil) SCm.sigil(ctx, 'wizard', bsx, bsy, bR, bcol, Date.now() / 1000);
      ctx.strokeStyle = bcol; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(bsx, bsy, bR + 4, -1.5708, -1.5708 + 6.2832 * Math.max(0.012, Math.min(1, f))); ctx.stroke(); // the charge ring fills as you hold
      if (full) { ctx.lineWidth = 1.1; ctx.beginPath(); ctx.arc(bsx, bsy, bR + 7 + Math.sin(T * 6) * 1.3, 0, 6.2832); ctx.stroke(); }
      ctx.restore();
    } else if (p.classId === 'wizard') { // rune orbs orbit faster and tighter as the spell builds
      for (i = 0; i < 3; i++) {
        a = T * (3 + 6 * f) + i * 2.094;
        ctx.globalAlpha = 0.9; ctx.fillStyle = i === 1 ? '#ffd27a' : col;
        ctx.beginPath(); ctx.arc(px + Math.cos(a) * (26 - 8 * f), py - 4 + Math.sin(a) * (11 - 3 * f), 2.5 + 2 * f, 0, 6.3); ctx.fill();
      }
    } else if (p.classId === 'necromancer') { // souls spiral inward (Soul Spear also shows a green arrow where it will fly)
      if (skillIndex(p) === 1) {
        var sd = spearAim(p), sl = 60 + 280 * f, sox = px, soy = py - 2, sca = sd.x, ssa = sd.y, snx = -ssa, sny = sca;
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var sg = ctx.createLinearGradient(sox, soy, sox + sca * sl, soy + ssa * sl); sg.addColorStop(0, 'rgba(90,255,150,.35)'); sg.addColorStop(1, 'rgba(210,255,225,.95)');
        ctx.strokeStyle = sg; ctx.lineWidth = 3; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.moveTo(sox + sca * 16, soy + ssa * 16); ctx.lineTo(sox + sca * sl, soy + ssa * sl); ctx.stroke();
        for (i = 0; i < 9; i++) { var sdd = 26 + i * 30 * (0.4 + f), sw = Math.sin(T * 6 + i), spx = sox + sca * sdd + snx * sw * 8, spy = soy + ssa * sdd + sny * sw * 8; ctx.globalAlpha = 0.55 * (1 - i / 10); ctx.fillStyle = '#b9ffcf'; ctx.beginPath(); ctx.arc(spx, spy, 2.4 - i * 0.12, 0, 6.3); ctx.fill(); }
        var shx = sox + sca * sl, shy = soy + ssa * sl, shs = 1 + 0.18 * pulse; ctx.globalAlpha = 0.95; ctx.fillStyle = '#7dff9a'; ctx.strokeStyle = '#eafff0'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(shx + sca * 20 * shs, shy + ssa * 20 * shs); ctx.lineTo(shx + snx * 8 * shs, shy + sny * 8 * shs); ctx.lineTo(shx - sca * 5, shy - ssa * 5); ctx.lineTo(shx - snx * 8 * shs, shy - sny * 8 * shs); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      for (i = 0; i < 8; i++) {
        var ph = ((T * 0.9 + i / 8) % 1);
        a = T * 4 + i * 0.785;
        ctx.globalAlpha = 0.8 * (1 - ph); ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(px + Math.cos(a) * (34 * (1 - ph) + 6), py + Math.sin(a) * (34 * (1 - ph) + 6), 2.2, 0, 6.3); ctx.fill();
      }
    } else { // thief: shadow afterimages and a crimson lock-on over actual release targets
      for (i = 1; i <= 3; i++) {
        ctx.globalAlpha = 0.18 * f * (4 - i) / 3;
        ctx.fillStyle = '#7a62d8';
        ctx.beginPath(); ctx.ellipse(px - (p.face || 1) * i * 6 * (0.3 + f), py + 2, 6, 9, 0, 0, 6.3); ctx.fill();
      }
      if (skillIndex(p) === 0) {
        var locked = flurryTargets(p), k, enemy, ex, ey, radius;
        for (k = 0; k < locked.length; k++) {
          enemy = locked[k]; ex = enemy.x - cam.x; ey = enemy.y - cam.y;
          radius = (enemy.r || 8) + 8 + 3 * (1 - f);
          // A low, transparent action-mist pool is anchored to the intended enemy.
          // Thin crimson curls orbit inside the pool; avoid full-screen shaders.
          if(typeof ctx.createRadialGradient==='function'){
            var haze=ctx.createRadialGradient(ex,ey+4,2,ex,ey+4,radius*1.45);
            haze.addColorStop(0,'rgba(223,30,50,'+(.23+.18*f)+')');
            haze.addColorStop(.63,'rgba(165,24,42,'+(.16+.12*f)+')');
            haze.addColorStop(1,'rgba(122,10,28,0)');
            ctx.globalAlpha=.95;ctx.fillStyle=haze;
            ctx.beginPath();ctx.ellipse(ex,ey+4,radius*1.45,radius*.75,0,0,PI2);ctx.fill();
          }else{
            ctx.globalAlpha=.28;ctx.fillStyle='#d72643';
            ctx.beginPath();ctx.ellipse(ex,ey+4,radius*1.15,radius*.55,0,0,PI2);ctx.fill();
          }
          for(var wisp=0;wisp<4;wisp++){
            var phase=T*(1.6+f)+wisp*PI2/4, rr=radius*(.7+.1*Math.sin(T*3+wisp));
            ctx.strokeStyle=wisp%2?'#f43b57':'#a41733';ctx.lineWidth=1.5+f;
            ctx.globalAlpha=(.42+.26*f)*(.75+.25*Math.sin(T*5+wisp));
            ctx.beginPath();ctx.arc(ex+Math.cos(phase)*3,ey+Math.sin(phase)*2,rr,
              phase,phase+1.45+f*.4);ctx.stroke();
          }
          ctx.globalAlpha=(.58+.3*f)*(.92+.08*Math.sin(T*8));
          ctx.strokeStyle='#ff3b4e';ctx.lineWidth=k===0?2.3:1.7;
          ctx.beginPath();ctx.arc(ex,ey,radius,0,PI2);ctx.stroke();
          ctx.globalAlpha=.32+.36*f;ctx.beginPath();
          ctx.arc(ex,ey,radius-4,-Math.PI/2,-Math.PI/2+PI2*f);ctx.stroke();
        }
      }
    }
    arc(ctx, px, py + 2, 17, 0, 6.2832, '#000', 4, 0.35);
    arc(ctx, px, py + 2, 17, -Math.PI / 2, -Math.PI / 2 + 6.2832 * f, full ? '#ffffff' : col, 3, full ? pulse : 0.95);
    if (full) arc(ctx, px, py + 2, 22 + 3 * pulse, 0, 6.2832, col, 1.5, 0.6);
    ctx.restore();
  }

  function draw(ctx, cam) {
    var p = player(), k, f, i, a;
    if (p && st.on && st.t > 0.05) drawCharge(ctx, cam, p);
    if (CC.SoulSpear) CC.SoulSpear.draw(ctx, cam);
    if (p && st.cool > 0 && st.cool < st.coolMax) { // slim cooldown bar under the hero
      var bx = p.x - cam.x - 10, by = p.y - cam.y + 14;
      ctx.save();
      ctx.globalAlpha = 0.5; ctx.fillStyle = '#000'; ctx.fillRect(bx, by, 20, 2);
      ctx.fillStyle = COLORS[p.classId] || '#fff'; ctx.fillRect(bx, by, 20 * (1 - st.cool / st.coolMax), 2);
      ctx.restore();
    }
    ctx.save();
    ctx.lineCap = 'round';
    for (k = 0; k < effects.length; k++) {
      f = effects[k];
      var sx = f.x - cam.x, sy = f.y - cam.y;
      if (f.kind === 'lspear' && f.pins && !f.miss) { // shocked foes are visibly pinned: arcs crawl round their feet
        for (i = 0; i < f.pins.length; i++) { var pq = f.pins[i]; if (!alive(pq.e)) continue; var pxx = pq.x - cam.x, pyy = pq.y - cam.y + (pq.e.r || 9) * 0.5, prr = (pq.e.r || 9) + 6, pt = Date.now() / 1000;
          ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffe66a'; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.75; ctx.beginPath();
          for (var ak = 0; ak <= 14; ak++) { var aa2 = ak / 14 * 6.2832, jr = prr * (1 + (((Math.floor(pt * 30) + ak * 7) % 5) - 2) * 0.09); ak ? ctx.lineTo(pxx + Math.cos(aa2) * jr, pyy + Math.sin(aa2) * jr * 0.45) : ctx.moveTo(pxx + jr, pyy); } ctx.stroke(); ctx.restore(); }
      }
      if (f.kind === 'zapdeath') {
        var age = f.max - f.t, zx = f.x - cam.x, zy = f.y - cam.y - f.r * 0.4, SC = Math.max(0.7, f.r / 9), fa = Math.min(1, f.t / 0.5), tb = Math.floor(age * 34), zk;
        var rnd = function (i) { var h = Math.sin((f.seed + i * 12.9898 + tb * 78.233)) * 43758.5453; return h - Math.floor(h); };
        // the skeleton's bones as segments (x0,y0,x1,y1) around the pelvis, in figure units
        var bones = [[0, -12, 0, 1], [-4, -10, 4, -10], [-3.4, -7.5, 3.4, -7.5], [-2.8, -5, 2.8, -5], [-5, -11, -8, -5], [-8, -5, -9, 1], [5, -11, 8, -5], [8, -5, 9, 1], [-2, 2, -3, 9], [-3, 9, -3, 16], [2, 2, 3, 9], [3, 9, 3, 16], [-3, 1, 3, 1]];
        ctx.save(); ctx.translate(zx, zy); ctx.scale(SC, SC); ctx.lineCap = 'round';
        if (age < 1.0) { // being shocked: a violent shake and a flicker between body, bones and negative
          var mode = tb % 3, jx = (rnd(1) - 0.5) * 3, jy = (rnd(2) - 0.5) * 2; ctx.translate(jx, jy); ctx.globalAlpha = fa;
          if (mode === 1) { ctx.fillStyle = f.col; ctx.globalAlpha = 0.55 * fa; ctx.beginPath(); ctx.ellipse(0, -5, 8, 12, 0, 0, 6.3); ctx.fill(); ctx.globalAlpha = fa; }
          for (zk = 0; zk < bones.length; zk++) { var b0 = bones[zk]; ctx.strokeStyle = mode === 2 ? '#3a3320' : '#f0e8cc'; ctx.lineWidth = zk === 0 ? 2.2 : 1.6; ctx.beginPath(); ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b0[2], b0[3]); ctx.stroke(); if (mode === 2) { ctx.strokeStyle = '#ffe66a'; ctx.lineWidth = 0.7; ctx.stroke(); } }
          ctx.fillStyle = mode === 2 ? '#3a3320' : '#f0e8cc'; ctx.beginPath(); ctx.arc(0, -17, 4.3, 0, 6.3); ctx.fill(); ctx.fillStyle = '#1a1208'; ctx.fillRect(-2.3, -18, 1.8, 2); ctx.fillRect(0.6, -18, 1.8, 2); ctx.fillRect(-1, -14.7, 2, 1.2);
        } else { // the bones come apart and fall
          var u = age - 1.0, G = 70, floor = 17 + 1;
          for (zk = 0; zk < bones.length + 1; zk++) {
            var h1 = Math.sin(f.seed + zk * 17.3) * 43758.5453; h1 -= Math.floor(h1); var h2 = Math.sin(f.seed + zk * 91.7) * 43758.5453; h2 -= Math.floor(h2);
            var bb = zk < bones.length ? bones[zk] : null, cx = bb ? (bb[0] + bb[2]) / 2 : 0, cy = bb ? (bb[1] + bb[3]) / 2 : -17, hl = bb ? Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) / 2 : 4.3, ang0 = bb ? Math.atan2(bb[3] - bb[1], bb[2] - bb[0]) : 0;
            var vx = (cx * 1.6 + (h1 - 0.5) * 18), vy = -(6 + h2 * 20) + (cy * 0.4), px = cx + vx * u, py = Math.min(floor + (cy > 0 ? 0 : -1), cy + vy * u + 0.5 * G * u * u), ang = ang0 + (h1 - 0.5) * 9 * u;
            ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.globalAlpha = fa;
            if (bb) { ctx.strokeStyle = '#f0e8cc'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-hl, 0); ctx.lineTo(hl, 0); ctx.stroke(); } else { ctx.fillStyle = '#f0e8cc'; ctx.beginPath(); ctx.arc(0, 0, 4.3, 0, 6.3); ctx.fill(); ctx.fillStyle = '#1a1208'; ctx.fillRect(-2.3, -1, 1.8, 2); ctx.fillRect(0.6, -1, 1.8, 2); }
            ctx.restore();
            if (u < 0.85) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffe66a'; ctx.lineWidth = 0.8; ctx.globalAlpha = fa * (1 - u / 0.85) * (0.5 + 0.5 * rnd(zk + 20)); ctx.beginPath(); ctx.moveTo(px - Math.cos(ang) * hl, py - Math.sin(ang) * hl); ctx.lineTo(px + (rnd(zk + 40) - 0.5) * 8, py + (rnd(zk + 60) - 0.5) * 8); ctx.lineTo(px + Math.cos(ang) * hl, py + Math.sin(ang) * hl); ctx.stroke(); ctx.restore(); } // arcs still jumping between the pieces
          }
        }
        // the storm of electricity round the whole body while it is shocked
        if (age < 1.2) { ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffe66a'; ctx.lineWidth = 1; for (zk = 0; zk < 6; zk++) { var a4 = rnd(zk + 3) * 6.28, rr1 = 5 + rnd(zk + 9) * 9; ctx.globalAlpha = fa * (1 - age / 1.2) * 0.9; ctx.beginPath(); ctx.moveTo(Math.cos(a4) * rr1, -6 + Math.sin(a4) * rr1 * 1.3); ctx.lineTo(Math.cos(a4 + 0.5) * (rr1 + 6), -6 + Math.sin(a4 + 0.5) * (rr1 + 6) * 1.3); ctx.lineTo(Math.cos(a4 - 0.2) * (rr1 + 12), -6 + Math.sin(a4 - 0.2) * (rr1 + 12) * 1.3); ctx.stroke(); } var zg = ctx.createRadialGradient(0, -6, 0, 0, -6, 22); zg.addColorStop(0, 'rgba(255,240,150,' + (0.5 * (1 - age / 1.2)) + ')'); zg.addColorStop(1, 'rgba(255,200,40,0)'); ctx.globalAlpha = 1; ctx.fillStyle = zg; ctx.beginPath(); ctx.arc(0, -6, 22, 0, 6.3); ctx.fill(); }
        ctx.restore();
      } else if (f.kind === 'gib') {
        var ga = Math.min(1, f.t / 0.35), gx = f.x - cam.x, gy = f.y - cam.y, gt = Date.now() / 1000, gq;
        ctx.save(); ctx.translate(gx, gy); ctx.rotate(f.rot); ctx.globalAlpha = ga; ctx.fillStyle = f.col; ctx.strokeStyle = '#3a1010'; ctx.lineWidth = 0.8; ctx.beginPath();
        if (f.gk === 'limb') ctx.ellipse(0, 0, f.size * 1.5, f.size * 0.55, 0, 0, 6.3); else if (f.gk === 'bone') { ctx.rect(-f.size, -f.size * 0.25, f.size * 2, f.size * 0.5); } else { ctx.moveTo(-f.size, -f.size * 0.4); ctx.lineTo(-f.size * 0.2, -f.size); ctx.lineTo(f.size, -f.size * 0.3); ctx.lineTo(f.size * 0.6, f.size * 0.8); ctx.lineTo(-f.size * 0.7, f.size * 0.6); ctx.closePath(); }
        ctx.fill(); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffe66a'; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; // electric arcs crawling over the piece
        for (gq = 0; gq < 3; gq++) { var ang2 = f.seed + gt * 14 + gq * 2.1, sx2 = gx + Math.cos(ang2) * f.size * 0.7, sy2 = gy + Math.sin(ang2) * f.size * 0.7; ctx.globalAlpha = ga * (0.6 + 0.4 * Math.sin(gt * 40 + gq)); ctx.beginPath(); ctx.moveTo(sx2, sy2); ctx.lineTo(sx2 + Math.cos(ang2 + 0.9) * f.size * 1.1, sy2 + Math.sin(ang2 + 0.9) * f.size * 1.1); ctx.lineTo(sx2 + Math.cos(ang2 - 0.4) * f.size * 1.9, sy2 + Math.sin(ang2 - 0.4) * f.size * 1.9); ctx.stroke(); }
        var gg2 = ctx.createRadialGradient(gx, gy, 0, gx, gy, f.size * 2.4); gg2.addColorStop(0, 'rgba(255,230,110,' + (0.45 * ga) + ')'); gg2.addColorStop(1, 'rgba(255,200,40,0)'); ctx.globalAlpha = 1; ctx.fillStyle = gg2; ctx.beginPath(); ctx.arc(gx, gy, f.size * 2.4, 0, 6.3); ctx.fill();
        ctx.restore();
      } else if (f.kind === 'lspear' && LSI.ok) { // the sprite-sheet versions
        var tt2 = Date.now() / 1000, cs = Math.cos(f.a), sn = Math.sin(f.a), gz = spearSeg(f);
        ctx.save();
        if (f.fly > 0) { // in the air: two frames flickering, the tip leading
          var pr2 = 1 - f.fly / f.flyMax, hx9 = (f.sx + (f.x - f.sx) * pr2) - cam.x, hy9 = (f.sy + (f.y - f.sy) * pr2) - cam.y, sx9 = f.sx - cam.x, sy9 = f.sy - cam.y;
          var fg2 = ctx.createRadialGradient(sx9, sy9, 0, sx9, sy9, 34); fg2.addColorStop(0, 'rgba(255,250,200,' + (0.95 * (1 - pr2)) + ')'); fg2.addColorStop(1, 'rgba(255,200,40,0)'); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = fg2; ctx.beginPath(); ctx.arc(sx9, sy9, 34, 0, 6.3); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; // the flash at the wizard
          lsDraw(ctx, 8 + (Math.floor(tt2 * 32) % 2), hx9, hy9, f.a, 120, 1);
        } else if (f.miss) {
          var mf2 = Math.max(0, f.t / f.max); lsDraw(ctx, 9, f.x - cam.x, f.y - cam.y, f.a, 120, mf2);
        } else if (f.exploded) { // the blast: the starburst, then bolt fragments spinning away
          var ep = 1 - Math.max(0, f.ex) / 0.65, mx3 = (gz.x0 + gz.x1) / 2 - cam.x, my3 = (gz.y0 + gz.y1) / 2 - cam.y, kk;
          ctx.globalCompositeOperation = 'lighter'; lsBurst(ctx, mx3, my3, f.a, 190 + 150 * ep, Math.max(0, 1 - ep * 1.1)); ctx.globalCompositeOperation = 'source-over';
          ctx.lineCap = 'round'; ctx.lineJoin = 'miter';
          for (kk = 0; kk < 18; kk++) { var a3 = kk * 0.349 + f.seed, sp3 = 90 + (kk * 37 % 130), d3 = sp3 * ep * 0.65, cx3 = mx3 + Math.cos(a3) * d3, cy3 = my3 + Math.sin(a3) * d3, ln = 10 + (kk % 4) * 6, rot3 = a3 + ep * (kk % 2 ? 4 : -4);
            ctx.globalAlpha = Math.max(0, 1 - ep) * 0.95; ctx.strokeStyle = kk % 3 ? '#ffd23a' : '#fffbe0'; ctx.lineWidth = 2.4 - ep; ctx.beginPath(); ctx.moveTo(cx3 - Math.cos(rot3) * ln, cy3 - Math.sin(rot3) * ln); ctx.lineTo(cx3 - Math.cos(rot3) * ln * 0.2 + Math.sin(rot3) * 4, cy3 - Math.sin(rot3) * ln * 0.2 - Math.cos(rot3) * 4); ctx.lineTo(cx3 + Math.cos(rot3) * ln * 0.2 - Math.sin(rot3) * 3, cy3 + Math.sin(rot3) * ln * 0.2 + Math.cos(rot3) * 3); ctx.lineTo(cx3 + Math.cos(rot3) * ln, cy3 + Math.sin(rot3) * ln); ctx.stroke(); }
        } else { // lodged in the first foe: frame 0, pulsing with each hit
          var fd = Math.min(1, f.t / 0.5), hx8 = gz.x0 - cam.x, hy8 = gz.y0 - cam.y, sl = f.len + 22 + 8 * f.flash;
          lsDraw(ctx, 0, hx8 + cs * f.len, hy8 + sn * f.len, f.a, sl * 1.2, fd);
          if (f.flash > 0.05) { ctx.globalCompositeOperation = 'lighter'; lsDraw(ctx, 2, hx8 + cs * f.len, hy8 + sn * f.len, f.a, sl * 1.3, f.flash * 0.7); ctx.globalCompositeOperation = 'source-over'; }
          var gg3 = ctx.createRadialGradient(hx8, hy8, 0, hx8, hy8, 22 + 12 * f.flash); gg3.addColorStop(0, 'rgba(255,250,200,' + (0.55 + 0.35 * f.flash) + ')'); gg3.addColorStop(1, 'rgba(255,190,30,0)'); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = fd; ctx.fillStyle = gg3; ctx.beginPath(); ctx.arc(hx8, hy8, 22 + 12 * f.flash, 0, 6.3); ctx.fill();
        }
        ctx.restore();
      } else if (f.kind === 'lspear') {
        var tt = Date.now() / 1000, ph = Math.floor(tt * 28), jj;
        // a jagged bolt from (x0,y0) to (x1,y1): a sharp zig-zag whose jags change many times a second
        var bolt = function (x0, y0, x1, y1, width, col, al, jag) {
          var dxl = x1 - x0, dyl = y1 - y0, L = Math.hypot(dxl, dyl) || 1, nxl = -dyl / L, nyl = dxl / L, n = Math.max(6, Math.round(L / 9));
          ctx.strokeStyle = col; ctx.lineWidth = width; ctx.globalAlpha = al; ctx.beginPath(); ctx.moveTo(x0, y0);
          for (jj = 1; jj < n; jj++) { var u = jj / n, hs = Math.sin((ph + jj * 7.3 + f.seed) * 12.9898) * 43758.5453; hs -= Math.floor(hs); var off = (jj % 2 ? 1 : -1) * (0.35 + hs * 0.65) * jag * Math.min(1, Math.min(u, 1 - u) * 5 + 0.25); ctx.lineTo(x0 + dxl * u + nxl * off, y0 + dyl * u + nyl * off); }
          ctx.lineTo(x1, y1); ctx.stroke();
        };
        var head = function (x1, y1, ca, sa, scl) { var nx = -sa, ny = ca; ctx.fillStyle = '#fff8c8'; ctx.beginPath(); ctx.moveTo(x1 + ca * 14 * scl, y1 + sa * 14 * scl); ctx.lineTo(x1 - ca * 10 * scl + nx * 5.5 * scl, y1 - sa * 10 * scl + ny * 5.5 * scl); ctx.lineTo(x1 - ca * 3 * scl, y1 - sa * 3 * scl); ctx.lineTo(x1 - ca * 10 * scl - nx * 5.5 * scl, y1 - sa * 10 * scl - ny * 5.5 * scl); ctx.closePath(); ctx.fill(); };
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'miter'; ctx.lineJoin = 'miter';
        var ca = Math.cos(f.a), sa = Math.sin(f.a);
        if (f.fly > 0) { // in flight: the bolt streaks from the wizard to the target, with a flash of light where it was fired
          var pr = 1 - f.fly / f.flyMax, hx2 = (f.sx + (f.x - f.sx) * pr) - cam.x, hy2 = (f.sy + (f.y - f.sy) * pr) - cam.y, sx0 = f.sx - cam.x, sy0 = f.sy - cam.y, tail = Math.max(0, pr - 0.6);
          var tx0 = sx0 + (hx2 - sx0) * tail, ty0 = sy0 + (hy2 - sy0) * tail;
          bolt(tx0, ty0, hx2, hy2, 12, '#ff9d00', 0.3, 11); bolt(tx0, ty0, hx2, hy2, 6, '#ffd23a', 0.75, 9); bolt(tx0, ty0, hx2, hy2, 2.6, '#fffbe0', 1, 7); ctx.globalAlpha = 1; head(hx2, hy2, ca, sa, 1.2);
          var fg = ctx.createRadialGradient(sx0, sy0, 0, sx0, sy0, 34 * (1 - pr * 0.5)); fg.addColorStop(0, 'rgba(255,250,200,' + (0.95 * (1 - pr)) + ')'); fg.addColorStop(1, 'rgba(255,200,40,0)'); ctx.globalAlpha = 1; ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(sx0, sy0, 34, 0, 6.2832); ctx.fill();
        } else if (!f.miss) { // lodged in the first foe, crackling
          var g2 = spearSeg(f), hx = g2.x0 - cam.x, hy = g2.y0 - cam.y, tx2 = g2.x1 - cam.x, ty2 = g2.y1 - cam.y, fade = Math.min(1, f.t / 0.5), pw = 1 + 1.2 * f.flash, bx = hx - ca * 18, by = hy - sa * 18;
          bolt(bx, by, tx2 - ca * 12, ty2 - sa * 12, 11 * pw, '#ff9d00', 0.3 * fade, 9); bolt(bx, by, tx2 - ca * 12, ty2 - sa * 12, 5.5 * pw, '#ffd23a', 0.75 * fade, 8); bolt(bx, by, tx2 - ca * 12, ty2 - sa * 12, 2.4 * pw, '#fffbe0', fade, 6);
          ctx.globalAlpha = fade; head(tx2, ty2, ca, sa, 1.3 * pw);
          ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1.3; for (jj = 0; jj < 3; jj++) { var sp = ((tt * 2.2 + jj / 3) % 1), px2 = bx + (tx2 - bx) * sp, py2 = by + (ty2 - by) * sp, an = tt * 9 + jj * 2.1; ctx.globalAlpha = 0.8 * fade; ctx.beginPath(); ctx.moveTo(px2, py2); ctx.lineTo(px2 + Math.cos(an) * 9, py2 + Math.sin(an) * 9); ctx.lineTo(px2 + Math.cos(an + 0.8) * 15, py2 + Math.sin(an + 0.8) * 12); ctx.stroke(); }
          var gg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 24 + 14 * f.flash); gg.addColorStop(0, 'rgba(255,250,200,' + (0.65 + 0.35 * f.flash) + ')'); gg.addColorStop(1, 'rgba(255,190,30,0)'); ctx.globalAlpha = fade; ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(hx, hy, 24 + 14 * f.flash, 0, 6.2832); ctx.fill();
          if (f.flash > 0.05) { ctx.globalAlpha = f.flash * 0.75; ctx.strokeStyle = '#fff3b0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(hx, hy, 8 + (1 - f.flash) * 46, 0, 6.2832); ctx.stroke(); }
        } else { // a miss: the bolt fades along its path
          var mf = Math.max(0, f.t / f.max), sx1 = f.sx - cam.x, sy1 = f.sy - cam.y, ex1 = f.x - cam.x, ey1 = f.y - cam.y;
          bolt(sx1, sy1, ex1, ey1, 9, '#ff9d00', 0.3 * mf, 10); bolt(sx1, sy1, ex1, ey1, 4, '#ffd23a', 0.8 * mf, 8); bolt(sx1, sy1, ex1, ey1, 1.8, '#fffbe0', mf, 6);
        }
        ctx.restore();
      } else if (f.kind === 'wave') {
        for (i = 0; i < f.trail.length; i++) {
          var tp = f.trail[i];
          ctx.globalAlpha = 0.5 * (i + 1) / f.trail.length;
          ctx.fillStyle = '#7a4a22';
          ctx.fillRect(tp.x - cam.x - 3, tp.y - cam.y - 2, 6, 4);
        }
        a = Math.atan2(f.dy, f.dx);
        arc(ctx, sx, sy, f.w, a - 1.1, a + 1.1, '#ffd0a0', 4, 0.95);
        arc(ctx, sx, sy, f.w * 0.65, a - 0.9, a + 0.9, '#ff8a4a', 3, 0.8);
      } else if (f.kind === 'meteor' && CC.Vfx && CC.Vfx.drawMeteor) {
        CC.Vfx.drawMeteor(ctx, sx, sy, 1 - f.t / f.max, f.rad);
      } else if (f.kind === 'meteor') {
        var q = 1 - f.t / f.max;
        arc(ctx, sx, sy, f.rad, 0, 6.2832, '#ff7a3a', 2, 0.35 + 0.4 * q);
        arc(ctx, sx, sy, f.rad * (1 - q), 0, 6.2832, '#ffd27a', 1.5, 0.7);
        var my = sy - f.t / f.max * 150; // falls from above
        ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffb04a';
        ctx.beginPath(); ctx.arc(sx, my, 9, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 0.5; ctx.fillStyle = '#ff5a1a';
        ctx.beginPath(); ctx.moveTo(sx - 7, my); ctx.lineTo(sx + 7, my); ctx.lineTo(sx, my - 28); ctx.closePath(); ctx.fill();
      } else if (f.kind === 'boom') {
        var u = 1 - f.t / f.max;
        arc(ctx, sx, sy, f.rad * (0.4 + 0.6 * u), 0, 6.2832, '#ffb04a', 5 * (1 - u) + 1, 1 - u);
      } else if (f.kind === 'nova') {
        var v = 1 - f.t / f.max;
        arc(ctx, sx, sy, f.rad * v, 0, 6.2832, '#7dff9a', 6 * (1 - v) + 1, 1 - v);
        arc(ctx, sx, sy, f.rad * v * 0.7, 0, 6.2832, '#2a8a4a', 3, 0.6 * (1 - v));
      } else if (f.kind === 'ring') {
        var rv = 1 - f.t / f.max;
        arc(ctx, sx, sy, f.rad * (0.3 + 0.7 * rv), 0, 6.2832, f.col, 4 * (1 - rv) + 1, 1 - rv);
      } else if (f.kind === 'beam') {
        var bw = f.t / f.max;
        ctx.globalAlpha = bw; ctx.strokeStyle = f.col; ctx.lineWidth = 3 * bw + 0.8;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(f.x2 - cam.x, f.y2 - cam.y); ctx.stroke();
      } else if (f.kind === 'slash') {
        var w = f.t / f.max;
        ctx.globalAlpha = w; ctx.strokeStyle = '#d8ccff'; ctx.lineWidth = 3 * w + 0.5;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(f.x2 - cam.x, f.y2 - cam.y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  CC.Charge = { update: update, draw: draw, cancel: cancel, state: st, names: NAMES, manualAim: function (p) { return spearAim(p); }, aimDrag: aimDrag, aimWorld: aimWorld };
})();
