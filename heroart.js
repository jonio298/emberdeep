/* Hero sprites: the four classes drawn from their painted 4-direction sheets (assets/heroes/<class>.png, frames in
 * heroart_data.js, both made by art_source/heroes/build_heroes.py).
 *
 *   CC.HeroArt.draw(ctx, p, x, y)  -> true when it drew the hero (false: not loaded yet, so the old drawing is used)
 *   CC.HeroArt.drawFx(ctx, cls, name, dir, k, x, y, scale, rot) -> draws effect frame k (0..1 through the effect) centred at x, y
 *   CC.HeroArt.dirOf(dx, dy)        -> 'down' | 'left' | 'right' | 'up'
 *
 * Every direction has its own frames, so nothing is mirrored (mirroring swapped the knight's sword and shield hands).
 * The animation comes from what the hero is doing: dying, flinching, dashing, spinning, attacking, casting, moving or
 * standing; attacks and casts play through once from the moment they start. In the critical cinematics the hero strikes with the same sprite (see critical_scene.js for the
 * slash effects timed to each blow). Each hero object keeps its animation state in p._ha, so remote players animate too.
 */
(function () {
  var root = typeof window !== 'undefined' ? window : globalThis;
  var CC = root.CC = root.CC || {};
  var A = CC.HeroArt = { enabled: true, imgs: {} };
  try { if (root.localStorage && root.localStorage.getItem('emberdeep-classic-heroes') === '1') A.enabled = false; } catch (e) { /* storage blocked */ }

  function data() { return CC.HeroArtData; }
  function img(cls) {
    var im = A.imgs[cls];
    if (!im && root.Image && root.document) { im = A.imgs[cls] = new root.Image(); im.src = 'assets/heroes/' + cls + '.png'; }
    return im && im.complete && im.naturalWidth ? im : null;
  }
  A.preload = function () { var D = data(); if (D) Object.keys(D.classes).forEach(img); };
  A.dirOf = function (dx, dy) { return Math.abs(dx) >= Math.abs(dy) * 0.9 ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'); };

  // what each class plays for its basic attack and for a spell
  var ATTACK = { swordsman: ['attack'], wizard: ['cast'], necromancer: ['cast'], thief: ['attack', 'attack2'] };
  var SPELL = { swordsman: ['skill'], wizard: ['cast2', 'channel'], necromancer: ['cast2', 'cast3'], thief: ['attack2'] };
  function has(set, n) { return !!(set && set[n] && set[n].length); }
  function pingpong(t, fps, n) { if (n < 3) return Math.floor(t * fps) % n; var m = 2 * n - 2, k = Math.floor(t * fps) % m; return k < n ? k : m - k; } // 0 1 2 3 2 1 ...: breathing, never a jump back
  function dn(set, base, dir) { var o = [dir, 'down', 'right', 'left', 'up'], i; for (i = 0; i < o.length; i++) if (has(set, base + '_' + o[i])) return base + '_' + o[i]; return null; } // a sheet without a direction falls back to the nearest it has (shopkeepers drawn side-on only)

  A.pick = function (p, now) { // -> { name, frame, flip } (exported for the tests)
    var D = data(), set = D && D.classes[p.classId]; if (!set) return null;
    var h = p._ha || (p._ha = { act: null, lastAtk: 0, lastCast: 0, x: p.x, y: p.y, vy: 0, vx: 0, dead: 0, n: 0, dir: 'down' });
    var dx = p.x - h.x, dy = p.y - h.y; h.x = p.x; h.y = p.y;
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) { h.vx = h.vx * 0.7 + dx * 0.3; h.vy = h.vy * 0.7 + dy * 0.3; }
    var knight = p.classId === 'swordsman', atk = p.atkAnim || 0, cast = p.castFlash || 0, i;
    if (p.moving && Math.hypot(h.vx, h.vy) > 0.15) h.dir = A.dirOf(h.vx, h.vy);
    if (p.face && !p.moving) h.dir = p.face; // townsfolk turn to whoever talks to them
    // a new swing or spell starts its animation from the first frame, turned toward where it is aimed
    var aimDir = (p.aimX || p.aimY) ? A.dirOf(p.aimX || 0, p.aimY || 0) : h.dir;
    if (atk > h.lastAtk + 0.02) { var al = ATTACK[p.classId] || ['attack']; h.n++; h.act = { base: al[h.n % al.length], dir: aimDir, t0: now, fps: 15 }; h.dir = aimDir; h.fx = { t0: now, spell: false }; }
    else if (cast > h.lastCast + 0.02) { var sl = SPELL[p.classId] || ['cast']; h.n++; h.act = { base: sl[h.n % sl.length], dir: aimDir, t0: now, fps: 12 }; h.dir = aimDir; h.fx = { t0: now, spell: true }; }
    h.lastAtk = atk; h.lastCast = cast;
    var dir = h.dir;
    if (p.hp <= 0 && p.maxHp) {
      if (!h.dead) h.dead = now; var dname = has(set, 'death') ? 'death' : dn(set, 'death', dir);
      return { name: dname, frame: Math.min(set[dname].length - 1, Math.floor((now - h.dead) * 9)) };
    }
    h.dead = 0;
    if (p.whirlT > 0) { var wn = dn(set, knight ? 'skill' : 'attack', dir); if (wn) return { name: wn, frame: Math.floor(now * 14) % set[wn].length }; }
    if (h.act) {
      var an = dn(set, h.act.base, h.act.dir), k = Math.floor((now - h.act.t0) * h.act.fps);
      if (an && k < set[an].length) return { name: an, frame: k };
      h.act = null;
    }
    if (p.pose && !p.moving) { // townsfolk: talking, serving a drink, picking a flower... (loop, or play once and hold)
      var pn = dn(set, p.pose.base, dir);
      if (pn) { var pk2 = Math.floor((now - p.pose.t0) * (p.pose.fps || 6)), pl = set[pn].length; return { name: pn, frame: p.pose.loop ? pk2 % pl : Math.min(pl - 1, pk2) }; }
    }
    var fl = !p.npc && CC.HeroBlood && CC.HeroBlood.flinch && CC.HeroBlood.flinch(p);
    if (fl) { var hn = dn(set, 'hurt', dir); if (hn) return { name: hn, frame: fl.red > 0.55 ? 0 : set[hn].length - 1 }; } // the blow lands, then he recoils
    var t = p.anim || now;
    if (p.moving || p.dashT > 0) {
      var fast = p.dashT > 0 || (p.speed || 90) > 100, mn = (p.walkAnim && dn(set, p.walkAnim, dir)) || dn(set, fast ? 'run' : 'walk', dir) || dn(set, 'walk', dir); // walkAnim: the chef walks carrying a plate
      if (!mn) mn = dn(set, 'idle', dir);
      return { name: mn, frame: Math.floor(t * (fast ? 12 : 9)) % set[mn].length };
    }
    var inm = dn(set, 'idle', dir);
    if (p.holdFrame !== undefined) return { name: inm, frame: p.holdFrame % set[inm].length }; // a held stance (the gate guards switch between their spear frames)
    return { name: inm, frame: pingpong(t, 6, set[inm].length) };
  };

  // the hero inside a critical cinematic: the class's strike, turned toward the victim, played by the pose
  function critPick(p, set) {
    var cp = p.criticalPose, dir = A.dirOf(Math.cos(cp.angle || 0), Math.sin(cp.angle || 0)), base = (ATTACK[p.classId] || ['attack'])[0];
    var nm = dn(set, base, dir); if (!nm) return null; var n = set[nm].length;
    var ph = cp.withdraw > 0.3 ? n - 1 : cp.drive > 0.5 ? Math.min(n - 1, 2) : cp.drive > 0.05 ? Math.min(n - 1, 1) : 0;
    return { name: nm, frame: ph };
  }

  function blit(c, im, fr, x, y, s, flip, rot) {
    var sm = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true; if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high';
    c.save(); c.translate(x, y); if (rot) c.rotate(rot); c.scale(flip ? -s : s, s);
    c.drawImage(im, fr[0], fr[1], fr[2], fr[3], -fr[4], -fr[5], fr[2], fr[3]);
    c.restore(); c.imageSmoothingEnabled = sm;
  }

  A.draw = function (c, p, x, y) {
    if (!A.enabled || !p) return false;
    var D = data(), set = D && D.classes[p.classId], im = set && img(p.classId); if (!im) return false;
    var pk = p.criticalPose ? critPick(p, set) : A.pick(p, Date.now() / 1000); if (!pk || !pk.name) return false;
    var fr = set[pk.name][pk.frame]; if (!fr) return false;
    c.save(); c.fillStyle = 'rgba(0,0,0,0.38)'; c.beginPath(); c.ellipse(x, y + 10, 9, 3.5, 0, 0, 6.2832); c.fill(); c.restore();
    blit(c, im, fr, Math.round(x), Math.round(y + 10), 1 / D.store, pk.flip, 0);
    var tl = D.tips && D.tips[p.classId], tip = tl && tl[pk.name] && tl[pk.name][pk.frame];
    if (tip) staffGlow(c, p, Math.round(x) + tip[0] / D.store, Math.round(y + 10) + tip[1] / D.store, Date.now() / 1000);
    return true;
  };

  // the staff's glow: always a soft pulse at the tip; a basic attack flashes a ring of sparks, a spell draws a turning rune circle
  var GLOW = { wizard: { core: '220,245,255', mid: '90,180,255', edge: '40,90,255' }, necromancer: { core: '235,255,215', mid: '120,255,90', edge: '40,170,60' } };
  function staffGlow(c, p, x, y, now) {
    var G = GLOW[p.classId]; if (!G) return;
    var h = p._ha || {}, dead = p.hp <= 0 && p.maxHp, necro = p.classId === 'necromancer', TAU = 6.2832, i, a;
    c.save(); c.globalCompositeOperation = 'lighter';
    var pulse = 0.5 + 0.5 * Math.sin(now * 3.1 + (p.x || 0) * 0.01), r = 7.5 + pulse * 1.8, al = (dead ? 0.3 : 0.75) + pulse * 0.15;
    var g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + G.core + ',' + al + ')'); g.addColorStop(0.35, 'rgba(' + G.mid + ',' + al * 0.7 + ')'); g.addColorStop(1, 'rgba(' + G.edge + ',0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    var hr = r * 2.1, hg = c.createRadialGradient(x, y, 0, x, y, hr); // a wider, fainter halo around it
    hg.addColorStop(0, 'rgba(' + G.mid + ',' + al * 0.28 + ')'); hg.addColorStop(1, 'rgba(' + G.edge + ',0)'); c.fillStyle = hg; c.beginPath(); c.arc(x, y, hr, 0, TAU); c.fill();
    for (i = 0; i < 2 && !dead; i++) { // a mote drifting up from the tip now and then (necro: wisps that sway)
      var ph = (now * 0.9 + i * 0.5 + (p.x || 0) * 0.003) % 1, mx = x + (necro ? Math.sin(ph * 9 + i * 3) * 2.2 : (i ? 1.2 : -1.2) * ph * 2), my = y - 1 - ph * 9;
      c.fillStyle = 'rgba(' + G.mid + ',' + (1 - ph) * 0.55 + ')'; c.fillRect(mx - 0.5, my - 0.5, necro ? 1.2 : 1, necro ? 1.6 : 1);
    }
    var fx = h.fx, k = fx ? (now - fx.t0) / (fx.spell ? 0.65 : 0.36) : 1;
    if (fx && k >= 0 && k < 1) {
      var e = 1 - Math.pow(1 - k, 3), fade = 1 - k, ro = (fx.t0 * 7) % TAU;
      // the flash in the tip
      var fg = c.createRadialGradient(x, y, 0, x, y, 6 + e * (fx.spell ? 14 : 8));
      fg.addColorStop(0, 'rgba(' + G.core + ',' + 0.9 * fade + ')'); fg.addColorStop(0.4, 'rgba(' + G.mid + ',' + 0.5 * fade + ')'); fg.addColorStop(1, 'rgba(' + G.edge + ',0)');
      c.fillStyle = fg; c.beginPath(); c.arc(x, y, 6 + e * (fx.spell ? 14 : 8), 0, TAU); c.fill();
      c.lineCap = 'round';
      if (!fx.spell) { // attack: a snapping ring and sparks shooting out
        c.strokeStyle = 'rgba(' + G.core + ',' + 0.85 * fade + ')'; c.lineWidth = 1.4 * fade + 0.3;
        c.beginPath(); c.arc(x, y, 2 + e * 9, 0, TAU); c.stroke();
        for (i = 0; i < 6; i++) {
          a = ro + i * TAU / 6 + (necro ? Math.sin(i * 2.1) * 0.3 : 0); var r0 = 3 + e * 7, r1 = r0 + 3 * fade + 1;
          c.strokeStyle = 'rgba(' + (i % 2 ? G.core : G.mid) + ',' + fade + ')'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.85); c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1 * 0.85); c.stroke();
        }
      } else { // spell: a rune circle opens, turns and closes; four marks swing around it
        var R = 4 + e * 11, spin = ro + k * (necro ? -4 : 4);
        c.strokeStyle = 'rgba(' + G.mid + ',' + 0.8 * fade + ')'; c.lineWidth = 1.1;
        c.setLineDash([2.5, 2]); c.lineDashOffset = -k * 20;
        c.beginPath(); c.ellipse(x, y, R, R * 0.8, 0, 0, TAU); c.stroke();
        c.setLineDash([]); c.strokeStyle = 'rgba(' + G.core + ',' + 0.7 * fade + ')';
        c.beginPath(); c.ellipse(x, y, R * 0.62, R * 0.5, 0, spin, spin + TAU * 0.7); c.stroke();
        for (i = 0; i < 4; i++) { // marks on the ring: diamonds for the wizard, little skull dots for the necromancer
          a = spin + i * TAU / 4; var mx2 = x + Math.cos(a) * R, my2 = y + Math.sin(a) * R * 0.8, sz = 1.6 + fade;
          c.fillStyle = 'rgba(' + G.core + ',' + fade + ')'; c.beginPath();
          if (necro) { c.arc(mx2, my2, sz * 0.8, 0, TAU); c.fill(); c.fillStyle = 'rgba(' + G.edge + ',' + fade + ')'; c.fillRect(mx2 - 0.6, my2 - 0.3, 0.5, 0.5); c.fillRect(mx2 + 0.2, my2 - 0.3, 0.5, 0.5); }
          else { c.moveTo(mx2, my2 - sz); c.lineTo(mx2 + sz * 0.7, my2); c.lineTo(mx2, my2 + sz); c.lineTo(mx2 - sz * 0.7, my2); c.closePath(); c.fill(); }
        }
        if (k < 0.5) { c.strokeStyle = 'rgba(' + G.core + ',' + (1 - k * 2) + ')'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, y - 3 - e * 10); c.lineTo(x, y + 3 + e * 6); c.moveTo(x - 3 - e * 7, y); c.lineTo(x + 3 + e * 7, y); c.stroke(); } // the starting flare
      }
    }
    c.restore();
  }

  A.drawFx = function (c, cls, name, dir, k, x, y, scale, rot) { // k: 0..1 through the effect
    var D = data(), set = D && D.classes[cls], im = set && img(cls), nm = set && (set[name + '_' + dir] ? name + '_' + dir : null);
    if (!im || !nm || k < 0 || k >= 1) return false;
    var list = set[nm], fr = list[Math.min(list.length - 1, Math.floor(k * list.length))];
    blit(c, im, fr, x, y, (scale || 1) / D.store, false, rot || 0);
    return true;
  };
  A.hasFx = function (cls, name) { var D = data(), set = D && D.classes[cls]; return !!(set && set[name + '_left'] && img(cls)); };
  A.preload();
})();
