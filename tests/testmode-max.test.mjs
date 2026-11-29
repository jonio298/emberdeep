import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

function boot(cls) {
  const world = { console, performance, Date, Math, setTimeout, setInterval() {}, clearInterval() {} }; world.window = world; world.CC = { state: { mode: 'dungeon', area: 'forest', floor: 1 }, fx: { text() {}, burst() {}, shake() {} } };
  for (const f of ['droptables.js', 'loot.js', 'classes.js', 'skilltree.js', 'abilities.js', 'testmode.js']) runInNewContext(read(f), world, { filename: f });
  const CC = world.CC, p = CC.Classes.create(cls); p.level = 5; CC.Classes.applyItemStats(p); p.x = 40; p.y = 60; CC.state.player = p;
  return { CC };
}

test('the MAX button: level 99, every spell at 99, every passive and mastery maxed, effects applied, charge attacks open', () => {
  for (const cls of ['swordsman', 'wizard', 'necromancer', 'thief']) {
    const { CC } = boot(cls), before = CC.state.player;
    assert.equal(CC.TestMode.maxHero(), true);
    const p = CC.state.player, Sk = CC.Skills, T = CC.SkillTree;
    assert.notEqual(p, before, 'a fresh hero'); assert.equal(p.classId, cls); assert.equal(p.level, 99); assert.equal(p.x, 40); assert.equal(CC.state.testMode, true);
    for (const a of Sk.list(cls)) assert.equal(Sk.level(p, a.id), 99, a.id + ' is level 99');
    for (const n of T.nodes(cls)) assert.equal(T.rank(p, n.id), n.retired ? 0 : n.max, n.id);
    for (const t of Sk.TRAIN) assert.equal(p.skills.ranks['t:' + t.id], t.max, t.id);
    assert.equal(p.chargeSel, 3); assert.equal(T.chargeUnlocked(p, 3), true);
    assert.ok(p.maxHp > before.maxHp * 5 && p.hp === p.maxHp, 'the training raised health');
    assert.equal(p.slots.filter(Boolean).length, 4, 'four spells on the buttons'); for (const id of p.slots) assert.ok(Sk.level(p, id) >= 1);
    assert.equal(Sk.points(p), 0, 'no points left over (they were not needed)'); assert.equal(Sk.canBuy(p, p.slots[0]).ok, false);
  }
  const nec = boot('necromancer').CC; nec.TestMode.maxHero(); assert.equal(nec.state.player.flags.soulTame, 4, 'Soul Harvest at rank 4');
});
