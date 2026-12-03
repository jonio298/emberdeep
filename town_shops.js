/* CC.Shops - the town's shop screens, the Gilded Hollow's slot cabinet, the Crucible of Fate and Fortune's Edge.
 * Brief: Emberdeep_Shops_Casino_PhAize_Implementation.md. The rules live in economy.js (stock, prices, buy / sell), casino_slots.js (one draw per spin,
 * the published odds) and reforge.js (same-type sacrifices, the odds formula); this file only asks them for results and paints them.
 *
 *   open(view, merchant)    view 'shop' (merchant smith | trader | arcane | herb), 'slots', 'reforge', 'legend' (Fortune's Edge on display)
 *   isOpen() / close() / back() / key(code) / wheel(dy) / draw(ctx, W, H, addHit)      the shell (main.js) routes input here while a screen is open
 *   spotAt(room, p) / useSpot(spot) / promptFor(room, p)                                  the casino's machines, the Crucible and the display case
 *   roomItems(ctx, cam, room, t, items) / roomLight(ctx, cam, room, t)                   their drawing inside the casino (town_interiors.js)
 *   makeFortune(level)      the casino-exclusive legendary (never in CC.Loot.LEGENDS, so no other drop, shop or reward can roll it)
 * Every screen locks movement and combat (main.js treats it like the pack screen), hides the joystick, swallows the opening tap, and closes with
 * the close button, Escape or the phone's back. Trades are single player only for now (no authoritative co-op economy yet). */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, SH = CC.Shops = {};
  var TAU = Math.PI * 2, FONT = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
  var CREAM = '#e6d8bc', GOLD = '#e8c878', DIM = '#a8987c', BAD = '#e8907a', GOOD = '#8ad49a', AMBER = '#ffcf5a';
  var RANK = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'], RCOL = ['#c4c8d0', '#4ad66a', '#5aa6ff', '#c07aff', '#ffa21f'];
  var FRACT = { crit: 1, speed: 1, cdr: 1, lifesteal: 1 };
  var SLOT_NAME = { weapon: 'Weapon', armor: 'Chest armor', helm: 'Helm', gloves: 'Gloves', boots: 'Boots', ring: 'Ring', amulet: 'Amulet', trinket: 'Trinket', charm: 'Charm' };
  var GROUP_NAME = { armor: 'Chest armor', helm: 'Helms', gloves: 'Gloves', boots: 'Boots', ring: 'Rings', amulet: 'Amulets', trinket: 'Trinkets', charm: 'Charms' };
  var REASON_FORGE = { equipped: 'Worn', locked: 'Protected', exclusive: 'Protected', quest: 'Quest item', 'not-equipment': 'Not gear', 'bad-rarity': 'Unknown', 'too-many': 'Max 10', duplicate: 'Chosen' };
  var M = null, seq = 0, lastBet = 25, quickSpin = false;
  try { quickSpin = root.localStorage && root.localStorage.getItem('emberdeep-quickspin') === '1'; } catch (e) { /* optional */ }

  /* ---------- Fortune's Edge: one sword, any class, bound to whoever wins it ---------- */
  var FORTUNE_ID = 'fortunes_edge';
  var FORTUNE = { name: "Fortune's Edge", slot: 'weapon', weaponType: 'sword', qlvl: 1, stats: { dmg: 1.65, crit: 1.4, speed: 0.8 },
    effect: { id: 'loaded_fate', desc: 'Loaded Fate: a hit has a 10% chance to call a golden spectral strike for 60% of its damage (1.5 s cooldown).' } };
  SH.FORTUNE_ID = FORTUNE_ID;
  SH.makeFortune = function (level) {
    var L = CC.Loot, lv = Math.max(1, level | 0), it = L.makeItem(CC.Economy.ilvlForReq(lv), 4, 'weapon', null, lv, FORTUNE);
    it.itemId = FORTUNE_ID; it.casinoExclusive = true; it.bound = true; it.source = 'casino-exclusive';
    it.classReq = null; it.className = null; it.qlvl = lv; it.reqLevel = lv; it.color = it.glow = '#ffc44a';
    return it;
  };
  function registerFate() { // the legendary engine runs Loaded Fate; its bonus strike is flagged so it can never trigger itself or another proc
    var LG = CC.Legendary; if (!LG || !LG.HANDLERS || LG.HANDLERS.loaded_fate) return;
    LG.HANDLERS.loaded_fate = { onHit: function (X, p, e, dealt, type, c) {
      if (!(c.melee || c.basic) || !(dealt > 0)) return;
      var s = X.st(p); if (X.now - (s.fate === undefined ? -99 : s.fate) < 1.5) return;
      if (Math.random() >= 0.10) return;
      s.fate = X.now; X.hurt(e, dealt * 0.6, 'magic');
      X.text(e.x, e.y - 26, 'LOADED FATE', AMBER, 11); X.burst(e.x, e.y, '#ffd36b', 12, 120); X.ring(e.x, e.y, 34, AMBER);
    } };
  }
  registerFate();

  /* ---------- helpers ---------- */
  function st() { return CC.state; }
  function hero() { var s = st(); return s && s.player; }
  function E() { return CC.Economy; }
  function Lt() { return CC.Loot; }
  function opId(k) { return k + '-' + Date.now().toString(36) + '-' + (++seq); }
  function sfx(n, vol) { if (CC.Audio && CC.Audio.fx) CC.Audio.fx(n, { vol: vol || 0.5 }); }
  function persist() { var s = st(); if (s && !s.coop && !s.testMode && CC.SaveGame && CC.SaveGame.save) { try { CC.SaveGame.save(); } catch (e) { /* the next autosave tries again */ } } }
  function fmt(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function rr(c, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function tx(c, s, x, y, px, col, align, weight) { c.font = (weight || 'bold') + ' ' + px + 'px ' + FONT; c.textAlign = align || 'left'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y); }
  function fit(c, s, x, y, maxW, px, col, align, weight) { // shrink the text until it fits, then ellipsis
    var p = px; c.font = (weight || 'bold') + ' ' + p + 'px ' + FONT;
    while (p > 8 && c.measureText(s).width > maxW) { p -= 0.5; c.font = (weight || 'bold') + ' ' + p + 'px ' + FONT; }
    var t = s; if (c.measureText(t).width > maxW) { while (t.length > 2 && c.measureText(t + '...').width > maxW) t = t.slice(0, -1); t += '...'; }
    tx(c, t, x, y, p, col, align, weight);
  }
  function wrap(c, text, maxW, px, weight) {
    c.font = (weight || 'normal') + ' ' + px + 'px ' + FONT; var words = String(text || '').split(' '), out = [], line = '';
    for (var i = 0; i < words.length; i++) { var t = line ? line + ' ' + words[i] : words[i]; if (c.measureText(t).width > maxW && line) { out.push(line); line = words[i]; } else line = t; }
    if (line) out.push(line); return out;
  }
  function statLabel(k) { var L = Lt() && Lt().LABEL && Lt().LABEL[k]; return String(L || k).replace(/\s*%$/, ''); }
  function statVal(k, v) { var n = Math.round(v * 10) / 10; return (n > 0 ? '+' : '') + n + (FRACT[k] ? '%' : ''); }
  function note(text) { if (M) { M.msg = text; M.msgT = Date.now(); } else if (CC.Town) CC.Town.note = { text: text, t: 2.6 }; }
  function econCtx() {
    var s = st(), p = hero(), L = Lt();
    return { level: (p && p.level) || 1, classId: (p && p.classId) || s.classId || null, makeItem: L.makeItem, usableBy: L.usableBy, newUid: L.nextUid, hydrate: L.hydrate, equipment: p && p.equipment, rng: Math.random };
  }
  function eco() { var e = E().ensure(st()); e.casino = e.casino && typeof e.casino === 'object' ? e.casino : {}; e.casino.ledger = e.casino.ledger || {}; e.casino.order = e.casino.order || []; e.reforge = e.reforge && typeof e.reforge === 'object' ? e.reforge : {}; e.reforge.ledger = e.reforge.ledger || {}; e.reforge.order = e.reforge.order || []; return e; }
  function trim(led, keep) { while (led.order.length > keep) delete led.ledger[led.order.shift()]; }
  // saved items keep the ids of an earlier session: reserve past the highest and give any duplicate a fresh one, so "this item" is never ambiguous
  function prepare() {
    var s = st(), p = hero(), L = Lt(), e = eco(), max = 0, seen = {}, k;
    function look(it) { if (it && typeof it.uid === 'number' && it.uid > max) max = it.uid; }
    s.inventory.forEach(look); if (p && p.equipment) for (k in p.equipment) look(p.equipment[k]);
    for (k in e.stock) (e.stock[k].entries || []).forEach(function (x) { look(x.item); });
    L.reserveUid(max);
    if (p && p.equipment) for (k in p.equipment) if (p.equipment[k]) seen[p.equipment[k].uid] = 1;
    s.inventory.forEach(function (it) { if (!it) return; if (typeof it.uid !== 'number' || seen[it.uid]) it.uid = L.nextUid(); seen[it.uid] = 1; L.hydrate(it); });
  }

  /* ---------- open / close ---------- */
  SH.isOpen = function () { return !!M; };
  SH.close = function () { M = null; };
  SH.open = function (view, merchant) {
    var s = st(), p = hero(); if (!s || !p || !E() || !Lt()) return false;
    if (s.coop) { note('Shops and the casino are single player only for now.'); return false; }
    if (view === 'shop' && !E().MERCHANTS[merchant]) return false;
    if (view === 'slots' && !CC.CasinoSlots) return false;
    if (view === 'reforge' && !CC.Reforge) return false;
    prepare(); if (CC.Town) { CC.Town.dialog = null; CC.Town.note = null; }
    M = fresh(view, merchant, null); sfx('click', 0.4); return true;
  };
  function fresh(view, merchant, prev) {
    var m = { view: view, merchant: merchant || null, tab: null, sel: 0, scroll: 0, qty: 1, t0: Date.now(), msg: '', msgT: 0, sub: null, prev: prev || null, pick: [], bet: lastBet };
    if (view === 'shop') m.tab = E().MERCHANTS[merchant].tabs[0][0];
    if (view === 'legend') m.preview = SH.makeFortune((hero() && hero().level) || 1);
    return m;
  }
  function go(view, merchant) { M = fresh(view, merchant, M); M.t0 = Date.now() - 1000; }
  SH.back = function () {
    if (!M) return;
    if (M.sub === 'forging') return; // the altar finishes its work first (the result is already yours)
    if (M.sub) { M.sub = null; M.inspect = null; return; }
    if (M.spin && !M.spin.done) { M.spin.done = true; return; } // back during a spin: skip to the result (never a reroll)
    M = M.prev ? (M.prev.t0 = Date.now() - 1000, M.prev) : null;
  };
  SH.wheel = function (dy) { if (M) { M.scroll = (M.scroll || 0) + dy * 0.6; } };
  SH.key = function (code) {
    if (!M) return false;
    if (code === 'Escape' || code === 'Backspace') { SH.back(); return true; }
    var list = M.rows || [];
    if (M.view === 'slots' && !M.sub) {
      if (code === 'Space' || code === 'Enter' || code === 'KeyF') spin();
      else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') setBet(CC.CasinoSlots.BETS[+code.slice(5) - 1]);
      else if (code === 'KeyO') M.sub = 'odds';
      return true;
    }
    if (code === 'ArrowDown' || code === 'KeyS') { M.sel = Math.min(list.length - 1, (M.sel | 0) + 1); M.qty = 1; M.follow = true; }
    else if (code === 'ArrowUp' || code === 'KeyW') { M.sel = Math.max(0, (M.sel | 0) - 1); M.qty = 1; M.follow = true; }
    else if ((code === 'ArrowLeft' || code === 'ArrowRight' || code === 'KeyA' || code === 'KeyD') && M.view === 'shop') {
      var tabs = E().MERCHANTS[M.merchant].tabs, i = tabs.map(function (t) { return t[0]; }).indexOf(M.tab), d = code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1;
      setTab(tabs[(i + d + tabs.length) % tabs.length][0]);
    } else if (code === 'Enter' || code === 'Space' || code === 'KeyF') { if (M.primary) M.primary(); }
    else if (code === 'Equal' || code === 'NumpadAdd') { M.qty = (M.qty | 0) + 1; } else if (code === 'Minus' || code === 'NumpadSubtract') { M.qty = Math.max(1, (M.qty | 0) - 1); }
    return true;
  };
  function setTab(t) { if (!M || M.tab === t) return; M.tab = t; M.sel = 0; M.scroll = 0; M.qty = 1; }

  /* ---------- drawing kit ---------- */
  function frame(c, x, y, w, h, casino) {
    var LU = CC.LeatherUI;
    if (!casino && LU && LU.frame) { LU.frame(c, x, y, w, h); return; }
    // the casino's look: dark wood and brass with a crimson velvet field
    var g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#c9a45a'); g.addColorStop(0.5, '#7a5a26'); g.addColorStop(1, '#4a3414');
    rr(c, x, y, w, h, 12); c.fillStyle = g; c.fill();
    var m = 6, v = c.createLinearGradient(0, y, 0, y + h); v.addColorStop(0, '#3a0f14'); v.addColorStop(1, '#1a0608');
    rr(c, x + m, y + m, w - m * 2, h - m * 2, 8); c.fillStyle = v; c.fill();
    c.strokeStyle = 'rgba(255,214,120,0.35)'; c.lineWidth = 1; rr(c, x + m + 4, y + m + 4, w - (m + 4) * 2, h - (m + 4) * 2, 5); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1.5; rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 12); c.stroke();
    for (var i = 0; i < 4; i++) { var cx = i % 2 ? x + w - 12 : x + 12, cy = i < 2 ? y + 12 : y + h - 12; c.fillStyle = '#2a1a08'; c.beginPath(); c.arc(cx, cy, 4.2, 0, TAU); c.fill(); c.fillStyle = '#f0d68a'; c.beginPath(); c.arc(cx, cy, 3, 0, TAU); c.fill(); }
  }
  function ribbon(c, cx, y, w, label, casino) {
    if (!casino && CC.LeatherUI && CC.LeatherUI.ribbon) { CC.LeatherUI.ribbon(c, cx, y, w, label); return; }
    var h = 30, x = cx - w / 2, g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#f0d68a'); g.addColorStop(1, '#9a7230');
    c.beginPath(); c.moveTo(x + 14, y); c.lineTo(x + w - 14, y); c.lineTo(x + w, y + h / 2); c.lineTo(x + w - 14, y + h); c.lineTo(x + 14, y + h); c.lineTo(x, y + h / 2); c.closePath(); c.fillStyle = g; c.fill(); c.strokeStyle = '#3a2408'; c.lineWidth = 1.5; c.stroke();
    tx(c, label, cx, y + h / 2 + 1, 15, '#2a1404', 'center');
  }
  function button(c, hit, x, y, w, h, label, on, tint, fn, px) {
    var LU = CC.LeatherUI;
    if (LU && LU.button) LU.button(c, x, y, w, h, label, on, tint, false, px || 12);
    else { rr(c, x, y, w, h, 6); c.fillStyle = on ? '#5a3a22' : '#2a1a10'; c.fill(); tx(c, label, x + w / 2, y + h / 2, px || 12, on ? CREAM : '#6f6252', 'center'); }
    if (fn) hit(x, y, w, h, fn);
  }
  function closeBtn(c, hit, x, y) {
    if (CC.LeatherUI && CC.LeatherUI.close) CC.LeatherUI.close(c, x, y, 34, 30, false);
    else { rr(c, x, y, 34, 30, 5); c.fillStyle = '#c8392b'; c.fill(); tx(c, 'X', x + 17, y + 15, 14, '#fff', 'center'); }
    hit(x - 4, y - 4, 42, 38, SH.back);
  }
  function coin(c, x, y, r) { var g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r); g.addColorStop(0, '#fff2b0'); g.addColorStop(0.6, '#e0b040'); g.addColorStop(1, '#8a6418'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#5a3c08'; c.lineWidth = 1; c.stroke(); c.strokeStyle = 'rgba(90,60,8,0.6)'; c.beginPath(); c.arc(x, y, r * 0.62, 0, TAU); c.stroke(); }
  function goldTag(c, x, y) { var s = st(); coin(c, x + 8, y, 7); tx(c, fmt(s.gold || 0) + ' gold', x + 20, y + 0.5, 13, GOLD, 'left'); }
  function message(c, x, y, w) { if (!M.msg || Date.now() - M.msgT > 3200) return; var a = Math.min(1, (3200 - (Date.now() - M.msgT)) / 500); c.save(); c.globalAlpha = a; rr(c, x, y - 12, w, 24, 6); c.fillStyle = 'rgba(10,6,4,0.88)'; c.fill(); c.strokeStyle = 'rgba(232,200,120,0.5)'; c.lineWidth = 1; c.stroke(); fit(c, M.msg, x + w / 2, y, w - 16, 12, CREAM, 'center'); c.restore(); }

  /* small pictures for what is not equipment: potions, cooking and fishing goods */
  function flask(c, x, y, s, col) {
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(x, y + s * 0.42, s * 0.3, s * 0.07, 0, 0, TAU); c.fill();
    c.fillStyle = '#d8d0c0'; c.fillRect(x - s * 0.08, y - s * 0.42, s * 0.16, s * 0.16); c.fillStyle = '#7a5030'; c.fillRect(x - s * 0.1, y - s * 0.48, s * 0.2, s * 0.08);
    var g = c.createRadialGradient(x - s * 0.1, y + s * 0.02, 1, x, y + s * 0.1, s * 0.32); g.addColorStop(0, '#fff'); g.addColorStop(0.25, col); g.addColorStop(1, '#1a0a0a');
    c.fillStyle = g; c.beginPath(); c.arc(x, y + s * 0.1, s * 0.3, 0, TAU); c.fill(); c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 1; c.stroke();
  }
  function goodIcon(c, id, x, y, s) {
    c.save(); c.lineWidth = 1.2; c.lineJoin = 'round';
    var k = id.split(':')[1] || id;
    if (k === 'health') flask(c, x, y, s, '#e0303a');
    else if (k === 'mana') flask(c, x, y, s, '#3a7aff');
    else if (k === 'flour') { c.fillStyle = '#d8cbb0'; c.beginPath(); c.moveTo(x - s * 0.3, y + s * 0.38); c.quadraticCurveTo(x - s * 0.38, y - s * 0.1, x - s * 0.16, y - s * 0.3); c.lineTo(x + s * 0.16, y - s * 0.3); c.quadraticCurveTo(x + s * 0.38, y - s * 0.1, x + s * 0.3, y + s * 0.38); c.closePath(); c.fill(); c.strokeStyle = '#6a5a40'; c.stroke(); c.fillStyle = '#8a6a40'; c.fillRect(x - s * 0.18, y - s * 0.34, s * 0.36, s * 0.07); }
    else if (k === 'salt' || k === 'oil') { c.fillStyle = k === 'salt' ? '#e8e4dc' : '#c8a030'; rr(c, x - s * 0.22, y - s * 0.22, s * 0.44, s * 0.58, s * 0.08); c.fill(); c.strokeStyle = '#4a3a2a'; c.stroke(); c.fillStyle = '#6a4a2a'; c.fillRect(x - s * 0.12, y - s * 0.36, s * 0.24, s * 0.14); }
    else if (k === 'onion' || k === 'garlic') { c.fillStyle = k === 'onion' ? '#c88a40' : '#ece4d4'; c.beginPath(); c.ellipse(x, y + s * 0.08, s * 0.28, s * 0.26, 0, 0, TAU); c.fill(); c.strokeStyle = '#6a4a2a'; c.stroke(); c.beginPath(); c.moveTo(x, y - s * 0.18); c.lineTo(x + s * 0.05, y - s * 0.4); c.stroke(); }
    else if (k === 'potato') { c.fillStyle = '#a8804a'; c.beginPath(); c.ellipse(x, y + s * 0.05, s * 0.34, s * 0.22, 0.3, 0, TAU); c.fill(); c.strokeStyle = '#5a3c1c'; c.stroke(); c.fillStyle = '#5a3c1c'; [[-0.1, 0], [0.12, 0.08], [0.02, -0.08]].forEach(function (d) { c.fillRect(x + d[0] * s, y + d[1] * s, 2, 2); }); }
    else if (k === 'herbs') { c.strokeStyle = '#3a6a2a'; c.lineWidth = 2; for (var i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(x, y + s * 0.4); c.quadraticCurveTo(x + i * s * 0.08, y, x + i * s * 0.14, y - s * 0.36); c.stroke(); } c.fillStyle = '#7a5030'; c.fillRect(x - s * 0.1, y + s * 0.18, s * 0.2, s * 0.07); }
    else if (k === 'mushroom') { c.fillStyle = '#e8dcc4'; c.fillRect(x - s * 0.07, y - s * 0.02, s * 0.14, s * 0.36); c.fillStyle = '#8a4a2a'; c.beginPath(); c.ellipse(x, y - s * 0.04, s * 0.32, s * 0.2, 0, Math.PI, 0); c.fill(); }
    else if (k === 'meat') { c.fillStyle = '#9a3a2a'; c.beginPath(); c.ellipse(x - s * 0.05, y, s * 0.3, s * 0.2, -0.4, 0, TAU); c.fill(); c.fillStyle = '#ece0d0'; c.fillRect(x + s * 0.16, y - s * 0.22, s * 0.08, s * 0.24); }
    else if (k === 'eggs') { c.fillStyle = '#d8b48a'; [[-0.16, 0.08], [0.14, 0.1], [0, -0.12]].forEach(function (d) { c.beginPath(); c.ellipse(x + d[0] * s, y + d[1] * s, s * 0.13, s * 0.17, 0, 0, TAU); c.fill(); c.strokeStyle = '#7a5a3a'; c.stroke(); }); }
    else if (k === 'fish') { c.fillStyle = '#8ab0c0'; c.beginPath(); c.ellipse(x - s * 0.04, y, s * 0.3, s * 0.14, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(x + s * 0.22, y); c.lineTo(x + s * 0.42, y - s * 0.14); c.lineTo(x + s * 0.42, y + s * 0.14); c.closePath(); c.fill(); c.fillStyle = '#1a1a1a'; c.fillRect(x - s * 0.24, y - s * 0.04, 2, 2); }
    else if (k === 'pot' || k === 'kit') { c.fillStyle = '#3a3a40'; c.beginPath(); c.ellipse(x, y + s * 0.06, s * 0.34, s * 0.26, 0, 0, Math.PI); c.fill(); c.fillRect(x - s * 0.34, y - s * 0.06, s * 0.68, s * 0.12); c.strokeStyle = '#8a8a90'; c.beginPath(); c.arc(x, y - s * 0.06, s * 0.3, Math.PI, 0); c.stroke(); }
    else if (k === 'rod' || k === 'rod2') { c.strokeStyle = k === 'rod' ? '#a07a40' : '#5a4030'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x - s * 0.36, y + s * 0.36); c.lineTo(x + s * 0.34, y - s * 0.38); c.stroke(); c.strokeStyle = 'rgba(230,230,230,0.7)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x + s * 0.34, y - s * 0.38); c.lineTo(x + s * 0.38, y + s * 0.2); c.stroke(); c.fillStyle = '#c8a040'; c.beginPath(); c.arc(x - s * 0.18, y + s * 0.18, s * 0.08, 0, TAU); c.fill(); }
    else if (k === 'worms') { c.strokeStyle = '#d07080'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x - s * 0.3, y); c.bezierCurveTo(x - s * 0.1, y - s * 0.3, x + s * 0.05, y + s * 0.3, x + s * 0.3, y - s * 0.05); c.stroke(); }
    else if (k === 'bait') { c.fillStyle = '#c8b07a'; [[-0.12, 0.06], [0.1, 0.1], [0, -0.1]].forEach(function (d) { c.beginPath(); c.arc(x + d[0] * s, y + d[1] * s, s * 0.13, 0, TAU); c.fill(); }); }
    else if (k === 'tackle') { c.fillStyle = '#3a5a4a'; rr(c, x - s * 0.34, y - s * 0.18, s * 0.68, s * 0.42, 3); c.fill(); c.strokeStyle = '#1a2a22'; c.stroke(); c.fillStyle = '#c8a040'; c.fillRect(x - s * 0.05, y - s * 0.24, s * 0.1, s * 0.08); }
    else { c.fillStyle = DIM; c.beginPath(); c.arc(x, y, s * 0.25, 0, TAU); c.fill(); }
    c.restore();
  }
  function itemIcon(c, it, x, y, s) { // x, y = top-left
    if (it && it.casinoExclusive) { c.save(); rr(c, x, y, s, s, 4); c.fillStyle = 'rgba(60,30,4,0.8)'; c.fill(); drawFortune(c, x + s / 2, y + s / 2, s * 0.92, -0.78, 0.5); c.restore(); return; }
    if (CC.ItemArt && CC.ItemArt.draw) CC.ItemArt.draw(c, it, it ? it.slot : 'weapon', x, y, s, {});
    else { rr(c, x, y, s, s, 4); c.fillStyle = (it && RCOL[it.rarity]) || DIM; c.fill(); }
  }
  function rarityLine(it) { return RANK[it.rarity | 0] + ' ' + (it.slot === 'weapon' ? (it.weaponType || 'weapon') : (SLOT_NAME[it.slot] || it.slot)).toLowerCase(); }

  /* Fortune's Edge, painted: a dark blade with gold runes and an amber trail (len = tip to pommel) */
  function drawFortune(c, cx, cy, len, ang, glow) {
    c.save(); c.translate(cx, cy); c.rotate(ang === undefined ? -Math.PI / 4 : ang);
    var L = len, w = Math.max(2, L * 0.07), t = Date.now() / 1000;
    if (glow) { var gg = c.createRadialGradient(0, 0, 1, 0, 0, L * 0.62); gg.addColorStop(0, 'rgba(255,190,70,' + (0.28 * glow * (0.85 + 0.15 * Math.sin(t * 2))) + ')'); gg.addColorStop(1, 'rgba(255,170,40,0)'); c.fillStyle = gg; c.fillRect(-L * 0.62, -L * 0.62, L * 1.24, L * 1.24); }
    var y0 = -L * 0.5, guard = L * 0.2;
    var bg = c.createLinearGradient(-w, 0, w, 0); bg.addColorStop(0, '#1a1a22'); bg.addColorStop(0.5, '#4a4a58'); bg.addColorStop(1, '#141418');
    c.fillStyle = bg; c.beginPath(); c.moveTo(0, y0); c.lineTo(w, y0 + w * 2.2); c.lineTo(w * 0.9, guard - L * 0.02); c.lineTo(-w * 0.9, guard - L * 0.02); c.lineTo(-w, y0 + w * 2.2); c.closePath(); c.fill();
    c.strokeStyle = '#d8a840'; c.lineWidth = Math.max(0.8, L * 0.012); c.stroke();
    c.fillStyle = AMBER; for (var i = 0; i < 5; i++) { var ry = y0 + L * 0.12 + i * L * 0.09; c.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3 - i); c.fillRect(-w * 0.18, ry, w * 0.36, L * 0.035); c.fillRect(-w * 0.38, ry + L * 0.012, w * 0.76, L * 0.01); } c.globalAlpha = 1;
    var gw = L * 0.2; c.fillStyle = '#e0b048'; rr(c, -gw, guard - L * 0.03, gw * 2, L * 0.05, L * 0.02); c.fill(); c.strokeStyle = '#5a3a08'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#3a2416'; c.fillRect(-w * 0.55, guard + L * 0.02, w * 1.1, L * 0.2); c.strokeStyle = '#c89a40'; c.lineWidth = 0.8; for (var k = 0; k < 4; k++) { c.beginPath(); c.moveTo(-w * 0.55, guard + L * (0.04 + k * 0.045)); c.lineTo(w * 0.55, guard + L * (0.06 + k * 0.045)); c.stroke(); }
    var pg = c.createRadialGradient(-L * 0.01, guard + L * 0.25, 0.5, 0, guard + L * 0.26, L * 0.05); pg.addColorStop(0, '#fff2c0'); pg.addColorStop(1, '#c87010'); c.fillStyle = pg; c.beginPath(); c.arc(0, guard + L * 0.26, L * 0.045, 0, TAU); c.fill();
    c.restore();
  }

  /* the reel symbols: coin, potion, sword, shield, charm, gem, crown and the legendary sigil */
  function symbol(c, sym, x, y, s) {
    c.save(); c.translate(x, y); c.lineJoin = 'round'; var r = s * 0.42;
    if (sym === 'coin') { coin(c, 0, 0, r); c.fillStyle = '#7a5410'; c.font = 'bold ' + Math.round(r) + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('G', 0, 1); }
    else if (sym === 'potion') flask(c, 0, 0, s * 0.95, '#e0303a');
    else if (sym === 'sword') { c.rotate(-Math.PI / 4); c.fillStyle = '#c8ccd4'; c.beginPath(); c.moveTo(0, -r * 1.1); c.lineTo(r * 0.16, -r * 0.8); c.lineTo(r * 0.14, r * 0.45); c.lineTo(-r * 0.14, r * 0.45); c.lineTo(-r * 0.16, -r * 0.8); c.closePath(); c.fill(); c.strokeStyle = '#4a4a54'; c.lineWidth = 1; c.stroke(); c.fillStyle = '#b08030'; c.fillRect(-r * 0.42, r * 0.42, r * 0.84, r * 0.14); c.fillStyle = '#5a3a20'; c.fillRect(-r * 0.09, r * 0.56, r * 0.18, r * 0.42); }
    else if (sym === 'shield') { var g = c.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#5a8ae0'); g.addColorStop(1, '#1a3a8a'); c.fillStyle = g; c.beginPath(); c.moveTo(-r * 0.8, -r * 0.8); c.lineTo(r * 0.8, -r * 0.8); c.lineTo(r * 0.72, r * 0.1); c.quadraticCurveTo(r * 0.5, r * 0.75, 0, r * 1.02); c.quadraticCurveTo(-r * 0.5, r * 0.75, -r * 0.72, r * 0.1); c.closePath(); c.fill(); c.strokeStyle = '#d8c070'; c.lineWidth = 2; c.stroke(); c.beginPath(); c.moveTo(0, -r * 0.6); c.lineTo(0, r * 0.7); c.moveTo(-r * 0.5, -r * 0.15); c.lineTo(r * 0.5, -r * 0.15); c.stroke(); }
    else if (sym === 'charm') { c.strokeStyle = '#c8a040'; c.lineWidth = 1.4; c.beginPath(); c.arc(0, -r * 0.55, r * 0.35, Math.PI * 0.15, Math.PI * 0.85, true); c.stroke(); c.fillStyle = '#3aa86a'; c.beginPath(); c.moveTo(0, -r * 0.35); c.lineTo(r * 0.55, r * 0.15); c.lineTo(0, r * 0.95); c.lineTo(-r * 0.55, r * 0.15); c.closePath(); c.fill(); c.strokeStyle = '#d8f0c0'; c.lineWidth = 1.2; c.stroke(); c.fillStyle = 'rgba(255,255,255,0.5)'; c.beginPath(); c.arc(-r * 0.12, 0.05 * r, r * 0.12, 0, TAU); c.fill(); }
    else if (sym === 'gem') { c.fillStyle = '#a050f0'; c.beginPath(); c.moveTo(-r * 0.8, -r * 0.25); c.lineTo(-r * 0.45, -r * 0.7); c.lineTo(r * 0.45, -r * 0.7); c.lineTo(r * 0.8, -r * 0.25); c.lineTo(0, r * 0.95); c.closePath(); c.fill(); c.strokeStyle = '#f0d8ff'; c.lineWidth = 1; c.stroke(); c.beginPath(); c.moveTo(-r * 0.8, -r * 0.25); c.lineTo(r * 0.8, -r * 0.25); c.moveTo(-r * 0.3, -r * 0.25); c.lineTo(0, r * 0.95); c.lineTo(r * 0.3, -r * 0.25); c.stroke(); }
    else if (sym === 'crown') { c.fillStyle = '#e0b040'; c.beginPath(); c.moveTo(-r * 0.85, r * 0.5); c.lineTo(-r * 0.85, -r * 0.35); c.lineTo(-r * 0.42, r * 0.05); c.lineTo(0, -r * 0.6); c.lineTo(r * 0.42, r * 0.05); c.lineTo(r * 0.85, -r * 0.35); c.lineTo(r * 0.85, r * 0.5); c.closePath(); c.fill(); c.strokeStyle = '#6a4a10'; c.lineWidth = 1.2; c.stroke(); c.fillStyle = '#e0303a'; c.beginPath(); c.arc(0, r * 0.22, r * 0.12, 0, TAU); c.fill(); }
    else if (sym === 'sigil') { // the legendary sigil: a rune ring around Fortune's Edge
      c.strokeStyle = AMBER; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r * 0.95, 0, TAU); c.stroke(); c.lineWidth = 1; c.beginPath(); c.arc(0, 0, r * 0.75, 0, TAU); c.stroke();
      for (var i = 0; i < 8; i++) { var a = i * TAU / 8; c.fillStyle = AMBER; c.fillRect(Math.cos(a) * r * 0.85 - 1.2, Math.sin(a) * r * 0.85 - 1.2, 2.4, 2.4); }
      drawFortune(c, 0, 0, r * 1.45, -Math.PI / 4, 0.4);
    }
    c.restore();
  }

  /* one item, in detail: rarity and type in words, class and level limits, stats with their difference to what you wear, the effect, the verdict */
  function itemDetail(c, it, x, y, w, maxY) {
    var p = hero(), eq = it.slot === 'charm' ? null : p && p.equipment && p.equipment[it.slot], yy = y, L = Lt();
    if (eq && eq.uid === it.uid) eq = null;
    var s = Math.min(54, w * 0.22); itemIcon(c, it, x, yy, s);
    fit(c, it.name, x + s + 10, yy + 12, w - s - 12, 15, RCOL[it.rarity | 0] || CREAM, 'left');
    fit(c, rarityLine(it) + (it.casinoExclusive ? ' - casino exclusive' : ''), x + s + 10, yy + 31, w - s - 12, 11.5, DIM, 'left', 'normal');
    var lim = [];
    if (it.classReq) lim.push({ t: (it.className || it.classReq) + ' only', bad: p && it.classReq !== p.classId });
    if ((it.reqLevel || 1) > 1) lim.push({ t: 'Requires level ' + it.reqLevel, bad: p && (p.level || 1) < it.reqLevel });
    if (lim.length) { var lx = x + s + 10; lim.forEach(function (q) { tx(c, q.t, lx, yy + 47, 11, q.bad ? BAD : DIM, 'left', 'normal'); c.font = 'normal 11px ' + FONT; lx += c.measureText(q.t).width + 12; }); }
    yy += Math.max(s, 52) + 8;
    var seen = {}, keys = Object.keys(it.stats || {}).concat(eq ? Object.keys(eq.stats || {}) : []);
    for (var i = 0; i < keys.length && yy < maxY - 30; i++) {
      var k = keys[i]; if (seen[k]) continue; seen[k] = 1;
      var v = +(it.stats && it.stats[k]) || 0, d = eq ? v - (+(eq.stats && eq.stats[k]) || 0) : 0; if (!v && !d) continue;
      tx(c, statVal(k, v) + ' ' + statLabel(k), x + 4, yy, 12.5, v < 0 ? BAD : CREAM, 'left');
      if (eq && Math.round(d * 10)) tx(c, '(' + statVal(k, d) + ')', x + w - 4, yy, 12, d > 0 ? GOOD : BAD, 'right');
      yy += 17;
    }
    if (it.effect && it.effect.desc && it.effect.id !== 'charm') wrap(c, it.effect.desc, w - 8, 11).forEach(function (ln) { if (yy < maxY - 26) { tx(c, ln, x + 4, yy, 11, it.casinoExclusive ? AMBER : DIM, 'left', 'italic'); yy += 14; } });
    yy += 4;
    if (it.slot !== 'charm' && yy < maxY - 12) {
      if (eq) {
        var cmp = L.compare(it, eq), dd = cmp.diffs.filter(function (q) { return q.stat === 'dmg'; })[0], dmgUp = dd && dd.delta > 0;
        fit(c, 'Compared with: ' + eq.name, x + 4, yy, w - 8, 11, eq.color || DIM, 'left', 'normal'); yy += 15;
        if (yy < maxY - 8) { var verdict = cmp.better ? (dmgUp || !dd ? 'Overall: an upgrade' : 'Overall stats better, but less damage') : dmgUp ? 'More damage, but weaker overall' : 'Overall: weaker than what you wear'; tx(c, verdict, x + 4, yy, 11.5, cmp.better ? GOOD : BAD, 'left'); yy += 16; }
      } else { tx(c, 'Nothing worn in this slot', x + 4, yy, 11, GOOD, 'left', 'normal'); yy += 15; }
    }
    return yy;
  }

  /* ---------- the list (rows with drag / wheel scrolling and keyboard selection) ---------- */
  function list(c, hit, x, y, w, h, rows, rowH, drawRow, onPick) {
    var total = rows.length * rowH, maxS = Math.max(0, total - h);
    if (M.follow && rows.length) { var top = M.sel * rowH; if (top < M.scroll) M.scroll = top; if (top + rowH > M.scroll + h) M.scroll = top + rowH - h; M.follow = false; }
    M.scroll = Math.max(0, Math.min(maxS, M.scroll || 0));
    rr(c, x, y, w, h, 6); c.fillStyle = 'rgba(0,0,0,0.32)'; c.fill();
    c.save(); rr(c, x, y, w, h, 6); c.clip();
    var first = Math.floor(M.scroll / rowH), i;
    for (i = first; i < rows.length && i * rowH - M.scroll < h; i++) drawRow(rows[i], i, x + 4, y + i * rowH - M.scroll, w - 8, rowH);
    c.restore();
    if (maxS > 0) { var bh = Math.max(24, h * h / total), by = y + (h - bh) * (M.scroll / maxS); rr(c, x + w - 4, by, 3, bh, 1.5); c.fillStyle = 'rgba(232,200,120,0.5)'; c.fill(); }
    if (!rows.length) tx(c, M.emptyText || 'Nothing here.', x + w / 2, y + 28, 12, DIM, 'center', 'italic');
    // one hit for the whole list: a press picks the row under it, a drag scrolls
    hit(x, y, w, h, function (px, py) {
      var now = Date.now(), D = M.drag;
      if (!D || now - D.last > 350) { M.drag = { y0: py, s0: M.scroll, last: now, moved: false }; var r = Math.floor((py - y + M.scroll) / rowH); if (r >= 0 && r < rows.length) onPick(r); return; }
      D.last = now; if (Math.abs(py - D.y0) > 6) D.moved = true; if (D.moved) M.scroll = Math.max(0, Math.min(maxS, D.s0 - (py - D.y0)));
    }, true);
  }
  function rowBase(c, x, y, w, h, on) {
    rr(c, x, y + 2, w, h - 4, 5); c.fillStyle = on ? 'rgba(232,180,90,0.2)' : 'rgba(255,240,210,0.04)'; c.fill();
    if (on) { c.strokeStyle = 'rgba(240,200,120,0.75)'; c.lineWidth = 1.4; c.stroke(); }
  }

  /* ---------- the shops ---------- */
  function shopRows() {
    var s = st(), ctx = econCtx();
    if (M.tab === 'sell') {
      var p = hero(), rows = [];
      s.inventory.forEach(function (it) { if (it) rows.push({ kind: 'sell', item: it }); });
      Object.keys(s.materials || {}).forEach(function (id) { var d = E().materialDef(id); if (d && s.materials[id] > 0) rows.push({ kind: 'sellmat', mat: id, def: d }); });
      rows.sort(function (a, b) { return (b.item ? b.item.value || 0 : 0) - (a.item ? a.item.value || 0 : 0); });
      return rows;
    }
    var stock = E().getStock(s, M.merchant, ctx);
    return stock.entries.filter(function (e) { return e.tab === M.tab; }).map(function (e) { return { kind: 'stock', entry: e }; });
  }
  function drawShop(c, hit, W, H) {
    var m = E().MERCHANTS[M.merchant], pw = Math.min(W - 12, 800), ph = Math.min(H - 12, 480), px = (W - pw) / 2, py = (H - ph) / 2, s = st(), ctx = econCtx();
    frame(c, px, py, pw, ph, false);
    ribbon(c, W / 2, py + 9, Math.min(300, pw - 200), m.name, false);
    goldTag(c, px + 18, py + 24); closeBtn(c, hit, px + pw - 46, py + 9);
    var bx = px + 16, bw = pw - 32, by = py + 46, tabs = m.tabs, tw = Math.min(120, (bw - (tabs.length - 1) * 6) / tabs.length);
    tabs.forEach(function (t, i) { var x = bx + i * (tw + 6); if (CC.LeatherUI && CC.LeatherUI.tab) CC.LeatherUI.tab(c, x, by, tw, 28, M.tab === t[0], false, t[1]); else { rr(c, x, by, tw, 28, 5); c.fillStyle = M.tab === t[0] ? '#7a4a30' : '#3a2318'; c.fill(); tx(c, t[1], x + tw / 2, by + 14, 11, M.tab === t[0] ? GOLD : DIM, 'center'); } hit(x, by, tw, 28, function () { setTab(t[0]); }); });
    var rows = M.rows = shopRows(); if (M.sel >= rows.length) M.sel = Math.max(0, rows.length - 1);
    var cy = by + 36, chh = py + ph - 16 - cy, wide = bw >= 500, lw = wide ? Math.floor(bw * 0.5) : bw, lh = wide ? chh : Math.floor(chh * 0.46);
    var dx = wide ? bx + lw + 10 : bx, dy = wide ? cy : cy + lh + 8, dw = wide ? bw - lw - 10 : bw, dh = wide ? chh : chh - lh - 8;
    M.emptyText = M.tab === 'sell' ? 'Your pack is empty.' : 'Sold out until you grow stronger.';
    list(c, hit, bx, cy, lw, lh, rows, 44, function (r, i, x, y, w, h) {
      rowBase(c, x, y, w, h, i === M.sel);
      var it = r.item || (r.entry && r.entry.item), name, sub, right, rcol = GOLD, ncol = CREAM;
      if (it) { itemIcon(c, it, x + 4, y + 5, 34); name = it.name; ncol = RCOL[it.rarity | 0]; sub = rarityLine(it); }
      else { var gid = r.entry ? (r.entry.kind === 'potion' ? 'p:' + r.entry.potion : r.entry.mat) : r.mat; goodIcon(c, gid, x + 21, y + 22, 30); name = r.entry ? r.entry.name : r.def.name; }
      if (r.kind === 'stock') {
        var e = r.entry, why = E().canBuy(s, e, 1, ctx);
        if (e.kind === 'gear') { if (e.qty < 1) { right = 'Sold'; rcol = DIM; } else if (why === 'level-locked') { right = 'Lv ' + e.item.reqLevel; rcol = BAD; } else right = fmt(e.price) + ' G'; }
        else { sub = e.preview ? 'Coming soon' : 'Owned ' + E().owned(s, e); right = e.preview ? '-' : fmt(e.price) + ' G'; if (e.preview) rcol = DIM; }
      } else if (r.kind === 'sell') { var bad = E().sellable(s, it, ctx.equipment); right = bad ? 'Keep' : fmt(E().sellPriceOf(it)) + ' G'; rcol = bad ? DIM : GOLD; }
      else { sub = 'Owned ' + s.materials[r.mat]; right = r.def.sell + ' G'; }
      fit(c, name, x + 46, y + 15, w - 46 - 64, 12.5, ncol, 'left');
      if (sub) fit(c, sub, x + 46, y + 31, w - 46 - 64, 10.5, DIM, 'left', 'normal');
      tx(c, right, x + w - 8, y + 22, 12, rcol, 'right');
    }, function (i) { if (M.sel !== i) M.qty = 1; M.sel = i; });
    // the selected row in detail, with its button
    rr(c, dx, dy, dw, dh, 6); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fill();
    var r = rows[M.sel]; M.primary = null;
    if (!r) { message(c, bx + 20, py + ph - 30, bw - 40); return; }
    var inner = dx + 10, iw = dw - 20, btnY = dy + dh - 44;
    if (r.kind === 'sell') {
      itemDetail(c, r.item, inner, dy + 10, iw, btnY - 4);
      var why = E().sellable(s, r.item, ctx.equipment), price = E().sellPriceOf(r.item);
      M.primary = why ? null : function () { doSell({ uid: r.item.uid }, 1); };
      button(c, hit, inner, btnY, iw, 36, why ? (why === 'protected' ? 'Cannot be sold (bound)' : E().REASONS[why]) : 'Sell for ' + fmt(price) + ' G', !why, '#a86a2a', M.primary || function () { note(E().REASONS[why] || 'Cannot sell'); }, 13);
      message(c, bx + 20, py + ph - 30, bw - 40); return;
    }
    if (r.kind === 'sellmat') {
      goodIcon(c, r.mat, inner + 27, dy + 37, 44); fit(c, r.def.name, inner + 62, dy + 24, iw - 64, 15, CREAM, 'left'); tx(c, 'Owned ' + s.materials[r.mat], inner + 62, dy + 44, 11.5, DIM, 'left', 'normal');
      var dl = wrap(c, r.def.desc, iw - 8, 11.5); dl.forEach(function (ln, k) { tx(c, ln, inner + 4, dy + 80 + k * 15, 11.5, DIM, 'left', 'normal'); });
      M.primary = function () { doSell({ material: r.mat }, 1); };
      button(c, hit, inner, btnY, iw, 36, 'Sell one for ' + r.def.sell + ' G', true, '#a86a2a', M.primary, 13);
      message(c, bx + 20, py + ph - 30, bw - 40); return;
    }
    var e = r.entry;
    if (e.kind === 'gear') itemDetail(c, e.item, inner, dy + 10, iw, btnY - 4);
    else { // a potion or a cooking / fishing good
      var gid = e.kind === 'potion' ? 'p:' + e.potion : e.mat, d = e.mat && E().materialDef(e.mat);
      goodIcon(c, gid, inner + 27, dy + 37, 44); fit(c, e.name, inner + 62, dy + 24, iw - 64, 15, CREAM, 'left'); tx(c, 'Owned ' + E().owned(s, e) + (d ? '  (carry up to ' + d.stack + ')' : ''), inner + 62, dy + 44, 11.5, DIM, 'left', 'normal');
      var yy = dy + 78; wrap(c, e.desc, iw - 8, 11.5).forEach(function (ln) { tx(c, ln, inner + 4, yy, 11.5, CREAM, 'left', 'normal'); yy += 15; });
      if (d) { yy += 4; wrap(c, e.preview ? 'Not for sale yet: it arrives with ' + (d.tab === 'fishing' ? 'fishing' : 'cooking') + '.' : (d.tab === 'fishing' ? 'Future fishing gear - fishing is coming soon.' : 'Future cooking material - recipes coming soon.'), iw - 8, 11, 'italic').forEach(function (ln) { tx(c, ln, inner + 4, yy, 11, AMBER, 'left', 'italic'); yy += 14; }); }
    }
    var stack = e.kind !== 'gear', maxQ = stack ? Math.max(1, E().maxQty(s, e)) : 1; M.qty = Math.max(1, Math.min(M.qty | 0 || 1, maxQ));
    var bwid = iw;
    if (stack && !e.preview) { // quantity: - n +
      var qx = inner, qy = btnY - 40; bwid = iw;
      button(c, hit, qx, qy, 40, 32, '-', M.qty > 1, null, function () { M.qty = Math.max(1, M.qty - 1); }, 16);
      tx(c, 'x' + M.qty + '  =  ' + fmt(e.price * M.qty) + ' G', qx + iw / 2, qy + 16, 13, GOLD, 'center');
      button(c, hit, qx + iw - 40, qy, 40, 32, '+', M.qty < maxQ, null, function () { M.qty = Math.min(maxQ, M.qty + 1); }, 16);
    }
    var whyB = E().canBuy(s, e, M.qty, ctx);
    M.primary = whyB ? null : function () { doBuy(e, M.qty); };
    button(c, hit, inner, btnY, bwid, 36, whyB ? E().REASONS[whyB] || whyB : 'Buy' + (stack ? ' ' + M.qty : '') + ' for ' + fmt(e.price * M.qty) + ' G', !whyB, '#3f8a4a', M.primary || function () { note(E().REASONS[whyB] || 'Not available'); }, 13);
    message(c, bx + 20, py + ph - 30, bw - 40);
  }
  function doBuy(e, qty) {
    var res = E().buy(st(), M.merchant, e.id, qty, opId('buy'), econCtx());
    if (res.ok) { sfx('coin', 0.5); note(res.itemName ? 'Bought ' + res.itemName + ' - it is in your pack.' : 'Bought ' + qty + ' x ' + e.name + '.'); M.qty = 1; persist(); }
    else note(E().REASONS[res.reason] || 'Could not buy that.');
  }
  function doSell(ref, qty) {
    var p = hero(), res = E().sell(st(), ref, qty, opId('sell'), { equipment: p && p.equipment });
    if (res.ok) { sfx('coin', 0.4); note('Sold for ' + fmt(res.credited) + ' G.'); persist(); } else note(E().REASONS[res.reason] || 'Could not sell that.');
  }

  /* ---------- the Gilded Hollow's slot cabinet ---------- */
  var STRIPS = [['gem', 'coin', 'sword', 'potion', 'shield', 'crown', 'charm', 'coin', 'potion'], ['potion', 'shield', 'coin', 'crown', 'sword', 'gem', 'coin', 'charm', 'sword'], ['charm', 'crown', 'potion', 'coin', 'gem', 'sword', 'shield', 'potion', 'coin']];
  function stakeOf(bet) { return CC.CasinoSlots.stakeFor ? CC.CasinoSlots.stakeFor(bet, (hero() && hero().level) || 1) : bet; } // the gold this tier costs at your level
  function setBet(b) { if (!M || (M.spin && !M.spin.done) || CC.CasinoSlots.BETS.indexOf(b) < 0) return; M.bet = lastBet = b; }
  function rewardText(res, item) {
    var r = res.reward;
    if (r.kind === 'none') return { t: 'No match this time.', col: DIM };
    if (r.kind === 'gold') return { t: 'Three coins! ' + fmt(r.amount) + ' gold back (net +' + fmt(r.amount - (res.stake || res.bet)) + ').', col: GOLD };
    if (r.kind === 'potion') return { t: 'Three vials! ' + r.quantity + ' ' + (r.potion === 'mana' ? 'Mana' : 'Health') + ' Potion' + (r.quantity > 1 ? 's' : '') + '.', col: '#f08a8a' };
    if (item) return { t: (r.kind === 'legendary' ? 'JACKPOT! ' : '') + item.name + ' (' + RANK[item.rarity | 0] + ')', col: RCOL[item.rarity | 0], item: item };
    return { t: 'A prize.', col: CREAM };
  }
  function deliverSlot(reward) { // the award itself: runs inside the spin, before the stake is taken; failing here charges nothing
    var s = st(), p = hero(), L = Lt(), lv = (p && p.level) || 1, cls = p && p.classId, il = E().ilvlForReq(lv), it = null, i;
    if (reward.kind === 'potion') { if (reward.potion === 'mana') s.manaPotions = (s.manaPotions | 0) + reward.quantity; else s.potions = (s.potions | 0) + reward.quantity; return true; }
    if (reward.kind === 'equipment' || reward.kind === 'charm') {
      var rank = RANK.map(function (x) { return x.toLowerCase(); }).indexOf(reward.rarity), slots = reward.kind === 'charm' ? ['charm'] : reward.slotKind === 'weapon' ? ['weapon'] : ['armor', 'helm', 'gloves', 'boots'];
      for (i = 0; i < 40 && !it; i++) { var x = L.makeItem(il, rank, slots[Math.floor(Math.random() * slots.length)], cls, lv); if (x && !x.legendary && x.rarity === rank && L.usableBy(x, cls) && (i > 25 || E().weaponFits(x, cls))) it = x; } // your own weapon family when it can
    } else if (reward.kind === 'legendary') it = SH.makeFortune(lv);
    if (!it || s.inventory.length >= E().PACK_MAX) return { ok: false, reason: 'delivery-failed' };
    s.inventory.push(it); M.won = it; return true;
  }
  function spin() {
    if (!M || M.view !== 'slots' || M.sub || (M.spin && !M.spin.done)) return;
    var s = st(), e = eco(), C = CC.CasinoSlots, bet = M.bet, stake = stakeOf(bet), wallet = { gold: s.gold | 0, ledger: e.casino.ledger, order: e.casino.order };
    M.won = null;
    var res = C.resolveSlotSpin(wallet, bet, opId('spin'), Math.random, { legendaryItemId: FORTUNE_ID, stake: stake,
      preflight: function () { return s.inventory.length < E().PACK_MAX ? true : { ok: false, reason: 'inventory-full' }; }, deliver: deliverSlot });
    if (!res.ok) { note(res.reason === 'insufficient-gold' ? 'Not enough gold for a ' + fmt(stake) + ' gold spin.' : res.reason === 'inventory-full' ? 'Make room in your pack first (a prize needs one free space).' : 'The machine jams. Nothing was taken.'); return; }
    s.gold = wallet.gold; // the stake (and any coin payout) is settled with the prize, before the reels move
    if (M.won && e.casino.ledger[res.operationId]) e.casino.ledger[res.operationId].itemName = M.won.name;
    trim(e.casino, 24); persist();
    var stops = quickSpin ? [180, 260, 340] : C.REEL_STOPS.slice();
    M.spin = { t0: Date.now(), stops: stops, res: res, item: M.won, done: false, ticks: 0, lever: Date.now() };
    sfx('thump', 0.45);
  }
  function drawSlots(c, hit, W, H) {
    var C = CC.CasinoSlots, pw = Math.min(W - 12, 640), ph = Math.min(H - 12, 470), px = (W - pw) / 2, py = (H - ph) / 2, s = st(), t = Date.now() / 1000, now = Date.now();
    frame(c, px, py, pw, ph, true);
    ribbon(c, W / 2, py + 9, Math.min(290, pw - 200), 'THE GILDED HOLLOW', true);
    goldTag(c, px + 18, py + 24); closeBtn(c, hit, px + pw - 46, py + 9);
    if (M.sub === 'odds') { drawOdds(c, hit, px, py, pw, ph); return; }
    if (M.sub === 'inspect' && M.inspect) { drawInspect(c, hit, px, py, pw, ph); return; }
    var bx = px + 18, bw = pw - 36, y = py + 46, sp = M.spin;
    // the exclusive legendary on display
    rr(c, bx, y, bw, 30, 6); c.fillStyle = 'rgba(60,30,6,0.7)'; c.fill(); c.strokeStyle = 'rgba(255,200,90,0.45)'; c.lineWidth = 1; c.stroke();
    drawFortune(c, bx + 22, y + 15, 30, -Math.PI / 2 + 0.25, 0.6);
    fit(c, "Fortune's Edge - only obtainable from the Gilded Hollow slots", bx + 42, y + 15, bw - 42 - 84, 11.5, AMBER, 'left');
    button(c, hit, bx + bw - 78, y + 3, 74, 24, 'Inspect', true, '#a8802a', function () { go('legend'); }, 11);
    y += 38;
    // the cabinet: brass bezel, a lit arch of bulbs, three reels and a lever
    var rh = Math.max(64, Math.min(170, (py + ph - y) - 172)), rw = Math.min(bw - 90, rh * 3.3), rx = px + pw / 2 - rw / 2 - 16, ry = y + 14, spinning = sp && !sp.done;
    var cabX = rx - 16, cabW = rw + 32, g = c.createLinearGradient(cabX, 0, cabX + cabW, 0); g.addColorStop(0, '#6a4a18'); g.addColorStop(0.5, '#e8c070'); g.addColorStop(1, '#6a4a18');
    rr(c, cabX, y, cabW, rh + 28, 12); c.fillStyle = g; c.fill(); c.strokeStyle = '#2a1a06'; c.lineWidth = 1.5; c.stroke();
    for (var b = 0; b < 15; b++) { var bxp = cabX + 10 + b * (cabW - 20) / 14, lit = spinning ? (b + Math.floor(t * 14)) % 3 === 0 : (M.flash && now - M.flash < 1600) ? Math.floor(t * 8) % 2 === 0 : (b + Math.floor(t * 3)) % 5 === 0; c.fillStyle = lit ? '#fff0a8' : '#7a5020'; c.beginPath(); c.arc(bxp, y + 6, lit ? 2.6 : 2, 0, TAU); c.fill(); if (lit) { c.fillStyle = 'rgba(255,220,120,0.25)'; c.beginPath(); c.arc(bxp, y + 6, 6, 0, TAU); c.fill(); } }
    var cw = rw / 3;
    for (var i = 0; i < 3; i++) {
      var x0 = rx + i * cw, rg = c.createLinearGradient(0, ry, 0, ry + rh); rg.addColorStop(0, '#5a4a3a'); rg.addColorStop(0.18, '#f0e6d0'); rg.addColorStop(0.82, '#f0e6d0'); rg.addColorStop(1, '#5a4a3a');
      rr(c, x0 + 3, ry, cw - 6, rh, 5); c.fillStyle = rg; c.fill();
      c.save(); rr(c, x0 + 3, ry, cw - 6, rh, 5); c.clip();
      var el = sp ? now - sp.t0 : 0, stopAt = sp ? sp.stops[i] : 0, sz = Math.min(cw, rh) * 0.62;
      if (sp && !sp.done && el < stopAt) { // spinning: a blur of the strip
        var pos = el / 1000 * 14 + i * 3.3, base = Math.floor(pos), off = pos - base, strip = STRIPS[i];
        for (var k = -1; k <= 1; k++) { c.globalAlpha = 0.55; symbol(c, strip[(base + k + 99) % strip.length], x0 + cw / 2, ry + rh / 2 + (k + off - 0.5) * rh * 0.7, sz * 0.9); }
        c.globalAlpha = 0.25; c.fillStyle = '#fff8e8'; c.fillRect(x0, ry, cw, rh); c.globalAlpha = 1;
      } else {
        var sym = sp ? sp.res.symbols[i] : (M.lastRes ? M.lastRes.symbols[i] : ['potion', 'crown', 'gem'][i]), since = sp ? el - stopAt : 999, bounce = since < 220 ? Math.sin(since / 220 * Math.PI) * rh * 0.06 : 0;
        symbol(c, sym, x0 + cw / 2, ry + rh / 2 + bounce, sz);
        if (sp && !sp.done && since >= 0 && sp.ticks <= i) { sp.ticks = i + 1; sfx('click', 0.55); }
      }
      c.restore();
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x0 + 3, ry, cw - 6, 6); c.fillRect(x0 + 3, ry + rh - 6, cw - 6, 6);
    }
    if (sp && !sp.done && now - sp.t0 >= sp.stops[2] + 260) finishSpin();
    var res = M.lastRes && !spinning ? M.lastRes : null;
    if (res && res.win) { c.save(); c.strokeStyle = res.outcome === 'legendary' ? AMBER : 'rgba(255,220,110,0.9)'; c.lineWidth = 3; c.shadowColor = '#ffd36b'; c.shadowBlur = 8 + 4 * Math.sin(t * 6); c.beginPath(); c.moveTo(rx + 6, ry + rh / 2); c.lineTo(rx + rw - 6, ry + rh / 2); c.stroke(); c.restore(); }
    // the lever: pulled on each spin
    var lx = rx + rw + 26, pull = sp ? Math.max(0, 1 - Math.abs((now - sp.lever) - 160) / 160) : 0, ly = ry + 6 + pull * rh * 0.6;
    c.strokeStyle = '#8a6a2a'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(lx, ry + rh * 0.75); c.lineTo(lx, ly); c.stroke(); c.lineCap = 'butt';
    var kg = c.createRadialGradient(lx - 2, ly - 2, 1, lx, ly, 8); kg.addColorStop(0, '#ff9a8a'); kg.addColorStop(1, '#8a1a10'); c.fillStyle = kg; c.beginPath(); c.arc(lx, ly, 7.5, 0, TAU); c.fill();
    c.fillStyle = '#5a3a10'; c.fillRect(lx - 6, ry + rh * 0.72, 12, 10);
    hit(lx - 16, ry - 4, 32, rh + 10, spin);
    y = ry + rh + 22;
    // the result line
    var rt = res ? rewardText(res, M.lastItem) : { t: spinning ? 'The reels spin...' : 'Pick a stake and pull the lever.', col: DIM };
    fit(c, rt.t, px + pw / 2 - (rt.item ? 40 : 0), y + 8, bw - (rt.item ? 90 : 10), 13, rt.col, 'center');
    if (rt.item) button(c, hit, px + pw - 18 - 80, y - 4, 76, 24, 'Inspect', true, '#a8802a', function () { M.sub = 'inspect'; M.inspect = rt.item; }, 11);
    y += 24;
    // stake, spin, odds, quick spin
    var bets = C.BETS, bwd = Math.min(110, (bw - 16) / 3);
    tx(c, 'Stake', bx, y + 16, 12, DIM, 'left');
    bets.forEach(function (bt, j) { var x = px + pw / 2 - (bwd * 3 + 12) / 2 + j * (bwd + 6) + 20; button(c, hit, x, y, bwd, 32, fmt(stakeOf(bt)) + ' gold', !spinning, M.bet === bt ? '#d8a030' : null, function () { setBet(bt); }, 13); if (M.bet === bt) { c.strokeStyle = AMBER; c.lineWidth = 2; rr(c, x - 1, y - 1, bwd + 2, 34, 7); c.stroke(); } });
    y += 40;
    var stk = stakeOf(M.bet), can = !spinning && (s.gold | 0) >= stk && s.inventory.length < E().PACK_MAX, sw = Math.min(250, bw * 0.46);
    var label = spinning ? 'Spinning...' : (s.gold | 0) < stk ? 'Not enough gold' : s.inventory.length >= E().PACK_MAX ? 'Pack full' : 'SPIN - ' + fmt(stk) + ' GOLD';
    button(c, hit, px + pw / 2 - sw / 2, y, sw, 42, label, can, '#b8302a', can ? spin : function () { if (!spinning) note(s.inventory.length >= E().PACK_MAX ? 'Make room in your pack first (a prize needs one free space).' : 'Not enough gold.'); }, 15);
    var ow = Math.min(120, (bw - sw) / 2 - 12);
    button(c, hit, bx, y + 5, ow, 32, 'Odds & rewards', true, null, function () { if (!spinning) M.sub = 'odds'; }, 11);
    button(c, hit, bx + bw - ow, y + 5, ow, 32, 'Quick spin: ' + (quickSpin ? 'on' : 'off'), true, quickSpin ? '#3f8a4a' : null, function () { quickSpin = !quickSpin; try { root.localStorage.setItem('emberdeep-quickspin', quickSpin ? '1' : '0'); } catch (e) { /* optional */ } }, 11);
    message(c, bx + 20, py + ph - 26, bw - 40);
  }
  function finishSpin() {
    var sp = M.spin; if (!sp || sp.done) return; sp.done = true;
    M.lastRes = sp.res; M.lastItem = sp.item;
    var o = sp.res.outcome;
    if (o === 'legendary') { sfx('chest', 0.6); sfx('bell', 0.5); M.flash = Date.now(); }
    else if (sp.res.win) { sfx('coin', 0.6); M.flash = Date.now(); }
  }
  function drawOdds(c, hit, px, py, pw, ph) {
    var C = CC.CasinoSlots, P = C.getPaytable(), bx = px + 18, bw = pw - 36, y = py + 48;
    tx(c, 'Odds for one spin (no hidden adjustments, no pity system)', px + pw / 2, y + 6, 12, CREAM, 'center'); y += 20;
    fit(c, 'Stakes grow with your level, because prizes are made at your level. The cost is always on the button.', px + pw / 2, y + 2, bw, 10.5, DIM, 'center', 'normal'); y += 16;
    var bwd = Math.min(100, (bw - 12) / 3);
    C.BETS.forEach(function (bt, j) { var x = px + pw / 2 - (bwd * 3 + 12) / 2 + j * (bwd + 6); button(c, hit, x, y, bwd, 28, fmt(stakeOf(bt)) + ' gold', true, M.bet === bt ? '#d8a030' : null, function () { setBet(bt); }, 12); }); y += 36;
    var rows = P.rows[M.bet], rowH = Math.max(18, Math.min(24, (py + ph - y - 118) / rows.length));
    rows.forEach(function (r) {
      for (var k = 0; k < 3; k++) symbol(c, r.symbols[k], bx + 12 + k * (rowH + 2), y + rowH / 2, rowH * 0.95);
      fit(c, r.label, bx + 18 + 3 * (rowH + 2), y + rowH / 2, bw - 90 - 3 * (rowH + 2), 11.5, r.outcome === 'legendary' ? AMBER : CREAM, 'left', 'normal');
      tx(c, (r.bp / 100).toFixed(r.bp % 100 ? (r.bp % 10 ? 2 : 1) : 0) + '%', bx + bw - 6, y + rowH / 2, 12, GOLD, 'right');
      y += rowH;
    });
    y += 6;
    var notes = [P.payout.gold, P.payout.potion, P.payout.gear, P.payout.charm, 'Rare and epic prizes are weapons or armor at your level; prizes need one free pack space.', 'Three different symbols (crowns included) pay nothing. Fortune\'s Edge is bound to you and can be won again.'];
    notes.forEach(function (n) { wrap(c, n, bw - 8, 10.5).forEach(function (ln) { if (y < py + ph - 52) { tx(c, ln, bx + 4, y + 6, 10.5, DIM, 'left', 'normal'); y += 13; } }); });
    button(c, hit, px + pw / 2 - 70, py + ph - 46, 140, 32, 'Back', true, null, function () { M.sub = null; }, 13);
  }
  function drawInspect(c, hit, px, py, pw, ph) {
    var it = M.inspect, bw = Math.min(pw - 60, 420), bx = px + pw / 2 - bw / 2;
    rr(c, bx - 8, py + 46, bw + 16, ph - 100, 8); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill();
    itemDetail(c, it, bx, py + 56, bw, py + ph - 60);
    button(c, hit, px + pw / 2 - 70, py + ph - 46, 140, 32, 'Back', true, null, function () { M.sub = null; M.inspect = null; }, 13);
  }

  /* ---------- Fortune's Edge, in its case ---------- */
  function drawLegend(c, hit, W, H) {
    var pw = Math.min(W - 12, 640), ph = Math.min(H - 12, 440), px = (W - pw) / 2, py = (H - ph) / 2, it = M.preview, C = CC.CasinoSlots;
    frame(c, px, py, pw, ph, true); ribbon(c, W / 2, py + 9, Math.min(260, pw - 200), "FORTUNE'S EDGE", true); goldTag(c, px + 18, py + 24); closeBtn(c, hit, px + pw - 46, py + 9);
    var wide = pw >= 520, cw = wide ? Math.min(220, pw * 0.36) : pw - 36, ch = wide ? ph - 100 : Math.min(150, ph * 0.32), cx = px + 18, cy = py + 48;
    // the glass case
    var g = c.createLinearGradient(0, cy, 0, cy + ch); g.addColorStop(0, '#1a0c06'); g.addColorStop(1, '#3a1e0a'); rr(c, cx, cy, cw, ch, 8); c.fillStyle = g; c.fill();
    c.strokeStyle = '#c8a050'; c.lineWidth = 2; c.stroke(); c.fillStyle = 'rgba(200,230,255,0.06)'; c.fillRect(cx + 6, cy + 6, cw * 0.3, ch - 12);
    drawFortune(c, cx + cw / 2, cy + ch / 2, Math.min(cw, ch) * 0.86, wide ? -Math.PI / 2 + 0.35 : -0.2, 1);
    var dx = wide ? cx + cw + 16 : cx, dy = wide ? cy : cy + ch + 10, dw = wide ? px + pw - 18 - dx : cw, maxY = py + ph - 54;
    var y = itemDetail(c, it, dx, dy, dw, maxY - 78);
    tx(c, '(an example roll at your level: the stats are rolled when you win it)', dx + 4, y + 2, 10, DIM, 'left', 'italic'); y += 14;
    var lines = [['Only obtainable from the Gilded Hollow slots.', AMBER], ['Any class can wield it (a sword). It is made at your level when won.', CREAM], ['Bound to the winner: it cannot be sold or sacrificed at the Crucible.', DIM],
      ['Jackpot (three sigils): ' + C.BETS.map(function (b) { return (C.PAYTABLE.odds[b][7] / 100) + '%'; }).join(' / ') + ' at the ' + C.BETS.map(function (b) { return fmt(stakeOf(b)); }).join(' / ') + ' gold stakes. Each win gives another copy.', DIM]];
    lines.forEach(function (l) { wrap(c, l[0], dw - 8, 11).forEach(function (ln) { if (y < maxY) { tx(c, ln, dx + 4, y + 4, 11, l[1], 'left', l[1] === AMBER ? 'bold' : 'normal'); y += 14; } }); });
    button(c, hit, px + pw / 2 - 70, py + ph - 46, 140, 32, 'Back', true, null, SH.back, 13);
  }

  /* ---------- the Crucible of Fate ---------- */
  var FORGE_CFG = { minInputs: 3, maxInputs: 10, maxOutputRank: 3, minLevel: 1, maxLevel: 99, exclusiveIds: [FORTUNE_ID], fee: 0 };
  function forgeCtx() { var s = st(), p = hero(), e = eco(); return { inventory: s.inventory, equipment: (p && p.equipment) || {}, reforgeLedger: e.reforge.ledger, reforgeOrder: e.reforge.order }; }
  var WEAPON_PL = { sword: 'Swords', axe: 'Axes', dagger: 'Daggers', staff: 'Staves', wand: 'Wands', bow: 'Bows', mace: 'Maces', spear: 'Spears' };
  var ONE = { Swords: 'sword', Axes: 'axe', Daggers: 'dagger', Staves: 'staff', Wands: 'wand', Bows: 'bow', Maces: 'mace', Spears: 'spear', 'Chest armor': 'chest armor', Helms: 'helm', Gloves: 'pair of gloves', Boots: 'pair of boots', Rings: 'ring', Amulets: 'amulet', Trinkets: 'trinket', Charms: 'charm' };
  function groupLabel(g) { if (!g) return ''; if (g.indexOf('weapon:') === 0) return WEAPON_PL[g.slice(7)] || g.slice(7); return GROUP_NAME[g] || g; }
  function groupOne(g) { var l = groupLabel(g); return ONE[l] || l.toLowerCase(); }
  function forgeGen(spec) { // the item generator, forced to the sampled tier, the group and the planned level
    var L = Lt(), p = hero(), cls = p && p.classId, lv = (p && p.level) || 1, RF = CC.Reforge;
    for (var i = 0; i < 90; i++) { var it = L.makeItem(spec.ilvl, spec.rank, spec.slot, i < 45 ? cls : null, lv); if (it && !it.legendary && !it.casinoExclusive && it.rarity === spec.rank && RF.groupOf(it) === spec.group) return it; }
    return null;
  }
  function togglePick(uid) {
    var RF = CC.Reforge, i = M.pick.indexOf(uid);
    if (i >= 0) { M.pick.splice(i, 1); return; }
    var ok = RF.canSelect(forgeCtx(), uid, M.pick, FORGE_CFG);
    if (ok.ok) M.pick.push(uid); else note(ok.reason === 'mixed-group' ? 'The Crucible takes only one kind at a time (' + groupLabel(RF.groupOf(findUid(M.pick[0]))) + ').' : REASON_FORGE[ok.reason] ? REASON_FORGE[ok.reason] + ': that item cannot go in.' : 'That cannot go in.');
  }
  function findUid(uid) { var inv = st().inventory; for (var i = 0; i < inv.length; i++) if (inv[i] && inv[i].uid === uid) return inv[i]; return null; }
  function drawReforge(c, hit, W, H) {
    var RF = CC.Reforge, pw = Math.min(W - 12, 820), ph = Math.min(H - 12, 480), px = (W - pw) / 2, py = (H - ph) / 2, s = st(), ctx = forgeCtx(), now = Date.now(), t = now / 1000;
    frame(c, px, py, pw, ph, true); ribbon(c, W / 2, py + 9, Math.min(300, pw - 200), 'THE CRUCIBLE OF FATE', true); goldTag(c, px + 18, py + 24); closeBtn(c, hit, px + pw - 46, py + 9);
    M.pick = M.pick.filter(function (u) { return !!findUid(u); });
    if (M.sub === 'result' && M.result) { drawForgeResult(c, hit, px, py, pw, ph); return; }
    var bx = px + 16, bw = pw - 32, by = py + 46, bh = py + ph - 14 - by, lw = Math.floor(bw * 0.54), rx = bx + lw + 10, rw = bw - lw - 10;
    // the altar: a rune circle with a socket for each sacrifice
    var aH = Math.min(bh * 0.56, lw * 0.62), ax = bx + lw / 2, ay = by + aH / 2 + 4, R = Math.min(lw * 0.36, aH * 0.42), forging = M.sub === 'forging', fe = forging ? (now - M.forgeT) / 1600 : 0;
    var ag = c.createRadialGradient(ax, ay, 2, ax, ay, R * 1.25); ag.addColorStop(0, forging ? 'rgba(255,190,90,' + (0.35 + 0.4 * Math.sin(fe * 9)) + ')' : 'rgba(150,80,200,0.22)'); ag.addColorStop(1, 'rgba(20,6,10,0)'); c.fillStyle = ag; c.fillRect(ax - R * 1.3, ay - R * 1.3, R * 2.6, R * 2.6);
    c.strokeStyle = 'rgba(232,190,110,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(ax, ay, R, 0, TAU); c.stroke(); c.beginPath(); c.arc(ax, ay, R * 0.55, 0, TAU); c.stroke();
    for (var k = 0; k < 12; k++) { var a = k * TAU / 12 + t * 0.2; c.fillStyle = 'rgba(255,207,90,' + (0.4 + 0.4 * Math.sin(t * 2 + k)) + ')'; c.save(); c.translate(ax + Math.cos(a) * R * 0.78, ay + Math.sin(a) * R * 0.78); c.rotate(a); c.fillRect(-3, -1, 6, 2); c.fillRect(-1, -3, 2, 6); c.restore(); }
    var picks = forging ? M.forgeIn : M.pick.map(findUid), nS = forging ? picks.length : Math.min(10, Math.max(3, picks.length + 1)), ss = Math.max(26, Math.min(42, R * 0.5));
    for (var i = 0; i < nS; i++) {
      var an = -Math.PI / 2 + i * TAU / nS, k2 = forging ? Math.min(1, fe * 1.4) : 0, sx = ax + Math.cos(an) * R * (1 - k2), sy = ay + Math.sin(an) * R * (1 - k2), it = picks[i];
      if (!forging) { rr(c, sx - ss / 2 - 2, sy - ss / 2 - 2, ss + 4, ss + 4, 6); c.fillStyle = it ? 'rgba(30,14,8,0.9)' : 'rgba(30,14,8,0.6)'; c.fill(); c.strokeStyle = it ? (RCOL[it.rarity] || GOLD) : 'rgba(232,200,120,0.4)'; c.lineWidth = 1.5; c.stroke(); }
      if (it) { c.save(); c.globalAlpha = forging ? Math.max(0, 1 - fe * 1.3) : 1; itemIcon(c, it, sx - ss / 2, sy - ss / 2, ss); c.restore(); if (!forging) (function (u) { hit(sx - ss / 2, sy - ss / 2, ss, ss, function () { togglePick(u); }); })(it.uid); }
      else if (!forging) tx(c, '+', sx, sy, 18, 'rgba(232,200,120,0.5)', 'center');
    }
    var q = M.pick.length >= 3 && !forging ? RF.getReforgeQuote(ctx, M.pick, FORGE_CFG) : null;
    if (forging) { if (fe > 0.55) { c.save(); c.globalAlpha = Math.min(1, (fe - 0.55) * 3); itemIcon(c, M.result.output, ax - 26, ay - 26 - (fe - 0.55) * 20, 52); c.restore(); } if (fe >= 1) { M.sub = 'result'; sfx('bell', 0.4); } }
    else if (M.pick.length) { tx(c, '?', ax, ay, 26, 'rgba(232,200,120,0.55)', 'center'); }
    else { wrap(c, 'Choose three or more pieces of the same kind', R * 1.0, 10.5, 'italic').forEach(function (ln, j, arr) { tx(c, ln, ax, ay + (j - (arr.length - 1) / 2) * 13, 10.5, DIM, 'center', 'italic'); }); }
    // the quote: what goes in, what can come out
    var qy = by + aH + 8, qh = py + ph - 14 - qy - 44;
    rr(c, bx, qy, lw, qh, 6); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fill();
    var yy = qy + 12;
    if (!M.pick.length) { wrap(c, 'Sacrifice 3 to 10 unworn items of one kind (three swords make a sword, three helms a helm). Rarity can be mixed. You get one new item of that kind: often the same tier, sometimes better, sometimes worse. Nothing is used up until you confirm.', lw - 16, 11).forEach(function (ln) { if (yy < qy + qh - 6) { tx(c, ln, bx + 8, yy, 11, DIM, 'left', 'normal'); yy += 14; } }); }
    else if (!q || !q.ok) { tx(c, groupLabel(RF.groupOf(findUid(M.pick[0]))) + ': ' + M.pick.length + ' of at least 3 chosen', bx + 8, yy, 12, CREAM, 'left'); }
    else {
      var reqL = Math.max(1, Math.ceil(q.outputLevel * 0.8)), pl = (hero() && hero().level) || 1;
      fit(c, groupLabel(q.group) + ' - ' + q.n + ' items - result item level ' + q.outputLevel + ' (wear at ' + reqL + ')', bx + 8, yy, lw - 16, 12, reqL > pl ? AMBER : CREAM, 'left'); yy += 18;
      q.outcomes.forEach(function (o) {
        var lab = o.rel === 'higher' ? 'Better tier' : o.rel === 'lower' ? 'Lower tier' : 'Same tier, new roll';
        tx(c, o.rankName, bx + 12, yy, 12, RCOL[o.rank], 'left'); tx(c, '(' + lab + ')', bx + 92, yy, 11, DIM, 'left', 'normal'); tx(c, (o.bp / 100).toFixed(o.bp % 100 ? 2 : 0) + '%', bx + lw - 10, yy, 12.5, GOLD, 'right'); yy += 16;
      });
      if (q.outcomes.length === 1 || !q.outcomes.some(function (o) { return o.rel === 'higher'; })) { tx(c, 'Epic is the Crucible\'s highest tier: only a fresh roll.', bx + 8, yy, 10.5, DIM, 'left', 'italic'); yy += 13; }
      q.warnings.forEach(function (w) { if (yy < qy + qh - 4) { fit(c, w, bx + 8, yy, lw - 16, 10.5, AMBER, 'left', 'normal'); yy += 13; } });
      if (reqL > pl && yy < qy + qh - 4) { fit(c, 'The result needs level ' + reqL + ' to wear.', bx + 8, yy, lw - 16, 10.5, AMBER, 'left', 'normal'); }
    }
    var ready = q && q.ok && !forging;
    M.primary = ready ? function () { M.sub = 'confirm'; } : null;
    button(c, hit, bx, py + ph - 52, 90, 36, 'Clear', M.pick.length > 0 && !forging, null, function () { if (!forging) M.pick = []; }, 12);
    button(c, hit, bx + 98, py + ph - 52, lw - 98, 36, ready ? 'Reforge ' + q.n + ' items' : M.pick.length < 3 ? 'Choose ' + (3 - M.pick.length) + ' more' : 'Cannot reforge', !!ready, '#8a3aa8', ready ? M.primary : function () { if (q && !q.ok) note('The Crucible refuses: ' + q.reason); }, 13);
    // your pack, the eligible pieces first
    var first = M.pick.length ? findUid(M.pick[0]) : null, grp = first && RF.groupOf(first);
    var rows = M.rows = s.inventory.filter(function (it) { return it && RF.groupOf(it); }).map(function (it) {
      var chosen = M.pick.indexOf(it.uid) >= 0, ok = chosen ? { ok: true } : RF.canSelect(ctx, it.uid, M.pick, FORGE_CFG); return { item: it, chosen: chosen, ok: ok.ok, reason: ok.reason };
    }).sort(function (a, b) { return (b.chosen - a.chosen) || (b.ok - a.ok) || ((RF.groupOf(a.item) < RF.groupOf(b.item)) ? -1 : RF.groupOf(a.item) > RF.groupOf(b.item) ? 1 : 0) || (a.item.rarity - b.item.rarity); });
    tx(c, grp ? 'Your pack: ' + groupLabel(grp) : 'Your pack (unworn gear)', rx + 4, by + 8, 11.5, DIM, 'left');
    M.emptyText = 'No unworn gear in your pack.';
    list(c, hit, rx, by + 18, rw, bh - 18, rows, 42, function (r, i, x, y, w, h) {
      rowBase(c, x, y, w, h, r.chosen); if (!r.ok && !r.chosen) { c.save(); c.globalAlpha = 0.45; }
      itemIcon(c, r.item, x + 4, y + 5, 32); fit(c, r.item.name, x + 42, y + 14, w - 42 - 58, 12, RCOL[r.item.rarity | 0], 'left'); fit(c, rarityLine(r.item), x + 42, y + 30, w - 42 - 58, 10.5, DIM, 'left', 'normal');
      if (!r.ok && !r.chosen) c.restore();
      var tag = r.chosen ? 'In' : r.ok ? '' : r.reason === 'mixed-group' ? 'Other kind' : (REASON_FORGE[r.reason] || '');
      if (tag) tx(c, tag, x + w - 6, y + 21, 10.5, r.chosen ? GOOD : DIM, 'right');
    }, function (i) { if (!forging && rows[i]) togglePick(rows[i].item.uid); });
    if (M.sub === 'confirm' && q && q.ok) drawForgeConfirm(c, hit, px, py, pw, ph, q);
    message(c, bx + 20, py + ph - 70, bw - 40);
  }
  function drawForgeConfirm(c, hit, px, py, pw, ph, q) {
    c.fillStyle = 'rgba(6,2,4,0.75)'; c.fillRect(px, py, pw, ph); hit(px, py, pw, ph, function () {});
    var w = Math.min(pw - 40, 440), h = Math.min(ph - 40, 300), x = px + pw / 2 - w / 2, y = py + ph / 2 - h / 2;
    frame(c, x, y, w, h, true);
    tx(c, 'Sacrifice ' + q.n + ' items?', x + w / 2, y + 26, 15, CREAM, 'center');
    var yy = y + 48, names = q.inputs.map(function (i) { var it = findUid(i.uid); return it ? it.name + ' (' + i.rankName + ')' : '?'; });
    wrap(c, names.join(', '), w - 36, 11).forEach(function (ln) { if (yy < y + h - 120) { tx(c, ln, x + 18, yy, 11, DIM, 'left', 'normal'); yy += 14; } });
    yy += 6; tx(c, 'They are destroyed. One new ' + groupOne(q.group) + ' is forged:', x + 18, yy, 11.5, CREAM, 'left', 'normal'); yy += 16;
    fit(c, q.outcomes.map(function (o) { return o.rankName + ' ' + (o.bp / 100).toFixed(o.bp % 100 ? 2 : 0) + '%'; }).join('  -  '), x + w / 2, yy, w - 36, 12, GOLD, 'center'); yy += 18;
    if (q.highestRank >= 2) { wrap(c, 'Careful: rare or better pieces are going in, and the result can be worse.', w - 36, 11, 'bold').forEach(function (ln) { tx(c, ln, x + w / 2, yy, 11, AMBER, 'center'); yy += 14; }); }
    button(c, hit, x + 18, y + h - 52, (w - 46) / 2, 36, 'Cancel', true, null, function () { M.sub = null; }, 13);
    button(c, hit, x + w / 2 + 5, y + h - 52, (w - 46) / 2, 36, 'Reforge', true, '#b8302a', function () { doForge(q); }, 13);
  }
  function doForge(q) {
    var RF = CC.Reforge, ctx = forgeCtx(), ins = M.pick.map(findUid).filter(Boolean).map(function (it) { return JSON.parse(JSON.stringify(it)); });
    var res = RF.resolveReforge(ctx, M.pick.slice(), q.version, opId('forge'), Math.random, forgeGen, { cfg: FORGE_CFG });
    if (!res.ok) { M.sub = null; note(res.reason === 'stale-quote' ? 'Your pack changed - check the offer again.' : res.reason === 'generator-mismatch' ? 'The Crucible could not shape that. Nothing was lost.' : 'The Crucible refuses (' + res.reason + '). Nothing was lost.'); return; }
    Lt().hydrate(res.output); trim(eco().reforge, 24); persist();
    var best = ins.slice().sort(function (a, b) { return b.rarity - a.rarity || (Lt().compare(b, null).score - Lt().compare(a, null).score); })[0];
    M.result = { output: res.output, label: res.label, best: best }; M.forgeIn = ins; M.forgeT = Date.now(); M.sub = 'forging'; M.pick = [];
    sfx('magic', 0.5); sfx('crackle', 0.4);
  }
  function drawForgeResult(c, hit, px, py, pw, ph) {
    var R = M.result, it = R.output, w = Math.min(pw - 40, 460), x = px + pw / 2 - w / 2, y = py + 48, t = Date.now() / 1000;
    var LBL = { upgraded: ['Upgraded!', GOOD], 'higher-tier-weaker-stats': ['A higher tier, but weaker stats than your best sacrifice', AMBER], 'same-tier': ['Same tier, freshly rolled', CREAM], 'lower-tier': ['A lower tier this time', BAD] }[R.label] || ['Forged', CREAM];
    var g = c.createRadialGradient(x + w / 2, y + 40, 2, x + w / 2, y + 40, 120); g.addColorStop(0, 'rgba(255,200,110,' + (0.2 + 0.08 * Math.sin(t * 3)) + ')'); g.addColorStop(1, 'rgba(255,200,110,0)'); c.fillStyle = g; c.fillRect(x, y - 20, w, 160);
    fit(c, LBL[0], x + w / 2, y + 6, w, 15, LBL[1], 'center');
    var yy = itemDetail(c, it, x, y + 22, w, py + ph - 90);
    if (R.best) {
      var vs = Lt().compare(it, R.best), by2 = Math.min(yy + 4, py + ph - 86);
      fit(c, 'Best sacrifice: ' + R.best.name + ' (' + RANK[R.best.rarity] + ')', x + 4, by2, w - 8, 11, DIM, 'left', 'normal');
      fit(c, vs.better ? 'Its stats beat your best sacrifice.' : 'Its stats are weaker than your best sacrifice.', x + 4, by2 + 15, w - 8, 11.5, vs.better ? GOOD : BAD, 'left');
    }
    button(c, hit, px + pw / 2 - 80, py + ph - 52, 160, 36, 'Done', true, '#3f8a4a', function () { M.sub = null; M.result = null; }, 13);
  }

  /* ---------- the shell's draw ---------- */
  SH.draw = function (c, W, H, addHit) {
    if (!M) return;
    var m0 = M;
    function hit(x, y, w, h, fn, drag) { addHit(x, y, w, h, function (a, b) { if (M !== m0 || Date.now() - m0.t0 < 220) return; fn(a, b); }, drag); } // the tap that opened the screen does nothing in it
    c.save();
    c.fillStyle = 'rgba(6,3,2,0.72)'; c.fillRect(0, 0, W, H); addHit(0, 0, W, H, function () {}); // a tap off the panel does nothing (and never reaches the world)
    if (M.view === 'shop') drawShop(c, hit, W, H);
    else if (M.view === 'slots') drawSlots(c, hit, W, H);
    else if (M.view === 'reforge') drawReforge(c, hit, W, H);
    else if (M.view === 'legend') drawLegend(c, hit, W, H);
    c.restore();
  };

  /* ---------- in the casino: the machines, the Crucible (the rune-lit wheel at the centre) and Fortune's Edge in its case on the bar ---------- */
  var CASE = { x: 690, y: 352 }; // picture px: the case stands on the bar's left end
  var SPOTS = [
    { kind: 'slots', x: 1373, y: 386, r: 70, label: 'Slot machine - Play' }, { kind: 'slots', x: 1438, y: 398, r: 70, label: 'Slot machine - Play' }, { kind: 'slots', x: 1521, y: 420, r: 72, label: 'Slot machine - Play' },
    { kind: 'reforge', x: 836, y: 585, r: 78, label: 'The Crucible of Fate - Reforge' },
    { kind: 'legend', x: CASE.x, y: 430, r: 44, label: "Fortune's Edge - Inspect" }
  ];
  SH.SPOTS = SPOTS;
  function sc(room) { return room && room.W ? room.W / 1672 : 0.5; }
  SH.spotAt = function (room, p) {
    if (!room || room.id !== 'casino' || !p) return null;
    var k = sc(room), best = null, bd = Infinity;
    SPOTS.forEach(function (s) { var d = Math.hypot(p.x - s.x * k, p.y - s.y * k); if (d < s.r && d < bd) { bd = d; best = s; } });
    return best ? { spot: best, d: bd } : null;
  };
  SH.useSpot = function (hitSpot) { var s = hitSpot && hitSpot.spot || hitSpot; if (!s) return false; return SH.open(s.kind === 'slots' ? 'slots' : s.kind === 'reforge' ? 'reforge' : 'legend'); };
  SH.promptFor = function (room, p) { var h = SH.spotAt(room, p); return h ? h.spot.label + '  [F]' : null; };
  SH.roomItems = function (ctx, cam, room, t, items) {
    if (!room || room.id !== 'casino') return;
    var k = sc(room), x = CASE.x * k - cam.x, y = CASE.y * k - cam.y, w = 40 * k, h = 58 * k;
    items.push({ y: (CASE.y + 40) * k, fn: function () {
      ctx.save();
      ctx.fillStyle = '#2a1608'; ctx.fillRect(x - w / 2 - 2, y - 3, w + 4, 6); ctx.fillStyle = '#c8a050'; ctx.fillRect(x - w / 2 - 2, y - 3, w + 4, 1.2); // the case's brass base
      ctx.fillStyle = 'rgba(40,20,8,0.85)'; ctx.fillRect(x - w / 2, y - h, w, h - 3);
      drawFortune(ctx, x, y - h / 2 - 1, h * 0.86, -Math.PI / 2 + 0.3, 0.9);
      ctx.fillStyle = 'rgba(210,235,255,0.10)'; ctx.fillRect(x - w / 2, y - h, w * 0.3, h - 3); // the glass
      ctx.strokeStyle = '#c8a050'; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2, y - h, w, h - 3); ctx.fillStyle = '#c8a050'; ctx.fillRect(x - w / 2 - 1, y - h - 2, w + 2, 2);
      ctx.restore();
    } });
  };
  SH.roomLight = function (ctx, cam, room, t) {
    if (!room || room.id !== 'casino') return;
    var k = sc(room), cx = 836 * k - cam.x, cy = 492 * k - cam.y, rx = 104 * k, ry = 40 * k;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 10; i++) { var a = i * TAU / 10 + t * 0.35, px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry, al = 0.35 + 0.3 * Math.sin(t * 2.2 + i * 1.3); ctx.fillStyle = 'rgba(190,120,255,' + al.toFixed(3) + ')'; ctx.fillRect(px - 1.5, py - 0.6, 3, 1.2); ctx.fillRect(px - 0.6, py - 1.5, 1.2, 3); }
    var g = ctx.createRadialGradient(CASE.x * k - cam.x, CASE.y * k - cam.y - 14 * k, 1, CASE.x * k - cam.x, CASE.y * k - cam.y - 14 * k, 34 * k); g.addColorStop(0, 'rgba(255,180,70,' + (0.22 + 0.06 * Math.sin(t * 2)).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,170,40,0)');
    ctx.fillStyle = g; ctx.fillRect(CASE.x * k - cam.x - 40 * k, CASE.y * k - cam.y - 54 * k, 80 * k, 80 * k);
    ctx.restore();
  };
})(typeof window !== 'undefined' ? window : globalThis);
