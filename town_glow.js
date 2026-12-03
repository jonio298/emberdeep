/* town_glow.js - two painted landmarks of Elderheart that come alive when the hero is near.
 *
 *   CC.TownGlow.draw(ctx, cam)   (town.js calls it after the backdrop, before the people)
 *
 * The waystone: blue orbs circle the painted crystal on a tilted ring, passing behind it on the far side, trailing
 * little comet tails; when the hero walks up the crystal wakes: its rune flares, a blue aura breathes around it and the
 * orbs speed up and brighten.
 *
 * The Elderheart insignia (the golden tree carved in the great trunk): when the hero comes close, light rises from the
 * base of the trunk and runs up every branch to the tips (each painted pixel lights up in order of its distance along
 * the tree, worked out once from the painting itself), then a golden circle draws itself around the tree and the whole
 * emblem pulses with intense golden light. Walk away and it fades.
 */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis, CC = root.CC = root.CC || {};
  var G = CC.TownGlow = {}, TAU = Math.PI * 2;

  // ---------- where the painted things are (town picture px) ----------
  var STONE = { x: 1000, rune: 750, top: 719, bottom: 800, ring: 807, near: 120 };
  // the crystal's outline: orbs on the far side of the ring are hidden behind it
  var STONE_SHAPE = [[1000, 718], [1011, 722], [1019, 735], [1021, 760], [1020, 792], [1011, 801], [989, 801], [980, 792], [979, 760], [981, 735], [989, 722]];
  var TREE = { x0: 806, y0: 298, w: 80, h: 80, cx: 846, cy: 336, r: 32, baseX: 848, baseY: 367, nearX: 848, nearY: 425, nearW: 90, nearH: 60 }; // near: a small oval on the stairs right in front of the insignia

  var clock = 0, last = 0, stoneK = 0, treeK = 0, treeT = 0, tree = null;
  function hero() { var s = CC.state; return s && s.player; }
  function picture() { return CC.Town && CC.Town.scene && CC.Town.scene.img; }

  // ---------- the waystone ----------
  function stoneClip(c, cam) { // everything except the crystal
    c.beginPath(); c.rect(-1e4, -1e4, 3e4, 3e4);
    STONE_SHAPE.forEach(function (p, i) { if (i) c.lineTo(p[0] - cam.x, p[1] - cam.y); else c.moveTo(p[0] - cam.x, p[1] - cam.y); });
    c.closePath(); c.clip('evenodd');
  }
  // each orb flies a figure 8 around the crystal: across the front, round one side, across the back (hidden behind it), round the other
  var ORBS = []; for (var oi = 0; oi < 7; oi++) ORBS.push({ ph: oi / 7 * TAU, rx: 24 + (oi % 3) * 5, dz: 8 + (oi % 2) * 3, h: 738 + (oi % 4) * 11, lift: (oi % 2 ? 1 : -1) * (4 + oi % 3 * 2), dir: oi % 2 ? -1 : 1, sz: 1.6 + (oi % 3) * 0.55, wob: oi * 1.9 });
  function orbPos(o, t) {
    var sp = 0.42 + stoneK * 0.38, a = o.ph + t * sp * o.dir; // unhurried; a little livelier when the stone wakes
    var x = Math.sin(a) * o.rx, z = Math.sin(2 * a) * o.dz; // z > 0: in front of the crystal, z < 0: behind it
    var y = o.h + z * 0.45 + Math.cos(a) * o.lift + Math.sin(t * 1.1 + o.wob) * 2; // the loops tilt, so the 8 rises over one side and dips on the other
    return { x: STONE.x + x, y: y, back: z < 0, a: a };
  }
  function drawOrb(c, cam, o, t, alpha) {
    var k, p, q, prev = null;
    for (k = 6; k >= 0; k--) { // the comet tail: earlier positions, smaller and fainter
      p = orbPos(o, t - k * 0.09); var f = 1 - k / 7, x = p.x - cam.x, y = p.y - cam.y;
      if (prev) { c.strokeStyle = 'rgba(120,200,255,' + (alpha * f * 0.5) + ')'; c.lineWidth = o.sz * f * 1.3; c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke(); }
      prev = { x: x, y: y };
    }
    q = orbPos(o, t); var x0 = q.x - cam.x, y0 = q.y - cam.y, pulse = 0.75 + 0.25 * Math.sin(t * 5 + o.wob), r = o.sz * (1.6 + stoneK * 0.7) * pulse;
    var g = c.createRadialGradient(x0, y0, 0, x0, y0, r * 3.2);
    g.addColorStop(0, 'rgba(235,250,255,' + alpha + ')'); g.addColorStop(0.3, 'rgba(110,200,255,' + alpha * 0.8 + ')'); g.addColorStop(1, 'rgba(40,110,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x0, y0, r * 3.2, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,' + alpha + ')'; c.fillRect(Math.round(x0) - 0.5, Math.round(y0) - 0.5, 1.2, 1.2);
  }
  function drawStone(c, cam, t) {
    var x = STONE.x - cam.x; if (x < -120 || x > cam.w + 120 || STONE.rune - cam.y < -140 || STONE.rune - cam.y > cam.h + 140) return;
    var i, k = stoneK, ry = STONE.rune - cam.y;
    c.save(); c.globalCompositeOperation = 'lighter';
    // the aura that wakes when the hero is near
    var aur = 0.08 + k * 0.32 + k * 0.08 * Math.sin(t * 2.4);
    var g = c.createRadialGradient(x, ry + 8, 4, x, ry + 8, 46 + k * 16);
    g.addColorStop(0, 'rgba(90,180,255,' + aur + ')'); g.addColorStop(0.5, 'rgba(50,120,255,' + aur * 0.45 + ')'); g.addColorStop(1, 'rgba(30,60,255,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(x, ry + 8, 46 + k * 16, 60 + k * 18, 0, 0, TAU); c.fill();
    // the rune flares
    var rg = c.createRadialGradient(x, ry, 0, x, ry, 10 + k * 8);
    rg.addColorStop(0, 'rgba(210,245,255,' + (0.25 + k * 0.65 + 0.1 * Math.sin(t * 3)) + ')'); rg.addColorStop(1, 'rgba(60,160,255,0)');
    c.fillStyle = rg; c.beginPath(); c.arc(x, ry, 10 + k * 8, 0, TAU); c.fill();
    // the water ring at its foot glows too, with motes rising
    var by = STONE.ring - cam.y;
    c.strokeStyle = 'rgba(90,200,255,' + (0.15 + k * 0.45) + ')'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, by - 4, 24, 7, 0, 0, TAU); c.stroke();
    for (i = 0; i < 8; i++) { var ph = (t * 0.35 + i / 8) % 1, mx = x + Math.sin(i * 2.3 + t) * 20, my = by - 6 - ph * (40 + k * 30); c.fillStyle = 'rgba(150,220,255,' + (1 - ph) * (0.25 + k * 0.6) + ')'; c.fillRect(mx, my, 1.2, 1.2); }
    // the orbs: the far half first, hidden behind the crystal, then the near half over it
    var a0 = 0.55 + k * 0.45;
    c.save(); stoneClip(c, cam); for (i = 0; i < ORBS.length; i++) if (orbPos(ORBS[i], t).back) drawOrb(c, cam, ORBS[i], t, a0 * 0.75); c.restore();
    c.restore(); // the near half is drawn by frontItem, after the painted stone (it is a front piece in the town layout)
  }
  function drawStoneFront(c, cam, t) {
    var x = STONE.x - cam.x; if (x < -120 || x > cam.w + 120 || STONE.rune - cam.y < -140 || STONE.rune - cam.y > cam.h + 140) return;
    c.save(); c.globalCompositeOperation = 'lighter';
    for (var i = 0; i < ORBS.length; i++) if (!orbPos(ORBS[i], t).back) drawOrb(c, cam, ORBS[i], t, 0.55 + stoneK * 0.45);
    c.restore();
  }

  // ---------- the Elderheart insignia ----------
  function readTree() { // the tree's golden pixels, each with its distance along the tree from the base of the trunk
    var img = picture(); if (!img || !img.complete || !img.naturalWidth || !root.document) return null;
    var cv = root.document.createElement('canvas'); cv.width = TREE.w; cv.height = TREE.h; var q = cv.getContext('2d');
    q.drawImage(img, TREE.x0, TREE.y0, TREE.w, TREE.h, 0, 0, TREE.w, TREE.h);
    var d = q.getImageData(0, 0, TREE.w, TREE.h).data, W = TREE.w, H = TREE.h, n = W * H, on = new Uint8Array(n), dist = new Float32Array(n), i, x, y;
    for (i = 0; i < n; i++) {
      x = i % W; y = (i / W) | 0; var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      var inside = Math.hypot(x + TREE.x0 - TREE.cx, y + TREE.y0 - TREE.cy) < TREE.r - 3;
      on[i] = inside && r > 190 && g > 110 && r > b + 70 && (r + g) > 360 ? 1 : 0; dist[i] = -1;
    }
    // grow from the trunk's base along the painted lines
    var bx = TREE.baseX - TREE.x0, by = TREE.baseY - TREE.y0, best = -1, bd = 1e9;
    for (i = 0; i < n; i++) if (on[i]) { var dd = Math.hypot(i % W - bx, ((i / W) | 0) - by); if (dd < bd) { bd = dd; best = i; } }
    if (best < 0) return { empty: true };
    var qu = [best], h = 0; dist[best] = 0;
    while (h < qu.length) {
      var c0 = qu[h++], cx = c0 % W, cy = (c0 / W) | 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; var j = ny * W + nx;
        if (on[j] && dist[j] < 0) { dist[j] = dist[c0] + (dx && dy ? 1.41 : 1); qu.push(j); }
      }
    }
    var maxD = 1; for (i = 0; i < n; i++) if (dist[i] > maxD) maxD = dist[i];
    for (i = 0; i < n; i++) if (on[i] && dist[i] < 0) dist[i] = maxD * (0.75 + 0.25 * Math.min(1, Math.hypot(i % W - bx, ((i / W) | 0) - by) / 40)); // sparks not joined to the tree light up near the end
    var out = root.document.createElement('canvas'); out.width = W; out.height = H;
    return { on: on, dist: dist, maxD: maxD, src: d, cv: out, cx: out.getContext('2d'), id: out.getContext('2d').createImageData(W, H) };
  }
  function drawTree(c, cam, t) {
    if (treeK <= 0.001) return;
    var X = TREE.x0 - cam.x, Y = TREE.y0 - cam.y; if (X < -120 || X > cam.w + 40 || Y < -120 || Y > cam.h + 40) return;
    if (!tree) tree = readTree(); if (!tree || tree.empty) return;
    var T0 = treeT, RISE = 1.7, RING = 0.8, front = Math.min(1, T0 / RISE) * (tree.maxD + 6), ringK = Math.max(0, Math.min(1, (T0 - RISE) / RING)), full = Math.max(0, Math.min(1, (T0 - RISE - RING * 0.5) / 0.6));
    var pulse = 0.78 + 0.22 * Math.sin(t * 4.2), o = tree.id.data, n = tree.on.length, i;
    for (i = 0; i < n; i++) { // each pixel brightens once the light has climbed past it; the leading edge burns white
      var k4 = i * 4; if (!tree.on[i]) { o[k4 + 3] = 0; continue; }
      var dd = tree.dist[i], lit = dd <= front ? 1 : 0, edge = lit ? Math.max(0, 1 - (front - dd) / 9) : 0, a = lit * (0.55 + 0.45 * (full ? pulse : 0.7)) + edge * 0.5;
      o[k4] = 255; o[k4 + 1] = Math.min(255, 175 + edge * 80 + full * 50 * pulse); o[k4 + 2] = Math.min(255, 50 + edge * 205 + full * 40 * pulse); o[k4 + 3] = Math.min(255, a * 255);
    }
    tree.cx.putImageData(tree.id, 0, 0);
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = treeK;
    // a soft bloom behind, swelling once the whole tree is lit
    var bloom = 0.15 + 0.5 * full * pulse + 0.15 * Math.min(1, T0 / RISE), BR = TREE.r * (1.6 + 0.6 * full);
    var g = c.createRadialGradient(TREE.cx - cam.x, TREE.cy - cam.y, 2, TREE.cx - cam.x, TREE.cy - cam.y, BR);
    g.addColorStop(0, 'rgba(255,200,90,' + bloom + ')'); g.addColorStop(0.6, 'rgba(255,150,40,' + bloom * 0.45 + ')'); g.addColorStop(1, 'rgba(255,120,20,0)');
    c.fillStyle = g; c.beginPath(); c.arc(TREE.cx - cam.x, TREE.cy - cam.y, BR, 0, TAU); c.fill();
    c.imageSmoothingEnabled = true;
    c.shadowColor = 'rgba(255,190,70,1)'; c.shadowBlur = 8 + 10 * full * pulse; // a golden halo around every lit branch
    c.drawImage(tree.cv, X, Y); c.drawImage(tree.cv, X, Y); c.shadowBlur = 0;
    c.globalAlpha = treeK * 0.7; c.drawImage(tree.cv, X - 1, Y - 1, TREE.w + 2, TREE.h + 2);
    c.globalAlpha = treeK;
    if (ringK > 0) { // the golden circle draws itself around the tree, then pulses with it
      var cx = TREE.cx - cam.x, cy = TREE.cy - cam.y, a0 = Math.PI / 2;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,215,120,' + (0.55 + 0.45 * (full ? pulse : 1)) + ')'; c.lineWidth = 2;
      c.beginPath(); c.arc(cx, cy, TREE.r - 1, a0, a0 + TAU * ringK); c.stroke();
      c.beginPath(); c.arc(cx, cy, TREE.r - 1, a0, a0 - TAU * ringK, true); c.stroke(); // two arcs meeting at the top
      c.strokeStyle = 'rgba(255,170,60,' + 0.35 * (full ? pulse : ringK) + ')'; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy, TREE.r - 1, 0, TAU * ringK); c.stroke();
      if (ringK < 1) { var ea = a0 + TAU * ringK, ex = cx + Math.cos(ea) * (TREE.r - 1), ey = cy + Math.sin(ea) * (TREE.r - 1); c.fillStyle = 'rgba(255,245,200,0.95)'; c.beginPath(); c.arc(ex, ey, 2.2, 0, TAU); c.fill(); }
    }
    c.restore();
  }

  G.draw = function (c, cam) {
    var now = Date.now() / 1000, dt = last ? Math.min(0.1, now - last) : 0; last = now; clock += dt;
    var p = hero(), nearStone = p && Math.hypot(p.x - STONE.x, p.y - STONE.ring) < STONE.near, nearTree = p && Math.pow((p.x - TREE.nearX) / TREE.nearW, 2) + Math.pow((p.y - TREE.nearY) / TREE.nearH, 2) < 1;
    stoneK += ((nearStone ? 1 : 0) - stoneK) * Math.min(1, dt * (nearStone ? 3 : 1.5));
    if (nearTree) { treeK = Math.min(1, treeK + dt * 2.5); treeT += dt; }
    else { treeK = Math.max(0, treeK - dt / 1.4); if (treeK <= 0) treeT = 0; } // walk away: it fades, and lights up from the roots again next time
    drawStone(c, cam, clock);
  };
  // town.js sorts this with the people and the painted front pieces: just after the waystone's own base line
  G.frontItem = function (c, cam) { return { y: STONE.ring + 14, fn: function () { drawStoneFront(c, cam, clock); } }; };
  // the insignia sits inside a painted front piece of the trunk (base line y 380): its light is drawn just after that piece
  G.treeItem = function (c, cam) { return { y: TREE.baseY + 14, fn: function () { drawTree(c, cam, clock); } }; };
  G.state = function () { return { stone: stoneK, tree: treeK, treeT: treeT }; }; // for tests
})();
