import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function boot(classId, level) {
  const world = { performance, console, Date, Math, setTimeout, clearTimeout }; world.window = world; world.CC = {};
  for (const f of ['skilltree.js', 'abilities.js']) runInNewContext(read(f), world, { filename: f });
  const CC = world.CC, player = { classId, level, x: 0, y: 0, hp: 100, maxHp: 100, mana: 500, maxMana: 500, mods: { dmgPct: 0, spellCdr: 0, hpPct: 0, armor: 0 }, flags: {}, stats: { dmg: 10, cdr: 0 }, cost: { spell1: 20, spell2: 25 }, cdMax: { spell1: 2.5, spell2: 7 }, cd: {} };
  CC.state = { player, mode: 'dungeon' }; CC.Classes = { applyItemStats() {}, _h: {} }; CC.fx = { text() {}, burst() {} };
  CC.Skills.ensure(player); return { Sk: CC.Skills, p: player };
}

test('auto level learns every spell that can be learned before it levels anything twice, earliest unlock first', () => {
  const { Sk, p } = boot('necromancer', 18); // 17 points
  Sk.autoSpend(p);
  const learnable = Sk.list('necromancer').filter(a => a.lvl <= 18);
  for (const a of learnable) assert.ok(Sk.level(p, a.id) >= 1, a.name + ' learned');
  const locked = Sk.list('necromancer').filter(a => a.lvl > 18); for (const a of locked) assert.equal(Sk.level(p, a.id), 0, a.name + ' still locked');
  assert.equal(Sk.points(p), 0, 'every point was spent');
  const s5 = boot('necromancer', 5); s5.Sk.autoSpend(s5.p); assert.ok(s5.Sk.level(s5.p, 'necromancer_spell1') >= 1 && s5.Sk.level(s5.p, 'necromancer_spell2') >= 1, 'the first spells first');
});

test('then the points swing between spells: no one spell hoards them, spells on your buttons get more, and runes are reached', () => {
  const { Sk, p } = boot('necromancer', 70); // 69 points
  Sk.autoSpend(p);
  const lv = Sk.list('necromancer').map(a => [a.id, Sk.level(p, a.id)]); for (const [id, L] of lv) assert.ok(L >= 1, id + ' learned');
  const slotted0 = p.slots.filter(Boolean); for (const id of slotted0) assert.ok(Sk.level(p, id) >= 10, id + ' on a button reached its first Effect rune'); assert.ok(Math.max(...lv.map(x => x[1])) <= 25, 'the points swing between spells instead of piling into one');
  const slotted = p.slots.filter(Boolean), slotAvg = slotted.reduce((s, id) => s + Sk.level(p, id), 0) / slotted.length, otherAvg = lv.filter(x => !slotted.includes(x[0])).reduce((s, x) => s + x[1], 0) / Math.max(1, lv.length - slotted.length);
  assert.ok(slotAvg > otherAvg, 'the spells you use get more (' + slotAvg.toFixed(1) + ' vs ' + otherAvg.toFixed(1) + ')');
  assert.equal(Sk.points(p), 0);
});

test('auto level does nothing without points and never spends what it does not have', () => {
  const { Sk, p } = boot('wizard', 1); assert.equal(Sk.autoSpend(p), 0); const { Sk: S2, p: p2 } = boot('wizard', 30); const n = S2.autoSpend(p2); assert.ok(n > 0 && n <= 29); assert.equal(S2.autoSpend(p2), 0, 'nothing left to spend'); assert.ok(S2.points(p2) >= 0);
});
