/* Necromancer grave arts: ten more abilities, each a tap + a charged (hold) version, each with its own upgrade (the Effect rune).
 *   maw        Coffin Maw        a crooked, fanged mouth tears up, sucks the air and foes in, and chomps TWICE / a huge one does the same     (Marrow Feast: kills restore mana)
 *   stitch     Soul Stitch       a spectral needle sews two souls together, they share damage / sews a whole pack with green thread (Frayed Ends: a dying foe pulses through its threads)
 *   cannon     Corpse Cannon     bone shards torn from the ground in a tight spread / an assembled arm cannon barrage              (Charnel Rounds: nearby corpses add ammo and damage)
 *   bell       Grave Bell        a funeral bell rings a shockwave / a cracked bell tolls three growing times                       (Final Toll: the last toll executes weakened foes)
 *   unbury     Death's Grasp     cursed bone hands seize and hold a foe / many hands drag a group under and crush it                (Crushing Grip: elites take damage instead of being held)
 *   serpent    Marrow Serpent    a vertebrae snake bites a foe / a giant one weaves through the pack, coils and crushes             (Growing Coil: longer for every kill)
 *   rift       Nether Rift       a portal to hell opens beside a foe, a demon hand drags up to 3 foes in, a second portal hurls them at their friends / a portal 60% bigger takes 6 and fires them out like a machine gun  (Hellfire Exit: everything they hit burns)
 *   echo       Death Echo        a marked foe's death repeats as a spectral blast / a cursed ground where every death echoes harder (Chain Echo: echoes set off other marks)
 *   puppet     Flesh Marionette  strings take over a foe, forcing it to attack others / several foes at once                        (Burst Seams: puppets explode when the spell ends)
 *   undertaker The Reaper        the Reaper drops on the nearest foe and slashes (1 in 10 instant death) / a chasm of hellfire cracks open, tortured hands clawing at the earth        (Grave Dust: foes slain in the trench release homing souls)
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
    if (guest()) return;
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
  const guest = () => !!(CC.Multiplayer && CC.Multiplayer.isGuest && CC.Multiplayer.isGuest()); // a co-op guest only sees mirrors of the host's monsters: damage and status go to the host, but a spell must never move, hide or re-state a mirror itself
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
  function recordCorpse(enemy) {
    if (!enemy?.dead || enemy._d2 || !sync()) return;
    enemy._d2 = true;
    if (!enemy.boss && (enemy.r || 8) < 26 && corpses.length < 24)
      corpses.push({ x: enemy.x, y: enemy.y, r: enemy.r || 8, t: 14 });
    for (const actor of actors.slice()) if (actor.onDeath) { try { actor.onDeath(enemy); } catch (_) { /* never break a kill */ } }
  }
  if (E && typeof E._kill === 'function' && !E._deathHook2) {
    const kill = E._kill;
    E._kill = function (enemy) {
      const result = kill.apply(this, arguments);
      recordCorpse(enemy);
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
  function hand(c, x, y, s, curl, alpha) { // a cursed skeletal hand tearing out of the grave: blackened bone, red sinew, long hooked claws; fingers curl inward as curl 0 -> 1
    c.save(); c.translate(x, y); c.scale(s, s); c.globalAlpha *= alpha; c.lineCap = 'round'; c.lineJoin = 'round';
    glow(c, 0, -2, 22, '#ff2a4a', 0.3);
    c.strokeStyle = '#0c0408'; c.lineWidth = 6.4; c.beginPath(); c.moveTo(0, 20); c.lineTo(0, 3); c.stroke();
    c.strokeStyle = '#8f8676'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(0, 20); c.lineTo(0, 3); c.stroke();
    c.fillStyle = '#0a0408'; c.beginPath(); c.moveTo(-4, 20); c.lineTo(-7, 12); c.lineTo(-3, 14); c.lineTo(-4, 6); c.lineTo(0, 11); c.lineTo(3, 6); c.lineTo(3, 14); c.lineTo(6, 11); c.lineTo(4, 20); c.closePath(); c.fill(); // torn black burial rags
    c.strokeStyle = 'rgba(255,50,80,0.75)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-1, 17); c.lineTo(1, 11); c.lineTo(-1, 6); c.stroke(); // red sinew
    ellipse(c, 0, 0, 5.8, 4.8, '#a69c8a', '#0c0408', 1.2); ellipse(c, 0, 0.4, 2.2, 1.7, 'rgba(255,40,70,0.9)');
    for (let f = 0; f < 5; f++) {
      const side = (f - 2) / 2, lens = f === 0 || f === 4 ? [4.8, 4, 3.4] : [6.6, 5.4, 4.2];
      let ang = -Math.PI / 2 + side * 0.95, px = side * 4.2, py = -2.5 + Math.abs(side) * 1.4;
      c.beginPath(); c.moveTo(px, py);
      for (let j = 0; j < 3; j++) { ang += (-side * 1.0 - 0.25) * curl * (0.5 + j * 0.45); px += Math.cos(ang) * lens[j]; py += Math.sin(ang) * lens[j]; c.lineTo(px, py); }
      c.strokeStyle = '#0c0408'; c.lineWidth = 3.8; c.stroke(); c.strokeStyle = '#b5ab98'; c.lineWidth = 2.1; c.stroke();
      c.strokeStyle = '#ff3a58'; c.lineWidth = 1.7; c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(ang - side * 0.5) * 4.6, py + Math.sin(ang - side * 0.5) * 4.6); c.stroke(); // a long hooked claw, red-hot at the tip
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
  function fang(c, x, y, w, h, dir, bend, col) { // a curved, needle-sharp fang: dir +1 grows up (lower jaw), -1 hangs down (upper jaw); the tip is stained red
    c.beginPath(); c.moveTo(x - w / 2, y); c.quadraticCurveTo(x - w * 0.3 + bend * w, y - dir * h * 0.55, x + bend * w * 1.7, y - dir * h); c.quadraticCurveTo(x + w * 0.3 + bend * w, y - dir * h * 0.5, x + w / 2, y); c.closePath();
    c.fillStyle = col || '#efe6cc'; c.fill(); c.strokeStyle = '#1e170f'; c.lineWidth = 1.2; c.stroke();
    c.beginPath(); c.moveTo(x + bend * w * 1.7, y - dir * h); c.lineTo(x + bend * w * 1.35 - w * 0.12, y - dir * h * 0.72); c.lineTo(x + bend * w * 1.35 + w * 0.12, y - dir * h * 0.72); c.closePath(); c.fillStyle = '#b01626'; c.fill(); // blood on the tip
    c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x - w * 0.1, y - dir * h * 0.12); c.quadraticCurveTo(x + bend * w * 0.6, y - dir * h * 0.5, x + bend * w * 1.4, y - dir * h * 0.9); c.stroke();
    c.fillStyle = '#2a0a0e'; c.fillRect(x - w * 0.6, dir > 0 ? y - 2.4 : y, w * 1.2, 2.4); // dark gum at the root
  }
  function maw(p, id, x, y, big) { // Coffin Maw: a crooked, fanged mouth tears out of the ground, sucks the air (and foes) in with its jaws wide open and lurching, then CHOMPS TWICE
    const R = reach(p, id), up = rank(p, id) >= 1, b0 = base(p, id);
    const hw = big ? 59 * R : 22 * R, n = big ? 11 : 7, crackEnd = big ? 0.3 : 0.18, T1 = big ? 1.4 : 0.85, step = big ? 0.34 : 0.32, nCh = big ? 3 : 2, Tc = Array.from({ length: nCh }, (_, i) => T1 + i * step), T2 = Tc[nCh - 1], snapAt = T2, life = T2 + (big ? 0.9 : 0.75), pullR = hw * (big ? 2.1 : 3.2), HOLD = 0.9, MULS = big ? [1.0, 1.1, 1.3] : [1.0, 1.3]; // the big maw (20% smaller than before) bites three times, the small one twice
    const a = spawn({ kind: 'maw', x, y, life, hw, n, big, snapAt, seed: rnd(0, 9), snapped: false, chomps: 0, frags: [], cracked: false,
      update(dt) {
        if (a.t < T2 - 0.1) for (const e of near(x, y, pullR)) { // the mouth drags everything in, hardest while it gapes
          const d = Math.hypot(x - e.x, y - e.y);
          if (d > 12) { const k = Math.min(d - 10, (big ? 120 : 80) * dt * (heavy(e) ? 0.3 : 1) * (a.t > crackEnd ? 1 : 0.3)); move(e, (x - e.x) / d * k, (y - e.y) / d * k); }
        }
        if (!a.cracked) { a.cracked = true; shake(big ? 2 : 1); }
        const chomp = (mul) => { // one bite: damage, slow, a burst and a shake
          let kills = 0;
          for (const e of near(x, y, hw * 1.05)) { hit(e, b0 * mul, 'bone'); status(e, 'slow', 1.4, 0.55); if (e.hp <= 0 || e.dead) kills++; }
          if (up && kills) { manaUp(p, kills * (big ? 6 : 4)); text(p.x, p.y - 34, '+' + kills * (big ? 6 : 4) + ' MANA', '#7fd0ff'); }
          burst(x, y, BONE, big ? 16 : 8, 120); burst(x, y, '#a01830', big ? 8 : 4, 90); shake(big ? 6 : 3); a.chomps++;
        };
        while (a.chomps < nCh - 1 && a.t >= Tc[a.chomps]) chomp(MULS[a.chomps]); // every bite but the last
        if (a.chomps === nCh - 1 && a.t >= T2) {
          chomp(MULS[nCh - 1]); a.snapped = true;
          for (let i = 0; i < n * 2; i++) { const u = (i % n + 0.5) / n; a.frags.push({ x: x + (u - 0.5) * 2 * hw, y: y + (i < n ? 6 : -hw * 0.5), vx: rnd(-70, 70), vy: rnd(-130, -30), rot: rnd(0, TAU), vr: rnd(-9, 9), s: rnd(0.7, 1.2) }); }
          burst(x, y, GREEN, big ? 14 : 6, 90); shake(big ? 8 : 3);
        }
      },
      draw(c, cam, t) {
        const tt = a.t, X = x - cam.x + (tt > crackEnd && tt < T2 - 0.1 ? Math.sin(tt * (big ? 70 : 90)) * (big ? 1.6 : 1) : 0), Y = y - cam.y; // the whole thing shudders as it hauls the air in
        const open = ease(clamp((tt - crackEnd) / (T1 - 0.14 - crackEnd), 0, 1));
        let gapK = 0; // gaping wide, then each bite: slam shut in 0.09 s, snap open again in 0.1 s, slam shut...
        if (tt < Tc[0] - 0.09) gapK = open;
        else for (let i = 0; i < nCh; i++) { if (tt < Tc[i]) { gapK = tt >= Tc[i] - 0.09 ? (i ? HOLD : open) * (1 - (tt - (Tc[i] - 0.09)) / 0.09) : HOLD * ease(clamp((tt - Tc[i - 1]) / 0.1, 0, 1)); break; } }
        const wob = clamp(gapK * 1.5, 0, 1); // the crookedness fades as the jaws close, so each bite lines up tooth to tooth
        const fade = 1 - clamp((tt - T2 - 0.2) / (life - T2 - 0.2), 0, 1), cp = clamp(tt / crackEnd, 0, 1), jag = gapK > 0.05 ? 1 : 0.4;
        c.save(); c.lineCap = 'round';
        for (let i = 0; i < 9; i++) { // cracks spread through the ground
          const ang = a.seed + i * TAU / 9, len = hw * (1.15 + ((i * 37) % 5) / 9) * cp; c.beginPath(); c.moveTo(X, Y);
          for (let k = 1; k <= 4; k++) { const f = k / 4, j = Math.sin(i * 5 + k * 2.3 + a.seed) * hw * 0.13; c.lineTo(X + Math.cos(ang) * len * f - Math.sin(ang) * j, Y + (Math.sin(ang) * len * f + Math.cos(ang) * j) * 0.55); }
          c.strokeStyle = 'rgba(8,14,10,' + 0.85 * fade + ')'; c.lineWidth = 2.6; c.stroke(); c.strokeStyle = 'rgba(154,255,122,' + 0.6 * fade * jag + ')'; c.lineWidth = 0.9; c.stroke();
        }
        c.restore();
        if (open > 0) {
          const crook = (Math.sin(tt * (big ? 6.5 : 4.1) + a.seed) * 0.5 + Math.sin(tt * 9.7 + a.seed * 2) * 0.25) * wob, lurch = Math.sin(tt * 2.6 + a.seed * 1.3) * hw * 0.16 * wob; // the jaws wander out of true: one side drops, the mouth lurches round
          const lowY = Y + hw * 0.18, gap = hw * 1.55 * gapK + 2, tw = 2 * hw / n * 1.08, sx = hw * 1.05;
          c.save(); c.globalAlpha *= fade; c.lineCap = 'round';
          if (tt < T2 - 0.06 && open > 0.05) { // AIR BEING SUCKED IN: pale streaks spiral into the open mouth, with dust and grave-dirt pulled along
            c.save(); c.globalCompositeOperation = 'lighter'; const N = big ? 26 : 16, mx = X + lurch * 0.5, my = lowY - gap * 0.5;
            for (let k = 0; k < N; k++) {
              const ph = (tt * (big ? 1.1 : 1.5) + k / N) % 1, r0 = hw * (big ? 2.5 : 3.0) * (1 - ph) + hw * 0.15, ang = k * 2.39996 + (1 - ph) * 2.2 + a.seed, al = Math.sin(ph * Math.PI) * 0.7 * Math.min(1, open * 1.6);
              const px = mx + Math.cos(ang) * r0, py = my + Math.sin(ang) * r0 * 0.5, tx = mx + Math.cos(ang - 0.35) * (r0 + hw * 0.35), ty = my + Math.sin(ang - 0.35) * (r0 + hw * 0.35) * 0.5;
              c.strokeStyle = k % 3 ? 'rgba(220,255,225,' + al + ')' : 'rgba(150,255,140,' + al + ')'; c.lineWidth = 1.4 + (1 - ph) * 1.8; c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo((px + tx) / 2 + Math.sin(ang) * 6, (py + ty) / 2 - Math.cos(ang) * 3, px, py); c.stroke();
              if (k % 2) puff(c, px, py, 1.2 + (1 - ph) * 1.4, k % 4 === 1 ? '#8a6a46' : '#d6ffd0', al * 0.9); // dust and dirt
            }
            for (let k = 0; k < 3; k++) { const ph = (tt * 1.2 + k / 3) % 1; ring(c, mx, my, hw * 2.2 * (1 - ph) + hw * 0.3, (hw * 2.2 * (1 - ph) + hw * 0.3) * 0.5, 'rgba(200,255,200,' + 0.35 * Math.sin(ph * Math.PI) + ')', 1.6, 1); } // the air itself folding inward
            c.restore();
          }
          ellipse(c, X, Y + 2, hw * 1.02, Math.max(2, hw * 0.4 * Math.max(gapK, 0.15)), '#050806'); glow(c, X, Y - gap * 0.4, hw * 1.5, '#7a1020', 0.35 * gapK); glow(c, X, Y, hw * 1.4, GREEN, 0.55 * gapK); // a dark throat with a sickly glow
          for (let i = 0; i < 6; i++) { const u = (t * 0.6 + i / 6) % 1; if (gapK > 0.2) puff(c, X + (i - 2.5) * hw * 0.28, Y - gap * u * 0.8, 1.8, '#7a1020', 0.5 * (1 - u)); } // drool and bile falling in the gullet
          c.save(); c.translate(X + lurch, 0); c.rotate(0); // the lower jaw: heavy, slightly off-centre
          c.strokeStyle = '#b8ad90'; c.lineWidth = Math.max(3.4, hw * 0.12); c.beginPath(); c.ellipse(0, lowY + hw * 0.06 + crook * hw * 0.06, sx, hw * 0.3, 0, 0.05, Math.PI - 0.05); c.stroke();
          for (let i = 0; i < n; i++) {
            const u = (i + 0.5) / n, rise = clamp((tt - crackEnd - i * 0.024) / 0.14, 0, 1), th = (big ? hw * 0.5 : 18) * (0.55 + 0.7 * Math.abs(Math.sin(i * 2.7 + a.seed))) * (i % 4 === 1 ? 1.35 : 1) * rise, bend = Math.sin(i * 1.9 + a.seed) * 0.35;
            fang(c, (u - 0.5) * 2 * hw * 0.96, lowY + Math.pow((u - 0.5) * 2, 2) * hw * 0.16 + crook * hw * 0.04, tw * (i % 4 === 1 ? 1.25 : 0.95), th, 1, bend, i % 5 === 3 ? '#d9cfb2' : '#efe6cc');
          }
          c.restore();
          const upBase = lowY - gap; c.save(); c.translate(X - lurch * 0.6 + crook * hw * 0.22, upBase); c.rotate(crook * 0.16); // the upper jaw: it sways and tilts, crooked, as the mouth works
          c.strokeStyle = '#c4baa0'; c.lineWidth = Math.max(3.4, hw * 0.12); c.beginPath(); c.ellipse(0, -hw * 0.06, sx, hw * 0.3, 0, Math.PI + 0.05, TAU - 0.05); c.stroke();
          for (let i = 0; i < n - 1; i++) {
            const u = (i + 1) / n, rise = clamp((tt - crackEnd - 0.1 - i * 0.024) / 0.14, 0, 1), big2 = i === 1 || i === n - 3, th = (big ? hw * 0.5 : 18) * (0.5 + 0.7 * Math.abs(Math.sin(i * 3.3 + a.seed))) * (big2 ? 1.6 : 1) * rise, bend = -Math.sin(i * 2.4 + a.seed) * 0.35;
            fang(c, (u - 0.5) * 2 * hw * 0.96, Math.pow((u - 0.5) * 2, 2) * hw * 0.1, tw * (big2 ? 1.4 : 0.95), th, -1, bend, i % 4 === 2 ? '#e0d6bb' : '#f2ead2'); // two great fangs hang lower than the rest
          }
          c.restore();
          c.restore();
        }
        for (const f of a.frags) { // the jaws break into fragments that fall back into the ground
          const ft = tt - snapAt; if (ft < 0) continue; const fa = 1 - clamp(ft / 0.8, 0, 1); if (fa <= 0) continue;
          c.save(); c.globalAlpha *= fa; c.translate(f.x - cam.x + f.vx * ft, f.y - cam.y + f.vy * ft + 280 * ft * ft); c.rotate(f.rot + f.vr * ft); fang(c, 0, 0, 5 * f.s, 9 * f.s, 1, 0.2); c.restore();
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
        if (!a.grabbed && a.t >= 0.36) { a.grabbed = true; hit(e, b0 * (big ? 0.9 : 1.2), 'bone'); burst(e.x, e.y, '#a01830', 8, 80); burst(e.x, e.y, '#1a0a12', 6, 60); shake(1); }
        if (a.grabbed) {
          if (mode === 'root') { e.x = hold.x + Math.sin(a.t * 43) * 1.2; e.y = hold.y + Math.cos(a.t * 37) * 0.8; e.state = 'stunned'; e.t = Math.max(e.t || 0, 0.3); e.stunT = Math.max(e.stunT || 0, 0.25); }
          else { status(e, 'slow', 0.3, 0.42); a.tick -= dt; if (mode === 'squeeze' && a.tick <= 0) { a.tick = 0.4; hit(e, b0 * 0.85, 'bone'); burst(e.x, e.y, BONE, 3, 60); } }
        }
        if (!a.crushed && a.t >= life - 0.02) { a.crushed = true; hit(e, b0 * (big ? 2.7 : 1.7), 'bone'); burst(e.x, e.y, '#c01838', 14, 130); burst(e.x, e.y, '#1a0a12', 8, 110); burst(e.x, e.y, BONE, 6, 100); shake(big ? 5 : 3); }
      },
      end() { e.gripped = null; },
      draw(c, cam) {
        if (!living(e) && !a.crushed) return;
        const X = e.x - cam.x, Y = e.y - cam.y, r = e.r || 8, s = Math.max(0.8, r / 10) * 0.85, tt = a.t;
        const rise = ease(clamp(tt / 0.34, 0, 1)), curl = ease(clamp((tt - 0.3) / 0.28, 0, 1)), out = 1 - clamp((tt - life + 0.05) / 0.3, 0, 1);
        c.save(); c.globalAlpha *= out;
        ellipse(c, X, Y + r * 0.7, r * (1 + rise * 0.7), r * 0.55 * (0.4 + rise * 0.6), 'rgba(16,5,10,0.88)'); // blighted, blood-dark earth
        c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; for (let i = 0; i < 7; i++) { const aa = i * 0.9 + 0.4, l1 = r * (0.5 + rise * 1.1) * (0.6 + 0.4 * ((i * 0.37) % 1)); c.strokeStyle = 'rgba(255,40,75,' + 0.55 * rise + ')'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(X, Y + r * 0.7); c.lineTo(X + Math.cos(aa) * l1 * 0.5 + Math.sin(i * 3) * 2, Y + r * 0.7 + Math.sin(aa) * l1 * 0.28); c.lineTo(X + Math.cos(aa) * l1, Y + r * 0.7 + Math.sin(aa) * l1 * 0.5); c.stroke(); } c.restore(); // glowing cracks split the ground
        for (let i = 0; i < 4; i++) { const ph = (tt * 0.9 + i * 0.27) % 1; puff(c, X + Math.sin(ph * 6 + i * 2) * r * 0.9, Y + r * 0.4 - ph * (r * 2 + 16), 3.4 * (1 - ph) + 1, i % 2 ? '#0a0408' : '#3a0a18', 0.55 * (1 - ph) * rise); } // black smoke rising
        for (let i = 0; i < 6; i++) { const aa = i * 1.05 + 0.3, d = r * (0.9 + rise * 0.8), lift = Math.sin(clamp(tt * 2.2 - i * 0.1, 0, 1) * Math.PI) * 9; puff(c, X + Math.cos(aa) * d, Y + r * 0.7 + Math.sin(aa) * d * 0.4 - lift, 1.9, '#2a0e18', 0.95); }
        for (const [ox, k] of big ? [[-r * 0.55, 0.8], [r * 0.55, 0.8], [0, 1]] : [[0, 1]]) hand(c, X + ox, Y + r * 0.55 - (1 - rise) * 20 * s * 0.8, s * k, curl, rise);
        if (a.grabbed && mode !== 'slow') { ring(c, X, Y + r * 0.45, r * 1.35, r * 0.8, 'rgba(255,40,80,' + (0.45 + 0.25 * Math.sin(tt * 12)) + ')', 2, 1); c.strokeStyle = 'rgba(255,60,90,0.6)'; c.lineWidth = 1; for (let i = 0; i < 3; i++) { const sh = Math.sin(tt * 40 + i * 2) * 2.5; c.beginPath(); c.moveTo(X - r - 4, Y - r * 0.5 + i * 5 + sh); c.lineTo(X - r - 9, Y - r * 0.5 + i * 5 - sh); c.stroke(); } }
        c.restore();
      } });
    e.gripped = a; return a;
  }
  function unburyTap(p, id, dir) {
    const t = target(p, dir); if (!t) return false;
    grasp(p, id, t, false, base(p, id), rank(p, id) >= 1); text(t.x, t.y - 22, heavy(t) ? 'GRIP' : "DEATH'S GRASP", '#ff7a90'); return true;
  }
  function unburyCharge(p, id, where) {
    const R = reach(p, id), pool = near(where.x, where.y, 88 * R).slice(0, 7), b0 = base(p, id), up = rank(p, id) >= 1;
    for (let i = 0; i < 4; i++) { // decorative hands claw up all over the patch
      const an = rnd(0, TAU), d = rnd(10, 80 * R), hx = where.x + Math.cos(an) * d, hy = where.y + Math.sin(an) * d * 0.7, dl = rnd(0, 0.4);
      spawn({ kind: 'deco', cheap: true, life: 1.5, update() { }, draw(c, cam) { const tt = this.t - dl; if (tt < 0) return; const u = clamp(tt / 0.3, 0, 1), o = 1 - clamp((tt - 1.0) / 0.4, 0, 1); hand(c, hx - cam.x, hy - cam.y + (1 - ease(u)) * 18, 0.95, 0.15 + 0.6 * Math.sin(tt * 3) ** 2, o * ease(u)); } });
    }
    spawn({ kind: 'plot', cheap: true, life: 1.7, update() { }, draw(c, cam, t) { const u = a2(this); ring(c, where.x - cam.x, where.y - cam.y, 88 * R * (0.6 + u * 0.4), 88 * R * 0.62 * (0.6 + u * 0.4), '#9a1a34', 2.4, 1 - u); } });
    if (!pool.length) { text(where.x, where.y - 16, "DEATH'S GRASP", '#ff7a90'); return true; }
    for (const e of pool) grasp(p, id, e, true, b0, up);
    shake(3); text(where.x, where.y - 18, "DEATH'S GRASP", '#ff7a90'); return true;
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

  /* ================= 7. NETHER RIFT ================= */
  const FIRE = '#ff6a2a', tuning = { reapChance: 0.1 }; // the Reaper's chance of killing a foe outright
  function netherPortal(c, X, Y, r, open, t, seed) { // a small round portal into hell: a jagged charred rim, a dark depth and swirling fire
    if (open <= 0.02) return;
    const R = r * open;
    c.save();
    glow(c, X, Y, R * 2.7, '#ff3a08', 0.5 * open);
    c.save(); c.translate(X, Y); c.rotate(t * 0.7 + seed); c.fillStyle = '#1c0605'; // the jagged infernal rim
    for (let k = 0; k < 12; k++) { c.save(); c.rotate(k * TAU / 12); c.beginPath(); c.moveTo(R * 0.98, -R * 0.1); c.lineTo(R * (1.26 + 0.1 * Math.sin(t * 6 + k * 2)), 0); c.lineTo(R * 0.98, R * 0.1); c.closePath(); c.fill(); c.restore(); }
    c.restore();
    ellipse(c, X, Y, R * 1.07, R * 1.07, '#150403', '#ff7a2a', 2);
    c.save(); c.beginPath(); c.arc(X, Y, R, 0, TAU); c.clip(); // the nether inside
    const g = c.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, '#1a0200'); g.addColorStop(0.5, '#7a1204'); g.addColorStop(0.85, '#e04a0a'); g.addColorStop(1, '#ffb040');
    c.fillStyle = g; c.fillRect(X - R, Y - R, R * 2, R * 2);
    c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (let k = 0; k < 5; k++) { // spiralling tongues of flame
      c.strokeStyle = k % 2 ? 'rgba(255,190,70,0.55)' : 'rgba(255,90,30,0.6)'; c.lineWidth = 2.6; c.beginPath();
      for (let j = 0; j <= 18; j++) { const an = t * 3.2 + k * TAU / 5 + j * 0.2, rd = R * (0.96 - j * 0.045); j ? c.lineTo(X + Math.cos(an) * rd, Y + Math.sin(an) * rd) : c.moveTo(X + Math.cos(an) * rd, Y + Math.sin(an) * rd); }
      c.stroke();
    }
    for (let k = 0; k < 6; k++) { const u = (t * 0.9 + k / 6) % 1, an = k * 2.4 + seed; puff(c, X + Math.cos(an) * R * (1 - u) * 0.9, Y + Math.sin(an) * R * (1 - u) * 0.9, 1.6, '#ffe08a', 0.9 * (1 - u)); }
    c.restore();
    for (let k = 0; k < 4; k++) { const u = (t * 0.8 + k / 4 + seed) % 1; puff(c, X + Math.sin(u * 7 + k) * R * 0.5, Y - R * (0.9 + u * 1.2), 2.4 * (1 - u) + 0.5, k % 2 ? '#ff8a3a' : '#2a0c08', 0.7 * (1 - u) * open); } // embers and black smoke curl out of the top
    c.restore();
  }
  function demonHand(c, X, Y, ang, len, s, t, curl) { // a huge clawed demon arm reaching out of the portal
    if (len <= 1) return;
    c.save(); c.translate(X, Y); c.rotate(ang); c.scale(s, s); c.lineCap = 'round'; c.lineJoin = 'round';
    const g = c.createLinearGradient(0, 0, len, 0); g.addColorStop(0, '#2a0806'); g.addColorStop(1, '#b02a10');
    c.strokeStyle = '#0c0202'; c.lineWidth = 17; c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke();
    c.strokeStyle = g; c.lineWidth = 12; c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke();
    c.fillStyle = '#d8c8b0'; for (let k = 1; k <= 3; k++) { const px = len * k / 4; for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(px + 3, sd * 5); c.lineTo(px - 4, sd * 12); c.lineTo(px - 3, sd * 5); c.closePath(); c.fill(); } } // spikes along the arm
    c.strokeStyle = 'rgba(255,150,50,0.85)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(4, -2); for (let k = 1; k <= 6; k++) c.lineTo(len * k / 6, (k % 2 ? -2.2 : 2.2)); c.stroke(); // lava veins
    ellipse(c, len, 0, 12, 10, '#8a160a', '#0c0202', 1.5); glow(c, len, 0, 22, '#ff5a1a', 0.35);
    for (let f = 0; f < 4; f++) { // four hooked claws that close into a fist as it grabs
      const off = (f - 1.5) * 5.6, a0 = (f - 1.5) * 0.36 * (1 - curl * 0.85), bend = -Math.sign(off) * curl * 1.05;
      const x0 = len + 9, y0 = off, x1 = x0 + Math.cos(a0) * 12, y1 = y0 + Math.sin(a0) * 12, x2 = x1 + Math.cos(a0 + bend) * 10, y2 = y1 + Math.sin(a0 + bend) * 10, x3 = x2 + Math.cos(a0 + 2 * bend) * 8, y3 = y2 + Math.sin(a0 + 2 * bend) * 8;
      c.strokeStyle = '#0c0202'; c.lineWidth = 6.5; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.strokeStyle = '#a02010'; c.lineWidth = 4; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      c.strokeStyle = '#e8dcc0'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x2, y2); c.lineTo(x3, y3); c.stroke(); c.strokeStyle = '#ff5a20'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x3 - (x3 - x2) * 0.4, y3 - (y3 - y2) * 0.4); c.lineTo(x3, y3); c.stroke();
    }
    c.restore();
  }
  function rift(p, id, A, victims, hurt, big) {
    const R = reach(p, id), sc = big ? 1.6 : 1, pr = 30 * sc, b0 = base(p, id), up = rank(p, id) >= 1, n = victims.length;
    const gap = big ? 0.075 : 0.2, tSwipe = 0.62, tOut = 1.5, bClose = tOut + n * gap + 0.35;
    const ax = A.x - p.x, ay = A.y - p.y, ad = Math.hypot(ax, ay) || 1, ux = ax / ad, uy = ay / ad, face = Math.atan2(uy, ux);
    const bd = Math.max(48, Math.min(big ? 96 : 74, ad * 0.6)); let B = { x: p.x + ux * bd, y: p.y + uy * bd }; if (solid(B.x, B.y)) B = { x: p.x + ux * 28, y: p.y + uy * 28 }; // the way out opens in front of you
    const data = victims.map((e, i) => ({ e, i, hx: e.x, hy: e.y, r: e.r || 8, inv: e.invuln || 0, state: 'wait', released: false, dead: false }));
    const targeted = new Set(), rings = [], shots = [];
    function release(d, x, y) { const e = d.e; if (d.released) return; d.released = true; if (guest()) return; e.hidden = false; e.invuln = d.inv; e.x = x; e.y = y; e.state = 'stunned'; e.t = Math.max(e.t || 0, 0.5); e.stunT = Math.max(e.stunT || 0, 0.45); }
    function strike(sh) {
      const d = sh.d, x = sh.x, y = sh.y; let lx = x, ly = y; if (solid(lx, ly)) { lx = B.x; ly = B.y; }
      release(d, lx, ly); const dmg = b0 * (big ? 1.5 : 2.4), tg = sh.target;
      hit(d.e, dmg, 'fire'); if (up) applyElement(p, 'fire', d.e, b0);
      if (living(tg)) { hit(tg, dmg, 'fire'); if (up) applyElement(p, 'fire', tg, b0); }
      for (const q of near(x, y, big ? 46 : 62)) if (q !== d.e && q !== tg) { hit(q, b0 * (big ? 0.7 : 1.2), 'fire'); if (up) applyElement(p, 'fire', q, b0); }
      burst(x, y, FIRE, big ? 8 : 16, 140); burst(x, y, '#ffd070', big ? 4 : 8, 100); burst(x, y, '#2a0c08', 5, 70); shake(big ? 1 : 3); rings.push({ x, y, t: 0, r: big ? 46 : 62 });
      sh.state = 'done';
    }
    const a = spawn({ kind: 'rift', life: bClose + 1.7, A, B, big, pr, swiped: false,
      update(dt) {
        const tt = a.t;
        if (!a.swiped && tt >= tSwipe) {
          a.swiped = true;
          for (const h of victims.concat(hurt)) hit(h, b0 * (big ? 1.4 : 1.9), 'fire');
          for (const d of data) { const e = d.e; if (!living(e)) { d.dead = true; continue; } d.hx = e.x; d.hy = e.y; if (!guest()) e.hidden = true; }
          burst(A.x, A.y, FIRE, big ? 22 : 12, 150); burst(A.x, A.y, '#2a0c08', 8, 90); shake(big ? 4 : 3);
        }
        for (const d of data) { const e = d.e; if (!guest() && a.swiped && !d.released && !d.dead && e.hidden) { e.x = d.hx; e.y = d.hy; e.state = 'stunned'; e.t = Math.max(e.t || 0, 0.3); e.stunT = Math.max(e.stunT || 0, 0.25); e.invuln = Math.max(e.invuln || 0, 0.3); } } // held inside the nether: gone, frozen, untouchable
        for (const d of data) {
          if (d.dead || d.released || d.state !== 'wait' || tt < tOut + d.i * gap) continue;
          const tg = nearest(B.x, B.y, 340, targeted) || nearest(B.x, B.y, 340); if (tg) targeted.add(tg);
          const aim = tg ? Math.atan2(tg.y - B.y, tg.x - B.x) : face; d.state = 'fly';
          shots.push({ d, x: B.x, y: B.y, target: tg, ax: B.x + Math.cos(aim) * 240, ay: B.y + Math.sin(aim) * 240, age: 0, trail: [], state: 'fly', spin: rnd(0, TAU) });
          burst(B.x, B.y, FIRE, 4, 110);
        }
        for (const sh of shots) {
          if (sh.state !== 'fly') continue;
          sh.age += dt; if (!living(sh.target)) sh.target = nearest(sh.x, sh.y, 300) || null;
          const dx = (sh.target ? sh.target.x : sh.ax) - sh.x, dy = (sh.target ? sh.target.y : sh.ay) - sh.y, d = Math.hypot(dx, dy) || 1, step = (big ? 780 : 560) * dt;
          sh.trail.push({ x: sh.x, y: sh.y }); if (sh.trail.length > 7) sh.trail.shift();
          sh.x += dx / d * Math.min(step, d); sh.y += dy / d * Math.min(step, d); sh.spin += dt * 14;
          if (d <= (sh.target ? (sh.target.r || 8) + sh.d.r * 0.6 : 6) || sh.age > 1.5 || solid(sh.x, sh.y)) strike(sh);
        }
        for (const r of rings) r.t += dt;
      },
      end() { for (const d of data) if (!d.released && d.e.hidden) release(d, d.hx, d.hy); },
      draw(c, cam, t) {
        const tt = a.t, X = A.x - cam.x, Y = A.y - cam.y, BX = B.x - cam.x, BY = B.y - cam.y;
        const openA = tt < 0.4 ? ease(tt / 0.4) : 1 - ease(clamp((tt - 0.95) / 0.3, 0, 1)), openB = ease(clamp((tt - 1.1) / 0.35, 0, 1)) * (1 - ease(clamp((tt - bClose) / 0.35, 0, 1)));
        netherPortal(c, X, Y, pr, openA, t, 1.3);
        if (tt > 0.3 && tt < 1.0) { // the demon hand: reaches out, sweeps across the foes, closes its fist and drags them back
          const reachU = ease(clamp((tt - 0.3) / 0.2, 0, 1)) * (1 - ease(clamp((tt - 0.72) / 0.25, 0, 1))), sweep = ease(clamp((tt - 0.5) / 0.2, 0, 1)), curl = ease(clamp((tt - 0.64) / 0.12, 0, 1));
          const ang = face - 1.05 + sweep * 2.1, len = (big ? 78 : 54) * reachU;
          if (sweep > 0 && sweep < 1) { c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.strokeStyle = 'rgba(255,90,30,' + 0.7 * (1 - sweep * 0.5) + ')'; c.lineWidth = 7; c.beginPath(); c.arc(X, Y, len + 22, face - 1.05, ang); c.stroke(); c.strokeStyle = 'rgba(255,230,170,0.8)'; c.lineWidth = 2; c.beginPath(); c.arc(X, Y, len + 22, face - 0.9, ang); c.stroke(); c.restore(); }
          demonHand(c, X, Y, ang, len, big ? 1.4 : 1, t, curl);
        }
        for (const d of data) { // the foes the hand took are dragged in, shrinking and burning
          if (d.dead || tt < tSwipe || tt > 1.05) continue;
          const u = ease(clamp((tt - 0.66) / 0.3, 0, 1)), x = d.hx + (A.x - d.hx) * u - cam.x, y = d.hy + (A.y - d.hy) * u - cam.y;
          c.save(); c.strokeStyle = 'rgba(255,120,40,' + 0.5 * (1 - u) + ')'; c.lineWidth = 2; for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(d.hx - cam.x + (k - 1) * 4, d.hy - cam.y); c.lineTo(x + (k - 1) * 2, y); c.stroke(); } c.restore();
          ghostBody(c, x, y, d.r * (1 - u * 0.75), 'rgba(255,130,70,1)', 0.9 * (1 - u * 0.6), 0.25 + u * 0.5, t, d.i * 3);
        }
        netherPortal(c, BX, BY, pr, openB, t, 4.1);
        for (const sh of shots) {
          if (sh.state !== 'fly') continue;
          for (let k = 0; k < sh.trail.length; k++) { const q = sh.trail[k], f = (k + 1) / sh.trail.length; puff(c, q.x - cam.x, q.y - cam.y, sh.d.r * 0.55 * f, k % 2 ? '#ff8a3a' : '#c02a0c', 0.55 * f); }
          const x = sh.x - cam.x, y = sh.y - cam.y; glow(c, x, y, sh.d.r * 2.8, '#ff5a1a', 0.7);
          c.save(); c.translate(x, y); c.rotate(Math.sin(sh.spin) * 0.5); ghostBody(c, 0, 0, sh.d.r, 'rgba(255,170,90,1)', 0.95, 0.2, t, sh.d.i * 5); c.restore();
        }
        for (const r of rings) { const u = clamp(r.t / 0.5, 0, 1); if (u >= 1) continue; const rr = r.r * (0.2 + 0.8 * ease(u)), X2 = r.x - cam.x, Y2 = r.y - cam.y; c.save(); c.globalAlpha *= (1 - u) * 0.3; c.fillStyle = FIRE; c.beginPath(); c.ellipse(X2, Y2, rr, rr * 0.65, 0, 0, TAU); c.fill(); c.restore(); ring(c, X2, Y2, rr, rr * 0.65, '#ffd080', 2.6 * (1 - u) + 0.6, 1 - u); ring(c, X2, Y2, rr * 0.7, rr * 0.45, FIRE, 2, 1 - u); }
      } });
    p.castFlash = 0.3; return a;
  }
  function riftTap(p, id, dir) {
    const t = target(p, dir, 300); if (!t) return false;
    const R = reach(p, id), d = Math.hypot(t.x - p.x, t.y - p.y) || 1, A = { x: t.x - (t.x - p.x) / d * 38, y: t.y - (t.y - p.y) / d * 38 }; if (solid(A.x, A.y)) { A.x = t.x; A.y = t.y; }
    let pull = near(A.x, A.y, 130 * R).filter(e => !heavy(e)).sort((q, w) => dist(q, A) - dist(w, A)); if (!heavy(t) && !pull.includes(t)) pull.unshift(t); pull = pull.slice(0, 3);
    rift(p, id, A, pull, heavy(t) ? [t] : [], false); shake(2); text(A.x, A.y - 44, 'NETHER RIFT', '#ff9a5a'); return true;
  }
  function riftCharge(p, id, where) {
    const R = reach(p, id), pool = near(where.x, where.y, 110 * R); if (!pool.length) return false;
    const list = pool.filter(e => !heavy(e)).sort((q, w) => dist(q, where) - dist(w, where)).slice(0, 6), first = list[0] || pool[0];
    const d = Math.hypot(first.x - p.x, first.y - p.y) || 1, A = { x: first.x - (first.x - p.x) / d * 46, y: first.y - (first.y - p.y) / d * 46 }; if (solid(A.x, A.y)) { A.x = first.x; A.y = first.y; }
    rift(p, id, A, list, pool.filter(heavy), true); shake(3); text(A.x, A.y - 62, 'HELL BARRAGE', '#ff9a5a'); return true;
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
  function reaperFront(c, x, y, s, alpha, t, sa, rage) { // the Reaper seen from the front, looking down: a tattered cape, a deep hood, a skull face with burning eyes and bony hands on a great scythe (sa = the scythe's angle)
    c.save(); c.translate(x, y); c.scale(s, s); c.globalAlpha *= alpha;
    glow(c, 0, -36, 78, '#a0102a', 0.26 + 0.14 * rage);
    ellipse(c, 0, 26, 28, 6, 'rgba(0,0,0,0.4)');
    for (let i = 0; i < 10; i++) puff(c, Math.sin(t * 1.7 + i * 1.9) * 26, 16 - ((t * 14 + i * 7) % 36), 4.4, i % 3 ? '#0a0610' : '#3a0e1c', 0.5); // black smoke pours off the hem
    const sway = Math.sin(t * 2) * 2, g = c.createLinearGradient(0, -60, 0, 26); g.addColorStop(0, '#2a1c38'); g.addColorStop(0.55, '#0e0814'); g.addColorStop(1, '#030204');
    c.fillStyle = g; c.beginPath(); c.moveTo(-15, -52); c.quadraticCurveTo(-30 + sway, -20, -35, 20);
    for (let k = 0; k <= 9; k++) c.lineTo(-35 + k * 7.8, 24 + (k % 2 ? -11 - (k % 3) * 4 : 3) + Math.sin(t * 2.8 + k * 1.3) * 2.4); // the torn, ragged hem
    c.quadraticCurveTo(30 - sway, -20, 15, -52); c.closePath(); c.fill(); c.strokeStyle = 'rgba(210,30,60,0.32)'; c.lineWidth = 1; c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.65)'; c.lineWidth = 1.6; for (let k = -3; k <= 3; k++) { c.beginPath(); c.moveTo(k * 4, -44); c.quadraticCurveTo(k * 7 + sway, -10, k * 9, 12 + Math.abs(k)); c.stroke(); } // deep folds
    c.fillStyle = '#050208'; for (const [hx, hy, hw] of [[-20, -8, 4], [14, 2, 5], [-8, 12, 3.5], [24, -16, 3]]) { c.beginPath(); c.moveTo(hx, hy - hw); c.lineTo(hx + hw, hy + hw * 0.6); c.lineTo(hx - hw * 0.4, hy + hw); c.closePath(); c.fill(); } // holes burnt through the cloth
    c.fillStyle = '#bdb4a2'; for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(sd * 13, -50); c.lineTo(sd * 26, -62); c.lineTo(sd * 20, -46); c.closePath(); c.fill(); } // bone spikes on the shoulders
    c.fillStyle = '#07040b'; c.beginPath(); c.moveTo(-18, -44); c.quadraticCurveTo(-24, -74, 0, -90); c.quadraticCurveTo(24, -74, 18, -44); c.quadraticCurveTo(0, -36, -18, -44); c.closePath(); c.fill(); c.strokeStyle = 'rgba(220,40,70,0.4)'; c.lineWidth = 1.2; c.stroke(); // the deep, pointed hood
    c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-12, -48); c.quadraticCurveTo(-15, -68, -4, -84); c.moveTo(12, -48); c.quadraticCurveTo(15, -68, 4, -84); c.stroke();
    ellipse(c, 0, -59, 11, 14, '#010002');
    c.save(); c.globalAlpha *= 0.62; ellipse(c, 0, -57, 7.6, 10, '#cfc8b4'); c.restore(); // a skull, glimpsed in the dark
    ellipse(c, -6.6, -52, 2.4, 5, 'rgba(0,0,0,0.55)'); ellipse(c, 6.6, -52, 2.4, 5, 'rgba(0,0,0,0.55)');
    const eg = 0.7 + 0.3 * Math.sin(t * 9) + rage * 0.4;
    c.fillStyle = '#010002'; for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(sd * 1.6, -59); c.lineTo(sd * 7.4, -62.4); c.lineTo(sd * 7.6, -57.4); c.lineTo(sd * 3.4, -55.4); c.closePath(); c.fill(); } // angry, slanted sockets
    glow(c, -4.6, -58.6, 9, '#ff2038', 0.95 * eg); glow(c, 4.6, -58.6, 9, '#ff2038', 0.95 * eg); c.fillStyle = '#ff8a9a'; c.fillRect(-6.6, -59.2, 3.8, 1.4); c.fillRect(2.8, -59.2, 3.8, 1.4);
    c.fillStyle = '#010002'; c.beginPath(); c.moveTo(0, -55); c.lineTo(-1.6, -51.6); c.lineTo(1.6, -51.6); c.closePath(); c.fill(); // nose hole
    const mo = 1.4 + rage * 3.4; c.fillStyle = '#010002'; c.beginPath(); c.ellipse(0, -47.4, 6.4, mo, 0, 0, TAU); c.fill(); c.fillStyle = '#e8e0cc';
    for (let k = -3; k <= 3; k++) { const th = k === -2 || k === 2 ? 3.6 : 2.2; c.beginPath(); c.moveTo(k * 1.8 - 0.8, -47.4 - mo * 0.9); c.lineTo(k * 1.8, -47.4 - mo * 0.9 + th); c.lineTo(k * 1.8 + 0.8, -47.4 - mo * 0.9); c.fill(); c.beginPath(); c.moveTo(k * 1.8 - 0.8, -47.4 + mo * 0.9); c.lineTo(k * 1.8, -47.4 + mo * 0.9 - th * 0.8); c.lineTo(k * 1.8 + 0.8, -47.4 + mo * 0.9); c.fill(); } // a grin of needle teeth
    const hx = 22, hy = -30, ca = Math.cos(sa), sn = Math.sin(sa);
    c.lineCap = 'round'; c.strokeStyle = '#4a3a30'; c.lineWidth = 3.8; c.beginPath(); c.moveTo(hx - ca * 22, hy - sn * 22); c.lineTo(hx + ca * 62, hy + sn * 62); c.stroke(); // the long haft
    c.strokeStyle = '#6a5848'; c.lineWidth = 1.2; for (let k = 1; k < 7; k++) { const u = -22 + k * 12, px = hx + ca * u, py = hy + sn * u; c.beginPath(); c.moveTo(px - sn * 2.4, py + ca * 2.4); c.lineTo(px + sn * 2.4, py - ca * 2.4); c.stroke(); }
    c.save(); c.translate(hx + ca * 62, hy + sn * 62); c.rotate(sa); // the blade: a long, cruel crescent with a burning edge
    c.fillStyle = '#c9ced4'; c.strokeStyle = '#ff3b58'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-3, 5); c.bezierCurveTo(2, -14, 12, -28, 36, -32); c.bezierCurveTo(16, -20, 10, -9, 6, 8); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(1, -2); c.bezierCurveTo(5, -14, 14, -24, 30, -29); c.stroke(); glow(c, 18, -20, 26, '#ff2a4a', 0.4 + 0.2 * rage); c.restore();
    c.strokeStyle = '#0e0a14'; c.lineWidth = 5; for (const sd of [-1, 1]) { const sx = sd * 15, sy = -46, tx = sd < 0 ? hx + ca * 16 : hx, ty = sd < 0 ? hy + sn * 16 : hy; c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + (tx - sx) * 0.3 + sd * 6, sy + 12, tx, ty); c.stroke(); } // ragged sleeves
    c.strokeStyle = '#d6d0bc'; c.lineWidth = 1.6; for (const [px, py] of [[hx, hy], [hx + ca * 16, hy + sn * 16]]) for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(px - sn * 3.4, py + ca * 3.4 + k * 1.4); c.lineTo(px + sn * 3.4, py - ca * 3.4 + k * 1.4); c.stroke(); } // bony fingers
    c.restore();
  }
  function cleave(c, x, y, r, col, ang, u, t) { // the body, sliced along the slash: two halves slide apart, tilt and fall
    const nx = -Math.sin(ang), ny = Math.cos(ang), fall = u * u * 22, al = 1 - clamp((u - 0.55) / 0.45, 0, 1);
    for (const sd of [-1, 1]) {
      c.save(); c.globalAlpha *= al; c.translate(x + nx * sd * (2 + u * 15), y + ny * sd * (2 + u * 15) + fall); c.rotate(sd * u * 0.4);
      c.beginPath(); c.moveTo(-Math.cos(ang) * 60 + nx * sd * 60, -Math.sin(ang) * 60 + ny * sd * 60); c.lineTo(Math.cos(ang) * 60 + nx * sd * 60, Math.sin(ang) * 60 + ny * sd * 60); c.lineTo(Math.cos(ang) * 60, Math.sin(ang) * 60); c.lineTo(-Math.cos(ang) * 60, -Math.sin(ang) * 60); c.closePath(); c.clip();
      ellipse(c, 0, 0, r * 1.15, r * 1.3, col || '#7a6a58', '#120806', 1.5);
      c.strokeStyle = '#a00818'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(-Math.cos(ang) * r * 1.6, -Math.sin(ang) * r * 1.6); c.lineTo(Math.cos(ang) * r * 1.6, Math.sin(ang) * r * 1.6); c.stroke(); // the raw, bleeding cut
      c.fillStyle = '#c01020'; for (let k = 0; k < 4; k++) { const q = (k - 1.5) * r * 0.5; c.beginPath(); c.arc(Math.cos(ang) * q, Math.sin(ang) * q + u * (4 + k * 3), 1.6 + (k % 2), 0, TAU); c.fill(); }
      c.restore();
    }
    if (u < 0.7) for (let k = 0; k < 6; k++) puff(c, x + Math.cos(ang + k) * (6 + u * 40 * (1 + k * 0.1)), y + Math.sin(ang * 2 + k * 2) * 8 + u * 18 * k * 0.4, 2.4 - u * 1.6, '#b0101c', 0.8 * (1 - u)); // a spray of blood
  }
  const STRIKE = 1.02; // when the tap's slash lands
  function reaperStrike(p, id, e, pos, R, b0, dmg = 3.6, rad = 46) { // a slash: a big hit, a 1 in 10 chance of instant death (never a boss), splash round it
    const instant = living(e) && !heavy(e) && Math.random() < tuning.reapChance;
    if (living(e)) { hit(e, instant ? (e.hp || 1) + 1 : b0 * dmg, 'bone'); status(e, 'stun', 0.5); }
    const killed = !!(e && (e.dead || e.hp <= 0));
    for (const q of near(pos.x, pos.y, rad * R, e)) { hit(q, b0 * 1.1, 'bone'); push(q, pos.x, pos.y, 18); }
    burst(pos.x, pos.y, '#d01428', killed ? 22 : 10, 150); burst(pos.x, pos.y, '#1a0a12', 10, 110); shake(killed ? 7 : 5);
    text(pos.x, pos.y - 30, instant ? 'DEATH' : killed ? 'REAPED' : 'THE REAPER', instant ? '#ff3050' : '#ff8aa0');
    return { instant, killed };
  }
  function darkFlash(c, since, dur = 0.5) { // the whole screen goes dark for a flash
    const f = since < 0 ? 0 : since < 0.06 ? 0.9 : 0.9 * (1 - clamp((since - 0.06) / dur, 0, 1));
    if (f > 0.01 && c.canvas && c.canvas.width) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = 'rgba(2,0,4,' + f + ')'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); }
  }
  function plume(c, x, y, u, big) { // a plume of black smoke boiling up (u 0 -> 1)
    for (let i = 0; i < 18; i++) puff(c, x + Math.sin(i * 2.1) * u * (22 + (i % 4) * 5) * big, y - 12 - u * (24 + (i % 5) * 16) * big, (7 + u * 12) * big, i % 3 ? '#0c0810' : '#3a1018', (1 - u) * 0.85);
  }
  function slashFx(c, cam, t, tt, pos, st, t0, noStreak) { // the slash streak across a foe, then the body cut in two (or a red wound)
    const X = pos.x - cam.x, Y = pos.y - cam.y;
    if (!noStreak && tt > t0 - 0.1 && tt < t0 + 0.9) { // a long tapered streak that tears across the foe
      const u = ease(clamp((tt - (t0 - 0.1)) / 0.12, 0, 1)), fa = 1 - clamp((tt - t0 - 0.1) / 0.7, 0, 1), x0 = X - 58, y0 = Y - 54, x1 = X + 60, y1 = Y + 36, ex = x0 + (x1 - x0) * u, ey = y0 + (y1 - y0) * u;
      c.save(); c.globalCompositeOperation = 'lighter';
      const blade = (W, col) => { const dx = ex - x0, dy = ey - y0, d = Math.hypot(dx, dy) || 1, qx = -dy / d, qy = dx / d, N = 14; c.fillStyle = col; c.beginPath(); for (let k = 0; k <= N; k++) { const s = k / N, w = Math.pow(Math.sin(Math.PI * s), 0.8) * W * (k === 0 || k === N ? 0.1 : 1), cx = x0 + dx * s + Math.sin(s * 9) * 1.5, cy = y0 + dy * s + Math.sin(s * 9) * 1.5; k ? c.lineTo(cx + qx * w, cy + qy * w) : c.moveTo(cx + qx * w, cy + qy * w); } for (let k = N; k >= 0; k--) { const s = k / N, w = Math.pow(Math.sin(Math.PI * s), 0.8) * W * 0.6 * (k === 0 || k === N ? 0.1 : 1); c.lineTo(x0 + dx * s - qx * w, y0 + dy * s - qy * w); } c.closePath(); c.fill(); }; // a tapered crescent of light, fat in the middle and sharp at both ends
      blade(15, 'rgba(255,30,60,' + 0.85 * fa + ')'); blade(7, 'rgba(255,190,200,' + fa + ')'); blade(2.6, 'rgba(255,255,255,' + fa + ')');
      c.restore();
    }
    if (st.killed) cleave(c, X, Y, pos.r, pos.col, Math.atan2(90, 118), clamp((tt - t0) / 0.9, 0, 1), t);
    else if (st.struck && tt < t0 + 0.88) { c.save(); c.globalAlpha *= 1 - clamp((tt - t0) / 0.85, 0, 1); c.strokeStyle = '#b0101c'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(X - 18, Y - 14); c.lineTo(X + 18, Y + 12); c.stroke(); c.restore(); } // a deep red wound
  }
  function reaperScene(c, cam, t, tt, pos, st, o) { // the tap: the Reaper hovers over a foe and slashes it
    const form = ease(clamp(tt / 0.5, 0, 1)), X = pos.x - cam.x, Y = pos.y - cam.y;
    const bob = Math.sin(tt * 5) * 3 * (tt < STRIKE ? 1 : 0.3), wind = ease(clamp((tt - 0.55) / 0.4, 0, 1)), cut = ease(clamp((tt - 0.9) / 0.12, 0, 1));
    const sa = -1.25 - wind * 1.1 + cut * 2.2 - Math.sin(tt * 4) * 0.04, rage = clamp((tt - 0.5) / 0.5, 0, 1), rx = X, ry = Y - 78 - (1 - form) * 30 + bob;
    darkFlash(c, tt - STRIKE);
    if (tt < STRIKE) { ring(c, X, Y + 4, 20 + 14 * form, 9 + 6 * form, 'rgba(255,40,70,' + 0.5 * form + ')', 2, 1); glow(c, X, Y, 40, '#a0102a', 0.3 * form); } // a dark dread gathers under the Reaper's gaze
    reaperFront(c, rx, ry, o.size * (0.7 + 0.3 * form), form * o.out, t, sa, rage);
    slashFx(c, cam, t, tt, pos, st, STRIKE);
    if (o.out < 1) for (let i = 0; i < 8; i++) puff(c, rx + Math.sin(i * 2.3) * 16, ry - (1 - o.out) * 30 - i * 3, 5 + (1 - o.out) * 8, '#14141e', o.out * 0.7); // dissolves into black smoke
  }
  function undertakerTap(p, id, dir) {
    const e = target(p, dir, 320); if (!e) return false;
    const b0 = base(p, id), R = reach(p, id), pos = { x: e.x, y: e.y, r: e.r || 8, col: e.color }, st = { struck: false, killed: false };
    spawn({ kind: 'undertaker', life: 2.1, update() {
      if (living(e) && !st.struck) { pos.x = e.x; pos.y = e.y; }
      if (!st.struck && this.t >= STRIKE) { st.struck = true; const r = reaperStrike(p, id, e, pos, R, b0); st.killed = r.killed; this.killed = r.killed; this.instant = r.instant; }
    }, draw(c, cam, t) { const tt = this.t; reaperScene(c, cam, t, tt, pos, st, { size: 0.95, out: 1 - clamp((tt - 1.55) / 0.5, 0, 1) }); } });
    p.castFlash = 0.3; return true;
  }
  function soulHand(c, x, y, s, lean, curl, alpha, t) { // a tortured soul's hand clawing up out of the fissure: a long gaunt arm, grey-blue and half see-through, fingers hooked into the earth
    c.save(); c.translate(x, y); c.scale(s, s); c.globalAlpha *= alpha; c.lineCap = 'round'; c.lineJoin = 'round';
    const L = 27, sway = Math.sin(t * 3 + x * 0.1) * 1.6, wx = lean * L * 0.95 + sway, wy = -L * 0.8;
    glow(c, wx, wy, 18, '#8aa0ff', 0.16);
    c.strokeStyle = '#08080e'; c.lineWidth = 9; c.beginPath(); c.moveTo(0, 8); c.quadraticCurveTo(lean * 3 + sway * 0.5, -L * 0.9, wx, wy); c.stroke();
    c.strokeStyle = '#8f98ad'; c.lineWidth = 5.4; c.beginPath(); c.moveTo(0, 8); c.quadraticCurveTo(lean * 3 + sway * 0.5, -L * 0.9, wx, wy); c.stroke();
    c.strokeStyle = 'rgba(255,120,40,0.6)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(2, 8); c.quadraticCurveTo(lean * 3 + sway * 0.5 + 2, -L * 0.9, wx + 2, wy); c.stroke(); // lit by the fire below
    ellipse(c, wx, wy, 6.4, 5.4, '#8f98ad', '#08080e', 1.2);
    for (let f = 0; f < 5; f++) {
      const side = (f - 2) / 2, lens = f === 0 || f === 4 ? [8, 6.6, 5] : [11, 9, 7];
      let ang = -Math.PI / 2 + side * 1.0 + lean * 0.9, px = wx + side * 5, py = wy - 1.6 + Math.abs(side) * 1.4;
      c.beginPath(); c.moveTo(px, py);
      for (let j = 0; j < 3; j++) { ang += (-side * 1.0 - 0.25) * curl * (0.5 + j * 0.45); px += Math.cos(ang) * lens[j]; py += Math.sin(ang) * lens[j]; c.lineTo(px, py); }
      c.strokeStyle = '#08080e'; c.lineWidth = 4.4; c.stroke(); c.strokeStyle = '#a3abc0'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = '#2a1a14'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(ang) * 3.4, py + Math.sin(ang) * 3.4 + 1.5); c.stroke(); // a dark, dirty claw
    }
    c.restore();
  }
  function trench(p, id, ang, where) { // the charge: the Reaper (15% bigger) lifts his scythe, hesitates and slashes the 3 nearest foes in a flash each; he vanishes in smoke, teleports onto ANOTHER foe (the one nearest you) and cuts a long half moon round it into the ground: it hits whatever it crosses, and the tortured hands burn
    const b0 = base(p, id), R = reach(p, id), up = rank(p, id) >= 1, L = 262 * R, r0 = L / Math.PI, dx = Math.cos(ang), dy = Math.sin(ang);
    let a0 = ang - Math.PI / 2, g3 = null; // g3: the foe nearest you that the Reaper teleports onto for the half-moon slash
    const SZ = 0.95 * 1.15, T = [1.15, 1.43, 1.71], TV = 1.95, TB = 2.45, TS = 2.75, SWEEP = 0.5, TEND = 3.65, life = 9, n = 30, struck = new Set(), handsAt = [];
    const list = foes().sort((q, w) => dist(q, where) - dist(w, where)).slice(0, 3), targets = [];
    for (let i = 0; i < 3; i++) { const e = list.length ? list[i % list.length] : null; targets.push({ e, pos: e ? { x: e.x, y: e.y, r: e.r || 8, col: e.color } : { x: where.x + (i - 1) * 34, y: where.y, r: 8 }, st: { struck: false, killed: false } }); }
    let C = null, tick = 0, spawnT = 0, reachL = 0, flashed = false;
    const fis = Array.from({ length: n + 1 }, (_, i) => ({ j: rnd(-3.5, 3.5) + Math.sin(i * 0.9) * 2.1, w: rnd(4.2, 7.7) * (i < 3 ? 0.5 + i / 6 : i > n - 3 ? 0.6 : 1) })); // the jagged line of the chasm
    const branches = Array.from({ length: 9 }, (_, k) => { const s = rnd(0, 1) < 0.5 ? -1 : 1; return { i: 2 + Math.floor(k * (n - 4) / 9), u: (2 + Math.floor(k * (n - 4) / 9)) / n * L, dx: s * rnd(10, 21), dy: rnd(-8, 8), k: rnd(-4, 4) }; });
    const th = s => a0 + s / L * Math.PI; // the half moon: a curve of angle th round the centre C
    const ctr = (i, cam) => { const s = i / n * L, q = th(s), rr = r0 + fis[i].j; return { x: C.x + Math.cos(q) * rr - cam.x, y: C.y + Math.sin(q) * rr - cam.y, nx: Math.cos(q), ny: Math.sin(q) }; };
    const edge = (i, sd, k, cam) => { const q = ctr(i, cam), w = fis[i].w * k + (i % 2 ? 1.7 : -1.1); return { x: q.x + q.nx * sd * w, y: q.y + q.ny * sd * w }; };
    const last = () => Math.min(n, Math.floor(reachL / L * n) + 1);
    const inTrench = (x, y, pad) => { if (!C || reachL < 2) return false; const rx = x - C.x, ry = y - C.y, d = Math.hypot(rx, ry); let rel = Math.atan2(ry, rx) - a0; rel = ((rel % TAU) + TAU) % TAU; return rel <= reachL / L * Math.PI + 0.06 && Math.abs(d - r0) <= 14 + pad; };
    const hover = (tt) => { // where the Reaper floats: over each foe in turn, snapping from one to the next
      for (let i = 2; i >= 1; i--) { const t1 = T[i] - 0.14; if (tt >= t1) { const u = ease(clamp((tt - t1) / 0.1, 0, 1)), A = targets[i - 1].pos, B = targets[i].pos; return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u }; } }
      return targets[0].pos;
    };
    const a = spawn({ kind: 'trench', life,
      update(dt) {
        targets.forEach((g, i) => {
          if (living(g.e) && !g.st.struck) { g.pos.x = g.e.x; g.pos.y = g.e.y; }
          if (!g.st.struck && a.t >= T[i]) { g.st.struck = true; const r = reaperStrike(p, id, g.e, g.pos, R, b0, 3, 60); g.st.killed = r.killed; }
        });
        if (!C && a.t >= TB) { // teleport onto another foe: the one nearest the player that was not just slashed (else the nearest of all; with none, in front of you)
          const used = new Set(targets.map(g => g.e)), byDist = (q, w) => dist(q, p) - dist(w, p), cand = foes().filter(e => !used.has(e)).sort(byDist)[0] || foes().sort(byDist)[0] || null;
          if (cand) { g3 = { e: cand, pos: { x: cand.x, y: cand.y, r: cand.r || 8, col: cand.color }, st: { struck: false, killed: false } }; C = { x: cand.x, y: cand.y }; a0 = Math.atan2(cand.y - p.y, cand.x - p.x) - Math.PI / 2; }
          else C = { x: p.x + dx * 34, y: p.y + dy * 34 };
          burst(C.x, C.y, '#1a0a12', 12, 110);
        }
        if (g3 && !g3.st.struck && a.t >= TS) { g3.st.struck = true; if (living(g3.e)) { g3.pos.x = g3.e.x; g3.pos.y = g3.e.y; } const r = reaperStrike(p, id, g3.e, g3.pos, R, b0, 3, 60); g3.st.killed = r.killed; } // the crescent slash lands on that foe too
        if (C && a.t >= TS) { if (!flashed) { flashed = true; shake(7); burst(C.x + dx * r0, C.y + dy * r0, '#ff7a2a', 16, 150); } reachL = L * ease(clamp((a.t - TS) / SWEEP, 0, 1)); }
        for (let s = 0; s < 6; s++) { /* stop where the trench meets stone */ if (!C || reachL < 2) break; const q = th(Math.min(reachL, L) * (s + 1) / 6); if (solid(C.x + Math.cos(q) * r0, C.y + Math.sin(q) * r0)) { reachL = Math.min(reachL, L * s / 6); break; } }
        if (reachL < 2) return;
        for (const f of foes()) if (!struck.has(f) && inTrench(f.x, f.y, f.r || 8)) { struck.add(f); hit(f, b0 * 2.3, 'bone'); applyElement(p, 'fire', f, b0); status(f, 'slow', 2.5, 0.5); burst(f.x, f.y, '#ff7a2a', 6, 90); } // the slash cuts whatever it crosses and sets it alight
        tick -= dt; spawnT -= dt;
        if (tick <= 0) { tick = 0.5; for (const f of foes()) if (inTrench(f.x, f.y, f.r || 8)) { hit(f, b0 * 0.32, 'fire'); applyElement(p, 'fire', f, b0); status(f, 'slow', 0.8, 0.55); } } // hellfire
        for (const h of handsAt) { h.burn = (h.burn || 0) - dt; if (h.burn <= 0 && a.t > h.t0 + 0.3) { h.burn = 0.7; for (const f of near(h.x, h.y, 30)) { hit(f, b0 * 0.4, 'fire'); applyElement(p, 'fire', f, b0); } } } // the hands of the tortured burn whatever they grab
        if (a.t > TS + 0.1 && spawnT <= 0 && handsAt.length < 14) { spawnT = 0.22; const s = rnd(0.05, 1) * reachL, q = th(s), sd = Math.random() < 0.5 ? -1 : 1, ev = r0 + sd * rnd(5, 10); handsAt.push({ x: C.x + Math.cos(q) * ev, y: C.y + Math.sin(q) * ev, t0: a.t, s: rnd(0.7, 1.0), lean: sd * rnd(0.55, 1.0), face: Math.random() < 0.3 }); }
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
      ground(c, cam, t) { // the chasm itself lies on the ground, under the player and everything else
        const len = reachL; if (!C || len < 2) return;
        const out = 1 - clamp((a.t - life + 1.2) / 1.2, 0, 1), la = last(), poly = (k, fill) => { c.beginPath(); for (let i = 0; i <= la; i++) { const q = edge(i, -1, k, cam); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); } for (let i = la; i >= 0; i--) { const q = edge(i, 1, k, cam); c.lineTo(q.x, q.y); } c.closePath(); c.fillStyle = fill; c.fill(); };
        c.save(); c.globalAlpha *= out; c.lineCap = 'round'; c.lineJoin = 'round';
        c.strokeStyle = 'rgba(12,3,3,0.55)'; c.lineWidth = 31; c.beginPath(); for (let i = 0; i <= la; i++) { const q = ctr(i, cam); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); } c.stroke(); // scorched, shattered ground
        for (const br of branches) { if (br.u > len) continue; const q = ctr(Math.min(la, br.i), cam), grow = clamp((len - br.u) / 40, 0, 1), bx = q.nx * br.dx - q.ny * br.dy, by = q.ny * br.dx + q.nx * br.dy; c.strokeStyle = '#050101'; c.lineWidth = 2; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x + bx * grow, q.y + by * grow * 0.7); c.lineTo(q.x + bx * grow * 1.5, q.y + by * grow + br.k); c.stroke(); c.strokeStyle = 'rgba(255,90,25,' + 0.6 * grow + ')'; c.lineWidth = 0.8; c.stroke(); }
        poly(1, '#030101'); poly(0.62, 'rgba(150,26,6,0.9)');
        c.save(); c.globalCompositeOperation = 'lighter'; poly(0.34, 'rgba(255,' + (140 + 50 * Math.sin(t * 9)) + ',40,0.8)'); // molten fire deep inside
        for (const sd of [-1, 1]) { c.strokeStyle = 'rgba(255,110,30,0.8)'; c.lineWidth = 1.8; c.beginPath(); for (let i = 0; i <= la; i++) { const q = edge(i, sd, 1, cam); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); } c.stroke(); }
        const tip = ctr(la, cam); if (a.t < TS + SWEEP + 0.3) glow(c, tip.x, tip.y, 30, '#ffb050', 0.7); // the glowing wound where the scythe is still cutting
        c.restore();
        for (let i = 1; i < la; i += 2) for (const sd of [-1, 1]) { const q = edge(i, sd, 1.25, cam), tilt = (i * 0.7 + sd) % 1.2; c.save(); c.translate(q.x, q.y - 1.2 - (i % 3)); c.rotate(tilt - 0.6); c.scale(0.75, 0.75); c.fillStyle = '#17090a'; c.strokeStyle = '#ff6a20'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-4.4, 2.4); c.lineTo(-1.8, -3.6); c.lineTo(3.8, -2); c.lineTo(4.6, 2.6); c.closePath(); c.fill(); c.stroke(); c.restore(); } // broken slabs of earth heaved up
        c.restore();
      },
      draw(c, cam, t) {
        const tt = a.t, out = 1 - clamp((tt - life + 1.2) / 1.2, 0, 1), pl = scene && scene.player, fade = (x, y) => pl ? clamp((Math.hypot(x - (pl.x - cam.x), y - (pl.y - cam.y)) - 8) / 30, 0.3, 1) : 1; // tall things turn see-through when you walk into them
        for (const T0 of T) darkFlash(c, tt - T0, 0.2); darkFlash(c, tt - TS, 0.5); // three quick flashes for the three slashes, then the earth splits
        if (tt < TV + 0.4) { // part one: lifted scythe, a hesitation, three slashes
          const form = ease(clamp(tt / 0.5, 0, 1)), hv = hover(tt), X = hv.x - cam.x, Y = hv.y - cam.y, rage = clamp((tt - 0.5) / 0.5, 0, 1);
          const wind = ease(clamp((tt - 0.55) / 0.5, 0, 1)); let flick = 0; for (const T0 of T) flick = Math.max(flick, 1 - Math.min(1, Math.abs(tt - T0) / 0.1));
          const sa = -1.25 - wind * 1.1 + ease(flick) * 2.2 - Math.sin(tt * 4) * 0.04, fa = tt < TV ? 1 : 1 - clamp((tt - TV) / 0.3, 0, 1);
          if (tt < T[0]) { ring(c, X, Y + 4, 20 + 14 * form, 9 + 6 * form, 'rgba(255,40,70,' + 0.5 * form + ')', 2, 1); glow(c, X, Y, 40, '#a0102a', 0.3 * form); }
          reaperFront(c, X, Y - 78 - (1 - form) * 30 + Math.sin(tt * 5) * 3 * (tt < T[0] ? 1 : 0.3), SZ * (0.7 + 0.3 * form), form * fa, t, sa, rage);
          if (tt >= TV) plume(c, X, Y - 50, clamp((tt - TV) / 0.45, 0, 1), 1.2); // he vanishes in a plume of smoke
        }
        targets.forEach((g, i) => slashFx(c, cam, t, tt, g.pos, g.st, T[i]));
        if (g3) slashFx(c, cam, t, tt, g3.pos, g3.st, TS, true); // (the half moon is its slash; a foe it kills is cut in two)
        if (C && tt >= TB && tt < TEND + 0.6) { // part two: he appears before you and cuts the half moon into the earth
          const form = ease(clamp((tt - TB) / 0.25, 0, 1)), sweep = ease(clamp((tt - TS) / SWEEP, 0, 1)), fa = 1 - clamp((tt - TEND) / 0.5, 0, 1), X = C.x - cam.x, Y = C.y - cam.y;
          const sa = -0.9 + sweep * 2.1 - Math.sin(tt * 5) * 0.04 * (1 - sweep);
          if (tt < TB + 0.5) plume(c, X, Y - 40, 1 - clamp((tt - TB) / 0.45, 0, 1), 1.1); // the smoke he steps out of
          reaperFront(c, X, Y - 8 + Math.sin(tt * 5) * 2 * (1 - sweep), SZ, form * fa, t, sa, 1);
          if (tt > TS - 0.05 && tt < TS + SWEEP + 0.45 && reachL > 2) { // the long half-moon slash: a tapered arc of light that follows the scythe
            const la = last(), arcA = clamp(1 - (tt - TS - SWEEP) / 0.45, 0, 1); c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
            for (const [w, col] of [[11, 'rgba(255,30,60,' + 0.8 * arcA + ')'], [4.4, 'rgba(255,200,210,' + arcA + ')'], [1.6, 'rgba(255,255,255,' + arcA + ')']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); for (let i = 0; i <= la * 3; i++) { const q = th(Math.min(reachL, i / (la * 3) * la / n * L)); const qx = C.x + Math.cos(q) * r0 - cam.x, qy = C.y + Math.sin(q) * r0 - cam.y; i ? c.lineTo(qx, qy) : c.moveTo(qx, qy); } c.stroke(); } // (a smooth half moon, not the jagged crack)
            c.restore();
          }
          if (tt >= TEND) plume(c, X, Y - 50, clamp((tt - TEND) / 0.5, 0, 1), 1.2);
        }
        if (!C || reachL < 2) return;
        const la = last(), FL = Math.max(3, Math.floor(reachL / 13));
        c.save(); c.globalAlpha *= out;
        for (let k = 0; k < FL; k++) { // hellfire roaring out of the crack
          const i = Math.min(la, Math.round((k + 0.5) / FL * la)), q = ctr(i, cam), f = fade(q.x, q.y), h = (16 + ((k * 37) % 11) * 2.6) * 0.7 * (0.72 + 0.28 * Math.sin(t * 10 + k * 2.1)) * ease(clamp((tt - TS - k * 0.02) / 0.4, 0, 1)), w = (8 + ((k * 13) % 5)) * 0.7;
          c.save(); c.globalAlpha *= f; glow(c, q.x, q.y - h * 0.4, 20 + h * 0.4, '#ff5a14', 0.5); c.globalCompositeOperation = 'lighter';
          for (const [wk, hk, col] of [[1, 1, 'rgba(224,56,10,0.75)'], [0.62, 0.72, 'rgba(255,150,30,0.85)'], [0.3, 0.46, 'rgba(255,240,160,0.95)']]) { const ww = w * wk, hh = h * hk, sw = Math.sin(t * 8 + k) * 2.2 * wk; c.fillStyle = col; c.beginPath(); c.moveTo(q.x - ww, q.y); c.quadraticCurveTo(q.x - ww * 0.9, q.y - hh * 0.6, q.x + sw, q.y - hh); c.quadraticCurveTo(q.x + ww * 0.9, q.y - hh * 0.55, q.x + ww, q.y); c.closePath(); c.fill(); }
          c.restore();
        }
        for (let k = 0; k < 14; k++) { const ph = (t * 0.7 + k * 0.173) % 1, i = Math.min(la, Math.floor(((k * 0.37) % 1) * la)), q = ctr(i, cam); puff(c, q.x + Math.sin(ph * 9 + k) * 6, q.y - ph * 50, 1.3 * (1 - ph) + 0.4, k % 3 ? '#ffb040' : '#ff5a20', 0.9 * (1 - ph) * fade(q.x, q.y)); } // embers
        for (const h of handsAt) { // the hands of tortured souls grab at the edge of the earth, and their faces scream in the flames
          const ht = tt - h.t0, u = clamp(ht / 0.4, 0, 1), o = 1 - clamp((ht - 3.4) / 0.8, 0, 1); if (o <= 0) continue;
          const hx = h.x - cam.x, hy = h.y - cam.y, f = fade(hx, hy);
          soulHand(c, hx, hy + (1 - ease(u)) * 14, h.s, h.lean, 0.15 + 0.8 * Math.sin(ht * 2.2 + h.lean * 5) ** 2, ease(u) * o * 0.95 * f, t);
          if (h.face) { const fu = (ht * 0.5) % 1; ghostBody(c, hx + Math.sin(ht * 3) * 3, hy - 30 - fu * 20, 5, 'rgba(190,200,230,1)', 0.5 * (1 - fu) * o * ease(u) * f, 0.6, t, h.x); }
        }
        c.restore();
      } });
    p.castFlash = 0.3; shake(3); return a;
  }

  /* ---------- entry points ---------- */
  const TAP = { maw: mawTap, stitch: stitchTap, cannon: (p, id, d) => { cannon(p, id, d.a ?? Math.atan2(d.y, d.x), false); return true; }, bell: bellTap, unbury: unburyTap, serpent: serpentTap, rift: riftTap, echo: echoTap, puppet: puppetTap, undertaker: undertakerTap };
  function mawTap(p, id, dir) { const t = target(p, dir, 250); if (!t) return false; return maw(p, id, t.x, t.y, false); }
  function bellTap(p, id, dir) { const t = target(p, dir, 250), a = dir.a ?? Math.atan2(dir.y, dir.x); bell(p, id, t ? t.x : p.x + Math.cos(a) * 70, t ? t.y : p.y + Math.sin(a) * 70, false); return true; }
  const CHARGE = {
    maw: (p, id, w) => maw(p, id, w.x, w.y, true),
    stitch: stitchCharge,
    cannon: (p, id, w) => { cannon(p, id, Math.atan2(w.dy, w.dx), true); return true; },
    bell: (p, id, w) => { bell(p, id, w.x, w.y, true); return true; },
    unbury: unburyCharge, serpent: serpentCharge, rift: riftCharge, echo: echoCharge, puppet: puppetCharge,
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
  let groundDone = false;
  function drawGround(ctx, cam) { // things that lie on the floor, under the player (called by main.js before the entities)
    groundDone = true;
    for (const a of actors) { if (!a.ground) continue; ctx.save(); try { a.ground(ctx, cam, clock); } catch (_) { /* a bad frame must not stop the rest */ } ctx.restore(); }
  }
  function draw(ctx, cam) {
    if (!actors.length) { groundDone = false; return; }
    if (!groundDone) drawGround(ctx, cam); // (a screen that has no ground pass: draw the floor effects here)
    groundDone = false;
    for (const a of actors) { if (!a.draw) continue; ctx.save(); try { a.draw(ctx, cam, clock); } catch (_) { /* a bad frame must not stop the rest */ } ctx.restore(); }
  }

  /* ---------- registration ---------- */
  const DEFS = [
    ['maw', 'Coffin Maw', 'Crooked Maw', 'A crooked, fanged mouth tears out of the ground under a foe, sucks it in with its jaws gaping, and chomps down twice.', 'An enormous crooked mouth hauls nearby foes in on a gale of sucked-in air, then chomps down twice.', { shape: 'circle', range: 170, radius: 74, color: '#e8e0c8' }, 18],
    ['stitch', 'Soul Stitch', 'Pack Stitch', 'Sew two foes together: they share a part of the damage.', 'Stitch a whole group together with glowing green thread.', { shape: 'circle', range: 170, radius: 112, color: '#7dff9a' }, 22],
    ['cannon', 'Corpse Cannon', 'Bone Barrage', 'Tear bone shards from the ground and blast them in a tight spread.', 'Assemble a skeletal arm cannon and fire a barrage of sharpened bone.', { shape: 'cone', range: 300, radius: 48, half: 0.2, color: '#e8e6d0' }, 20],
    ['bell', 'Grave Bell', 'Three Tolls', 'A ghostly funeral bell tolls a heavy shockwave: foes are hurled back, stunned and confused.', 'A huge cracked bell tolls three times, each shockwave wider and deadlier.', { shape: 'circle', range: 150, radius: 148, color: '#b9ffd8' }, 26],
    ['unbury', "Death's Grasp", 'Mass Grave', 'Cursed bone hands tear out of the grave, seize a foe and hold it still while the dark squeezes.', 'A mass of clawing hands drags a group into the ground and crushes it.', { shape: 'circle', range: 160, radius: 88, color: '#d05068' }, 24],
    ['serpent', 'Marrow Serpent', 'Great Serpent', 'A snake of living vertebrae slithers out and bites a foe.', 'A giant bone serpent weaves through the pack, then coils and crushes its last victim.', { shape: 'circle', range: 190, radius: 190, color: '#d8ffb0' }, 28],
    ['rift', 'Nether Rift', 'Hell Barrage', 'A portal to hell opens beside the nearest foe: a demon hand rips up to 3 foes in, then they are hurled out of a second portal at their friends, hurting both with splash damage.', 'A portal 60% bigger grabs up to 6 foes and fires them out of the exit like a machine gun.', { shape: 'circle', range: 170, radius: 110, color: '#ff6a2a' }, 28],
    ['echo', 'Death Echo', 'Curse of Echoes', 'Pulse soul-smoke into every cursed foe for a small hit. With no cursed foes: No Targets.', 'Curse every foe in the circle: a glowing purple skull fades over 5 seconds, and a foe that dies cursed explodes in purple smoke, hurting those near it.', { shape: 'circle', range: 170, radius: 100, color: '#c0a0ff' }, 12],
    ['puppet', 'Flesh Marionette', 'Puppet Troupe', 'Strings seize a foe and force it to attack others.', 'Take control of several foes at once.', { shape: 'circle', range: 150, radius: 112, color: '#ffb0dc' }, 32],
    ['undertaker', 'The Reaper', 'Grim Harvest', 'The Reaper descends on the nearest foe and cuts it down with one great slash. A foe has a 1 in 10 chance to die at once (bosses are only hurt).', 'The Reaper lifts his scythe, hesitates, then slashes the 3 nearest foes (the screen flashes dark each time, big splash damage). He vanishes in smoke, teleports onto the next foe nearest you and cuts a long half moon round it into the earth: it hits everything it crosses, and hellfire and the burning hands of tortured souls pour out.', { shape: 'line', range: 220, radius: 34, color: '#9aa8c8' }, 34]
  ];
  function register(registry = CC.SpellPairs) {
    if (!registry?.register) return;
    for (const [id, name, chargeName, tapDesc, chargeDesc, target, cost, cd] of DEFS) {
      const cds = { maw: 5, stitch: 7, cannon: 3.5, bell: 8, unbury: 9, serpent: 7, rift: 8, echo: 2.3, puppet: 12, undertaker: 14 }[id];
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

  CC.NecroSpells2 = { tuning, register, tap, charge, update, draw, drawGround, clear, recordCorpse, ids: DEFS.map(d => d[0]),
    get actors() { return actors.slice(); }, get corpses() { return corpses.slice(); }, get links() { return links.slice(); }, get marks() { return [...marks]; } };
  register();
})(typeof window !== 'undefined' ? window : globalThis);
