/* CC.TownLife - the moving parts of Elderheart Village drawn over the town picture (positions are picture pixels = world pixels):
 *   the plaza campfire (a real flame simulation in chunky pixels, embers and a smoke wisp), the waterfalls (falling water, foam, spray and ripples),
 *   chimney smoke that puffs out in bursts, frogs that hop between the lily pads (and sometimes dive in), and yellow eyes blinking in three dark trees.
 *   Town.draw calls CC.TownLife.draw(ctx, cam) right after the backdrop, so people walk in front of all of it. Fireflies live in town.js (drawLife).
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {};
  var L = CC.TownLife = {};
  var PI2 = Math.PI * 2, last = 0;
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* ---------- the campfire: a heat-grid flame (each cell 2 px), shaped into a cone, coloured from ember red to white-hot ---------- */
  var FIRE = { x: 876, y: 674, cw: 34, ch: 46, cell: 2 }, heat = new Float32Array(FIRE.cw * FIRE.ch), fireCv = null, fireImg = null, fireAcc = 0, patch = null;
  var PAL = (function () { // 0 = nothing; then smoky dark red -> red -> orange -> yellow -> white
    var stops = [[0, 0, 0, 0], [210, 70, 14, 0.0], [225, 80, 16, 0.22], [236, 96, 18, 0.62], [242, 112, 22, 0.9], [246, 130, 28, 1], [250, 156, 38, 1], [255, 190, 60, 1], [255, 224, 120, 1], [255, 246, 200, 1]], out = [], i, k, f, a, b;
    for (i = 0; i <= 36; i++) { f = i / 36 * (stops.length - 1); k = Math.min(stops.length - 2, Math.floor(f)); f -= k; a = stops[k]; b = stops[k + 1]; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]); }
    return out;
  })();
  function fireStep() { // each cell takes the average of the cells below it and cools a little: heat rises as smooth tongues; a cone keeps it flame-shaped
    var W = FIRE.cw, H = FIRE.ch, cx = (W - 1) / 2, x, y, v, a, b, c, d, hw, dx, t = Date.now() / 1000, sway = Math.sin(t * 1.1) * 0.8 + Math.sin(t * 2.7) * 0.4;
    for (x = 0; x < W; x++) { dx = Math.abs(x - cx) / cx; heat[(H - 1) * W + x] = dx < 0.72 ? (Math.random() < 0.12 ? rnd(60, 120) : rnd(190, 255)) * (1 - dx * 0.45) * (0.82 + 0.18 * Math.sin(t * 6 + x * 0.9)) : rnd(0, 40); }
    for (y = 0; y < H - 1; y++) {
      hw = 1.5 + (cx - 1.5) * Math.pow((y + 1) / H, 0.85); // narrow at the tip, wide at the logs
      for (x = 0; x < W; x++) {
        var sx = Math.max(1, Math.min(W - 2, x + (y < H * 0.6 && Math.random() < 0.35 ? Math.round(sway) : 0)));
        a = heat[(y + 1) * W + sx - 1]; b = heat[(y + 1) * W + sx]; c = heat[(y + 1) * W + sx + 1]; d = y + 2 < H ? heat[(y + 2) * W + sx] : b;
        v = (a + b + b + c + d) / 5.0 - rnd(2.6, 8.2);
        dx = Math.abs(x - cx); if (dx > hw) v *= 0.62 - Math.min(0.4, (dx - hw) * 0.08);
        heat[y * W + x] = v > 0 ? v : 0;
      }
    }
  }
  function fireRender() {
    var W = FIRE.cw, H = FIRE.ch, i, p, c, d;
    if (!fireCv) { fireCv = root.document.createElement('canvas'); fireCv.width = W; fireCv.height = H; fireImg = fireCv.getContext('2d').createImageData(W, H); }
    d = fireImg.data; for (i = 0; i < W * H; i++) { c = PAL[Math.min(36, Math.floor(heat[i] / 255 * 40))]; p = i * 4; d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = c[3] * 255; }
    fireCv.getContext('2d').putImageData(fireImg, 0, 0);
  }
  function makePatch(img) { // the painted (frozen) flames are covered by the plaza floor from just above them, feathered at the edges, so only the live fire shows
    var cv = root.document.createElement('canvas'), w = 80, h = 60, q = cv.getContext('2d'); cv.width = w; cv.height = h;
    q.drawImage(img, FIRE.x - 118, FIRE.y - 92, w, h, 0, 0, w, h); // plain plaza floor just left of the fire, at the same height (so the same light)
    q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(150,70,20,0.25)'; q.fillRect(0, 0, w, h); // the warm light the fire throws on the stones
    q.globalCompositeOperation = 'destination-in'; q.save(); q.translate(w / 2, h * 0.6); q.scale(1, h / w * 1.2); var g = q.createRadialGradient(0, 0, 4, 0, 0, w * 0.5); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.78, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = g; q.fillRect(-w, -h * 2, w * 2, h * 4); q.restore();
    return cv;
  }
  var embers = [];
  function drawFire(ctx, cam, t, dt) {
    var img = CC.Town && CC.Town.scene && CC.Town.scene.img, sx = FIRE.x - cam.x, by = FIRE.y - cam.y, fw = FIRE.cw * FIRE.cell, fh = FIRE.ch * FIRE.cell;
    if (sx < -120 || sx > cam.w + 120 || by < -60 || by - fh > cam.h + 60) return;
    if (!patch && img && img.complete && img.naturalWidth) patch = makePatch(img);
    if (patch) ctx.drawImage(patch, Math.round(sx - 40), Math.round(by - 92)); // covers y 582..642, above the pit's back rim
    if (!fireCv) { fireStep(); fireRender(); }
    fireAcc += dt; var n = 0; while (fireAcc > 1 / 30 && n < 4) { fireStep(); fireAcc -= 1 / 30; n++; } if (n) fireRender();
    var sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(fireCv, Math.round(sx - fw / 2), Math.round(by - fh + 6), fw, fh);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.1 * Math.sin(t * 17); ctx.drawImage(fireCv, Math.round(sx - fw / 2), Math.round(by - fh + 6), fw, fh); ctx.restore(); // a hot bloom on the core
    ctx.imageSmoothingEnabled = sm;
    // embers that pop and drift up
    if (Math.random() < dt * 9) embers.push({ x: FIRE.x + rnd(-14, 14), y: FIRE.y - rnd(20, 40), vx: rnd(-12, 12), vy: rnd(-70, -35), life: rnd(0.8, 2.2), age: 0, ph: rnd(0, 6) });
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (var i = embers.length - 1; i >= 0; i--) {
      var e = embers[i]; e.age += dt; if (e.age > e.life) { embers.splice(i, 1); continue; }
      e.x += (e.vx + Math.sin(t * 3 + e.ph) * 14) * dt; e.y += e.vy * dt; e.vy *= 1 - dt * 0.4; var k = 1 - e.age / e.life;
      ctx.fillStyle = 'rgba(255,' + Math.round(120 + 110 * k) + ',' + Math.round(40 * k) + ',' + k + ')'; ctx.fillRect(Math.round(e.x - cam.x), Math.round(e.y - cam.y), k > 0.6 ? 2 : 1, k > 0.6 ? 2 : 1);
    }
    ctx.restore();
    // a thin smoke wisp above the flames
    for (i = 0; i < 6; i++) { var s = (t * 0.22 + i / 6) % 1, wx = sx + Math.sin(t * 0.9 + i * 1.7) * (4 + s * 12), wy = by - fh + 4 - s * 70; ctx.fillStyle = 'rgba(70,62,64,' + (0.14 * (1 - s) * Math.min(1, s * 4)) + ')'; ctx.beginPath(); ctx.arc(wx, wy, 4 + s * 10, 0, PI2); ctx.fill(); }
  }

  /* ---------- waterfalls: water pouring along a path (out over a lip at an angle, then down), foam at the foot, spray and ripples ---------- */
  var FALLS = [ // pts: the water's path from the lip to the pool (picture px); w: width of the sheet of water
    { id: 'upper fall', pts: [[459, 562], [459, 640]], w: 38, foam: 64, seed: 1 },
    { id: 'little cascade', pts: [[390, 665], [404, 670], [411, 678], [413, 692]], w: 7, foam: 22, seed: 2 },
    { id: 'lower fall', pts: [[412, 786], [412, 858]], w: 40, foam: 70, seed: 3, noLip: true }, // its lip is behind the bridge
  ];
  var drops = [], ripples = [];
  function pathLen(f) { var L = 0, p = f.pts, i; for (i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
  function along(f, s) { // the point s px along the path, and the sideways direction there
    var p = f.pts, i, l, ux, uy;
    for (i = 1; i < p.length; i++) { l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) || 1; if (s <= l || i === p.length - 1) { ux = (p[i][0] - p[i - 1][0]) / l; uy = (p[i][1] - p[i - 1][1]) / l; s = Math.min(s, l); return { x: p[i - 1][0] + ux * s, y: p[i - 1][1] + uy * s, nx: -uy, ny: ux }; } s -= l; }
    return { x: p[0][0], y: p[0][1], nx: 1, ny: 0 };
  }
  function drawFalls(ctx, cam, t, dt) {
    FALLS.forEach(function (f) {
      var p = f.pts, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, i, k, c, len, head, d, q, L = pathLen(f), foot = p[p.length - 1];
      p.forEach(function (a) { x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); y0 = Math.min(y0, a[1]); y1 = Math.max(y1, a[1]); });
      if (x0 - cam.x > cam.w + 60 || x1 - cam.x < -60 || y0 - cam.y > cam.h + 40 || y1 - cam.y < -40) return;
      for (c = -f.w / 2 + 1; c < f.w / 2; c += 2) { // every 2 px across the sheet carries streaks of white water, each lane at its own speed
        var lane = Math.round(c + f.w), sp = 70 + ((lane * 37 + f.seed * 13) % 40), ph = (lane * 53 + f.seed * 29) % 97;
        for (k = 0; k < 3; k++) {
          len = 6 + ((lane + k * 7) % 9); head = ((t * sp + ph + k * L / 3) % (L + len)) - len; var col = (lane * 7 + k * 3) % 5;
          ctx.fillStyle = col === 0 ? 'rgba(255,255,255,0.7)' : col < 3 ? 'rgba(190,235,255,0.45)' : 'rgba(120,200,240,0.32)';
          for (d = 0; d < len; d += 1.5) { var s = head + d; if (s < 0 || s > L) continue; q = along(f, s); ctx.fillRect(Math.round(q.x + q.nx * c - cam.x), Math.round(q.y + q.ny * c - cam.y), 2, 2); }
        }
      }
      q = along(f, 0); if (!f.noLip) { ctx.fillStyle = 'rgba(230,250,255,' + (0.45 + 0.2 * Math.sin(t * 9 + f.seed)) + ')'; // the bright lip
      for (c = -f.w / 2; c < f.w / 2; c += 1) ctx.fillRect(Math.round(q.x + q.nx * c - cam.x), Math.round(q.y + q.ny * c - cam.y), 1, 2); }
      // foam boiling at the foot
      var fxs = foot[0] - cam.x, fys = foot[1] - cam.y;
      for (i = 0; i < f.foam; i += 3) { var b = Math.sin(t * 8 + i * 1.3 + f.seed) * 0.5 + 0.5; ctx.fillStyle = 'rgba(235,250,255,' + (0.35 + 0.45 * b) * (1 - Math.abs(i - f.foam / 2) / (f.foam / 2)) + ')'; ctx.fillRect(Math.round(fxs - f.foam / 2 + i), Math.round(fys - 2 - b * 4), 3, 2 + Math.round(b * 2)); }
      var mist = ctx.createRadialGradient(fxs, fys - 4, 0, fxs, fys - 4, f.foam * 0.7); mist.addColorStop(0, 'rgba(210,240,255,0.28)'); mist.addColorStop(1, 'rgba(210,240,255,0)'); ctx.fillStyle = mist; ctx.fillRect(fxs - f.foam, fys - 4 - f.foam, f.foam * 2, f.foam * 2);
      if (Math.random() < dt * f.w * 0.9) drops.push({ x: foot[0] + rnd(-f.w / 2, f.w / 2), y: foot[1] - 2, vx: rnd(-28, 28), vy: rnd(-55, -20), age: 0, life: rnd(0.35, 0.8) });
      if (Math.random() < dt * 1.6) ripples.push({ x: foot[0] + rnd(-f.w * 0.3, f.w * 0.3), y: foot[1] + 3, r: 2, max: f.foam * 0.6, age: 0, life: 1.3 });
    });
  }

  /* ---------- the water wheel: a clean pixel-art wheel in the picture's colours, turning, drawn over the painted one
   * (the painted wheel is half hidden by water and leaves, so it cannot simply be rotated). The stairs, leaves and water in front of it stay in front. */
  var WHEEL = { x: 177, y: 848, rx: 48, ry: 54, speed: 0.55 };
  var STAIRS = [[60, 760], [178, 760], [178, 788], [150, 806], [128, 826], [112, 842], [60, 850]]; // the staircase that crosses in front of the wheel
  var wCv = null, wImg = null, wBack = null, wFront = null, wShade = null, wCover = null, wKey = '', wdrops = [], wSeam = { e: null, l: null };
  function inPoly(x, y, p) { var c = false, i, j; for (i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }
  function wheelPrep(img) { // the dark behind the wheel, and everything that stands in front of it (stairs, leaves, the pool)
    var bx = Math.floor(WHEEL.x - WHEEL.rx) - 3, by = Math.floor(WHEEL.y - WHEEL.ry) - 3, bw = Math.ceil(WHEEL.rx * 2) + 7, bh = Math.ceil(WHEEL.ry * 2) + 7, x, y, i;
    wBack = root.document.createElement('canvas'); wBack.width = bw; wBack.height = bh; var q = wBack.getContext('2d');
    q.save(); q.translate(WHEEL.x - bx, WHEEL.y - by); q.scale(WHEEL.rx / WHEEL.ry, 1); var g = q.createRadialGradient(0, 0, 0, 0, 0, WHEEL.ry + 1); g.addColorStop(0, '#120c09'); g.addColorStop(0.85, '#1c130d'); g.addColorStop(1, 'rgba(28,19,13,0)'); q.fillStyle = g; q.beginPath(); q.arc(0, 0, WHEEL.ry + 1.5, 0, PI2); q.fill(); q.restore();
    wFront = root.document.createElement('canvas'); wFront.width = bw; wFront.height = bh; var f = wFront.getContext('2d'); f.drawImage(img, bx, by, bw, bh, 0, 0, bw, bh);
    var data = f.getImageData(0, 0, bw, bh), d = data.data;
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
      i = (y * bw + x) * 4; var X = bx + x, Y = by + y, r = d[i], gg = d[i + 1], b = d[i + 2], lum = 0.3 * r + 0.59 * gg + 0.11 * b;
      var keep = inPoly(X + 0.5, Y + 0.5, STAIRS) || Y >= WHEEL.y + WHEEL.ry - 9 || (gg > r + 6 && gg > b + 4 && lum > 30); // stairs, the pool line, leaves (the painted stream through the wheel is left out: the wheel makes its own water now)
      if (!keep) d[i + 3] = 0;
    }
    f.putImageData(data, 0, 0); wBack.bx = bx; wBack.by = by;
    // the painted stream's foot in the pool, calmed into dark pool water (it poured out of the wheel's middle; a real wheel churns the water at its rim instead)
    var cx0 = Math.round(WHEEL.x) - 12, cy0 = Math.round(WHEEL.y + WHEEL.ry) - 20, cw = 88, chh = 40, yw = WHEEL.y + WHEEL.ry - 9;
    wCover = root.document.createElement('canvas'); wCover.width = cw; wCover.height = chh; var cv = wCover.getContext('2d'); cv.drawImage(img, cx0, cy0, cw, chh, 0, 0, cw, chh);
    var cd = cv.getImageData(0, 0, cw, chh), e = cd.data;
    for (y = 0; y < chh; y++) for (x = 0; x < cw; x++) {
      i = (y * cw + x) * 4; var ex = (cx0 + x + 0.5 - WHEEL.x) / WHEEL.rx, ey = (cy0 + y + 0.5 - WHEEL.y) / WHEEL.ry, inWheel = ex * ex + ey * ey < 1 && cy0 + y < yw;
      var edge = Math.min(1, Math.min(x, y, cw - 1 - x, chh - 1 - y) / 7);
      if (!inWheel && e[i + 2] > 42 && e[i + 2] > e[i] + 15) { var n = ((x * 7 + y * 13) % 5) * 2; e[i] = e[i] * 0.15 + 2; e[i + 1] = e[i + 1] * 0.2 + 28 + n; e[i + 2] = e[i + 2] * 0.2 + 42 + n; e[i + 3] = Math.round(255 * edge); } else e[i + 3] = 0;
    }
    cv.putImageData(cd, 0, 0); wCover.bx = cx0; wCover.by = cy0;
    wKey = [WHEEL.x, WHEEL.y, WHEEL.rx, WHEEL.ry].join();
  }
  function wheelRender(a) { // the wheel in circle space at half resolution (every cell is 2 px, like the picture's pixels)
    var R = WHEEL.ry / 2, S = Math.ceil(R * 2 + 4) * 2, c0 = S / 2, x, y, i, dx, dy, r, th, col, lt, k, rim = 3.6, ad, dist;
    if (!wCv || wCv.width !== S) { wCv = root.document.createElement('canvas'); wCv.width = S; wCv.height = S; wImg = wCv.getContext('2d').createImageData(S, S); }
    var D = wImg.data;
    for (y = 0; y < S; y++) for (x = 0; x < S; x++) {
      i = (y * S + x) * 4; dx = (x + 0.5 - c0) / 2; dy = (y + 0.5 - c0) / 2; r = Math.hypot(dx, dy); col = null; // one canvas pixel = one picture pixel; the geometry is in 2 px units
      if (r <= R + 0.3) {
        th = Math.atan2(dy, dx) - a; lt = 1 + 0.28 * (-dy / R) + 0.08 * (-dx / R); // lit from the top left, like the picture
        if (r > R - rim) { // the rim: 16 planks with seams and a bolt in each
          k = (th / PI2 * 16 % 16 + 16) % 16; var fr = k % 1;
          if (r > R - 0.4 || r < R - rim + 0.4) col = [70, 40, 22];
          else if (fr < 0.08) col = [58, 33, 18];
          else if (Math.abs(fr - 0.5) < 0.09 && Math.abs(r - (R - rim / 2)) < 0.6) col = [60, 56, 52];
          else col = Math.floor(k) % 2 ? [140, 84, 46] : [126, 74, 40];
          if (col[0] > 100 && r > R - 1.4) col = [col[0] + 22, col[1] + 16, col[2] + 10];
        } else if (r > R - rim - 2.3 && r < R - rim - 1.0) { col = [96, 58, 32]; } // a thin inner ring
        else if (r < 5.6) { col = r < 1.6 ? [36, 22, 14] : r < 2.5 ? [104, 98, 90] : r < 3.2 ? [70, 40, 22] : r < 4.9 ? [150, 92, 52] : [66, 38, 21]; if (r > 3.2 && r < 4.9 && (Math.floor((th / PI2 * 6 % 6 + 6) % 6) % 2)) col = [132, 80, 44]; } // the hub, its bolts and the axle
        else for (k = 0; k < 8; k++) { // eight spokes
          ad = th - k * Math.PI / 4; ad = Math.atan2(Math.sin(ad), Math.cos(ad)); if (Math.cos(ad) <= 0) continue; dist = Math.abs(Math.sin(ad)) * r;
          if (dist < 0.55) { col = [150, 92, 52]; break; } if (dist < 1.15) { col = [124, 74, 40]; break; } if (dist < 1.75) { col = [66, 38, 21]; break; }
        }
        if (col) { D[i] = Math.min(255, col[0] * lt); D[i + 1] = Math.min(255, col[1] * lt); D[i + 2] = Math.min(255, col[2] * lt); D[i + 3] = 255; continue; }
      }
      D[i + 3] = 0;
    }
    wCv.getContext('2d').putImageData(wImg, 0, 0);
  }
  function drawWheel(ctx, cam, t) {
    var img = CC.Town && CC.Town.scene && CC.Town.scene.img; if (!img || !img.complete || !img.naturalWidth) return;
    var sx = WHEEL.x - cam.x, sy = WHEEL.y - cam.y; if (sx < -WHEEL.rx - 20 || sx > cam.w + WHEEL.rx + 20 || sy < -WHEEL.ry - 20 || sy > cam.h + WHEEL.ry + 20) return;
    if (wKey !== [WHEEL.x, WHEEL.y, WHEEL.rx, WHEEL.ry].join()) wheelPrep(img);
    var wa = Math.round(t * WHEEL.speed * 54) / 54; if (wa !== wLastA || !wCv) { wLastA = wa; wheelRender(wa); } // redrawn only when the rim has moved about a pixel
    var sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wBack, Math.round(wBack.bx - cam.x), Math.round(wBack.by - cam.y));
    if (!wShade) { wShade = root.document.createElement('canvas'); } wShade.width = wCv.width; wShade.height = wCv.height; var sq = wShade.getContext('2d'); sq.drawImage(wCv, 0, 0); sq.globalCompositeOperation = 'source-atop'; sq.fillStyle = 'rgba(20,12,8,0.72)'; sq.fillRect(0, 0, wShade.width, wShade.height);
    ctx.save(); ctx.translate(sx, sy); ctx.scale(WHEEL.rx / WHEEL.ry, 1); ctx.drawImage(wShade, -wCv.width / 2 - 5, -wCv.height / 2 + 1); ctx.drawImage(wCv, -wCv.width / 2, -wCv.height / 2); ctx.restore(); // the far face of the wheel a little behind, then the near face
    wheelWaterBack(ctx, cam, t, 1 / 60); // water on the wheel: behind the leaves and the stairs, in front of the wheel
    ctx.drawImage(wFront, Math.round(wBack.bx - cam.x), Math.round(wBack.by - cam.y));
    ctx.drawImage(wCover, Math.round(wCover.bx - cam.x), Math.round(wCover.by - cam.y));
    ctx.imageSmoothingEnabled = sm;
    wheelWaterTop(ctx, cam, t);
  }
  /* the wheel turns clockwise (its bottom goes with the stream, right to left). Paddles slap into the pool on the right,
   * come up out of it on the left pouring water off their ends, and the wet rim sheds drips all the way round its lower half. */
  function rimPt(f, out) { return { x: WHEEL.x + Math.cos(f) * WHEEL.rx * out, y: WHEEL.y + Math.sin(f) * WHEEL.ry * out }; }
  function wAngles() { var yw = WHEEL.y + WHEEL.ry - 9, s = Math.min(0.99, (yw - WHEEL.y) / WHEEL.ry), e = Math.asin(s); return { yw: yw, E: e, Lf: Math.PI - e }; } // where the rim meets the water: E going in (right), Lf coming out (left)
  var wLast = 0, wLastA = null;
  function wheelWaterBack(ctx, cam, t) {
    var now = t, dt = Math.min(0.05, wLast ? now - wLast : 0.016); wLast = now;
    var a = t * WHEEL.speed, w = WHEEL.speed, g = wAngles(), k, f, wet, q, i, d, step = Math.PI / 8;
    for (k = 0; k < 16; k++) { // each paddle that has just come out of the water pours a stream off its end
      f = ((a + k * step) % PI2 + PI2) % PI2; if (f < g.Lf || f > g.Lf + 1.7) continue; wet = 1 - (f - g.Lf) / 1.7;
      if (Math.random() < dt * 70 * wet * wet) { q = rimPt(f + rnd(-0.03, 0.03), rnd(0.96, 1.04)); wdrops.push({ x: q.x, y: q.y, vx: -Math.sin(f) * WHEEL.rx * w * 0.8 + rnd(-6, 2), vy: Math.cos(f) * WHEEL.ry * w * 0.8 + rnd(-4, 4), floor: g.yw + rnd(0, 3), big: wet > 0.6 }); }
    }
    var nr = dt * 95; while (nr > 0) { if (Math.random() < nr) { f = rnd(-0.55, 0.45) + rnd(-0.2, 0.2); if (f < g.E - 0.05) { q = rimPt(f, rnd(1, 1.07)); var o = rnd(3, 16); wdrops.push({ x: q.x, y: q.y, vx: -Math.sin(f) * WHEEL.rx * w + Math.cos(f) * o, vy: Math.cos(f) * WHEEL.ry * w + Math.sin(f) * o + rnd(-4, 6), floor: g.yw + rnd(0, 4), big: Math.random() < 0.4 }); } } nr -= 1; } // water flung and dripping off the rim round 3 o'clock, in drops
    for (i = wdrops.length - 1; i >= 0; i--) {
      d = wdrops[i]; d.vy += 230 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.y >= d.floor) { wdrops.splice(i, 1); if (d.x > 140) { if (Math.random() < 0.3) ripples.push({ x: d.x, y: d.floor + 1, r: 1, max: d.big ? 7 : 4, age: 0, life: 0.7 }); if (d.big && Math.random() < 0.6) for (var m = 0; m < 2; m++) drops.push({ x: d.x, y: d.floor - 1, vx: rnd(-22, 22), vy: rnd(-55, -25), age: 0, life: rnd(0.25, 0.45) }); } continue; } // each drop lands with a tiny splash
      var dx = Math.round(d.x - cam.x), dy = Math.round(d.y - cam.y);
      if (d.big) { ctx.fillStyle = 'rgba(120,195,240,0.8)'; ctx.fillRect(dx, dy, 2, d.vy > 70 ? 3 : 2); ctx.fillStyle = 'rgba(235,250,255,0.95)'; ctx.fillRect(dx, dy, 1, 1); }
      else { ctx.fillStyle = 'rgba(180,228,252,0.75)'; ctx.fillRect(dx, dy, 1, d.vy > 70 ? 2 : 1); }
    }
    // the wet outside of the rim glistens where the water runs down it
    for (f = g.E - 1.2; f < g.Lf + 1.3; f += 0.035) {
      if (f > g.E + 0.02 && f < g.Lf - 0.02) continue; var on = Math.sin((f - a) * 16 * 3 + t * 2) * 0.5 + 0.5, lo = f < g.E ? 1 - (g.E - f) / 1.2 : 1 - (f - g.Lf) / 1.3; if (on < 0.55) continue;
      q = rimPt(f, 1.01); ctx.fillStyle = 'rgba(190,235,255,' + (0.55 * lo * on) + ')'; ctx.fillRect(Math.round(q.x - cam.x), Math.round(q.y - cam.y), 1, 1);
    }
  }
  function wheelWaterTop(ctx, cam, t) { // on the pool: white water where the paddles bite and lift, and a splash for every paddle
    var a = t * WHEEL.speed, g = wAngles(), step = Math.PI / 8, i, b, ex = WHEEL.x + Math.cos(g.E) * WHEEL.rx, lx = WHEEL.x + Math.cos(g.Lf) * WHEEL.rx, y = g.yw;
    var se = Math.floor((g.E - a) / step), sl = Math.floor((g.Lf - a) / step);
    if (wSeam.e !== null && se !== wSeam.e) { splash(ex + 2, y, 10, true); for (i = 0; i < 12; i++) drops.push({ x: ex + rnd(-2, 4), y: y - 1, vx: rnd(10, 55), vy: rnd(-95, -50), age: 0, life: rnd(0.35, 0.6) }); } // a paddle slaps in
    if (wSeam.l !== null && sl !== wSeam.l) { splash(lx + 3, y, 8, true); for (i = 0; i < 10; i++) drops.push({ x: lx + rnd(-2, 4), y: y - 1, vx: rnd(-28, 12), vy: rnd(-85, -40), age: 0, life: rnd(0.3, 0.5) }); ripples.push({ x: lx + 4, y: y + 2, r: 2, max: 9, age: 0, life: 1 }); } // one lifts out
    wSeam.e = se; wSeam.l = sl;
    // a constant boil of spray on both sides, between the paddle splashes
    for (i = 0; i < 2; i++) if (Math.random() < 0.45) { drops.push({ x: ex + rnd(-4, 6), y: y - 1, vx: rnd(-15, 45), vy: rnd(-80, -30), age: 0, life: rnd(0.3, 0.55) }); }
    for (i = 0; i < 2; i++) if (Math.random() < 0.4) { drops.push({ x: lx + rnd(-2, 6), y: y - 1, vx: rnd(-25, 15), vy: rnd(-75, -28), age: 0, life: rnd(0.3, 0.5) }); }
    if (Math.random() < 0.05) ripples.push({ x: lx + rnd(0, 8), y: y + 3, r: 2, max: 12, age: 0, life: 1.2 });
    [[ex + 2, 24, 1], [lx + 4, 18, 0.9]].forEach(function (c) { // churning foam along the waterline
      var sx = c[0] - cam.x, sy = y - cam.y;
      for (i = 0; i < c[1]; i += 2) { b = Math.sin(t * 11 + i * 1.7 + c[0]) * 0.5 + 0.5; ctx.fillStyle = 'rgba(235,250,255,' + (0.3 + 0.5 * b) * c[2] * (1 - Math.abs(i - c[1] / 2) / (c[1] / 2 + 1)) + ')'; ctx.fillRect(Math.round(sx - c[1] / 2 + i), Math.round(sy - 1 - b * 2), 2, 1 + Math.round(b * 2)); }
      var m = ctx.createRadialGradient(sx, sy - 2, 0, sx, sy - 2, c[1]); m.addColorStop(0, 'rgba(210,240,255,' + 0.22 * c[2] + ')'); m.addColorStop(1, 'rgba(210,240,255,0)'); ctx.fillStyle = m; ctx.fillRect(sx - c[1], sy - 2 - c[1], c[1] * 2, c[1] * 2);
    });
    if (Math.random() < 0.04) ripples.push({ x: ex + rnd(-3, 8), y: y + 3, r: 2, max: 14, age: 0, life: 1.3 });
  }
  function drawWater(ctx, cam, dt) { // spray droplets and ripple rings (shared by the falls and the frogs)
    var i, d, r, k;
    for (i = drops.length - 1; i >= 0; i--) { d = drops[i]; d.age += dt; if (d.age > d.life) { drops.splice(i, 1); continue; } d.vy += 160 * dt; d.x += d.vx * dt; d.y += d.vy * dt; ctx.fillStyle = 'rgba(220,245,255,' + (1 - d.age / d.life) + ')'; ctx.fillRect(Math.round(d.x - cam.x), Math.round(d.y - cam.y), 1, 2); }
    ctx.lineWidth = 1;
    for (i = ripples.length - 1; i >= 0; i--) { r = ripples[i]; r.age += dt; if (r.age > r.life) { ripples.splice(i, 1); continue; } k = Math.max(0, r.age / r.life); ctx.strokeStyle = 'rgba(190,235,255,' + 0.6 * (1 - k) + ')'; ctx.beginPath(); ctx.ellipse(r.x - cam.x, r.y - cam.y, 2 + r.max * k, (2 + r.max * k) * 0.35, 0, 0, PI2); ctx.stroke(); }
  }
  function splash(x, y, n, big) { for (var i = 0; i < n; i++) drops.push({ x: x + rnd(-3, 3), y: y, vx: rnd(-35, 35), vy: rnd(-75, -30) * (big ? 1.3 : 1), age: 0, life: rnd(0.3, 0.6) }); ripples.push({ x: x, y: y + 2, r: 2, max: big ? 18 : 11, age: 0, life: 1.1 }); if (big) ripples.push({ x: x, y: y + 2, r: 2, max: 10, age: -0.25, life: 1.1 }); }

  /* ---------- frogs on the lily pads ---------- */
  var PADS = [[333, 878], [306, 903], [266, 866], [440, 906], [356, 912]];
  var frogs = [{ pad: 0 }, { pad: 1 }, { pad: 3 }].map(function (f, i) { return { pad: f.pad, x: PADS[f.pad][0], y: PADS[f.pad][1], wait: rnd(1.5, 5) + i, jump: null, under: 0, face: i % 2 ? -1 : 1, col: ['#4f9a3c', '#6aa83a', '#3f8a4a'][i] }; });
  function freePad(f) { var used = frogs.map(function (q) { return q.pad; }), opts = PADS.map(function (p, i) { return i; }).filter(function (i) { return used.indexOf(i) < 0; }); return opts[Math.floor(Math.random() * opts.length)]; }
  function drawFrog(ctx, x, y, f, crouch, legs) {
    x = Math.round(x); y = Math.round(y);
    ctx.fillStyle = 'rgba(10,30,20,0.35)'; ctx.fillRect(x - 3, y, 7, 1);
    ctx.fillStyle = '#1c3818'; ctx.fillRect(x - 4, y - 4 + crouch, 9, 4 - crouch); // outline
    ctx.fillStyle = f.col; ctx.fillRect(x - 3, y - 4 + crouch, 7, 3 - crouch); ctx.fillRect(x - 2, y - 5 + crouch, 5, 1);
    ctx.fillStyle = '#9fd47a'; ctx.fillRect(x - 2 + (f.face > 0 ? 1 : 0), y - 2, 3, 1); // pale belly
    ctx.fillStyle = '#e8f0a0'; ctx.fillRect(x - 3, y - 6 + crouch, 2, 2); ctx.fillRect(x + 2, y - 6 + crouch, 2, 2); ctx.fillStyle = '#101010'; ctx.fillRect(x - 2 + (f.face > 0 ? 0 : -1) + 1, y - 6 + crouch, 1, 1); ctx.fillRect(x + 3 + (f.face > 0 ? 0 : -1), y - 6 + crouch, 1, 1);
    if (legs) { ctx.fillStyle = f.col; ctx.fillRect(x - 6 * f.face, y - 2, 3, 1); ctx.fillRect(x - 7 * f.face, y - 1, 2, 1); }
  }
  function drawFrogs(ctx, cam, t, dt) {
    frogs.forEach(function (f) {
      if (f.under > 0) { f.under -= dt; if (f.under <= 0) { f.pad = freePad(f); f.x = PADS[f.pad][0]; f.y = PADS[f.pad][1]; splash(f.x, f.y, 4, false); f.wait = rnd(2, 6); } return; } // diving: back up on a pad in a moment
      if (f.jump) {
        var j = f.jump; j.k += dt / j.dur; var k = Math.min(1, j.k), x = j.x0 + (j.x1 - j.x0) * k, y = j.y0 + (j.y1 - j.y0) * k - Math.sin(k * Math.PI) * j.hgt;
        if (k >= 1) { f.x = j.x1; f.y = j.y1; f.jump = null; if (j.dive) { splash(j.x1, j.y1, 9, true); f.under = rnd(1.6, 3.5); return; } splash(j.x1, j.y1, 5, false); f.pad = j.pad; f.wait = rnd(2, 7); }
        else { if (x - cam.x > -20 && x - cam.x < cam.w + 20) drawFrog(ctx, x - cam.x, y - cam.y, f, 0, true); return; }
      }
      f.wait -= dt;
      var crouch = f.wait < 0.35 ? 1 : 0, sx = f.x - cam.x, sy = f.y - cam.y;
      if (sx > -20 && sx < cam.w + 20 && sy > -20 && sy < cam.h + 20) { drawFrog(ctx, sx, sy + Math.sin(t * 3 + f.x) * 0.3, f, crouch, false); if (Math.sin(t * 1.3 + f.x) > 0.97) { ctx.fillStyle = 'rgba(200,230,150,0.8)'; ctx.fillRect(Math.round(sx - 1), Math.round(sy - 1), 3, 2); } } // a throat puff now and then
      if (f.wait <= 0) {
        var dive = Math.random() < 0.3, to = dive ? null : freePad(f), x1, y1;
        if (to === undefined) dive = true;
        if (dive) { x1 = f.x + rnd(-26, 26); y1 = f.y + rnd(-6, 10); } else { x1 = PADS[to][0]; y1 = PADS[to][1]; }
        f.face = x1 >= f.x ? 1 : -1; splash(f.x, f.y, 3, false);
        f.jump = { x0: f.x, y0: f.y, x1: x1, y1: y1, k: 0, dur: 0.55 + Math.hypot(x1 - f.x, y1 - f.y) / 160, hgt: 10 + Math.hypot(x1 - f.x, y1 - f.y) * 0.25, dive: dive, pad: to };
      }
    });
  }

  /* ---------- chimney smoke that puffs out ---------- */
  var CHIMNEYS = [{ x: 250, y: 131, drift: -7 }, { x: 550, y: 363, drift: 5 }, { x: 1622, y: 351, drift: 6 }, { x: 1335, y: 546, drift: 5 }];
  CHIMNEYS.forEach(function (c, i) { c.next = i * 0.37; c.puffs = []; });
  function drawSmoke(ctx, cam, t, dt) {
    CHIMNEYS.forEach(function (c) {
      c.next -= dt; if (c.next <= 0) { c.puffs.push({ age: 0, life: rnd(3.2, 4.2), x: c.x + rnd(-1, 1), y: c.y - 2, vx: c.drift + rnd(-2, 2), vy: rnd(-24, -18), r0: rnd(2.5, 3.5), seed: Math.random() * 6 }); c.next = rnd(0.7, 1.3); if (Math.random() < 0.25) c.next += 0.9; } // puff ... puff ... a breath
      var sx = c.x - cam.x, sy = c.y - cam.y; if (sx < -120 || sx > cam.w + 120 || sy < -160 || sy > cam.h + 40) { c.puffs.length = Math.min(c.puffs.length, 6); }
      for (var i = c.puffs.length - 1; i >= 0; i--) {
        var p = c.puffs[i]; p.age += dt; if (p.age > p.life) { c.puffs.splice(i, 1); continue; }
        var k = p.age / p.life, pop = Math.min(1, p.age / 0.18), burst = p.age < 0.35 ? 1.8 - p.age * 2.3 : 1; // it shoots out of the chimney, then slows and swells
        p.x += p.vx * dt * (0.4 + k); p.y += p.vy * dt * burst; p.vy *= 1 - dt * 0.25;
        var r = p.r0 * (0.5 + 0.5 * pop) + k * 11, a = (k < 0.1 ? k * 10 : 1) * (1 - k) * 0.62, x = p.x - cam.x + Math.sin(t * 1.4 + p.seed) * k * 4, y = p.y - cam.y;
        ctx.fillStyle = 'rgba(128,122,130,' + a + ')'; ctx.beginPath(); ctx.arc(x, y, r, 0, PI2); ctx.arc(x - r * 0.6, y + r * 0.25, r * 0.7, 0, PI2); ctx.arc(x + r * 0.55, y + r * 0.3, r * 0.65, 0, PI2); ctx.fill();
        ctx.fillStyle = 'rgba(196,190,196,' + a * 0.55 + ')'; ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.55, 0, PI2); ctx.fill(); // the lit top of the puff
      }
    });
  }

  /* ---------- eyes in the dark trees ---------- */
  var EYES = [{ x: 96, y: 285, gap: 6 }, { x: 1584, y: 813, gap: 7 }, { x: 1184, y: 159, gap: 6 }]; // the three darkest hollows in the trees (left tree, right roots, behind the Casino)
  EYES.forEach(function (e, i) { e.blink = rnd(1, 4) + i; e.shut = 0; e.gone = 0; e.look = 0; });
  function drawEyes(ctx, cam, t, dt) {
    EYES.forEach(function (e) {
      if (e.gone > 0) { e.gone -= dt; return; } // it slipped away into the dark for a while
      e.blink -= dt; if (e.blink <= 0) { e.shut = 0.14; e.blink = Math.random() < 0.25 ? 0.25 : rnd(2, 6); if (Math.random() < 0.06) { e.gone = rnd(4, 10); return; } }
      if (e.shut > 0) e.shut -= dt;
      var sx = Math.round(e.x - cam.x + Math.sin(t * 0.3 + e.x) * 1.5), sy = Math.round(e.y - cam.y); if (sx < -20 || sx > cam.w + 20 || sy < -20 || sy > cam.h + 20) return;
      var gl = ctx.createRadialGradient(sx + e.gap / 2, sy, 0, sx + e.gap / 2, sy, 10); gl.addColorStop(0, 'rgba(255,210,60,0.22)'); gl.addColorStop(1, 'rgba(255,210,60,0)'); ctx.fillStyle = gl; ctx.fillRect(sx - 10, sy - 10, 20 + e.gap, 20);
      if (e.shut > 0) { ctx.fillStyle = 'rgba(255,200,60,0.7)'; ctx.fillRect(sx - 1, sy, 3, 1); ctx.fillRect(sx + e.gap - 1, sy, 3, 1); return; }
      var look = Math.sin(t * 0.5 + e.y) > 0.5 ? 1 : 0;
      [sx, sx + e.gap].forEach(function (x) { ctx.fillStyle = '#ffd84a'; ctx.fillRect(x - 1, sy - 1, 3, 2); ctx.fillStyle = '#fff6b0'; ctx.fillRect(x - 1, sy - 1, 1, 1); ctx.fillStyle = '#1a1000'; ctx.fillRect(x + look - (look ? 1 : 0), sy - 1, 1, 2); });
    });
  }

  L.draw = function (ctx, cam) {
    var now = Date.now() / 1000, dt = Math.min(0.05, last ? now - last : 0.016), t = now; last = now;
    if (root.document) drawWheel(ctx, cam, t);
    drawFalls(ctx, cam, t, dt); drawFrogs(ctx, cam, t, dt); drawWater(ctx, cam, dt);
    drawSmoke(ctx, cam, t, dt); drawEyes(ctx, cam, t, dt);
    if (root.document) drawFire(ctx, cam, t, dt);
  };
  L.spots = { fire: FIRE, falls: FALLS, pads: PADS, chimneys: CHIMNEYS, eyes: EYES, wheel: WHEEL };
  /* ---------- "Move things" (F2 painter, tool 6): every living thing has a handle; positions are saved to assets/town/town_life.json ---------- */
  L.handles = function () {
    var H = [];
    function h(label, get, set, kind) { var p = get(); H.push({ label: label, x: p[0], y: p[1], kind: kind || 'point', set: set }); }
    h('fire', function () { return [FIRE.x, FIRE.y]; }, function (x, y) { FIRE.x = Math.round(x); FIRE.y = Math.round(y); patch = null; embers.length = 0; }, 'fire');
    FALLS.forEach(function (f) { f.pts.forEach(function (p, i) { h(f.id + (i ? ' ' + (i + 1) : ' (lip)'), function () { return p; }, function (x, y) { p[0] = Math.round(x); p[1] = Math.round(y); }, 'water'); }); });
    h('water wheel', function () { return [WHEEL.x, WHEEL.y]; }, function (x, y) { WHEEL.x = Math.round(x); WHEEL.y = Math.round(y); }, 'wheel');
    h('wheel size', function () { return [WHEEL.x + WHEEL.rx * 0.7, WHEEL.y + WHEEL.ry * 0.7]; }, function (x, y) { WHEEL.rx = Math.max(10, Math.round((x - WHEEL.x) / 0.7)); WHEEL.ry = Math.max(10, Math.round((y - WHEEL.y) / 0.7)); }, 'wheel');
    PADS.forEach(function (p, i) { h('lily pad ' + (i + 1), function () { return p; }, function (x, y) { p[0] = Math.round(x); p[1] = Math.round(y); frogs.forEach(function (fr) { if (fr.pad === i && !fr.jump) { fr.x = p[0]; fr.y = p[1]; } }); }, 'pad'); });
    CHIMNEYS.forEach(function (c, i) { h('chimney ' + (i + 1), function () { return [c.x, c.y]; }, function (x, y) { c.x = Math.round(x); c.y = Math.round(y); c.puffs.length = 0; }, 'smoke'); });
    EYES.forEach(function (e, i) { h('eyes ' + (i + 1), function () { return [e.x, e.y]; }, function (x, y) { e.x = Math.round(x); e.y = Math.round(y); e.gone = 0; }, 'eyes'); });
    return H;
  };
  L.exportCfg = function () {
    return { v: 1, fire: [FIRE.x, FIRE.y], falls: FALLS.map(function (f) { return { id: f.id, pts: f.pts.map(function (p) { return p.slice(); }) }; }), wheel: [WHEEL.x, WHEEL.y, WHEEL.rx, WHEEL.ry],
      pads: PADS.map(function (p) { return p.slice(); }), chimneys: CHIMNEYS.map(function (c) { return [c.x, c.y]; }), eyes: EYES.map(function (e) { return [e.x, e.y]; }) };
  };
  L.applyCfg = function (j) {
    if (!j || j.v !== 1) return false;
    if (j.fire) { FIRE.x = j.fire[0]; FIRE.y = j.fire[1]; patch = null; }
    (j.falls || []).forEach(function (s) { var f = FALLS.filter(function (q) { return q.id === s.id; })[0]; if (f && s.pts && s.pts.length === f.pts.length) f.pts.forEach(function (p, i) { p[0] = s.pts[i][0]; p[1] = s.pts[i][1]; }); });
    if (j.wheel) { WHEEL.x = j.wheel[0]; WHEEL.y = j.wheel[1]; WHEEL.rx = j.wheel[2]; WHEEL.ry = j.wheel[3]; }
    (j.pads || []).forEach(function (p, i) { if (PADS[i]) { PADS[i][0] = p[0]; PADS[i][1] = p[1]; } }); frogs.forEach(function (fr) { fr.x = PADS[fr.pad][0]; fr.y = PADS[fr.pad][1]; fr.jump = null; });
    (j.chimneys || []).forEach(function (p, i) { if (CHIMNEYS[i]) { CHIMNEYS[i].x = p[0]; CHIMNEYS[i].y = p[1]; } });
    (j.eyes || []).forEach(function (p, i) { if (EYES[i]) { EYES[i].x = p[0]; EYES[i].y = p[1]; } });
    return true;
  };
  L.saveDraft = function () { try { root.localStorage.setItem('emberdeep-town-life', JSON.stringify(L.exportCfg())); } catch (e) { /* storage blocked */ } };
  L.clearDraft = function () { try { root.localStorage.removeItem('emberdeep-town-life'); } catch (e) { /* ok */ } };
  L.FILE = 'assets/town/town_life.json';
  if (root.fetch && root.document) root.fetch(L.FILE + '?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { L.applyCfg(j); after(); }, after);
  function after() { try { var d = root.localStorage && root.localStorage.getItem('emberdeep-town-life'); if (d) L.applyCfg(JSON.parse(d)); } catch (e) { /* no draft */ } }

})(window);
