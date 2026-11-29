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

test('guardians and night stalkers have +500% health and +50% damage; bears and extra werewolves roam at night', () => {
  const CC = boot(), H = CC.Hordes, T = H.TUNING;
  assert.equal(T.boss.hpMul, 6, '+500% health'); assert.equal(T.boss.dmgMul, 1.5, '+50% damage'); assert.equal(T.night.stalkerHp, 6); assert.equal(T.night.stalkerDmg, 1.5);
  CC.Enemies.TYPES.bear = { name: 'Demon Black Bear', hp: 78, spd: 54, dmg: 14, r: 13, xp: 26, color: '#000', w: 0 };
  H.state = { isNight: false, random: Math.random }; const day = H.pools(12); H.state.isNight = true; const night = H.pools(12);
  assert.ok(!day.heavy.includes('bear'), 'no bears by day'); assert.ok(night.heavy.filter(t => t === 'bear').length >= 3, 'bears at night');
  assert.ok(night.heavy.filter(t => t === 'direwolf').length > day.heavy.filter(t => t === 'direwolf').length * 2, 'many more werewolves at night');
});

test('from minute 10 it gets hard: more hordes, faster packs, bigger caps', () => {
  const CC = boot(), H = CC.Hordes, party = { enemyCount: 1 };
  assert.equal(H.hordeTimes(0).length, 2); assert.equal(H.hordeTimes(1).length, 2, 'minutes 5-10 as before'); assert.equal(H.hordeTimes(2).length, 4); assert.equal(H.hordeTimes(3).length, 6); assert.ok(H.hordeTimes(4).length >= 8);
  assert.ok(H.hordeTimes(3).every((t, i, a) => t >= 40 && t <= 285 && (i === 0 || t > a[i - 1])), 'ordered inside the 5-minute cycle');
  assert.ok(H.packInterval(15, false) < H.packInterval(9, false) * 0.75, 'packs come noticeably faster after minute 10');
  assert.equal(H.packTarget(9.9, false, party) <= H.packTarget(15, false, party), true); assert.ok(H.capAt(20, party) > 170 && H.capAt(9, party) < 110);
});

test('levelling pace: behind the line to level 45 at minute 25 means more XP per kill, ahead of it means less', () => {
  const CC = boot(), H = CC.Hordes; H.state = {}; CC.Endless.state = { seconds: 600 }; CC.state = { player: { level: 18 } };
  const on = H.xpMul(); assert.ok(on > 1 && on < 2, 'on the line: ' + on); CC.state.player.level = 8; const behind = H.xpMul(); assert.ok(behind > 4, 'far behind: ' + behind); CC.state.player.level = 30; assert.ok(H.xpMul() < 1, 'ahead of it: slower');
  CC.state.player.level = 1; CC.Endless.state.seconds = 1500; assert.equal(H.xpMul(), H.TUNING.pace.max, 'capped');
});

test('monsters keep getting tougher with the clock: x4 health and x1.5 damage by minute 10, and on climbing after it', () => {
  const H = boot().Hordes, a = H.toughness(0), b = H.toughness(5), c = H.toughness(10), d = H.toughness(20);
  assert.equal(a.hp, 1); assert.equal(a.dmg, 1); assert.ok(b.hp > 2 && b.hp < c.hp && b.dmg > 1.2 && b.dmg < c.dmg, 'noticeably stronger by minute 5: x' + b.hp.toFixed(2));
  assert.ok(Math.abs(c.hp - 4) < 1e-9, '+300% health at minute 10'); assert.ok(Math.abs(c.dmg - 1.5) < 1e-9, '+50% damage at minute 10'); assert.ok(d.hp > c.hp * 1.5 && d.dmg > c.dmg, 'and it keeps climbing');
});
