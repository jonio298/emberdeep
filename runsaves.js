/* runsaves.js - Survival run saves: five slots that keep a run (the hero, the minute, the kills, where you stand) so you can come back to it later.
 *   - The HUD's SAVE button (next to a half-size PAUSE) opens the slot list; tap a slot to save into it (a used slot is overwritten).
 *   - Back (the phone's back button / Escape) opens the pause menu; back again asks "Save and Exit?"  Y saves (into this run's slot, else the first empty one,
 *     else the oldest) and leaves for the title screen; N goes back to the pause menu.
 *   - The Survival screen's CONTINUE SAVED RUN lists the slots; tap one to load it (the same map, the hero as you left them, the clock where it was, a fresh crowd).
 *   Solo Plains Survival only (co-op runs cannot be saved). Stored in this browser (localStorage 'emberdeep-runs').
 * API (CC.RunSaves): canSave() slots() save(n) load(n) remove(n) autoSlot() saveAndExit() isOpen() openMenu() askExit() back() key(code) drawOverlay(ctx,W,H,button,exitToTitle) ago(ms)
 */
(function (root) {
  'use strict';
  const CC = root.CC = root.CC || {}, RS = CC.RunSaves = {};
  const KEY = 'emberdeep-runs', N = 5;
  let menu = false, ask = false, note = '', noteUntil = 0, exitFn = null;

  function read() {
    try { const a = JSON.parse(root.localStorage.getItem(KEY)); if (Array.isArray(a)) { while (a.length < N) a.push(null); return a.slice(0, N); } } catch (e) { /* none yet */ }
    return new Array(N).fill(null);
  }
  function write(a) { try { root.localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch (e) { return false; } }
  const E = () => CC.Endless;
  RS.N = N;
  RS.canSave = function () { const e = E(); return !!(e && e.active && e.active() && e.state.role === 'solo' && e.state.mode === 'plains' && CC.state && CC.state.player && CC.state.player.hp > 0 && typeof e.saveRun === 'function'); };
  RS.slots = function () { return read().map((s, i) => ({ n: i + 1, info: s && s.info || null })); };
  RS.save = function (n) {
    if (!(n >= 1 && n <= N) || !RS.canSave()) return false;
    const data = E().saveRun(); if (!data) return false;
    const a = read(), ch = data.character, def = CC.Classes && CC.Classes.DEFS && CC.Classes.DEFS[ch.classId];
    a[n - 1] = { info: { name: ch.charName || (def && def.name) || ch.classId, classId: ch.classId, className: def && def.name || ch.classId, level: ch.player.level, seconds: data.seconds, kills: data.kills, mode: data.mode, savedAt: Date.now() }, data };
    if (!write(a)) { note = 'Could not save (storage is full or blocked)'; noteUntil = Date.now() + 2500; return false; }
    E().state.saveSlot = n; return true;
  };
  RS.load = function (n) {
    const s = read()[n - 1]; if (!s || !s.data || !E()) return false;
    const d = s.data, ok = E().start({ mode: d.mode, classId: d.character.classId, seed: d.seed, resume: d });
    if (ok) E().state.saveSlot = n; return !!ok;
  };
  RS.remove = function (n) { const a = read(); a[n - 1] = null; return write(a); };
  RS.autoSlot = function () { // this run's own slot, else the first empty one, else the oldest
    const a = read(), own = E() && E().state && E().state.saveSlot; if (own >= 1 && own <= N) return own;
    for (let i = 0; i < N; i++) if (!a[i]) return i + 1;
    let best = 1, t = Infinity; for (let i = 0; i < N; i++) { const at = a[i].info && a[i].info.savedAt || 0; if (at < t) { t = at; best = i + 1; } } return best;
  };
  RS.saveAndExit = function () { const n = RS.autoSlot(); return RS.save(n) ? n : 0; };
  RS.isOpen = function () { return menu || ask; };
  RS.isAsking = function () { return ask; };
  RS.openMenu = function () { if (RS.canSave()) { menu = true; ask = false; } };
  RS.askExit = function () { if (RS.canSave()) { ask = true; menu = false; } };
  RS.back = function () { menu = false; ask = false; };
  RS.ago = function (ms) { const m = Math.max(0, Math.floor((Date.now() - ms) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : Math.floor(m / 1440) + ' d ago'; };
  RS.describe = function (info) { return info ? (info.name || info.className) + ' · Lv ' + info.level + ' · ' + (CC.Endless && CC.Endless.formatTime ? CC.Endless.formatTime(info.seconds) : Math.floor(info.seconds / 60) + ' min') + ' · ' + info.kills + ' kills' : 'Empty'; };
  function leave() { RS.back(); if (exitFn) exitFn(); }
  RS.key = function (code) { // Y / N on the "Save and Exit?" question, Escape closes either panel
    if (ask) { if (code === 'KeyY' || code === 'Enter') { const n = RS.saveAndExit(); if (n) leave(); else { note = 'Could not save'; noteUntil = Date.now() + 2500; } return true; } if (code === 'KeyN' || code === 'Escape') { RS.back(); return true; } return true; }
    if (menu) { if (code === 'Escape') { RS.back(); return true; } return true; }
    return false;
  };
  function text(ctx, s, x, y, size, col, align) { ctx.font = 'bold ' + size + 'px Georgia, serif'; ctx.textBaseline = 'middle'; ctx.textAlign = align || 'center'; ctx.fillStyle = col || '#f5e9d4'; ctx.fillText(s, x, y); }
  RS.drawOverlay = function (ctx, W, H, button, exitToTitle) {
    if (!RS.isOpen() || !RS.canSave()) { RS.back(); return false; }
    exitFn = exitToTitle || exitFn;
    ctx.fillStyle = 'rgba(8,4,16,0.92)'; ctx.fillRect(0, 0, W, H);
    if (ask) {
      text(ctx, 'Save and Exit?', W / 2, H / 2 - 56, 24, '#ffe3a2');
      text(ctx, 'Saves this run into slot ' + RS.autoSlot() + ' and returns to the title screen.', W / 2, H / 2 - 26, 12, '#d8cdb6');
      button(W / 2 - 126, H / 2, 120, 44, 'Y  -  Yes', '#466b53', function () { const n = RS.saveAndExit(); if (n) leave(); else { note = 'Could not save'; noteUntil = Date.now() + 2500; } });
      button(W / 2 + 6, H / 2, 120, 44, 'N  -  No', '#6a3030', function () { RS.back(); });
    } else {
      const w = Math.min(W - 24, 360), x = (W - w) / 2, row = Math.min(54, Math.max(40, (H - 150) / 6)), y0 = Math.max(46, H / 2 - row * 3 - 20);
      text(ctx, 'SAVE THIS RUN', W / 2, y0 - 16, 22, '#ffe3a2'); text(ctx, 'Pick a slot (a used slot is overwritten)', W / 2, y0 + 4, 11, '#d8cdb6');
      RS.slots().forEach(function (s, i) {
        const y = y0 + 20 + i * (row + 6); button(x, y, w, row, '', s.info ? '#3d3350' : '#2a2238', function () { if (RS.save(s.n)) { note = 'Saved to slot ' + s.n; noteUntil = Date.now() + 2000; RS.back(); } });
        text(ctx, 'Slot ' + s.n, x + 12, y + row * 0.3, 13, '#ffe3a2', 'left'); text(ctx, s.info ? RS.describe(s.info) : 'Empty', x + 12, y + row * 0.68, 11, s.info ? '#f5e9d4' : '#9d94a8', 'left');
        if (s.info) text(ctx, RS.ago(s.info.savedAt), x + w - 10, y + row * 0.3, 10, '#b9b0c4', 'right');
      });
      button(W / 2 - 60, y0 + 20 + N * (row + 6) + 2, 120, 38, 'Cancel', '#4a3a6a', function () { RS.back(); });
    }
    if (Date.now() < noteUntil) text(ctx, note, W / 2, H - 22, 13, '#ffb0a0');
    return true;
  };
  RS.toast = function () { return Date.now() < noteUntil ? note : ''; };
  RS.flash = function (s) { note = s; noteUntil = Date.now() + 2000; };
})(typeof window !== 'undefined' ? window : globalThis);
