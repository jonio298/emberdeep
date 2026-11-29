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
