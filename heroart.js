/* Hero sprites: the four classes drawn from their painted sheets (assets/heroes/<class>.png, frames in heroart_data.js,
 * both made by art_source/heroes/build_heroes.py).
 *
 *   CC.HeroArt.draw(ctx, p, x, y) -> true when it drew the hero (false: not loaded yet, so the old drawing is used)
 *
 * The animation comes from what the hero is doing: dying, flinching, dashing, spinning, attacking, casting, walking
 * (side, toward the camera or away from it) or standing. Attacks and casts play through once from the moment they start.
 * Every hero object keeps its own little animation state in p._ha, so remote players animate on their own too.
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

  // how each kind of action plays: which animation, frames per second, and how long it lasts
  var ATTACK = { swordsman: ['attack', 'attack2'], wizard: ['attack'], necromancer: ['attack'], thief: ['attack', 'attack2'] };
  var CAST = { swordsman: 'cast', wizard: 'release', necromancer: 'cast', thief: 'cast' };
  function has(set, n) { return set && set[n] && set[n].length; }

  A.pick = function (p, now) { // -> { name, frame } (exported for the tests)
    var D = data(), set = D && D.classes[p.classId]; if (!set) return null;
    var h = p._ha || (p._ha = { act: null, lastAtk: 0, lastCast: 0, x: p.x, y: p.y, vy: 0, vx: 0, dead: 0, combo: 0 });
    var dx = p.x - h.x, dy = p.y - h.y; h.x = p.x; h.y = p.y;
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) { h.vx = h.vx * 0.7 + dx * 0.3; h.vy = h.vy * 0.7 + dy * 0.3; }
    var atk = p.atkAnim || 0, cast = p.castFlash || 0;
    // a new swing or cast starts its animation from the first frame
    if (atk > h.lastAtk + 0.02) { var list = ATTACK[p.classId] || ['attack']; h.combo++; h.act = { name: list[h.combo % list.length], t0: now, fps: 22 }; }
    else if (cast > h.lastCast + 0.02 && has(set, CAST[p.classId])) h.act = { name: CAST[p.classId], t0: now, fps: 18 };
    h.lastAtk = atk; h.lastCast = cast;
    if (p.hp <= 0 && p.maxHp) { if (!h.dead) h.dead = now; return { name: 'death', frame: Math.min(set.death.length - 1, Math.floor((now - h.dead) * 9)) }; }
    h.dead = 0;
    if (p.whirlT > 0 && has(set, 'spin')) return { name: 'spin', frame: Math.floor(now * 18) % set.spin.length };
    if (p.dashT > 0) { var dn = has(set, 'dash') ? 'dash' : 'run'; return { name: dn, frame: Math.floor(now * 20) % set[dn].length }; }
    if (h.act) {
      var k = Math.floor((now - h.act.t0) * h.act.fps), fr = set[h.act.name];
      if (fr && k < fr.length) return { name: h.act.name, frame: k };
      h.act = null;
    }
    var fl = CC.HeroBlood && CC.HeroBlood.flinch && CC.HeroBlood.flinch(p);
    if (fl && has(set, 'hurt')) return { name: 'hurt', frame: Math.min(set.hurt.length - 1, 1) };
    var t = p.anim || now;
    if (p.moving) {
      var up = h.vy < -0.15 && Math.abs(h.vy) > Math.abs(h.vx) * 1.3, down = h.vy > 0.15 && Math.abs(h.vy) > Math.abs(h.vx) * 1.3;
      if (up && has(set, 'up')) return { name: 'up', frame: Math.floor(t * 8) % set.up.length, bob: set.up.length < 3 };
      if (down && has(set, 'down') && set.down.length > 2) return { name: 'down', frame: Math.floor(t * 8) % set.down.length };
      var fast = (p.speed || 90) > 100 && has(set, 'run'), wn = fast ? 'run' : 'walk';
      return { name: wn, frame: Math.floor(t * (fast ? 12 : 10)) % set[wn].length };
    }
    return { name: 'idle', frame: Math.floor(t * 5) % set.idle.length };
  };

  A.draw = function (c, p, x, y) {
    if (!A.enabled || !p || p.criticalPose) return false;
    var D = data(), set = D && D.classes[p.classId], im = set && img(p.classId); if (!im) return false;
    var now = Date.now() / 1000, pk = A.pick(p, now); if (!pk) return false;
    var fr = set[pk.name][pk.frame]; if (!fr) return false;
    var s = 1 / D.store, f = (p.face || 1) < 0 ? -1 : 1, bob = pk.bob ? Math.round(Math.sin((p.anim || now) * 14)) : 0;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.38)'; c.beginPath(); c.ellipse(x, y + 10, 9, 3.5, 0, 0, 6.2832); c.fill();
    var sm = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true; if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high';
    c.translate(Math.round(x), Math.round(y + 10) + bob); c.scale(f * s, s);
    c.drawImage(im, fr[0], fr[1], fr[2], fr[3], -fr[4], -fr[5], fr[2], fr[3]);
    c.imageSmoothingEnabled = sm;
    c.restore();
    return true;
  };
  A.preload();
})();
