import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const IDS = ['maw', 'stitch', 'cannon', 'bell', 'unbury', 'serpent', 'rift', 'echo', 'puppet', 'undertaker'];

function canvas() { // a canvas that accepts anything, so every draw routine can be exercised
  const store = {};
  return new Proxy(store, {
    get: (t, k) => k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k in t ? t[k] : () => {},
    set: (t, k, v) => { t[k] = v; return true; }
  });
}

function world(upgrade = 0) {
  const player = { x: 0, y: 0, hp: 100, maxHp: 100, mana: 0, maxMana: 100, level: 70, stats: { dmg: 20 }, flags: {}, face: 1 };
  const list = [], hits = [], pairs = new Map(), texts = [];
  const CC = {
    state: { mode: 'dungeon', area: 'forest', floor: 1, player },
    Enemies: { list, _time: 0, _kill(e) { e.dead = true; e.hp = 0; } },
    SpellPairs: { register: (id, pair) => pairs.set(id, pair) },
    Skills: { effRank: () => upgrade, dmgMul: () => 1, radMul: () => 1 },
    Classes: {
      minions: [],
      hitEnemy(e, damage, type) { hits.push({ e, damage, type }); e.hp -= damage; if (e.hp <= 0) CC.Enemies._kill(e); return damage; },
      status(e, kind, duration) { e[kind + 'T'] = duration; },
      heal() {}, _h: { ignite(e, t, dps) { e.ignited = { t, dps }; } }
    },
    fx: { text: (...a) => texts.push(a), burst() {}, shake() {} },
    Dungeon: { isSolid: () => false, moveWithCollision(e, dx, dy) { e.x += dx; e.y += dy; } }
  };
  runInNewContext(read('spells_necro2.js'), { CC });
  const enemy = (x, y = 0, extras = {}) => { const e = { id: list.length + 1, x, y, r: 6, hp: 5000, maxHp: 5000, dmg: 10, spd: 50, ...extras }; list.push(e); return e; };
  const step = (seconds, dt = 0.02) => { while (seconds > 1e-9) { CC.NecroSpells2.update(Math.min(dt, seconds)); seconds -= dt; } };
  const tap = (id, dir = { x: 1, y: 0, a: 0 }) => CC.NecroSpells2.tap(player, id, dir);
  const charge = (id, where) => CC.NecroSpells2.charge(player, id, where || { x: 90, y: 0, dx: 1, dy: 0 }, 1);
  const drawAll = () => { const c = canvas(); for (const a of CC.NecroSpells2.actors) a.draw && a.draw(c, { x: 0, y: 0 }, 1.3); };
  return { CC, player, list, hits, pairs, texts, enemy, step, tap, charge, drawAll };
}

test('grave arts: ten abilities, each with a tap + charge pair, a definition and a slot in the necromancer list', () => {
  const w = world();
  assert.deepEqual([...w.CC.NecroSpells2.ids], IDS);
  const sk = {}; runInNewContext(read('abilities.js'), { window: { CC: sk }, CC: sk }); // no extra mocks: the module must load on its own
  const S = sk.CC ? sk.CC.Skills : sk.Skills;
  for (const id of IDS) {
    const p = w.pairs.get(id);
    assert.ok(p && typeof p.charge === 'function' && p.chargeName && p.tapDesc && p.chargeDesc, id + ' registered');
    assert.ok(p.cost * p.manaMul > p.cost, id + ' costs more when charged');
    assert.equal(S.AB[id].kind, 'necro2', id + ' ability');
    assert.equal(S.AB[id].cls, 'necromancer');
    assert.ok(S.ORDER.necromancer.includes(id), id + ' listed');
    assert.equal(p.cost, S.AB[id].cost, id + ' tap cost agrees');
    assert.ok(S.AB[id].eff.name && S.AB[id].short, id + ' has an upgrade and a short label');
  }
  assert.equal(S.ORDER.necromancer.length, 14);
});

test('every tap and every charge runs, draws every actor without throwing, and cleans up', () => {
  for (const id of IDS) for (const mode of ['tap', 'charge']) {
    for (const up of [0, 1]) {
      const w = world(up);
      for (let i = 0; i < 5; i++) w.enemy(60 + i * 14, (i - 2) * 12);
      if (id === 'echo' && mode === 'tap') { w.charge(id); w.step(0.1); } // the tap needs cursed foes
      const ok = mode === 'tap' ? w.tap(id) : w.charge(id);
      assert.equal(ok, true, id + ' ' + mode);
      for (let k = 0; k < 130; k++) { w.step(0.1); if (k < 40) w.drawAll(); }
      assert.equal(w.CC.NecroSpells2.actors.length, 0, id + ' ' + mode + ' ends (' + w.CC.NecroSpells2.actors.map(a => a.kind) + ')');
    }
  }
});

test('Coffin Maw: the tap snaps shut for damage; Marrow Feast refunds mana for kills; the charge drags foes in first', () => {
  const w = world(1); const near = w.enemy(60, 0, { hp: 3, maxHp: 3 }); w.enemy(200, 0);
  w.tap('maw'); w.step(0.2); assert.equal(w.hits.length, 0, 'nothing before the first chomp'); w.step(0.75);
  assert.ok(w.hits.some(h => h.e === near && h.type === 'bone'));
  assert.ok(w.player.mana >= 4, 'Marrow Feast');
  const w2 = world(); const far = w2.enemy(120, 0); const x0 = far.x;
  w2.charge('maw', { x: 60, y: 0, dx: 1, dy: 0 }); w2.step(0.5);
  assert.ok(far.x < x0 - 5, 'pulled toward the mouth');
  w2.step(1.5); assert.ok(w2.hits.length >= 1);
});

test('Soul Stitch: stitched foes share damage; Frayed Ends pulses through a dying thread', () => {
  const w = world(); const a = w.enemy(60, 0), b = w.enemy(90, 0);
  assert.equal(w.tap('stitch'), true); w.step(0.6);
  assert.equal(w.CC.NecroSpells2.links.length, 1);
  a.hp -= 100; w.step(0.05);
  assert.ok(w.hits.some(h => h.e === b && h.type === 'drain' && Math.abs(h.damage - 50) < 1), 'half is shared');
  const w2 = world(1); const c = w2.enemy(60, 0, { hp: 50, maxHp: 50 }), d = w2.enemy(90, 0);
  w2.tap('stitch'); w2.step(0.6); w2.CC.Enemies._kill(c); w2.step(0.1);
  assert.ok(w2.hits.some(h => h.e === d && Math.abs(h.damage - 30) < 1), 'pulse through the snapped thread (1.5x of 20)');
  assert.equal(world().tap('stitch'), false, 'needs a target');
  const w3 = world(); w3.enemy(60, 0); assert.equal(w3.tap('stitch'), false, 'needs a partner too');
});

test('Corpse Cannon: bones hit what is in front; Charnel Rounds eats nearby corpses for extra ammunition', () => {
  const w = world(); const e = w.enemy(80, 0); w.tap('cannon'); w.step(0.6);
  assert.ok(w.hits.filter(h => h.e === e).length >= 1);
  const w2 = world(1); const victim = w2.enemy(150, 0, { hp: 1, maxHp: 1 }); w2.CC.Enemies._kill(victim); // leaves a corpse
  victim.x = 60; w2.CC.Enemies._kill; const body = w2.CC.NecroSpells2.corpses;
  const target = w2.enemy(150, 0);
  w2.tap('cannon'); w2.step(0.5); const upgraded = w2.hits.filter(h => h.e === target).length;
  const w3 = world(0); const t3 = w3.enemy(150, 0); w3.tap('cannon'); w3.step(0.5);
  assert.ok(upgraded >= w3.hits.filter(h => h.e === t3).length, 'never fewer bones with the upgrade (' + body.length + ' corpse tokens)');
  const big = world(); const bt = big.enemy(120, 0); big.charge('cannon'); big.step(1.6);
  assert.ok(big.hits.filter(h => h.e === bt).length >= 8, 'the charged barrage lands many bones');
});

test('Grave Bell: one toll for the tap, three growing tolls for the charge, the last executes with Final Toll', () => {
  const w = world(); const e = w.enemy(60, 0); w.tap('bell'); w.step(1);
  assert.equal(w.hits.filter(h => h.e === e).length, 1);
  const w2 = world(1); const m = w2.enemy(100, 0); const weak = w2.enemy(110, 5, { hp: 1000, maxHp: 5000 });
  w2.charge('bell', { x: 100, y: 0, dx: 1, dy: 0 }); w2.step(3.5);
  assert.equal(w2.hits.filter(h => h.e === m).length, 3, 'three tolls');
  const dmg = w2.hits.filter(h => h.e === m).map(h => h.damage); assert.ok(dmg[0] < dmg[1] && dmg[1] < dmg[2], 'each toll is stronger');
  assert.ok(weak.dead, 'weakened foe executed by the final toll');
  assert.ok(!m.dead, 'a healthy foe is not');
});

test("Death's Grasp: a grabbed foe cannot move; bosses are only slowed; the charge grips a group", () => {
  const w = world(); const e = w.enemy(60, 0), boss = w.enemy(80, 20, { boss: true });
  w.tap('unbury', { x: 1, y: 0, a: 0, target: e }); w.step(0.5);
  const x0 = e.x; e.x += 0; w.step(1); assert.ok(Math.abs(e.x - x0) < 3, 'rooted'); assert.equal(e.state, 'stunned');
  w.tap('unbury', { x: 1, y: 0, a: 0, target: boss }); w.step(0.6); assert.ok(boss.slowT > 0 && boss.state !== 'stunned', 'a boss is slowed, not held');
  const w2 = world(); for (let i = 0; i < 4; i++) w2.enemy(80 + i * 8, i * 6 - 9);
  w2.charge('unbury', { x: 90, y: 0, dx: 1, dy: 0 }); w2.step(0.6);
  assert.equal(w2.CC.NecroSpells2.actors.filter(a => a.kind === 'grasp').length, 4);
  w2.step(2); assert.ok(w2.hits.length >= 8, 'grab and crush for everyone');
  const w3 = world(1); const el = w3.enemy(60, 0, { elite: true });
  w3.tap('unbury', { x: 1, y: 0, a: 0, target: el }); w3.step(1); assert.notEqual(el.state, 'stunned', 'Crushing Grip: elites are squeezed, not held');
  assert.ok(w3.hits.length >= 3);
});

test('Marrow Serpent: bites its prey; the great serpent weaves through several foes then coils; Growing Coil lengthens it', () => {
  const w = world(); const e = w.enemy(100, 0); w.tap('serpent'); w.step(2);
  assert.ok(w.hits.some(h => h.e === e));
  const w2 = world(); const ts = [w2.enemy(80, 20), w2.enemy(120, -30), w2.enemy(170, 10)];
  w2.charge('serpent', { x: 120, y: 0, dx: 1, dy: 0 }); w2.step(6);
  for (const t of ts) assert.ok(w2.hits.some(h => h.e === t), 'visited every foe');
  const last = w2.hits.filter(h => h.e === ts[ts.length - 1]).pop() || w2.hits[w2.hits.length - 1]; assert.ok(last.damage > 0);
  assert.equal(world().tap('serpent'), false, 'no prey, no cast');
});

test('Nether Rift: a portal beside the nearest foe, a demon hand drags up to 3 in (hit once), a second portal hurls them out at the rest, hurting both; no foes, no cast', () => {
  const w = world(); const a = w.enemy(90, 0), b = w.enemy(100, 14), c = w.enemy(100, -14), d = w.enemy(112, 0), far = w.enemy(150, 90), boss = w.enemy(60, 60, { boss: true });
  assert.equal(world().tap('rift'), false, 'nothing to grab: no cast');
  assert.equal(w.tap('rift', { x: 1, y: 0, a: 0, target: a }), true);
  const act = () => w.CC.NecroSpells2.actors.find(x => x.kind === 'rift');
  assert.equal(act().pr, 30); w.step(0.5);
  assert.ok(w.list.every(e => !e.hidden), 'the hand has not struck yet'); w.step(0.3);
  const taken = w.list.filter(e => e.hidden); assert.equal(taken.length, 3, 'up to three foes disappear into the portal'); assert.ok(!boss.hidden, 'a boss is never pulled in');
  for (const e of taken) assert.equal(w.hits.filter(h => h.e === e).length, 1, 'the swipe hurts each once');
  const x0 = taken[0].x; w.step(0.4); assert.equal(taken[0].x, x0, 'held still inside the nether'); assert.equal(taken[0].state, 'stunned');
  w.step(3);
  assert.ok(w.list.every(e => !e.hidden), 'every foe comes back out');
  for (const e of taken) assert.ok(w.hits.filter(h => h.e === e).length >= 2, 'a thrown foe takes more damage on landing');
  assert.ok(w.hits.some(h => h.e === far || h.e === d || h.e === boss) && w.hits.length > 6, 'the foes they land on and the splash hurt too');
  w.step(1.5); assert.equal(w.CC.NecroSpells2.actors.length, 0, 'the rift cleans up');
  const w2 = world(1); const t = w2.enemy(90, 0), o = w2.enemy(120, 20); w2.tap('rift', { x: 1, y: 0, a: 0, target: t }); w2.step(4); assert.ok(w2.hits.some(h => h.e === o) && o.ignited, 'Hellfire Exit sets what they hit alight');
});

test('Nether Rift charge: a portal 60% bigger grabs up to 6 foes and fires them out like a machine gun', () => {
  const w = world(); const list = [0, 1, 2, 3, 4, 5, 6].map(i => w.enemy(100 + (i % 3) * 14, (i - 3) * 12)), extra = w.enemy(260, 0);
  assert.equal(w.charge('rift', { x: 110, y: 0, dx: 1, dy: 0 }), true);
  const act = w.CC.NecroSpells2.actors.find(x => x.kind === 'rift'); assert.ok(Math.abs(act.pr / 30 - 1.6) < 1e-9, 'the portal is 60% bigger');
  w.step(0.9); assert.equal(list.filter(e => e.hidden).length, 6, 'six are taken'); assert.ok(!extra.hidden);
  w.drawAll();
  const launched = []; for (let i = 0; i < 80; i++) { w.step(0.02); launched.push(w.CC.NecroSpells2.actors.find(x => x.kind === 'rift') ? list.filter(e => e.hidden).length : 0); }
  const when = launched.findIndex(n => n < 6), end = launched.findIndex(n => n === 0); assert.ok(when >= 0 && end >= 0 && (end - when) * 0.02 < 1.2, 'they come out in a rapid stream');
  w.step(4); assert.ok(w.list.every(e => !e.hidden)); assert.ok(w.hits.length > 20);
});


test('Death Echo: tap with no curse says No Targets; the charge curses a whole circle; the tap then pulses every cursed foe; a cursed death explodes', () => {
  const w = world(); const a = w.enemy(80, 0), b = w.enemy(100, 10), c = w.enemy(90, -12), far = w.enemy(400, 0);
  assert.equal(w.tap('echo'), false, 'nothing cursed: the tap does nothing'); assert.ok(w.texts.some(t => t[2] === 'No Targets'), 'it says so'); assert.equal(w.hits.length, 0);
  assert.equal(w.charge('echo', { x: 90, y: 0, dx: 1, dy: 0 }), true); w.step(0.2);
  assert.equal(w.CC.NecroSpells2.marks.length, 3, 'the three foes in the circle are cursed, the far one is not');
  assert.equal(w.tap('echo'), true); w.step(0.2); assert.equal(w.hits.length, 0, 'the swirl comes first'); w.step(0.5);
  for (const e of [a, b, c]) assert.equal(w.hits.filter(h => h.e === e && h.type === 'curse').length, 1, 'each cursed foe takes one small hit');
  assert.equal(w.hits.some(h => h.e === far), false);
  w.hits.length = 0; a.hp = 5000; w.CC.Enemies._kill(a); w.step(1);
  assert.ok(w.hits.some(h => h.e === b && h.type === 'curse'), 'the cursed corpse explodes on its neighbours');
  w.hits.length = 0; for (let k = 0; k < 70; k++) w.step(0.1); assert.equal(w.CC.NecroSpells2.marks.length, 0, 'the skulls fade out within about 5 seconds');
  const reg = w.pairs.get('echo'); assert.equal(reg.cooldown, 2.3, 'tap cooldown 2.3 s'); assert.equal(reg.cost, 12); assert.ok(reg.cooldown * reg.cdMul > 10, 'the curse circle has a longer cooldown');
});

test('Grave Bell: heavy knockback, confusion and extra damage', () => {
  const w = world(); const e = w.enemy(60, 0); const boss = w.enemy(70, 8, { boss: true });
  w.tap('bell'); w.step(1);
  assert.ok(e.x > 80, 'hurled back (' + e.x + ')'); assert.ok(e.confuseT > 1.5, 'confused'); assert.ok(!(boss.confuseT > 0), 'bosses shrug the confusion off');
  assert.ok(w.hits.find(h => h.e === e).damage >= 20 * 1.9 * 1.5, 'stronger than before');
});

test('Flesh Marionette: a puppet attacks other foes and cannot act itself; bosses resist; Burst Seams explodes it at the end', () => {
  const w = world(); const p = w.enemy(60, 0), victim = w.enemy(90, 0);
  assert.equal(w.tap('puppet', { x: 1, y: 0, a: 0, target: p }), true); w.step(3);
  assert.ok(w.hits.some(h => h.e === victim), 'it struck the other foe'); assert.ok(p.x > 62, 'and walked over to do it');
  const boss = world(); const b = boss.enemy(60, 0, { boss: true }); assert.equal(boss.tap('puppet', { x: 1, y: 0, a: 0, target: b }), false);
  const w2 = world(1); const q = w2.enemy(60, 0), bystander = w2.enemy(70, 0);
  w2.tap('puppet', { x: 1, y: 0, a: 0, target: q }); w2.step(0.1); w2.hits.length = 0; w2.step(5);
  assert.ok(w2.hits.some(h => h.e === bystander && h.type === 'bone'));
  const w3 = world(); for (let i = 0; i < 6; i++) w3.enemy(80 + i * 6, i * 5 - 12);
  w3.charge('puppet', { x: 90, y: 0, dx: 1, dy: 0 }); assert.equal(w3.CC.NecroSpells2.actors.filter(a => a.kind === 'puppet').length, 4, 'up to four at once');
});

test('The Reaper: the Reaper slashes the nearest foe (1 in 10 instant death, never a boss); the charge carves a blighted furrow; Grave Dust frees homing souls', () => {
  assert.equal(world().tap('undertaker'), false, 'no foe, no Reaper');
  const w = world(); const e = w.enemy(90, 0), far = w.enemy(-150, 0); assert.equal(w.tap('undertaker'), true); w.step(0.9); assert.equal(w.hits.length, 0, 'it hovers first'); w.drawAll(); w.step(0.5);
  assert.ok(w.hits.some(h => h.e === e) && !w.hits.some(h => h.e === far), 'the slash falls on the nearest foe'); w.drawAll();
  const w3 = world(); w3.CC.NecroSpells2.tuning.reapChance = 1; const v = w3.enemy(120, 0, { hp: 99999, maxHp: 99999 }), bs = w3.enemy(300, 0, { boss: true, hp: 99999, maxHp: 99999 }); w3.tap('undertaker'); w3.step(1.3); w3.drawAll();
  assert.ok(v.dead, 'a 1 in 10 roll kills outright'); const w4 = world(); w4.CC.NecroSpells2.tuning.reapChance = 1; const bo = w4.enemy(120, 0, { boss: true, hp: 99999, maxHp: 99999 }); w4.tap('undertaker'); w4.step(1.3); assert.ok(!bo.dead && w4.hits.length > 0, 'a boss is only hurt');   const w5 = world(); w5.CC.NecroSpells2.tuning.reapChance = 0; const q = w5.enemy(120, 0, { hp: 99999, maxHp: 99999 }); w5.tap('undertaker'); w5.step(1.3); assert.ok(!q.dead, 'otherwise just a big hit');
  const w2 = world(1); w2.CC.NecroSpells2.tuning.reapChance = 0; const big = { hp: 99999, maxHp: 99999 }; const f1 = w2.enemy(117, 0, big), f2 = w2.enemy(117, 40, big), f3 = w2.enemy(117, -40, big), f4 = w2.enemy(30, 0, big);
  w2.charge('undertaker', { x: 117, y: 0, dx: 1, dy: 0 }); w2.step(2.2); assert.ok(w2.hits.some(h => h.e === f1 && h.type === 'bone'), 'the slashes hit the nearest foes'); assert.ok(!w2.hits.some(h => h.e === f4), 'not yet the foe nearest you');
  w2.step(1.0); assert.ok(w2.hits.some(h => h.e === f4 && h.damage > 50), 'the Reaper teleports onto the foe nearest you and slashes it'); w2.step(0.6); w2.hits.length = 0; w2.step(0.7);
  assert.ok(w2.CC.NecroSpells2.actors.some(a => a.kind === 'trench'), 'the half moon stays for a while'); assert.ok(w2.hits.some(h => h.e === f1 && h.type === 'fire'), 'a foe on the half moon keeps burning');
  w2.CC.Enemies._kill(f1); assert.ok(w2.CC.NecroSpells2.actors.some(a => a.kind === 'soul'), 'souls rise from a death in the half moon');
  w2.hits.length = 0; w2.step(1.5); assert.ok(w2.hits.some(h => h.type === 'curse'), 'and hunt other foes');
});

test('The Reaper charge: he lifts the scythe, hesitates, slashes the 3 nearest foes hard with splash, vanishes, then teleports onto the foe nearest you and cuts a half moon round it; the chasm lies on the ground layer', () => {
  const w = world(); w.CC.NecroSpells2.tuning.reapChance = 0; const a = w.enemy(100, 0, { hp: 99999, maxHp: 99999 }), b = w.enemy(100, 40, { hp: 99999, maxHp: 99999 }), c3 = w.enemy(100, -40, { hp: 99999, maxHp: 99999 }), d = w.enemy(100, 62, { hp: 99999, maxHp: 99999 }), far = w.enemy(420, 0);
  assert.equal(w.charge('undertaker', { x: 100, y: 0, dx: 1, dy: 0 }), true); const tr = () => w.CC.NecroSpells2.actors.find(x => x.kind === 'trench');
  w.step(1.05); assert.equal(w.hits.length, 0, 'the Reaper hesitates first'); w.drawAll();
  w.step(0.8); for (const e of [a, b, c3]) assert.ok(w.hits.some(h => h.e === e && h.damage > 50), 'a hard slash on each of the three nearest'); assert.ok(w.hits.some(h => h.e === d), 'splash round the slashes'); assert.ok(!w.hits.some(h => h.e === far));
  assert.equal(typeof tr().ground, 'function', 'the chasm has a ground pass'); const cv = canvas(); w.drawAll(); tr().ground(cv, { x: 0, y: 0 }, 1);
  w.step(1.2); w.drawAll(); w.step(1.2); w.drawAll(); tr().ground(cv, { x: 0, y: 0 }, 1); w.CC.NecroSpells2.drawGround(cv, { x: 0, y: 0 });
  assert.ok(w.hits.some(h => h.e === d && h.damage > 50), 'the half-moon slash lands on the next foe, the one nearest you');
  const e5 = w.enemy(171, 106, { hp: 99999, maxHp: 99999 }); w.hits.length = 0; w.step(0.7); assert.ok(w.hits.some(h => h.e === e5 && h.type === 'fire'), 'a foe on the half moon is caught and burned by it');
});


test('everything is dropped when the hero dies or the zone changes', () => {
  const w = world(); for (let i = 0; i < 3; i++) w.enemy(60 + i * 10, 0);
  w.tap('maw'); w.tap('bell'); w.charge('stitch', { x: 70, y: 0, dx: 1, dy: 0 }); assert.ok(w.CC.NecroSpells2.actors.length > 2);
  w.CC.state.area = 'cave'; w.step(0.05); assert.equal(w.CC.NecroSpells2.actors.length, 0);
  w.tap('maw'); assert.ok(w.CC.NecroSpells2.actors.length > 0); w.player.hp = 0; w.step(0.05); assert.equal(w.CC.NecroSpells2.actors.length, 0);
});

test('every grave art is unlocked by level 45, and test mode can put the highest-level spells in the slots', () => {
  const sk = {}; runInNewContext(read('abilities.js'), { window: { CC: sk }, CC: sk });
  const S = sk.CC ? sk.CC.Skills : sk.Skills;
  for (const id of IDS) assert.ok(S.AB[id].lvl <= 45, id + ' unlocks by 45 (is ' + S.AB[id].lvl + ')');
  assert.equal(Math.max(...IDS.map(id => S.AB[id].lvl)), 45, 'the last one lands exactly on 45');
  const hero = level => ({ classId: 'necromancer', level, slots: ['necromancer_spell1', 'necromancer_spell2', null, null], slotSeen: {} });
  const names = p => Array.from(p.slots, id => id || null);
  let p = hero(45); S.autoSlot(p);
  assert.deepEqual(names(p), ['undertaker', 'puppet', 'echo', 'serpent'], 'the four highest unlocked at 45');
  p = hero(20); S.autoSlot(p);
  assert.deepEqual(names(p), ['cannon', 'blast', 'stitch', 'maw'], 'and at 20');
  p = hero(1); S.autoSlot(p);
  assert.deepEqual(names(p), ['necromancer_spell1', null, null, null], 'a level 1 hero keeps only Spell I');
  p = hero(60); S.autoSlot(p); assert.ok(p.slotSeen.undertaker && p.slots.length === 4);
  const w = { classId: 'wizard', level: 30, slots: [], slotSeen: {} }; S.autoSlot(w);
  assert.deepEqual(Array.from(w.slots), ['arcaneward', 'orb', 'bolt', 'wizard_spell2'], 'works for every class');
});

test('co-op guest: spells never hide, move or freeze the host\'s monsters (they only send damage); the host does it all', () => {
  const w = world(); w.CC.Multiplayer = { isGuest: () => true };
  const a = w.enemy(90, 0, { hp: 99999, maxHp: 99999 }), b = w.enemy(100, 14, { hp: 99999, maxHp: 99999 }), c = w.enemy(100, -14, { hp: 99999, maxHp: 99999 });
  const before = [a, b, c].map(e => [e.x, e.y, e.state, e.invuln]);
  w.tap('rift', { x: 1, y: 0, a: 0, target: a }); for (let i = 0; i < 6; i++) { w.step(0.5); assert.ok([a, b, c].every(e => !e.hidden), 'nothing is hidden on a guest'); }
  assert.ok(w.hits.length >= 3, 'the damage still goes out'); [a, b, c].forEach((e, i) => assert.deepEqual([e.x, e.y, e.state, e.invuln], before[i], 'not moved or re-stated'));
  const w2 = world(); w2.CC.Multiplayer = { isGuest: () => true }; const d = w2.enemy(60, 0, { hp: 99999, maxHp: 99999 }), e2 = w2.enemy(70, 10, { hp: 99999, maxHp: 99999 });
  w2.tap('undertaker', { x: 1, y: 0, a: 0, target: d }); w2.step(1.5); assert.equal(e2.x, 70, 'no knock-back of mirrors on a guest');
});

test('Coffin Maw: the small maw chomps twice, the big one (20% smaller than before) three times, and the jaws line up on every bite', () => {
  const rounds = (id, tapOrCharge) => { const w = world(); w.enemy(60, 0, { hp: 99999, maxHp: 99999 }); tapOrCharge === 'tap' ? w.tap(id) : w.charge(id, { x: 60, y: 0, dx: 1, dy: 0 }); const mawA = w.CC.NecroSpells2.actors.find(x => x.kind === 'maw'); let last = 0, bites = 0; for (let i = 0; i < 200; i++) { w.step(0.02); if (w.hits.length > last) { bites++; last = w.hits.length; } w.drawAll(); } return { bites, hw: mawA.hw }; };
  const small = rounds('maw', 'tap'), big = rounds('maw', 'charge'); assert.equal(small.bites, 2, 'two chomps'); assert.equal(big.bites, 3, 'three chomps'); assert.ok(Math.abs(big.hw - 59) < 1e-9, 'the big maw is 74 -> 59 wide');
});
