/* Necromancer grave arts: ten more abilities, each a tap + a charged (hold) version, each with its own upgrade (the Effect rune).
 *   maw        Coffin Maw        a skeletal jaw snaps shut under a foe / a huge crooked mouth drags foes in, then crushes them     (Marrow Feast: kills restore mana)
 *   stitch     Soul Stitch       a spectral needle sews two souls together, they share damage / sews a whole pack with green thread (Frayed Ends: a dying foe pulses through its threads)
 *   cannon     Corpse Cannon     bone shards torn from the ground in a tight spread / an assembled arm cannon barrage              (Charnel Rounds: nearby corpses add ammo and damage)
 *   bell       Grave Bell        a funeral bell rings a shockwave / a cracked bell tolls three growing times                       (Final Toll: the last toll executes weakened foes)
 *   unbury     Unburial          a skeletal hand grabs and holds a foe / many hands drag a group under and crush it                (Crushing Grip: elites take damage instead of being held)
 *   serpent    Marrow Serpent    a vertebrae snake bites a foe / a giant one weaves through the pack, coils and crushes             (Growing Coil: longer for every kill)
 *   borrowed   Borrowed Death    a ghostly copy of a foe strikes its owner / copies of many foes turn on their living twins         (Inherited Spark: copies carry the original's element)
 *   echo       Death Echo        a marked foe's death repeats as a spectral blast / a cursed ground where every death echoes harder (Chain Echo: echoes set off other marks)
 *   puppet     Flesh Marionette  strings take over a foe, forcing it to attack others / several foes at once                        (Burst Seams: puppets explode when the spell ends)
 *   undertaker The Reaper        a hooded skeleton cuts a scythe swipe / carves a trench that leaves grasping hands behind         (Grave Dust: foes slain in the trench release homing souls)
 * The taps run through CC.Skills.cast (kind 'necro2'), so mana, cooldowns, Power/Reach/Haste and the Effect rune all work like any other ability.
 * Everything here is a short-lived "actor": {kind,t,life,update(dt),draw(ctx,cam,time),onDeath(enemy),end()}; clear() ends them all (death, restart, zone change).
 */
(function (root) {
  'use strict';
  const CC = root.CC = root.CC || {};
  const TAU = Math.PI * 2;
  const GREEN = '#9aff7a', BONE = '#efe6cc', VIOLET = '#b06aff', TEAL = '#7dffd8';
  const actors = [], corpses = [];
  let scene, clock = 0;

  /* ---------- plumbing ---------- */
  function clear() {
    for (const a of actors.splice(0)) { try { a.end && a.end(true); } catch (_) { /* a dying actor must never block the reset */ } }
    corpses.length = 0; scene = undefined;
  }
  function sync() {
    const state = CC.state, player = state?.player;
    if (!player || player.hp <= 0 || state.mode !== 'dungeon') { if (scene || actors.length) clear(); return false; }
    if (!scene || scene.state !== state || scene.player !== player || scene.area !== state.area || scene.floor !== state.floor) {
      clear(); scene = { state, player, area: state.area, floor: state.floor };
    }
    return true;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = u => u * u * (3 - 2 * u);
  const solid = (x, y) => !!CC.Dungeon?.isSolid?.(x, y);
  const living = e => e && e.hp > 0 && !e.dead && !e.collapsed && !e.hidden;
  const foes = () => (CC.Enemies?.list || []).filter(living);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function near(x, y, r, skip) { return foes().filter(e => e !== skip && Math.hypot(e.x - x, e.y - y) <= r + (e.r || 8)); }
  function nearest(x, y, range, skip) {
    let best, bd = range;
    for (const e of foes()) { if (e === skip || (skip instanceof Set && skip.has(e))) continue; const d = Math.hypot(e.x - x, e.y - y); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function hit(e, dmg, type = 'bone') {
    if (!living(e)) return 0;
    return CC.Classes?.hitEnemy?.(e, Math.max(1, Math.round(dmg)), type, { noCrit: true, attackKind: 'spell', splash: true }) || 0;
  }
  function status(e, kind, t, mul) { CC.Classes?.status?.(e, kind, t, mul); }
  function move(e, dx, dy) {
    const D = CC.Dungeon;
    if (D?.moveWithCollision) { try { D.moveWithCollision(e, dx, dy); return; } catch (_) { /* fall through */ } }
    e.x += dx; e.y += dy;
  }
  function push(e, fx, fy, power) {
    const d = Math.hypot(e.x - fx, e.y - fy) || 1;
    for (let i = 0; i < 3; i++) move(e, (e.x - fx) / d * power / 3, (e.y - fy) / d * power / 3);
  }
  const base = (p, id) => (p.stats?.dmg || 10) * (CC.Skills?.dmgMul?.(p, id) || 1);
  const rank = (p, id) => CC.Skills?.effRank?.(p, id) || 0;
  const reach = (p, id) => CC.Skills?.radMul?.(p, id) || 1;
  const text = (x, y, s, c) => CC.fx?.text?.(x, y, s, c, 11);
  const burst = (x, y, c, n, v) => CC.fx?.burst?.(x, y, c, n, v || 100);
  const shake = n => CC.fx?.shake?.(n);
  const heavy = e => !!(e.boss || e.miniBoss);
  function manaUp(p, n) { if (p.maxMana) p.mana = Math.min(p.maxMana, (p.mana || 0) + n); }
  function spawn(a) {
    a.t = 0;
    if (actors.length >= 90) { const old = actors.findIndex(q => q.cheap); if (old >= 0) actors.splice(old, 1); else return a; }
    actors.push(a); return a;
  }
  function target(p, dir, range = 260) { return living(dir?.target) ? dir.target : nearest(p.x, p.y, range); }
  function elementOf(e) {
    if (!e) return 'none';
    if (e.burn > 0 || e.fireproof) return 'fire';
    if (e.slow > 0 || e.slowT > 0) return 'frost';
    if (/slime|spitter|spider|snake|scorpion|toad|spore/.test(e.type || '')) return 'poison';
    if (/ghost|wraith|spirit|shade/.test(e.type || '')) return 'curse';
    return 'none';
  }
  const ELEM_COL = { none: '#bfe9ff', fire: '#ff9a5a', frost: '#aee8ff', poison: '#b6ff7a', curse: '#d0a0ff' };
  function applyElement(p, el, e, dmg) {
    if (!living(e)) return;
    const ig = CC.Classes?._h?.ignite;
    if (el === 'fire' && ig) ig(e, 3, dmg * 0.25, '#ff8a3c', 'fire');
    else if (el === 'frost') status(e, 'slow', 2.5, 0.45);
    else if (el === 'poison' && ig) ig(e, 4, dmg * 0.22, '#9aff3a', 'poison');
    else if (el === 'curse') { e.vulnT = Math.max(e.vulnT || 0, 4); e.vulnMul = Math.max(e.vulnMul || 1, 1.2); }
  }

  /* ---------- death hook: corpses for the cannon, and actors that care when a foe dies ---------- */
  const E = CC.Enemies;
  if (E && typeof E._kill === 'function' && !E._deathHook2) {
    const kill = E._kill;
    E._kill = function (enemy) {
      const result = kill.apply(this, arguments);
      if (enemy && enemy.dead && !enemy._d2 && sync()) {
        enemy._d2 = true;
        if (!enemy.boss && (enemy.r || 8) < 26 && corpses.length < 24) corpses.push({ x: enemy.x, y: enemy.y, r: enemy.r || 8, t: 14 });
        for (const a of actors.slice()) if (a.onDeath) { try { a.onDeath(enemy); } catch (_) { /* never break a kill */ } }
      }
      return result;
    };
    E._deathHook2 = true;
  }

  /* ---------- drawing helpers ---------- */
  function glow(c, x, y, r, col, a) {
    c.save(); c.globalAlpha *= a; c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x, y, 0, x, y, Math.max(1, r)); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore();
  }
  function ellipse(c, x, y, rx, ry, fill, stroke, lw) {
    c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1; c.stroke(); }
  }
  function tri(c, x, y, w, h, fill, line) { // a tooth: base centred on (x,y), tip h above (h<0: below)
    c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x + w * 0.08, y - h); c.lineTo(x + w / 2, y); c.closePath();
    c.fillStyle = fill; c.fill(); c.strokeStyle = line; c.lineWidth = 1; c.stroke();
  }
  function boneShape(c, x, y, ang, len, w, col) {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.strokeStyle = '#2c261c'; c.lineWidth = w + 1.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(-len / 2, 0); c.lineTo(len / 2, 0); c.stroke();
    c.strokeStyle = col || BONE; c.lineWidth = w; c.beginPath(); c.moveTo(-len / 2, 0); c.lineTo(len / 2, 0); c.stroke();
    c.fillStyle = col || BONE; for (const s of [-1, 1]) { c.beginPath(); c.arc(s * len / 2, -w * 0.45, w * 0.62, 0, TAU); c.arc(s * len / 2, w * 0.45, w * 0.62, 0, TAU); c.fill(); }
    c.restore();
  }
  function skullHead(c, x, y, s, ang, jaw, eye) { // a small snake/skull head; jaw 0..1 opens
    c.save(); c.translate(x, y); c.rotate(ang); c.scale(s, s);
    glow(c, 0, 0, 14, eye || GREEN, 0.45);
    c.fillStyle = BONE; c.strokeStyle = '#2c261c'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-6, -4.5); c.quadraticCurveTo(2, -7.5, 9, -2); c.lineTo(9, 0); c.lineTo(-5, 1); c.closePath(); c.fill(); c.stroke();
    c.save(); c.rotate(jaw * 0.7); c.beginPath(); c.moveTo(-5, 1); c.lineTo(8.5, 0.5); c.lineTo(7, 3.5); c.lineTo(-4, 4); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#2c261c'; for (let i = 0; i < 4; i++) c.fillRect(i * 2 + 0.5, -0.6, 1, 2); c.restore();
    c.fillStyle = eye || GREEN; c.shadowColor = eye || GREEN; c.shadowBlur = 6; c.beginPath(); c.arc(-0.5, -3.2, 1.7, 0, TAU); c.fill();
    c.restore();
  }
  function hand(c, x, y, s, curl, alpha) { // a skeletal hand rising from the ground, fingers curling inward as curl 0 -> 1
    c.save(); c.translate(x, y); c.scale(s, s); c.globalAlpha *= alpha; c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = '#2c261c'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 18); c.lineTo(0, 3); c.stroke();
    c.strokeStyle = '#d9d0b4'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 18); c.lineTo(0, 3); c.stroke();
    ellipse(c, 0, 0, 5.6, 4.6, '#e8e0c8', '#2c261c', 1);
    for (let f = 0; f < 5; f++) {
      const side = (f - 2) / 2, lens = f === 0 || f === 4 ? [4.6, 3.8, 3] : [6.2, 5, 3.6];
      let ang = -Math.PI / 2 + side * 0.95, px = side * 4.2, py = -2.5 + Math.abs(side) * 1.4;
      c.beginPath(); c.moveTo(px, py);
      for (let j = 0; j < 3; j++) { ang += (-side * 1.0 - 0.25) * curl * (0.5 + j * 0.45); px += Math.cos(ang) * lens[j]; py += Math.sin(ang) * lens[j]; c.lineTo(px, py); }
      c.strokeStyle = '#2c261c'; c.lineWidth = 3.4; c.stroke(); c.strokeStyle = '#f2ead2'; c.lineWidth = 2; c.stroke();
    }
    c.restore();
  }
  function ghostBody(c, x, y, r, col, alpha, glitch, t, seed) { // a spectral silhouette of a monster, sliced and jittering as it re-forms
    const bands = 5, h = r * 2.8;
    c.save(); c.globalAlpha *= alpha;
    for (let k = 0; k < bands; k++) {
      c.save(); c.beginPath(); c.rect(x - r * 2, y - r * 1.5 + k * h / bands, r * 4, h / bands + 0.6); c.clip();
      c.translate(Math.sin(t * 31 + k * 2.1 + seed) * glitch * r, 0);
      ellipse(c, x, y, r * 1.05, r * 1.18, col, null);
      c.beginPath(); c.moveTo(x - r * 0.9, y + r * 0.6); c.lineTo(x - r * 0.45, y + r * 1.7); c.lineTo(x, y + r * 0.9); c.lineTo(x + r * 0.45, y + r * 1.7); c.lineTo(x + r * 0.9, y + r * 0.6); c.fill();
      c.restore();
    }
    ellipse(c, x - r * 0.38, y - r * 0.2, r * 0.2, r * 0.3, '#05060a'); ellipse(c, x + r * 0.38, y - r * 0.2, r * 0.2, r * 0.3, '#05060a');
    c.restore();
    glow(c, x, y, r * 2.4, col, alpha * 0.5);
  }
  function ring(c, x, y, rx, ry, col, w, a) {
    c.save(); c.globalAlpha *= a; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU); c.stroke(); c.restore();
  }
  function puff(c, x, y, r, col, a) { c.save(); c.globalAlpha *= a; c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0.1, r), 0, TAU); c.fill(); c.restore(); }

  /* ================= 1. COFFIN MAW ================= */
  function maw(p, id, x, y, big) {
    const R = reach(p, id), up = rank(p, id) >= 1, b0 = base(p, id);
    const hw = big ? 74 * R : 22 * R, n = big ? 13 : 7, snapAt = big ? 1.05 : 0.46, life = big ? 1.75 : 0.95;
    const a = spawn({ kind: 'maw', x, y, life, hw, n, big, snapAt, seed: rnd(0, 9), snapped: false, frags: [], cracked: false,
      update(dt) {
        if (big && a.t < snapAt) for (const e of near(x, y, hw * 2.1)) { // the mouth drags everything in
          const d = Math.hypot(x - e.x, y - e.y);
          if (d > 12) { const k = Math.min(d - 10, 120 * dt * (heavy(e) ? 0.3 : 1)); move(e, (x - e.x) / d * k, (y - e.y) / d * k); }
        }
        if (!a.cracked) { a.cracked = true; shake(big ? 2 : 1); }
        if (!a.snapped && a.t >= snapAt) {
          a.snapped = true; let kills = 0;
          for (const e of near(x, y, hw * 1.05)) {
            hit(e, b0 * (big ? 3.4 : 2.3), 'bone'); status(e, 'slow', 1.4, 0.55);
            if (e.hp <= 0 || e.dead) kills++;
          }
          if (up && kills) { manaUp(p, kills * (big ? 6 : 4)); text(p.x, p.y - 34, '+' + kills * (big ? 6 : 4) + ' MANA', '#7fd0ff'); }
          for (let i = 0; i < n * 2; i++) { const u = (i % n + 0.5) / n; a.frags.push({ x: x + (u - 0.5) * 2 * hw, y: y + (i < n ? 6 : -hw * 0.5), vx: rnd(-70, 70), vy: rnd(-130, -30), rot: rnd(0, TAU), vr: rnd(-9, 9), s: rnd(0.7, 1.2) }); }
          burst(x, y, BONE, big ? 26 : 12, 130); burst(x, y, GREEN, big ? 14 : 6, 90); shake(big ? 8 : 3);
        }
      },
      draw(c, cam) {
        const tt = a.t, X = x - cam.x + (big && tt > snapAt - 0.55 && tt < snapAt ? Math.sin(tt * 95) * 2.4 : 0), Y = y - cam.y;
        const crackEnd = big ? 0.32 : 0.16, open = ease(clamp((tt - crackEnd) / (snapAt - 0.1 - crackEnd), 0, 1)), close = clamp((tt - (snapAt - 0.09)) / 0.09, 0, 1);
        const fade = 1 - clamp((tt - snapAt - 0.22) / (life - snapAt - 0.22), 0, 1), cp = clamp(tt / crackEnd, 0, 1);
        c.save(); c.lineCap = 'round';
        for (let i = 0; i < 9; i++) { // cracks spread through the ground
          const ang = a.seed + i * TAU / 9, len = hw * (1.15 + ((i * 37) % 5) / 9) * cp; c.beginPath(); c.moveTo(X, Y);
          for (let k = 1; k <= 4; k++) { const f = k / 4, j = Math.sin(i * 5 + k * 2.3 + a.seed) * hw * 0.13; c.lineTo(X + Math.cos(ang) * len * f - Math.sin(ang) * j, Y + (Math.sin(ang) * len * f + Math.cos(ang) * j) * 0.55); }
          c.strokeStyle = 'rgba(8,14,10,' + 0.85 * fade + ')'; c.lineWidth = 2.6; c.stroke(); c.strokeStyle = 'rgba(154,255,122,' + 0.6 * fade + ')'; c.lineWidth = 0.9; c.stroke();
        }
        if (open > 0) {
          c.globalAlpha *= fade;
          const gap = hw * 0.95 * open * (1 - close) + 2, lowY = Y + hw * 0.18, upY = lowY - gap, tw = 2 * hw / n * 1.08;
          ellipse(c, X, Y + 2, hw * 1.02, Math.max(2, hw * 0.4 * open), '#050806'); glow(c, X, Y, hw * 1.4, GREEN, 0.55 * open * (1 - close));
          c.strokeStyle = '#cfc5a6'; c.lineWidth = Math.max(3, hw * 0.1); c.beginPath(); c.ellipse(X, lowY + hw * 0.06, hw * 1.05, hw * 0.3, 0, 0.05, Math.PI - 0.05); c.stroke();
          c.beginPath(); c.ellipse(X, upY - hw * 0.06, hw * 1.05, hw * 0.3, 0, Math.PI + 0.05, TAU - 0.05); c.stroke();
          for (let i = 0; i < n; i++) { // teeth push up one by one
            const u = (i + 0.5) / n, rise = clamp((tt - crackEnd - i * 0.024) / 0.14, 0, 1) * (a.snapped ? 1 : 1), th = (big ? hw * 0.5 : 17) * (0.72 + 0.28 * Math.sin(i * 2.7 + a.seed)) * rise;
            tri(c, X + (u - 0.5) * 2 * hw * 0.96, lowY + Math.pow((u - 0.5) * 2, 2) * hw * 0.16, tw, th, '#efe6cc', '#3a3226');
          }
          for (let i = 0; i < n - 1; i++) {
            const u = (i + 1) / n, rise = clamp((tt - crackEnd - 0.1 - i * 0.024) / 0.14, 0, 1), th = (big ? hw * 0.5 : 17) * (0.72 + 0.28 * Math.sin(i * 3.3 + a.seed)) * rise;
            tri(c, X + (u - 0.5) * 2 * hw * 0.96, upY + Math.pow((u - 0.5) * 2, 2) * hw * 0.1, tw, -th, '#f2ead2', '#3a3226');
          }
        }
        c.restore();
        for (const f of a.frags) { // the jaws break into fragments that fall back into the ground
          const ft = tt - snapAt; if (ft < 0) continue; const fa = 1 - clamp(ft / 0.8, 0, 1); if (fa <= 0) continue;
          c.save(); c.globalAlpha *= fa; c.translate(f.x - cam.x + f.vx * ft, f.y - cam.y + f.vy * ft + 280 * ft * ft); c.rotate(f.rot + f.vr * ft); tri(c, 0, 0, 5 * f.s, 8 * f.s, '#efe6cc', '#3a3226'); c.restore();
        }
      } });
    text(x, y - 18, big ? 'COFFIN MAW' : 'MAW', BONE);
    return true;
  }

  /* ================= 2. SOUL STITCH ================= */
  const links = [];
  function stitchLink(p, id, A, B, big) {
    if (links.length >= 16) { const o = links.shift(); o.done = true; }
    const b0 = base(p, id), up = rank(p, id) >= 1;
    const l = spawn({ kind: 'stitch', a: A, b: B, life: big ? 9 : 7, share: 0.5, pulse: 1, ha: A.hp, hb: B.hp, seed: rnd(0, 9),
      update() {
        if (!living(A) || !living(B)) { snap(); return; }
        const da = l.ha - A.hp, db = l.hb - B.hp;
        if (da > 0.5) { hit(B, da * l.share, 'drain'); l.pulse = 1; }
        if (db > 0.5) { hit(A, db * l.share, 'drain'); l.pulse = 1; }
        l.ha = A.hp; l.hb = B.hp; l.pulse = Math.max(0, l.pulse - 0.05);
      },
      end() { const i = links.indexOf(l); if (i >= 0) links.splice(i, 1); },
      draw(c, cam, t) {
        const tt = l.t, s = tt < 0.16 ? 0 : clamp((tt - 0.16) / 0.26, 0, 1), ax = A.x - cam.x, ay = A.y - cam.y - 3, bx = B.x - cam.x, by = B.y - cam.y - 3;
        if (tt < 0.16) { const u = tt / 0.16, px = p.x - cam.x, py = p.y - cam.y - 6; needle(c, px + (ax - px) * u, py + (ay - py) * u, Math.atan2(ay - py, ax - px)); return; }
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, amp = (1.2 + l.pulse * 6) * Math.min(1, len / 60);
        c.save(); c.lineCap = 'round'; c.globalCompositeOperation = 'lighter';
        for (const [w, col] of [[4, 'rgba(60,200,110,0.28)'], [1.5, 'rgba(190,255,200,0.95)']]) {
          c.beginPath(); c.moveTo(ax, ay);
          const segs = 14; for (let i = 1; i <= segs; i++) { const f = i / segs * s, v = Math.sin(i * 1.7 + t * (14 + l.pulse * 22) + l.seed) * amp * Math.sin(f * Math.PI); c.lineTo(ax + dx * f + nx * v, ay + dy * f + ny * v); }
          c.strokeStyle = col; c.lineWidth = w; c.stroke();
        }
        c.strokeStyle = 'rgba(210,255,215,0.9)'; c.lineWidth = 1.2; // the stitches themselves
        for (let k = 1; k < 5; k++) { const f = k / 5 * s, mx = ax + dx * f, my = ay + dy * f, v = Math.sin(k * 1.7 + t * 14 + l.seed) * amp * Math.sin(f * Math.PI); c.beginPath(); c.moveTo(mx + nx * (v - 3.5), my + ny * (v - 3.5)); c.lineTo(mx + nx * (v + 3.5), my + ny * (v + 3.5)); c.stroke(); }
        if (s < 1) needle(c, ax + dx * s, ay + dy * s, Math.atan2(dy, dx));
        c.restore();
        for (const e of [A, B]) { c.save(); c.globalAlpha *= 0.5 + 0.3 * Math.sin(t * 5 + l.seed); c.strokeStyle = GREEN; c.lineWidth = 1.2; c.beginPath(); c.arc(e.x - cam.x, e.y - cam.y - (e.r || 8) - 7, 3.4, 0, TAU); c.moveTo(e.x - cam.x - 3, e.y - cam.y - (e.r || 8) - 7); c.lineTo(e.x - cam.x + 3, e.y - cam.y - (e.r || 8) - 7); c.stroke(); c.restore(); }
      } });
    function snap() { // the thread whips apart; an upgraded stitch pulses through to the survivor
      l.done = true;
      const dead = !living(A) ? A : !living(B) ? B : null, other = dead === A ? B : A, ax = A.x, ay = A.y, bx = B.x, by = B.y;
      spawn({ kind: 'snap', cheap: true, life: 0.6, update() { }, draw(c, cam) {
        const u = a2(this), k = 1 - u, mx = (ax + bx) / 2, my = (ay + by) / 2;
        c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(190,255,200,' + k + ')'; c.lineWidth = 1.6; c.lineCap = 'round';
        for (const s of [-1, 1]) { // each half recoils toward its own end and curls
          const ex = s < 0 ? ax : bx, ey = s < 0 ? ay : by, tx = ex + (mx - ex) * (1 - u * 1.4) * 0.9, ty = ey + (my - ey) * (1 - u * 1.4) * 0.9;
          c.beginPath(); c.moveTo(ex - cam.x, ey - cam.y); c.quadraticCurveTo((ex + tx) / 2 - cam.x, (ey + ty) / 2 - cam.y + s * 16 * u, tx - cam.x, ty - cam.y); c.stroke();
        }
        c.restore();
      } });
      burst((ax + bx) / 2, (ay + by) / 2, GREEN, 6, 80);
      if (up && dead && living(other)) { hit(other, b0 * 1.5, 'drain'); pulseFx(dead.x, dead.y, other.x, other.y); text(other.x, other.y - 16, 'PULSE', GREEN); }
    }
    links.push(l); return l;
  }
  const a2 = a => clamp(a.t / a.life, 0, 1);
  function needle(c, x, y, ang) {
    c.save(); c.translate(x, y); c.rotate(ang); glow(c, 0, 0, 12, GREEN, 0.7);
    c.strokeStyle = '#e4ffe0'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-9, 0); c.lineTo(7, 0); c.stroke();
    c.beginPath(); c.arc(-9, 0, 1.8, 0, TAU); c.stroke(); c.restore();
  }
  function pulseFx(x1, y1, x2, y2) { // a bead of green light racing along a severed thread
    spawn({ kind: 'pulse', cheap: true, life: 0.35, update() { }, draw(c, cam) { const u = a2(this); glow(c, x1 + (x2 - x1) * u - cam.x, y1 + (y2 - y1) * u - cam.y, 16, '#d6ffd0', 1 - u * 0.4); } });
  }
  function stitchTap(p, id, dir) {
    const A = target(p, dir); if (!A) return false;
    const B = nearest(A.x, A.y, 190, A); if (!B) { text(p.x, p.y - 26, 'NEEDS TWO FOES', '#9fd8ff'); return false; }
    stitchLink(p, id, A, B, false); text(A.x, A.y - 20, 'STITCHED', GREEN); return true;
  }
  function stitchCharge(p, id, where) {
    const R = reach(p, id), pool = near(where.x, where.y, 112 * R).sort((q, w) => Math.hypot(q.x - where.x, q.y - where.y) - Math.hypot(w.x - where.x, w.y - where.y)).slice(0, 8);
    if (pool.length < 2) { text(p.x, p.y - 26, 'NEEDS TWO FOES', '#9fd8ff'); return false; }
    const order = [pool.shift()]; while (pool.length) { const last = order[order.length - 1]; pool.sort((q, w) => dist(q, last) - dist(w, last)); order.push(pool.shift()); }
    for (let i = 0; i < order.length - 1; i++) stitchLink(p, id, order[i], order[i + 1], true);
    if (order.length >= 3) stitchLink(p, id, order[order.length - 1], order[0], true);
    burst(where.x, where.y, GREEN, 16, 90); shake(2); return true;
  }

  /* ================= 3. CORPSE CANNON ================= */
  function cannon(p, id, ang, big) {
    const b0 = base(p, id), up = rank(p, id) >= 1, fed = [];
    let count = big ? 14 : 5, dmgMul = big ? 0.66 : 0.78;
    if (up) {
      for (const cs of corpses.filter(q => Math.hypot(q.x - p.x, q.y - p.y) <= 170).slice(0, big ? 6 : 3)) { fed.push({ x: cs.x, y: cs.y }); corpses.splice(corpses.indexOf(cs), 1); }
      count += fed.length * (big ? 2 : 1); dmgMul *= 1 + 0.08 * fed.length;
      if (fed.length) text(p.x, p.y - 36, fed.length + ' CORPSES', BONE);
    }
    const ass = big ? 0.55 : 0, fireTime = big ? 0.62 : 0.01, speed = big ? 470 : 390, range = big ? 320 : 225;
    const a = spawn({ kind: 'cannon', life: ass + fireTime + 1.9, bones: [], lodged: [], fired: 0, flash: 0, big,
      update(dt) {
        const dx = Math.cos(ang), dy = Math.sin(ang);
        if (a.t >= ass) {
          const want = Math.min(count, Math.floor((a.t - ass) / fireTime * count) + 1);
          while (a.fired < want) {
            const i = a.fired++, sp = count > 1 ? (i / (count - 1) - 0.5) * 2 * (big ? 0.12 : 0.34) + rnd(-0.02, 0.02) : 0, an = ang + sp;
            a.bones.push({ x: p.x + dx * 15, y: p.y - 4 + dy * 15, vx: Math.cos(an) * speed * rnd(0.93, 1.07), vy: Math.sin(an) * speed * rnd(0.93, 1.07), rot: rnd(0, TAU), left: range / speed });
            a.flash = 0.09;
          }
          if (a.fired === 1 && a.big) shake(2);
        }
        a.flash = Math.max(0, a.flash - dt);
        for (let i = a.bones.length - 1; i >= 0; i--) {
          const b = a.bones[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += dt * 14; b.left -= dt;
          let gone = b.left <= 0 || solid(b.x, b.y);
          if (!gone) for (const e of foes()) if (Math.hypot(e.x - b.x, e.y - b.y) <= (e.r || 8) + 4) {
            hit(e, b0 * dmgMul, 'bone'); gone = true; burst(b.x, b.y, BONE, 3, 70);
            if (a.lodged.length < 48) a.lodged.push({ e, ox: b.x - e.x, oy: b.y - e.y, rot: Math.atan2(b.vy, b.vx), t: 0 });
            break;
          }
          if (gone) a.bones.splice(i, 1);
        }
        for (let i = a.lodged.length - 1; i >= 0; i--) { a.lodged[i].t += dt; if (a.lodged[i].t > 1.4) a.lodged.splice(i, 1); }
      },
      draw(c, cam, t) {
        const dx = Math.cos(ang), dy = Math.sin(ang), px = p.x - cam.x, py = p.y - cam.y - 4;
        for (const f of fed) { const u = clamp(a.t / 0.4, 0, 1); if (u < 1) boneShape(c, f.x + (p.x - f.x) * ease(u) - cam.x, f.y + (p.y - f.y) * ease(u) - cam.y - Math.sin(u * Math.PI) * 14, u * 9, 9, 2.2); }
        if (big && a.t < ass + fireTime + 0.25) { // bones swarm around the arm and lock into a barrel
          const u = clamp(a.t / ass, 0, 1), fadeOut = 1 - clamp((a.t - ass - fireTime) / 0.25, 0, 1);
          c.save(); c.globalAlpha *= fadeOut;
          for (let i = 0; i < 9; i++) {
            const sx = px + Math.cos(i * 2.1 + 0.4) * 46, sy = py + 12 + Math.sin(i * 1.7) * 22, k = ease(clamp(u * 1.3 - i * 0.04, 0, 1)), recoil = a.flash > 0 ? -3 : 0;
            const tx = px + dx * (8 + i * 3.4 + recoil), ty = py + dy * (8 + i * 3.4 + recoil) + (i % 3 - 1) * 1.8;
            boneShape(c, sx + (tx - sx) * k, sy + (ty - sy) * k, (1 - k) * (3 + i) + ang, 11, 2.6);
          }
          glow(c, px + dx * 38, py + dy * 38, 14 + 20 * u, GREEN, 0.35 + 0.4 * u); c.restore();
        }
        if (a.flash > 0) glow(c, px + dx * 40, py + dy * 40, 24, '#d8ffc8', 0.95);
        for (const b of a.bones) { c.save(); c.globalAlpha *= 0.9; glow(c, b.x - cam.x, b.y - cam.y, 9, GREEN, 0.4); boneShape(c, b.x - cam.x, b.y - cam.y, b.rot, 9, 2.4); c.restore(); }
        for (const l of a.lodged) { if (!living(l.e)) continue; c.save(); c.globalAlpha *= 1 - clamp((l.t - 1) / 0.4, 0, 1); boneShape(c, l.e.x + l.ox - cam.x, l.e.y + l.oy - cam.y, l.rot, 9, 2.4); c.restore(); }
      } });
    p.castFlash = 0.3; return a;
  }

  /* ================= 4. GRAVE BELL ================= */
  function bellShape(c, x, y, s, swing, cracks, alpha, seed, t) { // a spectral bell hung from (x,y): see-through, ribbed and runed, with a skull on its flank and ectoplasm dripping from the rim
    t = t || 0; c.save(); c.translate(x, y); c.rotate(swing); c.scale(s, s); c.globalAlpha *= alpha;
    // the hanging chain
    c.strokeStyle = 'rgba(160,220,200,0.8)'; c.lineWidth = 2; for (let k = 0; k < 3; k++) { c.beginPath(); c.ellipse(0, -20 + k * 5.5, 2.6, 3.3, 0, 0, TAU); c.stroke(); }
    c.strokeStyle = '#5a6a60'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -5); c.lineTo(0, -1); c.stroke();
    // the body: a translucent glass of green light, brighter at the lip
    const g = c.createLinearGradient(-15, 0, 15, 0); g.addColorStop(0, 'rgba(60,160,130,0.55)'); g.addColorStop(0.4, 'rgba(200,255,235,0.8)'); g.addColorStop(0.6, 'rgba(150,240,210,0.65)'); g.addColorStop(1, 'rgba(40,120,100,0.55)');
    c.fillStyle = g; c.strokeStyle = 'rgba(220,255,245,0.95)'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-5, 0); c.bezierCurveTo(-6, 11, -11, 18, -15, 27); c.lineTo(15, 27); c.bezierCurveTo(11, 18, 6, 11, 5, 0); c.closePath(); c.fill(); c.stroke();
    c.save(); c.clip(); // ribs, rune bands and the skull emblem are cut into the glass
    c.strokeStyle = 'rgba(8,40,32,0.55)'; c.lineWidth = 1; for (const yy of [8, 15, 22]) { c.beginPath(); c.moveTo(-16, yy); c.quadraticCurveTo(0, yy + 3, 16, yy); c.stroke(); }
    c.strokeStyle = 'rgba(230,255,245,0.55)'; for (let k = -3; k <= 3; k++) { c.beginPath(); c.moveTo(k * 1.6, 1); c.quadraticCurveTo(k * 4.2, 14, k * 5.4, 27); c.stroke(); }
    c.fillStyle = 'rgba(8,40,32,0.7)'; for (let k = 0; k < 6; k++) { const rx = -11 + k * 4.4, ry = 24.6; c.fillRect(rx, ry - 1.6, 1, 3.2); c.fillRect(rx + 1, ry - 1.6, 1.6, 1); c.fillRect(rx + 1, ry + 0.4, 1.6, 1); }
    c.fillStyle = 'rgba(10,50,40,0.75)'; c.beginPath(); c.arc(0, 13, 3.6, 0, TAU); c.fill(); c.fillRect(-1.8, 15, 3.6, 2.6); c.fillStyle = 'rgba(190,255,235,0.95)'; c.fillRect(-2, 12, 1.5, 1.6); c.fillRect(0.6, 12, 1.5, 1.6);
    c.restore();
    ellipse(c, 0, 27, 15, 3.6, 'rgba(8,40,32,0.85)', '#d6fff0', 1.2); ellipse(c, 0, 0, 5, 1.8, 'rgba(160,255,225,0.9)', '#d6fff0', 1);
    ellipse(c, 0, 29 + swing * -5, 3.2, 3.6, 'rgba(200,240,225,0.95)', '#2a5a4a', 1);
    c.strokeStyle = '#05100c'; c.lineWidth = 1.5; c.lineJoin = 'round'; // cracks creep up from the rim
    for (let i = 0; i < cracks; i++) { const bx = -10 + ((i * 7 + seed * 3) % 20), ln = 10 + i * 4; c.beginPath(); c.moveTo(bx, 27); c.lineTo(bx + 2, 27 - ln * 0.4); c.lineTo(bx - 2, 27 - ln * 0.7); c.lineTo(bx + 1, 27 - ln); c.stroke(); c.save(); c.strokeStyle = 'rgba(190,255,235,0.8)'; c.lineWidth = 0.7; c.stroke(); c.restore(); }
    // ectoplasm drips and wisps trail from the lip
    for (let k = 0; k < 5; k++) { const ph = (t * 0.7 + k * 0.21 + seed * 0.1) % 1, wx = -12 + k * 6 + Math.sin(t * 3 + k) * 2; c.globalAlpha *= 1; c.save(); c.globalAlpha *= (1 - ph) * 0.7; c.fillStyle = 'rgba(170,255,225,0.9)'; c.beginPath(); c.ellipse(wx, 29 + ph * 20, 1.6 * (1 - ph * 0.5), 3 + ph * 3, 0, 0, TAU); c.fill(); c.restore(); }
    c.restore();
  }
  function bell(p, id, x, y, big) {
    const R = reach(p, id), b0 = base(p, id), up = rank(p, id) >= 1;
    const tolls = big ? [{ at: 0.6, r: 72, m: 1.35 }, { at: 1.25, r: 108, m: 1.95 }, { at: 1.9, r: 148, m: 2.9 }] : [{ at: 0.42, r: 74, m: 1.9 }];
    const life = big ? 3.4 : 1.7, scale = big ? 1.9 : 1, seed = Math.floor(rnd(0, 9));
    const a = spawn({ kind: 'bell', life, rung: 0, ripples: [], ghosts: [], shards: null,
      update(dt) {
        while (a.rung < tolls.length && a.t >= tolls[a.rung].at) {
          const T = tolls[a.rung], last = a.rung === tolls.length - 1, rr = T.r * R; a.rung++;
          for (const e of near(x, y, rr)) {
            hit(e, b0 * T.m * 1.6, 'bone'); status(e, 'stun', last ? 0.7 : 0.5); (Math.hypot(e.x - x, e.y - y) < 8 ? push(e, p.x, p.y, last ? 46 : 28) : push(e, x, y, last ? 46 : 28)); // heavier toll: knocked back hard
            if (living(e) && !heavy(e)) { e.confuseT = Math.max(e.confuseT || 0, last ? 3.2 : 2.2); e.blindT = Math.max(e.blindT || 0, 1.2); } // and dazed: they stumble about confused
            if (last && up && living(e) && !heavy(e) && !e.elite && e.maxHp && e.hp <= e.maxHp * (big ? 0.3 : 0.2)) { hit(e, e.hp + 5, 'curse'); text(e.x, e.y - 18, 'TOLLED', '#d6fff0'); }
          }
          a.ripples.push({ t: 0, r: rr, last });
          for (let g = 0; g < (last ? 9 : 6); g++) a.ghosts.push({ ang: g * TAU / (last ? 9 : 6) + rnd(0, 0.5), t: 0, r: rr, seed: rnd(0, 9) }); // wailing spirits are flung out with the ring
          burst(x, y, TEAL, 10 + a.rung * 4, 120); shake(3 + a.rung * 2);
          text(x, y - 56 * scale, last && big ? 'FINAL TOLL' : 'TOLL', '#d6fff0');
          if (last) a.shards = Array.from({ length: 12 }, () => ({ vx: rnd(-90, 90), vy: rnd(-140, -30), rot: rnd(0, TAU), vr: rnd(-8, 8) }));
        }
        for (const r of a.ripples) r.t += dt;
        for (const g of a.ghosts) g.t += dt;
      },
      draw(c, cam, t) {
        const X = x - cam.x, Y = y - cam.y, tt = a.t, lastAt = a.rung ? tolls[a.rung - 1].at : 0, hover = 52 * scale;
        for (const r of a.ripples) { // green ripples distorting the ground
          const u = clamp(r.t / 0.9, 0, 1); if (u >= 1) continue;
          for (let k = 0; k < 3; k++) { const uu = clamp(u - k * 0.08, 0, 1); ring(c, X, Y, r.r * uu, r.r * uu * 0.62, k ? 'rgba(125,255,216,0.5)' : '#d6fff0', 3.2 * (1 - uu) + 0.6, 1 - uu); }
          c.save(); c.globalAlpha *= (1 - u) * 0.18; c.fillStyle = TEAL; c.beginPath(); c.ellipse(X, Y, r.r * u, r.r * u * 0.62, 0, 0, TAU); c.fill(); c.restore();
        }
        for (const g of a.ghosts) { // ghost faces rush outward on the shockwave and fade
          const u = clamp(g.t / 0.9, 0, 1); if (u >= 1) continue; const d = g.r * (0.15 + 0.85 * ease(u));
          ghostBody(c, X + Math.cos(g.ang) * d, Y + Math.sin(g.ang) * d * 0.62 - 10, 8, 'rgba(190,255,230,1)', 0.75 * (1 - u), 0.2 + u, t, g.seed);
        }
        if (tt < life - 0.5 || !a.shards) {
          const drop = Math.max(0, 0.26 - tt) * 520 * scale, swing = Math.sin((tt - lastAt) * 22) * 0.3 * Math.exp(-(tt - lastAt) * 3.2) * (a.rung ? 1 : 0);
          ellipse(c, X, Y, 15 * scale, 5 * scale, 'rgba(0,0,0,0.3)'); glow(c, X, Y - hover + 18 * scale, 40 * scale, TEAL, 0.35);
          glow(c, X, Y - hover + 8 * scale, 62 * scale, '#b9ffd8', 0.22); bellShape(c, X, Y - hover - drop, scale, swing + Math.sin(t * 2.4) * 0.03, a.rung + (big ? 1 : 0), 0.95, seed, t);
        }
        if (a.shards) { const ft = tt - tolls[tolls.length - 1].at; if (ft > 0.25) for (const s of a.shards) { const f = ft - 0.25, fa = 1 - clamp(f / 0.9, 0, 1); if (fa <= 0) continue; c.save(); c.globalAlpha *= fa; c.translate(X + s.vx * f, Y - hover + s.vy * f + 300 * f * f); c.rotate(s.rot + s.vr * f); tri(c, 0, 0, 7, 10, 'rgba(190,255,230,0.9)', '#2a5a4a'); c.restore(); } }
      } });
    p.castFlash = 0.3; return a;
  }

  /* ================= 5. UNBURIAL ================= */
  function grasp(p, id, e, big, b0, up) {
    if (e.gripped && actors.includes(e.gripped)) { e.gripped.life = Math.max(e.gripped.life, e.gripped.t + 1.4); return; }
    const mode = heavy(e) ? 'slow' : (e.elite && up) ? 'squeeze' : 'root';
    const life = (big ? 1.7 : 2.0) + 0.15 * rank(p, id), hold = { x: e.x, y: e.y };
    const a = spawn({ kind: 'grasp', life, e, big, mode, grabbed: false, tick: 0, crushed: false,
      update(dt) {
        if (!living(e)) { a.done = true; e.gripped = null; return; }
        if (!a.grabbed && a.t >= 0.36) { a.grabbed = true; hit(e, b0 * (big ? 0.9 : 1.2), 'bone'); burst(e.x, e.y, '#8a6a46', 8, 80); }
        if (a.grabbed) {
          if (mode === 'root') { e.x = hold.x + Math.sin(a.t * 43) * 1.2; e.y = hold.y + Math.cos(a.t * 37) * 0.8; e.state = 'stunned'; e.t = Math.max(e.t || 0, 0.3); e.stunT = Math.max(e.stunT || 0, 0.25); }
          else { status(e, 'slow', 0.3, 0.42); a.tick -= dt; if (mode === 'squeeze' && a.tick <= 0) { a.tick = 0.4; hit(e, b0 * 0.85, 'bone'); burst(e.x, e.y, BONE, 3, 60); } }
        }
        if (!a.crushed && a.t >= life - 0.02) { a.crushed = true; hit(e, b0 * (big ? 2.7 : 1.7), 'bone'); burst(e.x, e.y, '#8a6a46', 12, 120); burst(e.x, e.y, BONE, 6, 100); shake(big ? 5 : 3); }
      },
      end() { e.gripped = null; },
      draw(c, cam) {
        if (!living(e) && !a.crushed) return;
        const X = e.x - cam.x, Y = e.y - cam.y, r = e.r || 8, s = Math.max(0.8, r / 10) * 0.85, tt = a.t;
        const rise = ease(clamp(tt / 0.34, 0, 1)), curl = ease(clamp((tt - 0.3) / 0.28, 0, 1)), out = 1 - clamp((tt - life + 0.05) / 0.3, 0, 1);
        c.save(); c.globalAlpha *= out;
        ellipse(c, X, Y + r * 0.7, r * (1 + rise * 0.7), r * 0.55 * (0.4 + rise * 0.6), 'rgba(40,26,14,0.75)'); // churned soil
        for (let i = 0; i < 6; i++) { const aa = i * 1.05 + 0.3, d = r * (0.9 + rise * 0.8), lift = Math.sin(clamp(tt * 2.2 - i * 0.1, 0, 1) * Math.PI) * 9; puff(c, X + Math.cos(aa) * d, Y + r * 0.7 + Math.sin(aa) * d * 0.4 - lift, 1.7, '#7a5a36', 0.9); }
        for (const [ox, k] of big ? [[-r * 0.55, 0.8], [r * 0.55, 0.8], [0, 1]] : [[0, 1]]) hand(c, X + ox, Y + r * 0.55 - (1 - rise) * 20 * s * 0.8, s * k, curl, rise);
        if (a.grabbed && mode !== 'slow') { c.strokeStyle = 'rgba(154,255,122,0.5)'; c.lineWidth = 1; for (let i = 0; i < 3; i++) { const sh = Math.sin(tt * 40 + i * 2) * 2.5; c.beginPath(); c.moveTo(X - r - 4, Y - r * 0.5 + i * 5 + sh); c.lineTo(X - r - 9, Y - r * 0.5 + i * 5 - sh); c.stroke(); } }
        c.restore();
      } });
    e.gripped = a; return a;
  }
  function unburyTap(p, id, dir) {
    const t = target(p, dir); if (!t) return false;
    grasp(p, id, t, false, base(p, id), rank(p, id) >= 1); text(t.x, t.y - 22, heavy(t) ? 'GRIP' : 'UNBURIED', '#d8c39a'); return true;
  }
  function unburyCharge(p, id, where) {
    const R = reach(p, id), pool = near(where.x, where.y, 88 * R).slice(0, 7), b0 = base(p, id), up = rank(p, id) >= 1;
    for (let i = 0; i < 4; i++) { // decorative hands claw up all over the patch
      const an = rnd(0, TAU), d = rnd(10, 80 * R), hx = where.x + Math.cos(an) * d, hy = where.y + Math.sin(an) * d * 0.7, dl = rnd(0, 0.4);
      spawn({ kind: 'deco', cheap: true, life: 1.5, update() { }, draw(c, cam) { const tt = this.t - dl; if (tt < 0) return; const u = clamp(tt / 0.3, 0, 1), o = 1 - clamp((tt - 1.0) / 0.4, 0, 1); hand(c, hx - cam.x, hy - cam.y + (1 - ease(u)) * 18, 0.95, 0.15 + 0.6 * Math.sin(tt * 3) ** 2, o * ease(u)); } });
    }
    spawn({ kind: 'plot', cheap: true, life: 1.7, update() { }, draw(c, cam, t) { const u = a2(this); ring(c, where.x - cam.x, where.y - cam.y, 88 * R * (0.6 + u * 0.4), 88 * R * 0.62 * (0.6 + u * 0.4), '#a8895a', 2, 1 - u); } });
    if (!pool.length) { text(where.x, where.y - 16, 'UNBURIAL', '#d8c39a'); return true; }
    for (const e of pool) grasp(p, id, e, true, b0, up);
    shake(3); text(where.x, where.y - 18, 'UNBURIAL', '#d8c39a'); return true;
  }

  /* ================= 6. MARROW SERPENT ================= */
  function serpent(p, id, from, targets, big) {
    const b0 = base(p, id), up = rank(p, id) >= 1, hist = [{ x: from.x, y: from.y - 4 }], list = targets.slice();
    let segs = big ? 20 : 9, dmgMul = 1, ang = from.a ?? 0, idx = 0, bites = 0, coil = 0, state = 'seek', dissolve = 0, jaw = 0;
    const speed = big ? 235 : 255, a = spawn({ kind: 'serpent', life: big ? 9 : 4.2, hist,
      update(dt) {
        const head = hist[hist.length - 1];
        jaw = Math.max(0, jaw - dt * 3);
        if (state === 'done') { dissolve += dt; if (dissolve > 0.5) a.done = true; return; }
        const cur = list[idx];
        if (!living(cur)) { // retarget or finish
          const nx = nearest(head.x, head.y, 220, new Set(list.slice(0, idx))); if (nx && idx < list.length) list[idx] = nx; else if (idx < list.length - 1) idx++; else { state = 'done'; return; }
          return;
        }
        const d = Math.hypot(cur.x - head.x, cur.y - head.y), isLast = idx === list.length - 1;
        if (state === 'seek') {
          const want = Math.atan2(cur.y - head.y, cur.x - head.x) + Math.sin(a.t * 9 + idx) * (big ? 0.7 : 0.55) * Math.min(1, d / 50);
          let diff = Math.atan2(Math.sin(want - ang), Math.cos(want - ang)); ang += clamp(diff, -9 * dt, 9 * dt);
          const nx = head.x + Math.cos(ang) * speed * dt, ny = head.y + Math.sin(ang) * speed * dt;
          if (!solid(nx, ny)) hist.push({ x: nx, y: ny }); else ang += 1.2;
          if (d <= (cur.r || 8) + 9) {
            jaw = 1; bites++;
            if (!isLast || !big) { hit(cur, b0 * (big ? 1.2 : 2.1) * dmgMul, 'bone'); burst(cur.x, cur.y, BONE, 5, 90); if (!living(cur) && up) { segs += 3; dmgMul += 0.08; text(head.x, head.y - 14, 'GROWS', GREEN); } if (isLast) state = 'done'; else idx++; }
            else { state = 'coil'; coil = 0; hit(cur, b0 * 0.8, 'bone'); }
          }
        } else if (state === 'coil') { // wraps its last prey, then crushes
          coil += dt; const cur2 = list[idx], rr = (cur2.r || 8) + 8, aa = coil * 8 + 0.5;
          hist.push({ x: cur2.x + Math.cos(aa) * rr, y: cur2.y + Math.sin(aa) * rr * 0.8 - 3 }); status(cur2, 'slow', 0.3, 0.3);
          if (coil >= 1.15) { jaw = 1; hit(cur2, b0 * 3.3 * dmgMul, 'bone'); burst(cur2.x, cur2.y, BONE, 14, 130); burst(cur2.x, cur2.y, GREEN, 8, 90); shake(5); if (!living(cur2) && up) { segs += 3; dmgMul += 0.08; } state = 'done'; }
        }
        const keep = segs * 4 + 80; if (hist.length > keep) hist.splice(0, hist.length - keep);
      },
      draw(c, cam) {
        const n = Math.min(segs, Math.floor((hist.length - 1) / 3) + 1), fade = state === 'done' ? 1 - clamp(dissolve / 0.5, 0, 1) : 1;
        c.save(); c.globalAlpha *= fade;
        for (let i = n - 1; i >= 0; i--) { // tail to neck
          const h = hist[Math.max(0, hist.length - 1 - i * 3)], f = 1 - i / Math.max(1, n), sz = (big ? 2.6 : 2) + f * (big ? 3.4 : 2.6), X = h.x - cam.x, Y = h.y - cam.y;
          if (i % 2 === 0) glow(c, X, Y, sz * 3, GREEN, 0.22);
          ellipse(c, X, Y + 1.5, sz, sz * 0.55, 'rgba(0,0,0,0.25)');
          const pv = hist[Math.max(0, hist.length - 2 - i * 3)], an = Math.atan2(h.y - pv.y, h.x - pv.x) + Math.PI / 2;
          c.strokeStyle = '#d9d0b4'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(X - Math.cos(an) * sz * 1.5, Y - Math.sin(an) * sz * 1.5); c.lineTo(X + Math.cos(an) * sz * 1.5, Y + Math.sin(an) * sz * 1.5); c.stroke(); // a rib
          ellipse(c, X, Y, sz, sz * 0.9, BONE, '#2c261c', 1);
        }
        const hh = hist[hist.length - 1], ph = hist[Math.max(0, hist.length - 3)];
        skullHead(c, hh.x - cam.x, hh.y - cam.y, big ? 1.5 : 1.1, state === 'coil' ? coil * 8 + 2.1 : Math.atan2(hh.y - ph.y, hh.x - ph.x), Math.max(jaw, 0.25 + 0.2 * Math.sin(a.t * 14)), GREEN);
        c.restore();
      } });
    p.castFlash = 0.3; return a;
  }
  function serpentTap(p, id, dir) {
    const t = target(p, dir, 300); if (!t) return false;
    serpent(p, id, { x: p.x, y: p.y, a: Math.atan2(t.y - p.y, t.x - p.x) }, [t], false); return true;
  }
  function serpentCharge(p, id, where) {
    const pool = near(where.x, where.y, 190 * reach(p, id)); if (!pool.length) { const t = nearest(p.x, p.y, 300); if (!t) return false; pool.push(t); }
    const order = []; let cur = { x: p.x, y: p.y }; const left = pool.slice(0, 7);
    while (left.length && order.length < 6) { left.sort((q, w) => Math.hypot(q.x - cur.x, q.y - cur.y) - Math.hypot(w.x - cur.x, w.y - cur.y)); cur = left.shift(); order.push(cur); }
    serpent(p, id, { x: p.x, y: p.y, a: Math.atan2(order[0].y - p.y, order[0].x - p.x) }, order, true); shake(2); return true;
  }

  /* ================= 7. BORROWED DEATH ================= */
  function borrow(p, id, src, victimFn, dmgBase, big, delay) {
    const up = rank(p, id) >= 1, el = up ? elementOf(src) : 'none', col = ELEM_COL[el], aw = Math.atan2(src.y - p.y, src.x - p.x);
    const bx = src.x + Math.cos(aw) * 34, by = src.y + Math.sin(aw) * 34, r = src.r || 8; // the copy peels off the far side
    let victim = null, struck = false;
    const a = spawn({ kind: 'borrowed', life: 1.7 + delay, x0: src.x, y0: src.y, seed: rnd(0, 9),
      update() {
        const tt = a.t - delay;
        if (tt >= 0.42 && !victim) victim = victimFn(a) || src;
        if (tt >= 0.7 && !struck && victim) {
          struck = true;
          if (living(victim)) { hit(victim, dmgBase + (src.dmg || 6) * (big ? 1.3 : 2.2), 'curse'); applyElement(p, el, victim, dmgBase); burst(victim.x, victim.y, col, 10, 120); shake(2); }
        }
        if (tt > 1.35) a.done = true;
      },
      draw(c, cam, t) {
        const tt = a.t - delay; if (tt < 0) return;
        const peel = ease(clamp(tt / 0.42, 0, 1)), wind = ease(clamp((tt - 0.42) / 0.28, 0, 1)), lunge = clamp((tt - 0.62) / 0.1, 0, 1), out = 1 - clamp((tt - 0.78) / 0.5, 0, 1);
        let x = a.x0 + (bx - a.x0) * peel, y = a.y0 + (by - a.y0) * peel;
        if (victim && tt > 0.42) { const vx = victim.x, vy = victim.y, back = -wind * 12, d = Math.hypot(vx - bx, vy - by) || 1; x = bx + (vx - bx) * lunge + (bx - vx) / d * back * (1 - lunge); y = by + (vy - by) * lunge + (by - vy) / d * back * (1 - lunge); }
        ghostBody(c, x - cam.x, y - cam.y, r, col, 0.75 * out * (0.4 + 0.6 * peel), (1 - peel) * 0.9 + 0.12, t, a.seed);
        if (peel < 1) { c.save(); c.globalAlpha *= (1 - peel) * 0.6; c.strokeStyle = col; c.lineWidth = 1; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(a.x0 - cam.x + (i - 1.5) * 3, a.y0 - cam.y); c.lineTo(x - cam.x + (i - 1.5) * 3, y - cam.y); c.stroke(); } c.restore(); }
        if (struck && out > 0 && victim) { const u = clamp((tt - 0.7) / 0.35, 0, 1); ring(c, victim.x - cam.x, victim.y - cam.y, 8 + 22 * u, (8 + 22 * u) * 0.7, col, 2.4, 1 - u); }
      } });
    return a;
  }
  function borrowedTap(p, id, dir) {
    const t = target(p, dir); if (!t) return false;
    borrow(p, id, t, () => t, base(p, id) * 1.5, false, 0); text(t.x, t.y - 22, 'BORROWED', '#bfe9ff'); return true;
  }
  function borrowedCharge(p, id, where) {
    const pool = near(where.x, where.y, 120 * reach(p, id)).slice(0, 4), b0 = base(p, id);
    if (pool.length < 1) return false;
    pool.forEach((e, i) => borrow(p, id, e, () => nearest(e.x, e.y, 230, e) || e, b0 * 1.25, true, i * 0.12));
    shake(2); text(where.x, where.y - 18, 'BORROWED DEATH', '#bfe9ff'); return true;
  }

  /* ================= 8. DEATH ECHO ================= */
  const marks = new Set();
  function echoBlast(p, id, x, y, r, col, power, shape) {
    const b0 = base(p, id), up = rank(p, id) >= 1, rad = 62 * reach(p, id) * (1 + (power - 1) * 0.5);
    const a = spawn({ kind: 'echo', life: 1.25, x, y, boomed: false, seed: rnd(0, 9),
      update() {
        if (!a.boomed && a.t >= 0.62) {
          a.boomed = true;
          for (const e of near(x, y, rad)) hit(e, b0 * 2.0 * power, 'curse');
          if (up) for (const m of [...marks]) { // an echo sets off every other mark nearby, which echo in turn
            if (!living(m.e) || Math.hypot(m.e.x - x, m.e.y - y) > 150) continue;
            hit(m.e, b0 * 1.6 * power, 'curse'); pulseFx(x, y, m.e.x, m.e.y);
          }
          burst(x, y, VIOLET, 18, 140); burst(x, y, TEAL, 8, 100); shake(4);
        }
        if (a.t > 0.9) a.done = true;
      },
      draw(c, cam, t) {
        const X = x - cam.x, Y = y - cam.y, form = clamp(a.t / 0.52, 0, 1);
        if (a.t < 0.7) { const collapse = clamp((a.t - 0.52) / 0.12, 0, 1); ghostBody(c, X, Y, r * (1 - collapse * 0.6), 'rgba(' + '210,190,255' + ',1)', (0.35 + 0.5 * form) * (1 - collapse), (1 - form) * 1.1 + 0.15, t, a.seed); }
        if (a.boomed) { const u = clamp((a.t - 0.62) / 0.5, 0, 1); ring(c, X, Y, rad * (0.2 + u * 0.8), rad * (0.2 + u * 0.8) * 0.65, '#e4ccff', 3.5 * (1 - u) + 1, 1 - u); ring(c, X, Y, rad * u * 0.6, rad * u * 0.39, TEAL, 2, 1 - u); glow(c, X, Y, rad * 1.1, VIOLET, (1 - u) * 0.6); }
        else { ring(c, X, Y, 14 + 40 * (1 - form), (14 + 40 * (1 - form)) * 0.65, VIOLET, 1.4, 0.4 + 0.5 * form); } // gathering
      } });
    return a;
  }
  function echoSkull(c, X, Y, t, alpha, seed) { // a glowing purple skull, jaw working, eyes burning, wisps curling off it
    glow(c, X, Y, 22, VIOLET, 0.55 * alpha); glow(c, X, Y, 11, '#e4ccff', 0.35 * alpha);
    c.save(); c.translate(X, Y + Math.sin(t * 3 + seed) * 1.8); c.globalAlpha *= alpha;
    for (let k = 0; k < 4; k++) { const ph = (t * 0.8 + k / 4 + seed) % 1; c.save(); c.globalAlpha *= (1 - ph) * 0.8; c.strokeStyle = '#c9a8ff'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-6 + k * 4, -2 - ph * 6); c.quadraticCurveTo(-8 + k * 5 + Math.sin(ph * 6 + k) * 3, -10 - ph * 16, -5 + k * 3, -18 - ph * 22); c.stroke(); c.restore(); }
    c.fillStyle = '#efdcff'; c.strokeStyle = '#7a4acb'; c.lineWidth = 1; c.beginPath(); c.arc(0, -1, 6.2, 0, TAU); c.fill(); c.stroke();
    const jaw = 1.2 + 1.6 * (0.5 + 0.5 * Math.sin(t * 6 + seed)); c.fillRect(-3.4, 4 + jaw * 0.4, 6.8, 3.2); c.strokeRect(-3.4, 4 + jaw * 0.4, 6.8, 3.2);
    c.fillStyle = '#1a0a30'; c.fillRect(-4, -3, 3, 3.2); c.fillRect(1, -3, 3, 3.2); c.fillRect(-0.8, 1.6, 1.6, 2);
    const eg = 0.6 + 0.4 * Math.sin(t * 9 + seed); c.fillStyle = 'rgba(200,120,255,' + eg + ')'; c.fillRect(-3, -2.2, 1.6, 1.6); c.fillRect(1.6, -2.2, 1.6, 1.6);
    c.strokeStyle = 'rgba(70,30,130,0.8)'; c.beginPath(); for (let k = -2; k <= 2; k++) { c.moveTo(k * 1.4, jaw * 0.4 + 4); c.lineTo(k * 1.4, jaw * 0.4 + 7.2); } c.stroke();
    c.restore();
  }
  function markFoe(p, id, e, life) {
    for (const m of marks) if (m.e === e) { m.life = life; m.max = life; return; }
    const m = { e, life, max: life, seed: rnd(0, 9) }; marks.add(m);
    const mk = spawn({ kind: 'mark', cheap: true, life: life + 1, e,
      update(dt) { m.life -= dt; if (!living(e) || m.life <= 0) mk.done = true; },
      end() { marks.delete(m); },
      onDeath(dead) { if (dead === e) { echoBlast(p, id, e.x, e.y, e.r || 8, '#d2beff', 1); mk.done = true; } },
      draw(c, cam, t) {
        if (!living(e)) return;
        const al = clamp(m.life / m.max, 0, 1) * 0.95 + 0.05, X = e.x - cam.x, Y = e.y - cam.y - (e.r || 8) - 18; // fully bright at first, fading slowly to nothing
        echoSkull(c, X, Y, t, al, m.seed);
        ring(c, e.x - cam.x, e.y - cam.y + (e.r || 8) * 0.6, (e.r || 8) + 5 + Math.sin(t * 4) * 1.5, ((e.r || 8) + 5) * 0.6, VIOLET, 1.2, 0.7 * al);
      } });
    if (!actors.includes(mk)) marks.delete(m);
  }
  const CURSE_SECONDS = 5;
  // tap: nothing without a curse; otherwise purple soul-smoke swirls out of you and then every cursed foe takes a small hit
  function echoTap(p, id) {
    const cursed = [...marks].filter(m => living(m.e)).map(m => m.e);
    if (!cursed.length) { text(p.x, p.y - 22, 'No Targets', '#e4ccff'); return false; }
    const b0 = base(p, id) * 0.55;
    const a = spawn({ kind: 'echoswirl', life: 0.95, fired: false, seed: rnd(0, 9),
      update() {
        if (!a.fired && a.t >= 0.4) { a.fired = true; for (const e of cursed) if (living(e)) { hit(e, b0, 'curse'); burst(e.x, e.y, VIOLET, 8, 90); } shake(2); }
      },
      draw(c, cam, t) {
        const px = p.x - cam.x, py = p.y - cam.y - 6, u = clamp(a.t / 0.4, 0, 1), out = 1 - clamp((a.t - 0.4) / 0.5, 0, 1);
        for (let k = 0; k < 3; k++) { // a swirl of violet smoke spins round the necromancer, then streams to each cursed foe
          for (let i = 0; i < 16; i++) { const f = i / 16, ang = t * 9 + f * 9 + k * 2.1, rad = (6 + 30 * (1 - f)) * (1 - u * 0.2); puff(c, px + Math.cos(ang) * rad, py + Math.sin(ang) * rad * 0.6, 5 * (1 - f * 0.6) * out, k ? '#b27bff' : '#d9b8ff', 0.5 * out * (1 - f * 0.5)); }
        }
        glow(c, px, py, 46 * (1 - u * 0.4), VIOLET, 0.5 * out);
        for (const e of cursed) { if (!living(e)) continue; const ex = e.x - cam.x, ey = e.y - cam.y - 8, v = clamp((a.t - 0.12) / 0.3, 0, 1);
          for (let i = 0; i < 9; i++) { const f = clamp(v - i * 0.05, 0, 1); puff(c, px + (ex - px) * f + Math.sin(f * 9 + i + t * 6) * 7, py + (ey - py) * f + Math.cos(f * 7 + i) * 4, 4.5 * (1 - f * 0.4) * out, i % 2 ? '#c9a2ff' : '#e4ccff', 0.6 * out); }
          if (a.fired) { const w = clamp((a.t - 0.4) / 0.4, 0, 1); ring(c, ex, ey + 8, 6 + 28 * w, (6 + 28 * w) * 0.6, '#e4ccff', 2.2 * (1 - w) + 0.5, 1 - w); glow(c, ex, ey, 26 * (1 - w * 0.4), VIOLET, 0.7 * (1 - w)); }
        }
      } });
    p.castFlash = 0.25; text(p.x, p.y - 26, 'ECHO', '#e4ccff'); return true;
  }
  // hold: curse every foe in the circle with a glowing skull that fades over 5 seconds; one that dies cursed explodes in purple smoke
  function echoCharge(p, id, where) {
    const rad = 100 * reach(p, id), foes = near(where.x, where.y, rad).filter(e => living(e)).slice(0, 14);
    const circle = spawn({ kind: 'echocast', life: 1.3, seed: rnd(0, 9),
      draw(c, cam, t) {
        const X = where.x - cam.x, Y = where.y - cam.y, u = clamp(circle.t / 0.3, 0, 1), out = 1 - clamp((circle.t - 0.7) / 0.6, 0, 1), sweep = clamp(circle.t / 0.5, 0, 1);
        c.save(); c.globalAlpha *= out * u;
        ellipse(c, X, Y, rad, rad * 0.62, 'rgba(70,30,120,0.2)', 'rgba(200,160,255,0.85)', 2.2); ring(c, X, Y, rad * sweep, rad * sweep * 0.62, '#e4ccff', 3 * (1 - sweep) + 1, 1 - sweep * 0.4);
        for (let i = 0; i < 8; i++) { const aa = i * TAU / 8 + t * 0.8, rx = X + Math.cos(aa) * rad * 0.8, ry = Y + Math.sin(aa) * rad * 0.5; glow(c, rx, ry, 10, VIOLET, 0.5); puff(c, rx, ry - 6, 4, '#d2beff', 0.7); }
        for (let i = 0; i < 12; i++) { const ph = (t * 0.7 + i / 12) % 1; puff(c, X + Math.cos(i * 2.4) * rad * 0.6, Y + Math.sin(i * 2.4) * rad * 0.35 - ph * 36, 5 * (1 - ph), '#b27bff', 0.7 * (1 - ph)); }
        c.restore();
      } });
    for (const e of foes) { markFoe(p, id, e, CURSE_SECONDS); text(e.x, e.y - (e.r || 8) - 30, 'CURSED', '#e4ccff'); burst(e.x, e.y, VIOLET, 6, 70); }
    burst(where.x, where.y, VIOLET, 22, 110); shake(2); p.castFlash = 0.3; return true;
  }

  /* ================= 9. FLESH MARIONETTE ================= */
  function puppeteer(p, id, e, dur) {
    if (e.puppet && actors.includes(e.puppet)) { e.puppet.life = Math.max(e.puppet.life, e.puppet.t + dur); return; }
    const b0 = base(p, id), up = rank(p, id) >= 1, R = reach(p, id); let cd = 0, victim = null, look = 0, lunge = 0;
    const a = spawn({ kind: 'puppet', life: dur, e, seed: rnd(0, 9),
      update(dt) {
        if (!living(e)) { a.done = true; return; }
        e.state = 'stunned'; e.t = Math.max(e.t || 0, 0.3); e.stunT = Math.max(e.stunT || 0, 0.25); // its own mind is gone
        look -= dt; cd -= dt; lunge = Math.max(0, lunge - dt);
        if (look <= 0 || !living(victim)) { look = 0.5; victim = nearest(e.x, e.y, 280, e); }
        if (victim) {
          const d = Math.hypot(victim.x - e.x, victim.y - e.y), stepOn = Math.floor(a.t * 6 + a.seed) % 2 === 0, sp = (e.spd || 50) * 1.2 * (stepOn ? 1 : 0.2);
          if (d > (e.r || 8) + (victim.r || 8) + 3) move(e, (victim.x - e.x) / d * sp * dt, (victim.y - e.y) / d * sp * dt);
          else if (cd <= 0) { cd = 0.55; lunge = 0.2; hit(victim, (e.dmg || 6) * 1.5 + b0 * 0.55, 'bone'); burst(victim.x, victim.y, '#ff9ad0', 4, 80); }
        }
      },
      end(silent) {
        e.puppet = null;
        if (silent || !up) return;
        { for (const q of near(e.x, e.y, 54 * R, e)) hit(q, b0 * 2.0, 'bone'); hit(e, b0 * 0.5, 'bone'); burst(e.x, e.y, '#ff9ad0', 18, 140); burst(e.x, e.y, BONE, 8, 110); shake(4); text(e.x, e.y - 20, 'BURST', '#ffb0dc'); }
      },
      draw(c, cam, t) {
        if (!living(e)) return;
        const X = e.x - cam.x, Y = e.y - cam.y, r = e.r || 8, fade = 1 - clamp((a.t - dur + 0.3) / 0.3, 0, 1), bob = Math.sin(t * 7 + a.seed) * 2, jerk = (Math.floor(t * 9 + a.seed) % 3 - 1) * 1.6;
        const top = Y - r - 66 + bob, pts = [[0, -r * 0.9], [-r * 0.9, -r * 0.1 + (lunge > 0 ? -5 : 2)], [r * 0.9 + (lunge > 0 ? 6 : 0), -r * 0.1 + (lunge > 0 ? -2 : 3)], [-r * 0.5, r * 0.7], [r * 0.5, r * 0.7]];
        c.save(); c.globalAlpha *= fade; c.globalCompositeOperation = 'lighter'; c.lineWidth = 1.1;
        for (let i = 0; i < pts.length; i++) {
          const px = X + pts[i][0] + (i ? jerk * (i % 2 ? 1 : -1) : 0), py = Y + pts[i][1], bx = X + (i - 2) * 7;
          c.strokeStyle = 'rgba(255,170,220,' + (0.55 + 0.25 * Math.sin(t * 18 + i)) + ')'; c.beginPath(); c.moveTo(bx, top); c.lineTo(px + Math.sin(t * 25 + i) * 0.6, py); c.stroke();
          c.fillStyle = '#ffc8e6'; c.beginPath(); c.arc(px, py, 1.7, 0, TAU); c.fill();
        }
        c.restore();
        c.save(); c.globalAlpha *= fade; c.translate(X, top); c.rotate(Math.sin(t * 3 + a.seed) * 0.12); // the control bar
        c.fillStyle = '#6a4a2a'; c.fillRect(-18, -2, 36, 4); c.fillRect(-2, -7, 4, 6); c.strokeStyle = '#2a1a0c'; c.lineWidth = 1; c.strokeRect(-18, -2, 36, 4);
        glow(c, 0, 0, 16, '#ff9ad0', 0.5); c.restore();
        ring(c, X, Y + r * 0.7, r + 5, (r + 5) * 0.55, '#ff9ad0', 1.2, 0.7 * fade);
      } });
    e.puppet = a; return a;
  }
  function puppetTap(p, id, dir) {
    const t = target(p, dir); if (!t) return false;
    if (heavy(t)) { text(t.x, t.y - 22, 'RESISTS', '#ffb0dc'); return false; }
    const weak = t.maxHp && t.hp < t.maxHp * 0.5; puppeteer(p, id, t, weak ? 5.5 : 3.2); text(t.x, t.y - 22, 'PUPPET', '#ffb0dc'); return true;
  }
  function puppetCharge(p, id, where) {
    const pool = near(where.x, where.y, 112 * reach(p, id)).filter(e => !heavy(e)).slice(0, 4);
    if (!pool.length) return false;
    for (const e of pool) puppeteer(p, id, e, 5); text(where.x, where.y - 18, 'FLESH MARIONETTE', '#ffb0dc'); shake(2); return true;
  }

  /* ================= 10. THE REAPER ================= */
  function figure(c, x, y, s, alpha, swingAng, t, arm) { // the Reaper: a tall, tattered, cloaked skeleton with burning eyes and a great scythe
    c.save(); c.translate(x, y); c.scale(s, s); c.globalAlpha *= alpha;
    ellipse(c, 0, 2, 15, 4.6, 'rgba(0,0,0,0.45)'); glow(c, 0, -32, 38, '#c01838', 0.2);
    for (let i = 0; i < 9; i++) puff(c, Math.sin(t * 2 + i * 1.9) * 12, -4 - ((t * 15 + i * 8) % 26), 3.4, i % 3 ? '#0a0610' : '#40101c', 0.5); // black smoke and embers at the hem
    const sway = Math.sin(t * 2.2) * 1.5, g = c.createLinearGradient(0, -62, 0, 4); g.addColorStop(0, '#2a1c34'); g.addColorStop(0.6, '#10091a'); g.addColorStop(1, '#030205');
    c.fillStyle = g; c.beginPath(); c.moveTo(-14, 4);
    for (let k = 0; k < 8; k++) { const px = -14 + k * 3.5, jag = (k % 2 ? 4 : -2) + Math.sin(t * 3 + k) * 1.2; c.lineTo(px + 1.7, jag); c.lineTo(px + 3.5, 4 - (k % 3)); } // ragged, torn hem
    c.quadraticCurveTo(11 + sway, -26, 6, -42); c.lineTo(-6, -42); c.quadraticCurveTo(-10 + sway, -26, -14, 4); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(220,40,70,0.35)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#05030a'; c.beginPath(); c.moveTo(-9, -38); c.quadraticCurveTo(-11, -60, 0, -68); c.quadraticCurveTo(11, -60, 9, -38); c.quadraticCurveTo(0, -34, -9, -38); c.fill(); c.strokeStyle = 'rgba(220,40,70,0.3)'; c.stroke(); // the deep hood
    ellipse(c, 0, -50, 5.4, 6.6, '#d6d8c6', '#1a1020', 1); // the skull under it
    c.fillStyle = '#05030a'; ellipse(c, -2.4, -51, 2, 2.6); ellipse(c, 2.4, -51, 2, 2.6); c.fillRect(-0.7, -48, 1.4, 2.2);
    const eg = 0.65 + 0.35 * Math.sin(t * 8); glow(c, -2.4, -51, 7, '#ff2a4a', 0.85 * eg); glow(c, 2.4, -51, 7, '#ff2a4a', 0.85 * eg); c.fillStyle = '#ff9aa8'; c.fillRect(-3, -51.6, 1.4, 1.4); c.fillRect(1.8, -51.6, 1.4, 1.4); // burning eyes
    c.strokeStyle = '#1a1020'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-3, -45.6); c.lineTo(3, -45.6); for (let k = -2; k <= 2; k++) { c.moveTo(k * 1.2, -46.4); c.lineTo(k * 1.2, -44.8); } c.stroke();
    const hx = 6, hy = -28, ca = Math.cos(swingAng), sa = Math.sin(swingAng), tx = hx + ca * 46 * arm, ty = hy + sa * 46 * arm * 0.8;
    c.strokeStyle = '#1a1426'; c.lineWidth = 3.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, -38); c.lineTo(hx, hy); c.stroke(); // the arm
    c.strokeStyle = '#d6d8c6'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(hx - 1.5, hy + 1); c.lineTo(hx + 1.5, hy + 3); c.moveTo(hx - 1.5, hy - 1); c.lineTo(hx + 1.5, hy - 3); c.stroke(); // bony fingers
    c.strokeStyle = '#2a1a22'; c.lineWidth = 2.8; c.beginPath(); c.moveTo(hx - ca * 12, hy - sa * 9.6); c.lineTo(tx, ty); c.stroke(); // the long haft
    c.strokeStyle = '#8a7a6a'; c.lineWidth = 1.2; for (let k = 1; k < 5; k++) { const u = k / 5; c.beginPath(); c.moveTo(hx + (tx - hx) * u - sa * 2, hy + (ty - hy) * u + ca * 2); c.lineTo(hx + (tx - hx) * u + sa * 2, hy + (ty - hy) * u - ca * 2); c.stroke(); }
    c.save(); c.translate(tx, ty); c.rotate(swingAng); // the scythe blade: a long cruel crescent with a burning edge
    c.fillStyle = '#c9ced4'; c.strokeStyle = '#ff3b58'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-2, 1); c.quadraticCurveTo(2, -16, 26, -24); c.quadraticCurveTo(30, -25, 28, -22); c.quadraticCurveTo(12, -16, 7, 2); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(1, -2); c.quadraticCurveTo(5, -13, 22, -20); c.stroke();
    glow(c, 14, -14, 22, '#ff2a4a', 0.4); c.restore();
    c.restore();
  }
  function undertakerTap(p, id, dir) {
    const b0 = base(p, id), R = reach(p, id), ang = dir.a ?? Math.atan2(dir.y, dir.x), px = p.x, py = p.y;
    const bx = -Math.cos(ang) * 40, by = -Math.sin(ang) * 40; let struck = false;
    spawn({ kind: 'undertaker', life: 1.25, update() {
      if (!struck && this.t >= 0.5) {
        struck = true;
        for (const e of near(p.x, p.y, 88 * R)) { const da = Math.abs(Math.atan2(Math.sin(Math.atan2(e.y - p.y, e.x - p.x) - ang), Math.cos(Math.atan2(e.y - p.y, e.x - p.x) - ang))); if (da > 1.05 && Math.hypot(e.x - p.x, e.y - p.y) > 24) continue; hit(e, b0 * 2.5, 'bone'); push(e, p.x, p.y, 38); status(e, 'stun', 0.35); burst(e.x, e.y, '#d02848', 8, 100); }
        burst(p.x + Math.cos(ang) * 56, p.y + Math.sin(ang) * 56, '#2a1018', 16, 130); shake(5);
      }
    }, draw(c, cam, t) {
      const tt = this.t, form = ease(clamp(tt / 0.38, 0, 1)), sw = clamp((tt - 0.34) / 0.3, 0, 1), out = 1 - clamp((tt - 0.78) / 0.42, 0, 1), swing = ang - 1.25 + ease(sw) * 2.5 + (sw === 0 ? -0.5 * (1 - form) : 0);
      const fx = px + bx - cam.x, fy = py + by - cam.y;
      figure(c, fx, fy, 0.9 * (0.6 + 0.4 * form), form * out, swing, t, 1);
      if (sw > 0 && sw < 1) { // the scythe swipe: a dark, bleeding crescent that drags screaming faces behind it
        const a0 = ang - 1.25, a1 = ang - 1.25 + ease(sw) * 2.5, fa = 1 - sw * 0.55;
        c.save(); c.lineCap = 'round';
        c.strokeStyle = 'rgba(14,4,10,' + 0.8 * fa + ')'; c.lineWidth = 15; c.beginPath(); c.ellipse(p.x - cam.x, p.y - cam.y - 4, 62, 50, 0, a0, a1); c.stroke();
        c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(255,40,80,' + 0.65 * fa + ')'; c.lineWidth = 6; c.beginPath(); c.ellipse(p.x - cam.x, p.y - cam.y - 4, 62, 50, 0, a0, a1); c.stroke();
        c.strokeStyle = 'rgba(255,225,232,' + 0.9 * fa + ')'; c.lineWidth = 1.8; c.beginPath(); c.ellipse(p.x - cam.x, p.y - cam.y - 4, 62, 50, 0, a0 + 0.1, a1); c.stroke();
        for (let k = 0; k < 3; k++) { const aa = a0 + (a1 - a0) * (0.35 + k * 0.28); ghostBody(c, p.x - cam.x + Math.cos(aa) * 66, p.y - cam.y - 4 + Math.sin(aa) * 53, 6, 'rgba(255,170,190,1)', 0.6 * fa, 0.3 + sw, t, k * 3); }
        c.restore();
      }
      if (out < 1) for (let i = 0; i < 8; i++) puff(c, fx + Math.sin(i * 2.3) * 12, fy - 10 - (1 - out) * 36 - i * 3, 5 + (1 - out) * 7, '#14141e', (out) * 0.7); // dissolves into black smoke
    } });
    return true;
  }
  function trench(p, id, ang, where) {
    const b0 = base(p, id), R = reach(p, id), up = rank(p, id) >= 1, L = 215 * R, sx = p.x, sy = p.y, dx = Math.cos(ang), dy = Math.sin(ang);
    const walk = 0.95, life = 6.2, struck = new Set(), handsAt = []; let tick = 0, spawnT = 0, reachL = 0;
    const inTrench = (x, y, pad) => { const rx = x - sx, ry = y - sy, u = rx * dx + ry * dy, v = Math.abs(-rx * dy + ry * dx); return u >= -6 && u <= reachL + 6 && v <= 20 + pad; };
    const a = spawn({ kind: 'trench', life,
      update(dt) {
        if (a.t >= 0.4) reachL = Math.min(L, (a.t - 0.4) / walk * L);
        for (let s = 0; s < 6; s++) { /* stop where the trench meets stone */ const px = sx + dx * Math.min(reachL, L) * (s + 1) / 6, py = sy + dy * Math.min(reachL, L) * (s + 1) / 6; if (solid(px, py)) { reachL = Math.min(reachL, L * s / 6); break; } }
        for (const e of foes()) if (!struck.has(e) && inTrench(e.x, e.y, e.r || 8)) { struck.add(e); hit(e, b0 * 2.3, 'bone'); status(e, 'slow', 2.5, 0.5); burst(e.x, e.y, '#8a6a46', 6, 90); }
        tick -= dt; spawnT -= dt;
        if (a.t > 0.5 && tick <= 0) { tick = 0.5; for (const e of foes()) if (inTrench(e.x, e.y, e.r || 8)) { hit(e, b0 * 0.32, 'bone'); status(e, 'slow', 0.8, 0.55); } }
        if (a.t > 0.5 && spawnT <= 0 && handsAt.length < 14) { spawnT = 0.22; const u = rnd(0.05, 1) * reachL, v = rnd(-12, 12); handsAt.push({ x: sx + dx * u - dy * v, y: sy + dy * u + dx * v, t0: a.t, s: rnd(0.8, 1.15) }); }
      },
      onDeath(dead) {
        if (!up || !inTrench(dead.x, dead.y, (dead.r || 8) + 4)) return;
        for (let i = 0; i < 3; i++) {
          const an = rnd(0, TAU); let sx2 = dead.x, sy2 = dead.y, vx = Math.cos(an) * 90, vy = Math.sin(an) * 90, tgt = null;
          spawn({ kind: 'soul', cheap: true, life: 3.2, trail: [],
            update(dt) {
              if (!living(tgt)) tgt = nearest(sx2, sy2, 320);
              if (tgt) { const d = Math.hypot(tgt.x - sx2, tgt.y - sy2) || 1; vx += ((tgt.x - sx2) / d * 260 - vx) * Math.min(1, dt * 5); vy += ((tgt.y - sy2) / d * 260 - vy) * Math.min(1, dt * 5); if (d < (tgt.r || 8) + 5) { hit(tgt, b0 * 0.6, 'curse'); burst(tgt.x, tgt.y, '#bfe9ff', 5, 90); this.done = true; return; } }
              sx2 += vx * dt; sy2 += vy * dt; this.trail.push({ x: sx2, y: sy2 }); if (this.trail.length > 10) this.trail.shift();
            },
            draw(c, cam) { c.save(); c.globalCompositeOperation = 'lighter'; this.trail.forEach((q, k) => puff(c, q.x - cam.x, q.y - cam.y, 1 + k * 0.3, '#bfe9ff', k / 14)); glow(c, sx2 - cam.x, sy2 - cam.y, 11, '#d6f4ff', 0.9); c.restore(); } });
        }
        text(dead.x, dead.y - 18, 'SOULS', '#bfe9ff');
      },
      draw(c, cam, t) {
        const out = 1 - clamp((a.t - life + 1.2) / 1.2, 0, 1), n = 24, len = reachL; if (len < 2) { if (a.t < 0.4) figure(c, sx - dx * 38 - cam.x, sy - dy * 38 - cam.y, 0.9 * ease(a.t / 0.4), ease(a.t / 0.4), ang, t, 1); return; }
        c.save(); c.globalAlpha *= out; c.lineCap = 'round';
        const grad = (w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(sx - cam.x, sy - cam.y); c.lineTo(sx + dx * len - cam.x, sy + dy * len - cam.y); c.stroke(); };
        grad(46, 'rgba(46,12,20,0.85)'); grad(34, 'rgba(8,2,5,0.96)'); grad(10, 'rgba(255,50,85,0.26)'); // a blighted, blood-dark furrow
        for (let i = 0; i <= n; i++) { const u = i / n * len, nx = -dy, ny = dx, wob = Math.sin(i * 1.7) * 2; for (const side of [-1, 1]) { const mx = sx + dx * u + nx * side * (24 + wob) - cam.x, my = sy + dy * u + ny * side * (24 + wob) - cam.y; ellipse(c, mx, my, 5 + (i % 3), 3.2, '#3a1a22', '#12060a', 1); } }
        for (const h of handsAt) { const tt = a.t - h.t0, u = clamp(tt / 0.3, 0, 1), o = 1 - clamp((tt - 1.8) / 0.5, 0, 1); if (o <= 0) continue; hand(c, h.x - cam.x, h.y - cam.y + (1 - ease(u)) * 16, h.s * 0.85, 0.2 + 0.7 * Math.sin(tt * 2.6) ** 2, ease(u) * o); }
        c.restore();
        const walkU = clamp((a.t - 0.4) / walk, 0, 1), fa = 1 - clamp((a.t - 0.4 - walk) / 0.45, 0, 1);
        if (fa > 0) { const fxp = sx + dx * len - cam.x, fyp = sy + dy * len - cam.y; figure(c, fxp - dx * 18, fyp - dy * 18, 0.95, fa, ang + Math.sin(t * 9) * 1.15, t, 1); { const pulse = Math.max(0, Math.sin(t * 9)); c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(255,50,85,' + 0.7 * pulse * fa + ')'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.ellipse(fxp, fyp - 6, 40, 32, ang, -0.9, 0.9); c.stroke(); c.restore(); } /* each scythe sweep leaves a red slash */ for (let i = 0; i < 5; i++) puff(c, fxp + rnd(-8, 8), fyp - rnd(0, 10), rnd(2, 4), '#3a2a18', 0.8 * fa); }
        else if (walkU >= 1 && a.t < 0.4 + walk + 0.9) for (let i = 0; i < 6; i++) puff(c, sx + dx * len - cam.x + Math.sin(i * 2.4 + t * 3) * 10, sy + dy * len - cam.y - ((t * 25 + i * 11) % 30), 6 - ((t * 25 + i * 11) % 30) / 6, '#12121a', 0.5);
      } });
    p.castFlash = 0.3; text(p.x, p.y - 34, 'THE REAPER', '#ff8aa0'); shake(3); return a;
  }

  /* ---------- entry points ---------- */
  const TAP = { maw: mawTap, stitch: stitchTap, cannon: (p, id, d) => { cannon(p, id, d.a ?? Math.atan2(d.y, d.x), false); return true; }, bell: bellTap, unbury: unburyTap, serpent: serpentTap, borrowed: borrowedTap, echo: echoTap, puppet: puppetTap, undertaker: undertakerTap };
  function mawTap(p, id, dir) { const t = target(p, dir, 250); if (!t) return false; return maw(p, id, t.x, t.y, false); }
  function bellTap(p, id, dir) { const t = target(p, dir, 250), a = dir.a ?? Math.atan2(dir.y, dir.x); bell(p, id, t ? t.x : p.x + Math.cos(a) * 70, t ? t.y : p.y + Math.sin(a) * 70, false); return true; }
  const CHARGE = {
    maw: (p, id, w) => maw(p, id, w.x, w.y, true),
    stitch: stitchCharge,
    cannon: (p, id, w) => { cannon(p, id, Math.atan2(w.dy, w.dx), true); return true; },
    bell: (p, id, w) => { bell(p, id, w.x, w.y, true); return true; },
    unbury: unburyCharge, serpent: serpentCharge, borrowed: borrowedCharge, echo: echoCharge, puppet: puppetCharge,
    undertaker: (p, id, w) => { trench(p, id, Math.atan2(w.dy, w.dx), w); return true; }
  };
  function tap(p, id, dir) {
    if (!sync() || !TAP[id]) return false;
    const d = dir || { x: p.face || 1, y: 0, a: p.face < 0 ? Math.PI : 0 };
    if (d.a === undefined) d.a = Math.atan2(d.y || 0, d.x || 1);
    p.face = Math.cos(d.a) >= 0 ? 1 : -1;
    return TAP[id](p, id, d) !== false;
  }
  function charge(p, id, where, power) {
    if (!sync() || !CHARGE[id]) return false;
    return CHARGE[id](p, id, where, clamp(power ?? 1, 0, 1)) !== false;
  }

  /* ---------- loop ---------- */
  function update(dt) {
    if (!sync()) return;
    clock += dt;
    for (let i = corpses.length - 1; i >= 0; i--) if ((corpses[i].t -= dt) <= 0) corpses.splice(i, 1);
    for (let i = actors.length - 1; i >= 0; i--) {
      const a = actors[i]; a.t += dt;
      try { a.update && a.update(dt); } catch (err) { a.done = true; if (root.console) console.error(err); }
      if (a.done || a.t >= a.life) { try { a.end && a.end(false); } catch (_) { /* ignore */ } actors.splice(i, 1); }
    }
  }
  function draw(ctx, cam) {
    if (!actors.length) return;
    for (const a of actors) { if (!a.draw) continue; ctx.save(); try { a.draw(ctx, cam, clock); } catch (_) { /* a bad frame must not stop the rest */ } ctx.restore(); }
  }

  /* ---------- registration ---------- */
  const DEFS = [
    ['maw', 'Coffin Maw', 'Crooked Maw', 'A skeletal jaw erupts under a foe and snaps shut.', 'An enormous crooked mouth drags nearby foes in, then snaps shut.', { shape: 'circle', range: 170, radius: 74, color: '#e8e0c8' }, 18],
    ['stitch', 'Soul Stitch', 'Pack Stitch', 'Sew two foes together: they share a part of the damage.', 'Stitch a whole group together with glowing green thread.', { shape: 'circle', range: 170, radius: 112, color: '#7dff9a' }, 22],
    ['cannon', 'Corpse Cannon', 'Bone Barrage', 'Tear bone shards from the ground and blast them in a tight spread.', 'Assemble a skeletal arm cannon and fire a barrage of sharpened bone.', { shape: 'cone', range: 300, radius: 48, half: 0.2, color: '#e8e6d0' }, 20],
    ['bell', 'Grave Bell', 'Three Tolls', 'A ghostly funeral bell tolls a heavy shockwave: foes are hurled back, stunned and confused.', 'A huge cracked bell tolls three times, each shockwave wider and deadlier.', { shape: 'circle', range: 150, radius: 148, color: '#b9ffd8' }, 26],
    ['unbury', 'Unburial', 'Mass Grave', 'A skeletal hand grabs a foe and holds it still.', 'Many hands drag a group into the ground and crush it.', { shape: 'circle', range: 160, radius: 88, color: '#d8c39a' }, 24],
    ['serpent', 'Marrow Serpent', 'Great Serpent', 'A snake of living vertebrae slithers out and bites a foe.', 'A giant bone serpent weaves through the pack, then coils and crushes its last victim.', { shape: 'circle', range: 190, radius: 190, color: '#d8ffb0' }, 28],
    ['borrowed', 'Borrowed Death', 'Turned Twins', 'A spectral copy of a foe strikes its own original.', 'Copies of several foes turn on their living twins.', { shape: 'circle', range: 170, radius: 120, color: '#a8d8ff' }, 30],
    ['echo', 'Death Echo', 'Curse of Echoes', 'Pulse soul-smoke into every cursed foe for a small hit. With no cursed foes: No Targets.', 'Curse every foe in the circle: a glowing purple skull fades over 5 seconds, and a foe that dies cursed explodes in purple smoke, hurting those near it.', { shape: 'circle', range: 170, radius: 100, color: '#c0a0ff' }, 12],
    ['puppet', 'Flesh Marionette', 'Puppet Troupe', 'Strings seize a foe and force it to attack others.', 'Take control of several foes at once.', { shape: 'circle', range: 150, radius: 112, color: '#ffb0dc' }, 32],
    ['undertaker', 'The Reaper', 'Grim Harvest', 'The Reaper rises and cuts a great scythe swipe through the foes before you, hurling them back.', 'The Undertaker digs a long trench that hurts foes and leaves grasping hands.', { shape: 'line', range: 220, radius: 34, color: '#9aa8c8' }, 34]
  ];
  function register(registry = CC.SpellPairs) {
    if (!registry?.register) return;
    for (const [id, name, chargeName, tapDesc, chargeDesc, target, cost, cd] of DEFS) {
      const cds = { maw: 5, stitch: 7, cannon: 3.5, bell: 8, unbury: 9, serpent: 7, borrowed: 9, echo: 2.3, puppet: 12, undertaker: 14 }[id];
      registry.register(id, { name, chargeName, tapDesc, chargeDesc, ...target, cost, manaMul: 1.65, cooldown: cds, cdMul: id === 'echo' ? 5.2 : 1.75, clear, // (Death Echo: tap every 2.3 s, the curse circle every 12 s)
        charge(player, aim = {}, power = 1) {
          if (!sync()) return false;
          const angle = Math.atan2(aim.dy ?? player.aimY ?? 0, aim.dx ?? player.aimX ?? player.face ?? 1);
          player.face = Math.cos(angle) >= 0 ? 1 : -1;
          return charge(player, id, { x: aim.x ?? player.x + Math.cos(angle) * 60, y: aim.y ?? player.y + Math.sin(angle) * 60, dx: Math.cos(angle), dy: Math.sin(angle) }, power);
        } });
    }
  }

  const shell = CC.SpellCharge;
  if (shell?.update && shell.draw && !shell._necro2) {
    const tick = shell.update, paint = shell.draw;
    shell.update = function (dt) { tick.call(this, dt); update(dt); };
    shell.draw = function (ctx, camera) { paint.call(this, ctx, camera); draw(ctx, camera); };
    shell._necro2 = true;
  }

  CC.NecroSpells2 = { register, tap, charge, update, draw, clear, ids: DEFS.map(d => d[0]),
    get actors() { return actors.slice(); }, get corpses() { return corpses.slice(); }, get links() { return links.slice(); }, get marks() { return [...marks]; } };
  register();
})(typeof window !== 'undefined' ? window : globalThis);
