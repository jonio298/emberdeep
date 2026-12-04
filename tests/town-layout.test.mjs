import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot(withPaint) {
  const sandbox = vm.createContext({ console, Date, Math }); sandbox.window = sandbox;
  for (const f of ['dungeon.js', 'realm.js', 'town.js', 'town_interiors.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
  const CC = sandbox.CC, Town = CC.Town; Town.load();
  const saved = new URL('../assets/town/town_layout.json', import.meta.url); if (withPaint && existsSync(saved)) Town.applyLayout(JSON.parse(readFileSync(saved, 'utf8'))); // the painter's saved edits are part of the town
  CC.state = { mode: 'town', area: 'town', bridgeDown: false, player: { x: 0, y: 0, r: 8, hp: 100, maxHp: 100 } }; CC.Dungeon = Town.map;
  return { CC, Town };
}
const R = 8; // the hero's radius

/* a graph over the walk mask's 4 px cells, where a cell is open only if the whole hero body fits there (the same rule the game uses) */
function graph(Town) {
  const G = Town.grid, cs = G.cs, gw = G.gw, gh = G.gh, open = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) open[y * gw + x] = Town.heroOK(x * cs + cs / 2, y * cs + cs / 2, R) ? 1 : 0;
  const cell = (px, py) => [Math.floor(px / cs), Math.floor(py / cs)];
  function bfs(from, to) {
    const q = [from], prev = new Map([[from[1] * gw + from[0], null]]); let head = 0;
    while (head < q.length) { const c = q[head++]; if (to && c[0] === to[0] && c[1] === to[1]) break; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = c[0] + dx, ny = c[1] + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh || !open[ny * gw + nx] || prev.has(ny * gw + nx)) continue; prev.set(ny * gw + nx, c); q.push([nx, ny]); } }
    return prev;
  }
  const near = (px, py) => { const c = cell(px, py); for (let r = 0; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = c[0] + dx, y = c[1] + dy; if (x >= 0 && y >= 0 && x < gw && y < gh && open[y * gw + x]) return [x, y]; } return null; };
  return { open, cell, bfs, near, reach: (from, to) => bfs(near(...from), near(...to)).has(near(...to)[1] * gw + near(...to)[0]) };
}

test('the picture is the town: the approved backdrop exists at its real size and the layout is traced onto it', () => {
  const b = readFileSync(new URL('../assets/town/elderheart.webp', import.meta.url)); assert.equal(b.slice(0, 4).toString(), 'RIFF'); assert.equal(b.slice(8, 12).toString(), 'WEBP');
  const { Town } = boot(); assert.equal(Town.geom.W, 1672); assert.equal(Town.geom.H, 941); assert.equal(Town.map.painted, true);
  assert.equal(Town.walkAt(873, 682), false, 'the campfire is solid'); assert.equal(Town.walkAt(997, 790), false, 'the rune stone is solid'); assert.equal(Town.walkAt(1100, 840), false, 'the notice board is solid');
  assert.equal(Town.walkAt(873, 775), true, 'the arrival point is walkable'); assert.equal(Town.walkAt(5, 5), false, 'the forest is not'); assert.equal(Town.walkAt(-4, 300), false); assert.equal(Town.walkAt(1700, 300), false);
});

test('Elderheart Village: every storefront door can be reached from the plaza and the plaza from every door (both directions)', () => {
  const { Town } = boot(), g = graph(Town), s = Town.geom.SPAWN;
  const names = ['blacksmith', 'goods', 'inn', 'restaurant', 'magic', 'casino', 'apothecary', 'pub']; assert.equal(Town.doors.length, names.length);
  for (const n of names) assert.ok(Town.doors.some(d => d.id === n), n + ' has a door');
  for (const d of Town.doors) {
    assert.ok(Town.heroOK(d.x, d.y, R), d.name + ' door spot fits the hero'); assert.equal(Town.levelAt(d.x, d.y), d.level, d.name + ' is on its floor');
    assert.ok(g.reach([s.x, s.y], [d.x, d.y]), d.name + ' is reachable from the plaza'); assert.ok(g.reach([d.x, d.y], [s.x, s.y]), d.name + ' has a way back to the plaza');
  }
  for (const a of Town.layout.anchors) if (a.floorId !== 'root-cellar' && a.id !== 'cellar:entrance') assert.ok(g.reach([s.x, s.y], [a.x, a.y]), 'anchor ' + a.id + ' is reachable');
  assert.ok(Town.layout.transitions.every(t => t.returnRoute && t.returnRoute.length === 2), 'every stair and bridge has a return route');
});

test('the Elderheart can be climbed (stairs round the trunk, the branch, the lookout) and left again, and nothing can walk through the trunk', () => {
  const { Town } = boot(), g = graph(Town), s = Town.geom.SPAWN;
  for (const [x, y, lv] of [[860, 420, 1], [935, 340, 2], [1030, 190, 2], [900, 142, 3], [790, 142, 3]]) { assert.ok(Town.heroOK(x, y, R), x + ',' + y + ' fits'); assert.equal(Town.levelAt(x, y), lv, 'level at ' + x + ',' + y); assert.ok(g.reach([s.x, s.y], [x, y]), 'climb to ' + x + ',' + y); assert.ok(g.reach([x, y], [s.x, s.y]), 'and back down'); }
  assert.ok(!Town.doors.some(d => d.x > 740 && d.x < 1000 && d.y < 420), 'no door into the trunk'); assert.equal(Town.landmarks[0].hasInterior, false);
  for (const [x, y] of [[845, 300], [860, 360], [900, 250]]) assert.equal(Town.walkAt(x, y), false, 'the trunk at ' + x + ',' + y + ' is solid');
});

test('the stair network follows the approved layout: one Magic Shop stair from the middle of its deck, none left of the pub, the apothecary stair down the pub\'s right', () => {
  const { Town } = boot(), F = Town.flights, pub = Town.doors.find(d => d.id === 'pub'), magic = Town.doors.find(d => d.id === 'magic');
  assert.equal(pub.level, 0, 'the pub is entered from the plaza');
  const ground = F.filter(f => f.lo === 0 && f.kind === 'stairs').map(f => ({ id: f.id, foot: f.pts.slice(0, 2) }));
  const magicStairs = F.filter(f => f.pts.some((v, i) => i % 2 === 0 && Math.abs(v - magic.x) < 60 && f.pts[i + 1] > 480 && f.pts[i + 1] < 520) && f.lo === 0); assert.equal(magicStairs.length, 1, 'exactly one ground stair meets the Magic Shop deck'); assert.equal(magicStairs[0].id, 'magic-plaza');
  const top = magicStairs[0].pts.slice(-2); assert.ok(Math.abs(top[0] - magic.x) < 30, 'it rises from the centre of the Magic Shop front deck');
  assert.equal(ground.filter(g => g.foot[0] > 1060 && g.foot[0] < 1158 && g.id !== 'magic-plaza').length, 0, 'no stair on the LEFT of the pub');
  const apo = F.find(f => f.id === 'apothecary-plaza'); assert.ok(apo && apo.lo === 0 && apo.pts[0] > 1200 && apo.pts[apo.pts.length - 2] > 1400, 'the apothecary stair comes down the pub\'s right side');
  const cm = F.find(f => f.id === 'casino-magic'); assert.ok(cm && cm.lo === 1 && cm.hi === 2 && Math.abs(cm.pts[0] - 1322) < 8, 'the Casino\'s right-hand stair lands on the Magic Shop deck');
  assert.ok(F.some(f => f.kind === 'bridge' && f.id === 'restaurant-bridge'), 'the restaurant has its bridge across the water'); assert.ok(F.filter(f => f.id === 'inn-bridge' || f.id === 'casino-bridge').length === 2, 'rope bridges from the Inn and the Casino to the Elderheart');
});

test('a real hero circle walks plaza <-> every door and the summit using the actual collision (no fall-through, no wall-clipping)', () => {
  const { CC, Town } = boot(), g = graph(Town), p = CC.state.player, s = Town.geom.SPAWN, gw = Town.grid.gw, cs = Town.grid.cs;
  Town.assist = false; // the raw collision, without the walk assist steering the hero
  function pathOf(from, to) { const a = g.near(...from), b = g.near(...to), prev = g.bfs(a, b), out = []; let c = b; while (c) { out.unshift(c); c = prev.get(c[1] * gw + c[0]); } return out; }
  function drive(from, to) {
    p.x = from[0]; p.y = from[1];
    const cells = pathOf(from, to);
    for (let k = 1; k < cells.length; k += 1) { const [cx, cy] = cells[k], gx = cx * cs + cs / 2, gy = cy * cs + cs / 2; for (let i = 0; i < 80 && Math.hypot(gx - p.x, gy - p.y) > 3; i++) { const d = Math.hypot(gx - p.x, gy - p.y), step = Math.min(d, 5); Town.map.moveWithCollision(p, (gx - p.x) / d * step, (gy - p.y) / d * step); } assert.ok(Math.hypot(gx - p.x, gy - p.y) <= 6, 'the hero kept to the path at ' + gx + ',' + gy + ' (is at ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ')'); assert.ok(Town.heroOK(p.x, p.y, R), 'the hero stays on the walk mask'); }
    const [ex, ey] = to; for (let i = 0; i < 60 && Math.hypot(ex - p.x, ey - p.y) > 4; i++) { const d = Math.hypot(ex - p.x, ey - p.y); Town.map.moveWithCollision(p, (ex - p.x) / d * Math.min(d, 4), (ey - p.y) / d * Math.min(d, 4)); }
    return [p.x, p.y];
  }
  for (const d of Town.doors) { const there = drive([s.x, s.y], [d.x, d.y]); assert.ok(Math.hypot(there[0] - d.x, there[1] - d.y) < 8, d.name + ': arrived'); assert.equal(Town.levelAt(p.x, p.y), d.level, d.name + ': on its floor'); const back = drive(there, [s.x, s.y]); assert.ok(Math.hypot(back[0] - s.x, back[1] - s.y) < 8, d.name + ': back on the plaza'); }
  const top = drive([s.x, s.y], [900, 142]); assert.equal(Town.levelAt(p.x, p.y), 3, 'on the summit'); drive(top, [s.x, s.y]); assert.equal(Town.levelAt(p.x, p.y), 0);
  p.x = 873; p.y = 760; for (let i = 0; i < 80; i++) Town.map.moveWithCollision(p, 0, -3); assert.ok(p.y > 700, 'the campfire stops the hero (y ' + p.y.toFixed(0) + ')');
  p.x = 100; p.y = 520; for (let i = 0; i < 80; i++) Town.map.moveWithCollision(p, 0, -3); assert.ok(Town.heroOK(p.x, p.y, R) && p.y > 480, 'the deck railing stops the hero');
});

test('walk assist: holding one direction finds the way along winding stairs and bridges, round the campfire, and still stops at a flat wall', () => {
  const { CC, Town } = boot(), p = CC.state.player, step = 92 / 60; // a hero's walking step per frame
  function hold(x, y, mx, my, frames) { p.x = x; p.y = y; const l = Math.hypot(mx, my); for (let f = 0; f < frames; f++) Town.map.moveWithCollision(p, mx / l * step, my / l * step); return [p.x, p.y]; }
  const atSummit = () => Town.levelAt(p.x, p.y) === 3;
  Town.assist = false; hold(895, 592, 0, -1, 1500); assert.ok(!atSummit(), 'without the assist, holding up stalls on the first bend of the Elderheart stairs');
  Town.assist = true; hold(895, 592, 0, -1, 4000); assert.ok(atSummit(), 'holding up from the plaza climbs round the Elderheart to the lookout (at ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ')');
  assert.ok(Town.heroOK(p.x, p.y, R), 'and the hero is on the walk mask');
  hold(790, 140, 0, 1, 1500); assert.equal(Town.levelAt(p.x, p.y), 2, "holding down from the left of the summit goes back down its stair (at " + p.x.toFixed(0) + "," + p.y.toFixed(0) + ")");
  hold(873, 760, 0, -1, 300); assert.ok(p.y < 650 && Town.heroOK(p.x, p.y, R), 'holding up below the campfire walks round it (at ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ')');
  const before = hold(110, 508, 0, -1, 200); hold(before[0], before[1], 0, -1, 200); assert.ok(Math.abs(p.x - before[0]) < 1 && Math.abs(p.y - before[1]) < 1, 'pushing into the flat back of a deck, far from any stair, stays put (no drifting sideways)');
  const blink = { x: 895, y: 592 }; CC.state.player = blink; Town.map.moveWithCollision(blink, 0, -60); CC.state.player = p; assert.ok(Math.abs(blink.x - 895) < 0.01, 'a long jump (a blink) is never steered');
});

test('the south gate: shut until the guard lowers the drawbridge, then the lane leads to the Giant Forest', () => {
  const { CC, Town } = boot(), p = CC.state.player;
  assert.equal(Town.walkAt(870, 925), false, 'shut'); assert.equal(Town.walkAt(870, 880), true);
  CC.state.bridgeDown = true; Town.bridgeAnim = 1; assert.equal(Town.walkAt(870, 925), true, 'open'); assert.ok(Town.heroOK(870, 932, R));
});

test('saves: positions on every floor restore; an invalid or old (Hollowpine) position lands safely on the plaza', () => {
  const { CC, Town } = boot(), p = CC.state.player;
  for (const [x, y, lv] of [[207, 280, 2], [1316, 290, 2], [900, 142, 3], [873, 775, 0], [1215, 498, 1]]) { const r = Town.restore({ version: 2, floorId: Town.floorId(lv), x, y }); assert.equal(r.relocated, false, 'floor ' + lv + ' at ' + x + ',' + y); assert.equal(Town.level, lv); }
  const old = Town.restore({ x: 24 * 32, y: 24 * 32 }); assert.equal(old.relocated, true, 'an old save lands somewhere valid'); assert.equal(Town.isSafePosition(p.x, p.y, Town.level, 8), true); assert.equal(Town.level, 0);
  assert.equal(Town.restore({ version: 2, floorId: 'town-summit', x: 50, y: 400 }).relocated, true, 'a point in the air is not kept'); assert.equal(Town.restore(null).relocated, true);
  assert.equal(Town.isSafePosition(873, 682, 0, 8), false, 'the campfire is solid');
});

test('the painter: obstacle and walkable edits and the foreground (rail) mask survive export and re-import', () => {
  const { Town } = boot(), G = Town.grid, w0 = Town.exportLayout(), FWD = Town.frontW;
  const i = Math.floor(795 / 4) * G.gw + Math.floor(870 / 4); G.walk[i] = 0; G.walk[i + 1] = 0; const j = Math.floor(30 / 4) * G.gw + 10; G.walk[j] = 1; G.lvl[j] = 2; Town.front[100 * FWD + 50] = 1; Town.front[100 * FWD + 51] = 1;
  const out = Town.exportLayout(); assert.ok(out.walk.length >= w0.walk.length + 2 && out.front.some(r => r[0] === 100 && r[1] === 50 && r[2] === 51), 'edits are listed as small runs');
  const again = boot(); again.Town.applyLayout(JSON.parse(JSON.stringify(out))); assert.equal(again.Town.grid.walk[i], 0); assert.equal(again.Town.grid.walk[j], 1); assert.equal(again.Town.grid.lvl[j], 2); assert.equal(again.Town.front[100 * FWD + 51], 1);
  assert.equal(typeof Town.edit, 'function', 'the painter exists (F2 in town)');
});

test('the painter\'s saved layout file (if there is one) loads cleanly over the traced town', () => {
  const file = new URL('../assets/town/town_layout.json', import.meta.url); if (!existsSync(file)) return;
  const j = JSON.parse(readFileSync(file, 'utf8')); assert.equal(j.v, 1); assert.ok(Array.isArray(j.walk) && Array.isArray(j.front));
  const { Town } = boot(true); assert.ok(Town.walkAt(Town.geom.SPAWN.x, Town.geom.SPAWN.y), 'the arrival point is still walkable');
});

test('shop interiors: F at every door walks you in, the keeper can be reached behind the counter, and the doorway walks you back out', () => {
  const { CC, Town } = boot(), p = CC.state.player, I = CC.TownInteriors;
  assert.ok(I, 'town_interiors.js is loaded'); assert.equal(I.ids.length, 8);
  for (const dr of Town.doors) {
    const room = I.room(dr.id); assert.ok(room, dr.id + ' has a room'); if (room.scene) assert.ok(existsSync(new URL('../assets/town/interiors/' + dr.id + '.webp', import.meta.url)), dr.id + ' picture exists'); else { assert.ok(room.props.length >= 2, dr.id + ' is furnished'); assert.ok(room.anims.length >= 2, dr.id + ' is alive (fire, glow, sparkle)'); }
    p.x = dr.x; p.y = dr.y; assert.equal(Town.nearAction(p), true, dr.id + ': the door offers ACTION'); const ox = p.x, oy = p.y;
    Town.interact(); assert.equal(Town.room && Town.room.id, dr.id, 'F walks into ' + dr.id); assert.equal(CC.Dungeon, room.map);
    assert.ok(room.heroOK(p.x, p.y, R), dr.id + ': you arrive on the floor');
    const k = room.npcs[0]; assert.ok(k && k.home === dr.id, dr.id + ' has its keeper inside'); assert.equal(Town.map.npcs.some(n => n.home === dr.id), false, 'the keeper is no longer outside');
    // walk (BFS over 4 px steps) from the doorway to the front of the counter
    const ok = (x, y) => room.heroOK(x, y, R), seen = new Set(), q = [[Math.round(p.x / 4), Math.round(p.y / 4)]]; let found = null;
    while (q.length && !found) { const [cx, cy] = q.shift(); const key = cx + ',' + cy; if (seen.has(key) || !ok(cx * 4, cy * 4)) continue; seen.add(key); if (Math.hypot(cx * 4 - k.x, cy * 4 - k.y) < 70) found = [cx * 4, cy * 4]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) q.push([cx + dx, cy + dy]); }
    assert.ok(found, dr.id + ': the keeper can be reached on foot'); p.x = found[0]; p.y = found[1];
    assert.equal(Town.nearAction(p), true); Town.interact(); assert.ok(Town.dialog && Town.dialog.npc === k, dr.id + ': talking to ' + k.name); Town.interact();
    assert.ok(!room.heroOK(room.W / 2, 30, R), dr.id + ': the back wall is solid'); assert.ok(!room.heroOK(20, room.H - 4, R), dr.id + ': the front wall is solid');
    const s = Town.serialize(); assert.equal(s.x, ox, 'a save inside keeps the spot outside the door');
    // walk out of the doorway
    p.x = room.exit.x; p.y = room.entry.y; for (let n = 0; n < 200 && Town.room; n++) { room.map.moveWithCollision(p, 0, 2); Town.update(0.016); }
    assert.equal(Town.room, null, dr.id + ': the doorway leads out'); assert.equal(CC.Dungeon, Town.map); assert.equal(p.x, ox); assert.equal(p.y, oy);
  }
});

test('picture interiors: all eight painted shops use their pictures, and the painter edits, exports and re-imports each room on its own', () => {
  const { CC, Town } = boot(), I = CC.TownInteriors;
  assert.deepEqual([...I.pictures].sort(), ['apothecary', 'blacksmith', 'casino', 'goods', 'inn', 'magic', 'pub', 'restaurant']);
  for (const id of I.pictures) {
    const room = I.room(id), sc = room.scene; assert.ok(sc, id + ' is a picture room'); assert.equal(sc.s, 0.5); assert.equal(room.W, 836);
    const f = new URL('../assets/town/interiors/' + id + '_layout.json', import.meta.url); assert.ok(existsSync(f), id + ' has a layout file'); const j = JSON.parse(readFileSync(f, 'utf8')); assert.equal(j.v, 1); assert.ok(Town.applyLayout(j, sc));
    // paint: a walk cell off, and a rail on one picture pixel; the export holds only this room's edits
    const i = Math.floor(room.entry.y / 4) * sc.gw + Math.floor(room.entry.x / 4); sc.grid.walk[i] = 0; sc.front[300 * sc.fw + 200] = 1;
    const out = Town.exportLayout(sc); assert.ok(out.walk.some(r => r[0] === Math.floor(room.entry.y / 4)), id + ' walk edit exported'); assert.ok(out.front.some(r => r[0] === 300 && r[1] === 200), id + ' rail exported at picture px');
    sc.grid.walk[i] = 1; sc.front[300 * sc.fw + 200] = 0; Town.applyLayout(out, sc); assert.equal(sc.grid.walk[i], 0); assert.equal(sc.front[300 * sc.fw + 200], 1);
    sc.grid.walk.set(sc.base.walk); sc.front.fill(0);
  }
  assert.equal(Town.exportLayout().front.length, 0, 'painting a room leaves the town alone');
  // the painter follows you: town outside, the room inside
  const p = CC.state.player, d = Town.doors.find(q => q.id === 'pub'); p.x = d.x; p.y = d.y; assert.equal(Town.editScene(), Town.scene); Town.interact(); assert.equal(Town.editScene(), I.room('pub').scene); Town.leaveRoom();
  p.x = Town.doors.find(q => q.id === 'inn').x; p.y = Town.doors.find(q => q.id === 'inn').y; Town.interact(); assert.equal(Town.editScene(), I.room('inn').scene, 'the inn is painted too'); Town.leaveRoom();
});

test('town life: every living thing has a handle, moving one changes it, and the saved positions file loads back', () => {
  const sb = vm.createContext({ console, Date, Math }); sb.window = sb; vm.runInContext(readFileSync(new URL('../town_life.js', import.meta.url), 'utf8'), sb);
  const L = sb.CC.TownLife, H = L.handles(), kinds = new Set(H.map(h => h.kind));
  for (const k of ['fire', 'water', 'wheel', 'pad', 'smoke', 'eyes']) assert.ok(kinds.has(k), 'a handle for ' + k);
  assert.equal(H.filter(h => h.kind === 'eyes').length, 3, 'three pairs of eyes');
  const saved = JSON.parse(readFileSync(new URL('../assets/town/town_life.json', import.meta.url), 'utf8')); assert.equal(saved.v, 1); assert.ok(L.applyCfg(saved));
  const before = L.exportCfg(); H.find(h => h.label === 'fire').set(900, 650); H.find(h => h.label === 'little cascade 2').set(10, 20);
  const J = v => JSON.stringify(v), after = L.exportCfg(); assert.equal(J(after.fire), '[900,650]'); assert.equal(J(after.falls.find(f => f.id === 'little cascade').pts[1]), '[10,20]');
  L.applyCfg(before); assert.equal(J(L.exportCfg()), J(before), 'a saved file puts everything back');
});
