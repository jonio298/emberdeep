import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot() {
  const sandbox = vm.createContext({ console }); sandbox.window = sandbox;
  for (const f of ['classes.js', 'loot.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
  const CC = sandbox.CC; const p = { classId: 'wizard', level: 10, equipment: {}, stats: {}, mods: {} }; CC.state = { player: p, inventory: [], autoEquip: true, floor: 3 };
  let applied = 0; CC.Classes.applyItemStats = () => { applied++; }; return { CC, L: CC.Loot, p, applied: () => applied };
}

test('charms only ever add: no negative stats, no red numbers, no "of Ruin" names', () => {
  const { L } = boot();
  for (let i = 0; i < 1500; i++) { const c = L.rollCharm(1 + (i % 30), 10, 'normal'); assert.ok(Object.values(c.stats).every(v => v > 0), c.name); assert.ok(!c.tradeoff && !/ of /.test(c.name), c.name); assert.ok(!/-\d/.test(c.effect.desc), c.effect.desc); }
});

test('charms equip themselves: an empty charm slot first, then the weakest worn charm is replaced by a clearly better one', () => {
  const { L, p } = boot(); const mk = (v) => ({ slot: 'charm', name: 'C' + v, value: v, stats: { dmg: v }, effect: { id: 'charm', desc: '+' + v } });
  for (let i = 0; i < L.charmLimit(); i++) assert.equal(L.autoEquip(p, mk(10 + i)), true, 'slot ' + (i + 1));
  assert.equal(L.autoEquip(p, mk(5)), false, 'a worse charm stays in the pack'); assert.equal(L.autoEquip(p, mk(10.5)), false, 'barely better is not worth swapping');
  const big = mk(50); assert.equal(L.autoEquip(p, big), true); assert.ok(Object.values(p.equipment).includes(big)); assert.ok(!Object.values(p.equipment).some(c => c.value === 10), 'the weakest (10) went to the pack'); assert.ok(L.stash && true);
  L.autoEquip(p, mk(99)); assert.equal(Object.keys(p.equipment).filter(k => k.startsWith('charm')).length, L.charmLimit(), 'never more than the charm slots');
});

test('old charms with a drawback lose it (negative numbers and the name) and the worn stats are refreshed', () => {
  const { CC, L, p, applied } = boot();
  const old = { slot: 'charm', name: 'Hungry Fang of Ruin', prefix: 'Hungry', stats: { lifesteal: 4, luck: -3 }, tradeoff: { stat: 'luck', value: -3 }, special: true, suffix: 'of Ruin', effect: { id: 'charm', desc: '+4 Life Steal %, -3 Luck' } };
  p.equipment.charm1 = old; CC.state.inventory.push({ ...old, stats: { ...old.stats } });
  L.cleanCharms(p); assert.deepEqual({ ...old.stats }, { lifesteal: 4 }); assert.equal(old.name, 'Hungry Fang'); assert.equal(old.tradeoff, null); assert.equal(old.effect.desc, '+4 Life Steal %');
  assert.ok(Object.values(CC.state.inventory[0].stats).every(v => v > 0)); assert.ok(applied() >= 1, 'stats recalculated');
});

test('loot: anything on the path of a dash or blink is picked up, and gear drifts a little toward you', () => {
  const { L, p } = boot(); p.x = 0; p.y = 0; p.r = 8; const item = (x, y) => ({ kind: 'item', x, y, z: 0, vz: 0, age: 2, item: { slot: 'ring' } }), take = () => L.pickupNear(p, 0.016, null, () => true).length;
  L.drops.length = 0; L.drops.push(item(5000, 5000)); take(); // remember where we stand
  L.drops.push(item(40, 4), item(40, 90)); p.x = 100; p.y = 0; assert.equal(take(), 1, 'the item on the line from (0,0) to (100,0) is collected, the one 90px off is not'); assert.equal(L.drops.length, 2);
  L.drops.length = 0; const far = item(120, 0); L.drops.push(far); p.x = 100; p.y = 0; take(); take(); const x0 = far.x; for (let i = 0; i < 20; i++) take(); assert.ok(far.x < x0 || L.drops.length === 0, 'gear within about 44px drifts toward you');
  L.drops.length = 0; const out = item(300, 0); L.drops.push(out); for (let i = 0; i < 20; i++) take(); assert.equal(out.x, 300, 'far gear does not move');
});
