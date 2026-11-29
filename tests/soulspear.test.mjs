import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

function boot() {
  const world = { console, Date, Math }; world.window = world; world.CC = {};
  const list = [], hits = [];
  const player = { x: 0, y: 0, hp: 500, maxHp: 1000, stats: { dmg: 100 }, isHero: true };
  const CC = world.CC;
  CC.state = { mode: 'dungeon', area: 'forest', floor: 1, player };
  CC.Enemies = { list };
  CC.Classes = { hitEnemy(e, dmg, type) { hits.push({ e, dmg, type }); e.hp -= dmg; if (e.hp <= 0) e.dead = true; return dmg; }, heal(p, n) { p.hp = Math.min(p.maxHp, p.hp + n); } };
  CC.fx = { burst() {}, shake() {} };
  runInNewContext(read('soulspear.js'), world, { filename: 'soulspear.js' });
  const mk = (x, y, hp = 100000, extra = {}) => { const e = { x, y, r: 9, hp, maxHp: hp, spd: 60, ...extra }; list.push(e); return e; };
  const run = (sec, dt = 1 / 30) => { for (let t = 0; t < sec - 1e-9; t += dt) CC.SoulSpear.update(dt); };
  return { CC, SS: CC.SoulSpear, list, hits, player, mk, run };
}
const AIM = { x: 1, y: 0 };
const dealtTo = (hits, e) => hits.filter(h => h.e === e).reduce((n, h) => n + h.dmg, 0);

test('the spear runs through the first three foes in line and no others', () => {
  const { SS, mk, run, hits } = boot();
  const a = mk(80, 0), b = mk(150, 4), c = mk(220, -3), d = mk(290, 0), off = mk(150, 60), behind = mk(-80, 0);
  SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1); run(0.3);
  for (const e of [a, b, c]) assert.ok(dealtTo(hits, e) > 0, 'a foe in the line is hit');
  for (const e of [d, off, behind]) assert.equal(dealtTo(hits, e), 0, 'not in the first three of the line');
});

test('everything impaled is held fast, drained for four seconds in eight pulses, then let go', () => {
  const { SS, mk, run, hits } = boot();
  const a = mk(80, 0), b = mk(150, 0);
  SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1); run(0.3);
  assert.equal(a.spd, 0); assert.equal(b.spd, 0);
  a.x += 30; run(0.1); assert.equal(a.x, 80, 'it cannot be pushed off the spear');
  const early = dealtTo(hits, a); assert.equal(early, 100, 'the impact: 1.0 x damage');
  run(1.0); const pulses1 = hits.filter(h => h.e === a).length - 1;
  assert.ok(pulses1 >= 1 && pulses1 <= 3, 'pulses arrive every half second (' + pulses1 + ')');
  run(3.0);
  const pulses = hits.filter(h => h.e === a).length - 1;
  assert.equal(pulses, 8, 'eight pulses in total');
  assert.ok(Math.abs(dealtTo(hits, a) - (100 + 8 * 40)) < 1e-6, 'impact plus 8 x 0.4 = ' + dealtTo(hits, a));
  assert.equal(SS.active().spears, 0, 'the spear is gone'); assert.equal(a.spd, 60); assert.equal(b.spd, 60); assert.equal(a._soulPinned, null);
  assert.ok(hits.every(h => h.type === 'drain'));
});

test('bosses cannot be held but are still drained; the hero is healed by the drain', () => {
  const { SS, mk, run, hits, player } = boot();
  const boss = mk(90, 0, 100000, { boss: true }); const before = player.hp;
  SS.cast(player, AIM, 1); run(1.2);
  assert.equal(boss.spd, 60); assert.ok(dealtTo(hits, boss) > 100); assert.ok(player.hp > before);
});

test('a foe that dies while impaled lets its soul out: it rises, hunts for ten seconds, then fades', () => {
  const { SS, mk, run, hits, list } = boot();
  const doomed = mk(80, 0, 90), other = mk(150, 0), prey = mk(110, 120), dead = mk(-100, 0, 1); // dead dies without being impaled
  SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1); run(0.2);
  assert.ok(doomed.dead, 'the impact killed it'); run(0.1);
  assert.equal(SS.active().souls, 1, 'one soul');
  const soul = SS.state().souls[0]; const y0 = soul.y; run(0.5); assert.ok(soul.z > 5, 'it lifts out of the body');
  run(2); const struck = hits.filter(h => h.e === prey || h.e === other).length;
  assert.ok(struck > 4, 'the soul attacks nearby foes (' + struck + ')');
  run(4.3); assert.equal(SS.active().souls, 1, 'still hunting after about seven seconds');
  run(4); assert.equal(SS.active().souls, 0, 'gone after ten');
  dead.hp = 0; dead.dead = true; run(0.5); assert.equal(SS.active().souls, 0, 'a foe that was not impaled leaves no soul');
});

test('souls drift back to the hero when nothing is left to fight, and there is a cap', () => {
  const { SS, mk, run, list, player } = boot();
  const a = mk(80, 0, 50); SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1); run(0.3);
  list.length = 0; player.x = 200; player.y = 0; run(3);
  const s = SS.state().souls[0]; assert.ok(Math.hypot(s.x - 200, s.y) < 120, 'it follows you');
  for (let i = 0; i < 30; i++) { const e = mk(80, 0, 10); SS.cast(player, AIM, 1); run(0.3); player.x = 0; player.y = 0; }
  assert.ok(SS.active().souls <= SS.TUNE.soulCap);
});

test('a throw that finds nothing flies out and fades quickly', () => {
  const { SS, run } = boot(); SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1);
  assert.equal(SS.active().spears, 1); run(0.2); assert.equal(SS.active().spears, 1); run(0.4); assert.equal(SS.active().spears, 0);
});

test('changing area drops the spears and souls', () => {
  const { SS, CC, mk, run } = boot(); mk(80, 0, 50); SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1); run(0.4); assert.ok(SS.active().souls + SS.active().spears > 0);
  CC.state.area = 'plains'; run(0.05); assert.equal(JSON.stringify(SS.active()), JSON.stringify({ spears: 0, souls: 0 }));
});

test('every phase draws without error', () => {
  const { SS, mk, run } = boot();
  const gradient = { addColorStop() {} }, ctx = new Proxy({}, { get: (t, m) => m === 'createRadialGradient' || m === 'createLinearGradient' ? () => gradient : m in t ? t[m] : () => {}, set: (t, m, v) => { t[m] = v; return true; } });
  mk(80, 0, 130); mk(150, 0); mk(110, 120);
  SS.cast({ x: 0, y: 0, stats: { dmg: 100 } }, AIM, 1);
  for (let i = 0; i < 400; i++) { SS.update(1 / 30); SS.draw(ctx, { x: 0, y: 0 }); } // flight, lodged, pulses, soul, fade
  SS.draw(ctx, { x: 0, y: 0 });
});

test('charge.js throws it, draws it, and the tree text describes it', () => {
  const charge = read('charge.js'), tree = read('skilltree.js'), html = read('index.html');
  assert.match(charge, /CC\.SoulSpear\.cast\(p, spearAim\(p\), scale\)/); assert.match(charge, /CC\.SoulSpear\.update\(dt\)/); assert.match(charge, /CC\.SoulSpear\.draw\(ctx, cam\)/);
  assert.match(tree, /Soul Spear.*three foes.*Foes that die impaled release souls that hunt for 10 s/); assert.match(html, /soulspear\.js/);
});
