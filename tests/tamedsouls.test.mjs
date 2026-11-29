import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

function boot() {
  const world = { console, Date, Math }; world.window = world; world.CC = {};
  const list = [], hits = [], minions = [];
  const player = { x: 0, y: 0, hp: 500, maxHp: 500, level: 30, stats: { dmg: 100 }, flags: {}, isHero: true };
  const CC = world.CC;
  CC.state = { mode: 'dungeon', area: 'forest', floor: 1, player };
  CC.Enemies = { list };
  CC.Classes = { minions, hitEnemy(e, dmg, type, opts) { hits.push({ e, dmg, type, opts }); e.hp -= dmg; if (e.hp <= 0) e.dead = true; return dmg; } };
  CC.fx = { burst() {}, shake() {}, text() {} };
  runInNewContext(read('tamedsouls.js'), world, { filename: 'tamedsouls.js' });
  const mk = (x, y, hp = 100000, extra = {}) => { const e = { x, y, r: 9, hp, maxHp: hp, dmg: 10, ...extra }; list.push(e); return e; };
  const run = (sec, dt = 1 / 30) => { for (let t = 0; t < sec - 1e-9; t += dt) CC.TamedSouls.update(dt); };
  return { CC, TS: CC.TamedSouls, list, hits, minions, player, mk, run };
}

test('summon makes three tamed souls with no health bars; a summon renews the time on the ones that are here and fills the missing places', () => {
  const { TS, player, run } = boot();
  assert.equal(TS.canSummon(player), true); assert.equal(TS.summon(player), true); run(1);
  const souls = TS.state().souls; assert.equal(souls.length, 3);
  for (const s of souls) { assert.equal(s.hp, undefined, 'no health'); assert.equal(s.maxHp, undefined); assert.ok(Math.abs(s.life - 59) < 0.5, 'a minute to live'); }
  run(30); TS.summon(player); assert.ok(souls.every(s => s.life > 59), 'summoning again renews them');
  souls.pop(); TS.summon(player); run(1); assert.equal(TS.state().souls.length, 3, 'the missing one is summoned');
});

test('tamed souls follow the hero for a minute, fade out in the last seconds, then expire', () => {
  const { TS, player, run } = boot();
  TS.summon(player); run(1); run(30); player.x = 600; run(6);
  const souls = TS.state().souls; assert.equal(souls.length, 3, 'still three after 37 seconds');
  for (const s of souls) assert.ok(Math.hypot(s.x - player.x, s.y - player.y) < 140, 'they catch up with you');
  run(21); assert.equal(TS.state().souls.length, 3, 'still here at 58 seconds'); run(3); assert.equal(TS.state().souls.length, 0, 'all gone after a minute');
});

test('souls fight nearby foes and cannot be hurt by them', () => {
  const { TS, player, mk, hits, run } = boot();
  TS.summon(player); run(1);
  const foe = mk(90, 0); run(4);
  assert.ok(hits.filter(h => h.e === foe && h.type === 'drain').length >= 3, 'they strike the foe');
  const s = TS.state().souls[0]; s.x = foe.x; s.y = foe.y; s.vx = s.vy = 0; foe.dmg = 40; run(2);
  assert.equal(TS.state().souls.length, 3, 'a foe on top of a soul does nothing to it');
});

test('a soul tamed by Soul Harvest lasts 40 seconds; the Lingering Souls rune adds 10 seconds per rank', () => {
  const { TS, CC, player, run } = boot(); CC.Skills = { effRank: () => 2, dmgMul: () => 1 };
  TS.summon(player); run(0.1); assert.ok(Math.abs(TS.state().souls[0].life - 79.9) < 0.3, '60 + 2 x 10');
  assert.match(TS.facts(player)[1][1], /^80 s/);
});

test('Soul Frenzy: every soul is teleported into the circle (missing ones summoned) and dashes through foes for 5 seconds, then returns to normal', () => {
  const { TS, player, mk, hits, run } = boot();
  TS.summon(player); run(2); TS.state().souls.pop();
  const a = mk(300, 200), b = mk(330, 230), far = mk(900, 900);
  assert.equal(TS.frenzy(player, 310, 210, 100), true);
  const souls = TS.state().souls; assert.equal(souls.length, 3);
  for (const s of souls) { assert.ok(Math.hypot(s.x - 310, s.y - 210) <= 101, 'inside the circle'); assert.equal(s.mode, 'frenzy'); }
  assert.equal(TS.state().circles.length, 1);
  run(2); const during = hits.filter(h => h.e === a || h.e === b).length; assert.ok(during >= 4, 'frantic dashing hits the foes (' + during + ')');
  for (const s of souls) assert.ok(Math.hypot(s.x - 310, s.y - 210) <= 101, 'never leaves the circle');
  assert.equal(hits.some(h => h.e === far), false);
  run(3.5); for (const s of souls) assert.equal(s.mode, 'follow', 'back to normal after the frenzy');
  run(1); assert.equal(TS.state().circles.length, 0, 'the circle fades');
});

test('Skeleton Frenzy: skeletons teleport into the circle, dash and slash faster for 5 seconds (hits are 1.3x the skeleton damage, growing with the Raise Skeleton spell level)', () => {
  const { TS, CC, player, mk, hits, minions } = boot();
  assert.equal(TS.skeletonFrenzy(player, 200, 0, 90), false, 'nothing to frenzy without skeletons');
  for (let i = 0; i < 3; i++) minions.push({ x: i * 5, y: 0, r: 6, hp: 40, maxHp: 40, dmg: 10, face: 1 });
  const foe = mk(210, 10);
  assert.equal(TS.skeletonFrenzy(player, 200, 0, 90), true);
  for (const m of minions) { assert.ok(m.frenzy); assert.ok(Math.hypot(m.x - 200, m.y) <= 91); }
  let t = 0; while (t < 2) { for (const m of minions) if (m.frenzy) TS.skeletonStep(m, 1 / 30, player); t += 1 / 30; }
  const slashes = hits.filter(h => h.e === foe); assert.ok(slashes.length >= 3, 'repeated slashes (' + slashes.length + ')');
  assert.ok(slashes.every(h => h.dmg === Math.max(1, 10 * TS.TUNE.skelHit) && h.type === 'bone'), 'a bit over the skeleton damage');
  for (const m of minions) assert.ok(Math.hypot(m.x - 200, m.y) <= 91, 'stays in the circle');
  while (t < 5.5) { for (const m of minions) if (m.frenzy) TS.skeletonStep(m, 1 / 30, player); t += 1 / 30; }
  for (const m of minions) assert.equal(m.frenzy, null, 'back to normal');
});

test('Soul Harvest passive: a 3 / 5 / 7 / 10% chance per Soul Harvest to summon a tamed soul, never with no ranks, capped', () => {
  const { TS, CC, player } = boot(); const e = { x: 10, y: 10 };
  const orig = Math.random;
  try {
    assert.equal(TS.TUNE.chance.join(), '0,0.03,0.05,0.07,0.1');
    player.flags.soulTame = 0; Math.random = () => 0; assert.equal(TS.onHarvest(player, e), false, 'no ranks, no souls');
    for (const [rank, p] of [[1, 0.03], [2, 0.05], [3, 0.07], [4, 0.10]]) {
      player.flags.soulTame = rank; Math.random = () => p - 0.001; const before = TS.state().souls.length;
      assert.equal(TS.onHarvest(player, e), true, 'rank ' + rank + ' succeeds just under ' + p); assert.equal(TS.state().souls.length, before + 1);
      TS.clear(); Math.random = () => p + 0.001; assert.equal(TS.onHarvest(player, e), false, 'rank ' + rank + ' fails just over ' + p);
    }
    player.flags.soulTame = 4; Math.random = () => 0; for (let i = 0; i < 10; i++) TS.onHarvest(player, e);
    assert.equal(TS.state().souls.filter(s => s.passive).length, 3, 'at most three passive souls');
  } finally { Math.random = orig; }
  assert.equal(CC.state.player, player);
});

test('every phase draws without error', () => {
  const { TS, player, mk, minions, run } = boot();
  const gradient = { addColorStop() {} }, ctx = new Proxy({}, { get: (t, m) => m === 'createRadialGradient' || m === 'createLinearGradient' ? () => gradient : m in t ? t[m] : () => {}, set: (t, m, v) => { t[m] = v; return true; } });
  minions.push({ x: 0, y: 0, r: 6, hp: 40, maxHp: 40, dmg: 10, face: 1 }); mk(60, 20); mk(90, -10);
  TS.summon(player); TS.skeletonFrenzy(player, 80, 0, 90); TS.frenzy(player, 80, 0, 100);
  for (let i = 0; i < 300; i++) { run(1 / 30); for (const m of minions) if (m.frenzy) TS.skeletonStep(m, 1 / 30, player); TS.draw(ctx, { x: 0, y: 0 }); }
});

test('the spell, its costs and the passive are set up: Summon Tamed Souls (2 min), Soul Harvest ranks', () => {
  const world = { console, Date, Math, performance }; world.window = world; world.CC = {};
  for (const f of ['skilltree.js', 'abilities.js']) runInNewContext(read(f), world, { filename: f });
  const a = world.CC.Skills.AB.necromancer_spell2;
  assert.equal(a.name, 'Summon Tamed Souls'); assert.equal(a.cd, 25); assert.ok(a.cost >= 30);
  const node = world.CC.SkillTree.nodes('necromancer').find(n => n.id === 'm_harvest');
  assert.ok(node && node.max === 4 && node.parent === null && node.mastery, 'Soul Harvest is a four-rank necromancer mastery');
  assert.equal(world.CC.SkillTree.nodes('wizard').some(n => n.id === 'm_harvest'), false);
  const classes = read('classes.js'); assert.match(classes, /spells: \['Raise', 'Souls'\], cost: \{ spell1: 25, spell2: 40 \}, cdMax: \{ attack: 0\.45, spell1: 5, spell2: 25/);
  assert.match(read('spells_necromancer.js'), /'Skeleton Frenzy'/); assert.match(read('spells_necromancer.js'), /'Soul Frenzy'/);
});

test('tamed souls light up the dark: each carries a map light that moves with it, grows in a frenzy and goes out with it', () => {
  const { TS, CC, player, run } = boot(); CC.state.map = { lights: [] };
  TS.summon(player); run(1);
  assert.equal(CC.state.map.lights.length, 3, 'one light per soul');
  for (const l of CC.state.map.lights) { assert.ok(l.r >= 80 && l.inten > 0.5, 'a real radius'); assert.equal(l.color, '120,255,170'); }
  const s = TS.state().souls[0], light = s.light; run(0.5); assert.ok(Math.abs(light.x - s.x) < 1e-6 && Math.abs(light.y - (s.y - s.z - 4)) < 1e-6, 'follows the soul');
  const normal = light.r; TS.frenzy(player, 50, 50, 100); run(0.5); assert.ok(light.r > normal, 'brighter and wider in a frenzy');
  run(6); assert.equal(CC.state.map.lights.length, 3, 'no duplicates');
  TS.state().souls[0].life = 0.01; run(0.1); assert.equal(CC.state.map.lights.length, 2, 'an expired soul takes its light with it');
  TS.clear(); assert.equal(CC.state.map.lights.length, 0);
});

test('Skeleton Frenzy and Soul Frenzy are toned down at level 1 but grow with their spell level', () => {
  const { TS, CC, player, mk, hits, minions } = boot(); assert.ok(TS.TUNE.skelHit <= 1.5 && TS.TUNE.frenzyHit <= 0.7, 'no longer wipes the screen');
  CC.Skills = { dmgMul: (pl, id) => id === 'necromancer_spell1' ? 2.5 : 1, effRank: () => 0 };
  for (let i = 0; i < 2; i++) minions.push({ x: i * 5, y: 0, r: 6, hp: 40, maxHp: 40, dmg: 10, face: 1 }); const foe = mk(210, 10); TS.skeletonFrenzy(player, 200, 0, 90);
  let t = 0; while (t < 1.5) { for (const m of minions) if (m.frenzy) TS.skeletonStep(m, 1 / 30, player); t += 1 / 30; }
  const h = hits.filter(x => x.e === foe); assert.ok(h.length >= 2 && h.every(x => Math.abs(x.dmg - 10 * TS.TUNE.skelHit * 2.5) < 1e-6), 'the level multiplier applies to the frenzy hits');
});

test('charged Raise Skeleton raises skeletons in the circle: 1 / 2 / 3 at spell levels 1-3, 6 at level 10, then the points only toughen them', () => {
  const { TS, CC, player } = boot(); const lv = L => { CC.Skills = { level: () => L, dmgMul: () => 1, effRank: () => 0 }; return TS.summonCount(player); };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 30, 99].map(lv), [1, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6]);
  const calls = []; CC.Classes.raiseAt = (p, n, x, y, r) => { calls.push([n, x, y, r]); return n; }; CC.Skills = { level: () => 3, dmgMul: () => 1, effRank: () => 0 };
  assert.equal(TS.skeletonFrenzy(player, 200, 50, 90), false, 'with the (mocked) raise adding nothing there is still nothing to frenzy'); assert.deepEqual(calls[0].slice(0, 3), [3, 200, 50], 'three raised in the circle at level 3');
});

test('raiseAt puts skeletons inside the circle, past the usual cap (never over 14), and their health grows with the spell level', () => {

  const sandbox = { console, Math, Date }; sandbox.window = sandbox; runInNewContext(read('classes.js'), sandbox, { filename: 'classes.js' });
  const CC = sandbox.CC, p = CC.Classes.create('necromancer'); p.level = 10; p.x = 0; p.y = 0; CC.state = { player: p, mode: 'dungeon' };
  CC.Skills = { level: () => 1, dmgMul: () => 1, radMul: () => 1, cdMul: () => 1 }; const n1 = CC.Classes.raiseAt(p, 6, 300, 100, 80);
  assert.equal(n1, 6); const ms = CC.Classes.minions; assert.equal(ms.length, 6); assert.ok(ms.every(m => Math.hypot(m.x - 300, m.y - 100) <= 81), 'inside the circle'); const hp1 = ms[0].maxHp;
  CC.Skills = { level: () => 11, dmgMul: () => 2, radMul: () => 1, cdMul: () => 1 }; CC.Classes.raiseAt(p, 6, 300, 100, 80); assert.ok(ms[ms.length - 1].maxHp > hp1 * 1.5, 'level 11 skeletons are sturdier'); assert.ok(ms[ms.length - 1].dmg > ms[0].dmg * 1.8, 'and hit harder');
  CC.Classes.raiseAt(p, 6, 300, 100, 80); assert.ok(ms.length <= 14, 'never more than 14');
});
