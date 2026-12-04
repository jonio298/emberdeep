/* CC.BulletinBoard - the town notice board's bounty screen (opened with the action key beside the board by the gates).
 * It only lists and asks: every rule (limits, progress, rewards, saving) lives in CC.Bounties (bounties.js) and is reached through its API
 * list() / accept(id) / abandon(id) / claim(id). Written against that contract alone, so a missing module just shows an empty notice.
 *
 *   open() / close() / isOpen()      show or hide the screen (main.js locks movement and combat while it is up)
 *   draw(ctx, W, H, addHit)          paints it; addHit(x, y, w, h, cb, drag) is optional, otherwise handleClick(x, y) uses the screen's own hit list
 *   handleKey(code) / key(code)      Escape or Backspace closes, arrows / W / S move the list; returns true while open (the screen takes every key)
 *   handleClick(x, y) / wheel(dy) / back()
 * A bounty row reads { id, title, text, target | enemy, count | need, progress | have, reward { gold, xp } | gold / xp, status | active / ready / claimed }. */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, BB = CC.BulletinBoard = {};
  var FONT = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
  var CREAM = '#e6d8bc', GOLD = '#e8c878', DIM = '#a8987c', BAD = '#e8907a', GOOD = '#8ad49a';
  var ROW_H = 78, OPEN_GUARD = 220;
  var M = null, hits = [];

  function rr(c, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function tx(c, s, x, y, px, col, align, weight) { c.font = (weight || 'bold') + ' ' + px + 'px ' + FONT; c.textAlign = align || 'left'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y); }
  function fit(c, s, x, y, maxW, px, col, align, weight) { // shrink the text until it fits, then ellipsis
    var p = px, t = String(s); c.font = (weight || 'bold') + ' ' + p + 'px ' + FONT;
    while (p > 8 && c.measureText(t).width > maxW) { p -= 0.5; c.font = (weight || 'bold') + ' ' + p + 'px ' + FONT; }
    if (c.measureText(t).width > maxW) { while (t.length > 2 && c.measureText(t + '...').width > maxW) t = t.slice(0, -1); t += '...'; }
    tx(c, t, x, y, p, col, align, weight);
  }
  function fmt(n) { return String(Math.floor(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function sfx(n, vol) { try { if (CC.Audio && CC.Audio.fx) CC.Audio.fx(n, { vol: vol || 0.5 }); } catch (e) { /* sound is optional */ } }
  function api() { return CC.Bounties && typeof CC.Bounties.list === 'function' ? CC.Bounties : null; }
  function bounties() { var B = api(), l; try { l = B ? B.list() : []; } catch (e) { l = []; } return Array.isArray(l) ? l.filter(Boolean) : []; }

  /* ---------- reading a bounty row, tolerant of the exact field names ---------- */
  function info(b) {
    var need = Math.max(1, +(b.count != null ? b.count : b.need != null ? b.need : b.goal != null ? b.goal : 1) || 1);
    var have = Math.max(0, +(b.progress != null ? b.progress : b.have != null ? b.have : b.kills != null ? b.kills : 0) || 0);
    var status = String(b.status || b.state || '').toLowerCase();
    var claimed = !!b.claimed || status === 'claimed';
    var ready = !claimed && (!!b.ready || !!b.complete || !!b.completed || status === 'complete' || status === 'completed' || status === 'ready');
    var active = !claimed && !ready && (!!b.active || status === 'active' || status === 'accepted');
    var rw = b.reward && typeof b.reward === 'object' ? b.reward : b;
    var tgt = b.targetName || b.targetLabel || b.target || b.enemy || b.type || 'foes'; if (Array.isArray(tgt)) tgt = tgt.join(' / ');
    var gate = +(b.minLevel || b.level) || 0, hero = CC.state && CC.state.player;
    var locked = !b.active && !ready && !claimed && (!!b.locked || (gate > 0 && (!hero || (+hero.level || 1) < gate)));
    if (ready || claimed) have = Math.max(have, need);
    return { need: need, have: Math.min(have, need), claimed: claimed, ready: ready, active: active, locked: locked, gold: +rw.gold || 0, xp: +rw.xp || 0,
      target: String(tgt).replace(/_/g, ' '), title: String(b.title || b.name || b.id || 'Bounty'), text: String(b.text || b.desc || b.description || '') };
  }

  /* ---------- open / close ---------- */
  BB.isOpen = function () { return !!M; };
  BB.open = function () { M = { sel: 0, scroll: 0, t0: Date.now(), msg: '', msgT: 0 }; hits = []; sfx('click', 0.4); return true; };
  BB.close = function () { M = null; hits = []; };
  BB.back = BB.close;
  BB.wheel = function (dy) { if (M) M.scroll = (M.scroll || 0) + dy * 0.6; };

  function say(text) { if (M) { M.msg = text; M.msgT = Date.now(); } }
  function act(name, b) { // one API call per press; the answer may be false / { ok:false, reason } and is shown rather than assumed
    var B = api(), r; if (!B || typeof B[name] !== 'function') return;
    try { r = B[name](b.id); } catch (e) { r = { ok: false, reason: 'error' }; }
    var bad = r === false || (r && typeof r === 'object' && r.ok === false);
    if (bad) { say(r && r.reason ? String(r.reason).replace(/[-_]/g, ' ') : 'That is not possible right now.'); return; }
    sfx(name === 'claim' ? 'coin' : 'click', 0.45);
    say(name === 'accept' ? 'Bounty accepted.' : name === 'abandon' ? 'Bounty abandoned.' : 'Reward claimed.');
  }

  BB.handleKey = function (code) {
    if (!M) return false;
    if (code === 'Escape' || code === 'Backspace') { BB.close(); return true; }
    var n = bounties().length;
    if (code === 'ArrowDown' || code === 'KeyS') M.sel = Math.min(Math.max(0, n - 1), (M.sel | 0) + 1);
    else if (code === 'ArrowUp' || code === 'KeyW') M.sel = Math.max(0, (M.sel | 0) - 1);
    else if (code === 'Enter' || code === 'Space' || code === 'KeyF') { var b = bounties()[M.sel | 0]; if (b) { var i = info(b); act(i.ready ? 'claim' : i.active ? 'abandon' : 'accept', b); } }
    M.follow = true; return true;
  };
  BB.key = BB.handleKey;
  BB.handleClick = function (x, y) {
    if (!M || Date.now() - M.t0 < OPEN_GUARD) return !!M; // the tap that opened the board does nothing in it
    for (var i = hits.length - 1; i >= 0; i--) { var h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) { h.fn(x, y); return true; } }
    return true; // a tap off the panel never reaches the world
  };

  /* ---------- drawing ---------- */
  function frame(c, x, y, w, h) {
    var LU = CC.LeatherUI; if (LU && LU.frame) { LU.frame(c, x, y, w, h); return; }
    var g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#8a6232'); g.addColorStop(0.5, '#5e3f1e'); g.addColorStop(1, '#3a2510');
    rr(c, x, y, w, h, 12); c.fillStyle = g; c.fill();
    rr(c, x + 7, y + 7, w - 14, h - 14, 8); c.fillStyle = '#6b4a28'; c.fill(); // the board's planks
    for (var py = y + 48; py < y + h - 10; py += 38) { c.strokeStyle = 'rgba(20,10,4,0.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 9, py); c.lineTo(x + w - 9, py); c.stroke(); }
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1.5; rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 12); c.stroke();
  }
  function ribbon(c, cx, y, w, label) {
    if (CC.LeatherUI && CC.LeatherUI.ribbon) { CC.LeatherUI.ribbon(c, cx, y, w, label); return; }
    var h = 30, x = cx - w / 2, g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#f0d68a'); g.addColorStop(1, '#9a7230');
    c.beginPath(); c.moveTo(x + 14, y); c.lineTo(x + w - 14, y); c.lineTo(x + w, y + h / 2); c.lineTo(x + w - 14, y + h); c.lineTo(x + 14, y + h); c.lineTo(x, y + h / 2); c.closePath(); c.fillStyle = g; c.fill(); c.strokeStyle = '#3a2408'; c.lineWidth = 1.5; c.stroke();
    tx(c, label, cx, y + h / 2 + 1, 15, '#2a1404', 'center');
  }
  function button(c, hit, x, y, w, h, label, on, tint, fn) {
    var LU = CC.LeatherUI;
    if (LU && LU.button) LU.button(c, x, y, w, h, label, on, tint, false, 12);
    else { rr(c, x, y, w, h, 6); c.fillStyle = on ? '#5a3a22' : '#2a1a10'; c.fill(); tx(c, label, x + w / 2, y + h / 2, 12, on ? CREAM : '#6f6252', 'center'); }
    if (fn) hit(x, y, w, h, fn);
  }
  function closeBtn(c, hit, x, y) {
    if (CC.LeatherUI && CC.LeatherUI.close) CC.LeatherUI.close(c, x, y, 34, 30, false);
    else { rr(c, x, y, 34, 30, 5); c.fillStyle = '#c8392b'; c.fill(); tx(c, 'X', x + 17, y + 15, 14, '#fff', 'center'); }
    hit(x - 4, y - 4, 42, 38, BB.close);
  }

  BB.draw = function (c, W, H, addHit) {
    if (!M) return;
    var m0 = M; hits = [];
    function hit(x, y, w, h, fn, drag) {
      var cb = function (a, b) { if (M !== m0 || Date.now() - m0.t0 < OPEN_GUARD) return; fn(a, b); };
      hits.push({ x: x, y: y, w: w, h: h, fn: fn }); if (addHit) addHit(x, y, w, h, cb, drag);
    }
    c.fillStyle = 'rgba(6,3,2,0.72)'; c.fillRect(0, 0, W, H); hit(0, 0, W, H, function () {});
    var pw = Math.min(W - 24, 640), ph = Math.min(H - 24, 470), px = (W - pw) / 2, py = (H - ph) / 2;
    frame(c, px, py, pw, ph); hit(px, py, pw, ph, function () {});
    ribbon(c, W / 2, py + 9, Math.min(300, pw - 120), 'BOUNTY BOARD'); closeBtn(c, hit, px + pw - 46, py + 9);

    var list = bounties(), lx = px + 20, ly = py + 52, lw = pw - 40, lh = ph - 52 - 40, i;
    if (!list.length) { // a friendly empty board
      tx(c, api() ? 'No bounties are posted today.' : 'The board is bare for now.', W / 2, py + ph / 2 - 8, 16, CREAM, 'center');
      tx(c, api() ? 'Check back once the town has fresh work.' : 'Nobody has pinned any notices here yet.', W / 2, py + ph / 2 + 16, 12, DIM, 'center', 'normal');
      return;
    }
    var total = list.length * ROW_H, maxScroll = Math.max(0, total - lh);
    if (M.follow) { var top = (M.sel | 0) * ROW_H; if (top < M.scroll) M.scroll = top; else if (top + ROW_H > M.scroll + lh) M.scroll = top + ROW_H - lh; M.follow = false; }
    M.scroll = Math.max(0, Math.min(maxScroll, M.scroll || 0));
    M.sel = Math.max(0, Math.min(list.length - 1, M.sel | 0));
    c.save(); c.beginPath(); c.rect(lx - 4, ly, lw + 8, lh); c.clip();
    for (i = 0; i < list.length; i++) {
      var ry = ly + i * ROW_H - M.scroll; if (ry + ROW_H < ly || ry > ly + lh) continue;
      drawRow(c, hit, list[i], i, lx, ry, lw, ROW_H - 6);
    }
    c.restore();
    if (maxScroll > 0) { var th = Math.max(24, lh * lh / total); rr(c, lx + lw + 6, ly + (lh - th) * (M.scroll / maxScroll), 4, th, 2); c.fillStyle = 'rgba(232,200,120,0.5)'; c.fill(); }
    if (M.msg && Date.now() - M.msgT < 2600) tx(c, M.msg, W / 2, py + ph - 20, 13, GOLD, 'center');
    else tx(c, 'Up / Down choose  -  Enter act  -  Esc close', W / 2, py + ph - 20, 11, DIM, 'center', 'normal');
  };

  function drawRow(c, hit, b, i, x, y, w, h) {
    var d = info(b), sel = i === M.sel, bw = 92, bx = x + w - bw - 10;
    rr(c, x, y, w, h, 7); c.fillStyle = d.claimed ? 'rgba(40,30,20,0.55)' : 'rgba(236,214,168,0.92)'; c.fill(); // a pinned parchment notice
    c.strokeStyle = sel ? '#ffcf5a' : 'rgba(60,36,14,0.6)'; c.lineWidth = sel ? 2 : 1; rr(c, x + 0.5, y + 0.5, w - 1, h - 1, 7); c.stroke();
    c.fillStyle = '#b8302a'; c.beginPath(); c.arc(x + 12, y + 12, 4, 0, Math.PI * 2); c.fill(); // the pin
    var ink = d.claimed ? DIM : '#2a1a0c', tw = bx - x - 34;
    fit(c, d.title, x + 26, y + 14, tw, 15, ink, 'left');
    if (d.text) fit(c, d.text, x + 26, y + 33, tw, 11, d.claimed ? DIM : '#4a3418', 'left', 'normal');
    // progress bar
    var barW = Math.min(150, tw - 120), by = y + h - 17;
    rr(c, x + 26, by - 5, barW, 10, 4); c.fillStyle = 'rgba(40,24,10,0.35)'; c.fill();
    if (d.have > 0) { rr(c, x + 26, by - 5, Math.max(8, barW * d.have / d.need), 10, 4); c.fillStyle = d.ready || d.claimed ? '#4a9a5a' : '#c08a2a'; c.fill(); }
    fit(c, d.have + ' / ' + d.need + ' ' + d.target, x + 34 + barW, by, tw - barW - 12, 11, ink, 'left');
    var rw = []; if (d.gold) rw.push(fmt(d.gold) + ' gold'); if (d.xp) rw.push(fmt(d.xp) + ' xp');
    fit(c, rw.length ? 'Reward: ' + rw.join(', ') : 'Reward: thanks', bx - 8, y + 14, 160, 12, d.claimed ? DIM : '#6a4a10', 'right');
    var by2 = y + h / 2 - 6;
    if (d.claimed) tx(c, 'Claimed', bx + bw / 2, y + h / 2, 12, DIM, 'center');
    else if (d.ready) button(c, hit, bx, by2, bw, 30, 'Claim', true, '#2f7a3a', function () { M.sel = i; act('claim', b); });
    else if (d.active) button(c, hit, bx, by2, bw, 30, 'Abandon', true, '#8a3a2a', function () { M.sel = i; act('abandon', b); });
    else if (d.locked) tx(c, 'Locked', bx + bw / 2, y + h / 2, 12, BAD, 'center');
    else button(c, hit, bx, by2, bw, 30, 'Accept', true, '#b8302a', function () { M.sel = i; act('accept', b); });
    hit(x, y, bx - x - 4, h, function () { M.sel = i; });
  }
})(typeof window !== 'undefined' ? window : globalThis);
