import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot() {
  const sandbox = vm.createContext({ console }); sandbox.window = sandbox;
  for (const file of ['classes.js', 'save_game.js', 'enemies.js', 'plains.js', 'wounds.js', 'endless.js', 'balance.js', 'hordes.js']) vm.runInContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), sandbox, { filename: file });
  return sandbox.CC;
}

test('survival snowball: a hero on the balance curve changes nothing; gear far above the curve makes the monsters tougher and harder-hitting, capped', () => {
  const CC = boot(), H = CC.Hordes, B = CC.Balance.hero, L = 20;
  const onCurve = { level: L, maxHp: B.hp(L), stats: { dmg: B.dmg(L), armor: B.armor(L) } };
  const s0 = H.snowball(onCurve); assert.equal(s0.hp, 1, 'on the curve: monsters unchanged'); assert.equal(s0.dmg, 1);
  const slightly = { level: L, maxHp: B.hp(L), stats: { dmg: B.dmg(L) * 1.2, armor: B.armor(L) } }; assert.equal(H.snowball(slightly).hp, 1, 'up to 25% over the curve is free');
  const strong = { level: L, maxHp: B.hp(L) * 2, stats: { dmg: B.dmg(L) * 2, armor: B.armor(L) } }, s1 = H.snowball(strong); assert.ok(s1.hp > 1.4 && s1.hp < 2.6, 'twice the damage: monsters ~' + s1.hp.toFixed(2) + 'x health'); assert.ok(s1.dmg > 1.2, 'and hit harder');
  const absurd = { level: L, maxHp: B.hp(L) * 20, stats: { dmg: B.dmg(L) * 20, armor: 48 } }, s2 = H.snowball(absurd); assert.equal(s2.hp, H.TUNING.snowball.hpMax, 'capped'); assert.equal(s2.dmg, H.TUNING.snowball.dmgMax);
  assert.equal(H.snowball([onCurve, strong]).hp, s1.hp, 'the strongest hero in a party counts');
  assert.ok(H.TUNING.loot.luckMax <= 40 && H.TUNING.loot.luckPerMinute < 1, 'gear quality climbs slower');
});
