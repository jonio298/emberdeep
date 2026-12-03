import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* Run in this realm so deepEqual sees the same prototypes. */
vm.runInThisContext(read('reforge.js'), { filename: 'reforge.js' });
const RF = globalThis.CC.Reforge;

let nextUid = 1;
const mk = (rarity, extra = {}) => ({ uid: nextUid++, slot: 'weapon', weaponType: 'sword', rarity, ilvl: 10, stats: { dmg: 10 + rarity }, ...extra });
const rollRng = roll => () => (roll + 0.5) / 10000;
const uidsOf = items => items.map(i => i.uid);
// inventory + equipment only: the ledger fields are created lazily by resolveReforge and are checked separately
const snap = x => JSON.stringify(x && x.inventory ? { i: x.inventory, e: x.equipment } : x);
const by = (q, rel) => q.outcomes.find(o => o.rel === rel);
// A generator that returns a valid item of the requested group and rank.
const gen = spec => ({ uid: 9000 + spec.rank * 10 + spec.ilvl, slot: spec.slot, weaponType: spec.weaponType || undefined, rarity: spec.rank, ilvl: spec.ilvl, stats: { dmg: 10 + spec.rank } });
function ctxOf(items, extra = {}) { return { inventory: items.slice(), equipment: {}, ...extra }; }

test('worked examples from the brief reproduce within one basis point', () => {
  let o = RF.computeOdds([0, 0, 0]);
  assert.equal(o.outcomes.find(x => x.rel === 'lower'), undefined);
  assert.equal(by(o, 'higher').bp, 3000); assert.equal(by(o, 'same').bp, 7000);
  o = RF.computeOdds([2, 2, 2, 2, 2]);
  assert.equal(by(o, 'higher').bp, 4000); assert.equal(by(o, 'same').bp, 4900); assert.equal(by(o, 'lower').bp, 1100);
  o = RF.computeOdds([0, 0, 2]);
  assert.ok(Math.abs(by(o, 'higher').bp - 1667) <= 1, String(by(o, 'higher').bp));
  assert.ok(Math.abs(by(o, 'same').bp - 6167) <= 1, String(by(o, 'same').bp));
  assert.ok(Math.abs(by(o, 'lower').bp - 2167) <= 1, String(by(o, 'lower').bp));
  // three matching rares: 30 / 55 / 15 straight from the table
  o = RF.computeOdds([2, 2, 2]);
  assert.deepEqual([by(o, 'higher').bp, by(o, 'same').bp, by(o, 'lower').bp], [3000, 5500, 1500]);
});

test('odds: more or better sacrifices help; mixed is not equal to all-high; caps and floors hold', () => {
  const up = r => by(RF.computeOdds(r), 'higher').bp;
  assert.ok(up([1, 1, 1, 1, 1]) > up([1, 1, 1]));
  assert.ok(up([2, 2, 2]) > up([2, 0, 0]));
  assert.ok(up([2, 0, 0]) < up([2, 2, 2]));
  assert.equal(by(RF.computeOdds([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 'higher').bp, 6500, 'upgrade is capped at 65%');
  // the 10% floor is only approached, never undercut, even with a high ceiling and one top item among commons
  assert.ok(by(RF.computeOdds([4, 0, 0], { maxOutputRank: 5 }), 'higher').bp >= 1000, 'upgrade has a 10% floor');
  assert.ok(by(RF.computeOdds([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 'lower').bp >= 500, 'downgrade has a 5% floor');
});

test('top reforge tier folds upgrade into same-tier; a legendary input cannot yield a legendary', () => {
  let o = RF.computeOdds([3, 3, 3]);
  assert.equal(o.outcomes.find(x => x.rel === 'higher'), undefined);
  assert.deepEqual(o.outcomes.map(x => [x.rel, x.rank, x.bp]), [['lower', 2, 1500], ['same', 3, 8500]]);
  o = RF.computeOdds([4, 4, 4]);
  assert.ok(o.outcomes.every(x => x.rank <= 3));
  assert.equal(o.base, 3);
});

test('a tier the generator cannot make is dropped and the rest renormalised to 10000', () => {
  let o = RF.computeOdds([1, 1, 1], undefined, [0, 2]);
  assert.deepEqual(o.outcomes.map(x => x.rel), ['lower', 'higher']);
  assert.equal(o.outcomes.reduce((a, x) => a + x.bp, 0), 10000);
  o = RF.computeOdds([1, 1, 1], undefined, [1, 2]);
  assert.deepEqual(o.outcomes.map(x => x.rel), ['same', 'higher']);
  assert.equal(RF.computeOdds([1, 1, 1], undefined, [4]).outcomes.length, 0);
  const items = [mk(1), mk(1), mk(1)];
  assert.equal(RF.getReforgeQuote(ctxOf(items), uidsOf(items), { availableRanks: [4] }).reason, 'no-valid-output');
  // availableRanks may be a per-group function
  const q = RF.getReforgeQuote(ctxOf(items), uidsOf(items), { availableRanks: g => (g === 'weapon:sword' ? [1, 2] : [0]) });
  assert.deepEqual(q.outcomes.map(x => x.rel), ['same', 'higher']);
});

test('displayed odds always total 10000 bp and tile the sampling intervals exactly (1500 random configurations)', () => {
  const rng = seeded(7);
  for (let t = 0; t < 1500; t++) {
    const n = 3 + Math.floor(rng() * 8), ranks = Array.from({ length: n }, () => Math.floor(rng() * 5));
    const avail = rng() < 0.3 ? [0, 1, 2, 3].filter(() => rng() < 0.7) : undefined;
    const o = RF.computeOdds(ranks, undefined, avail);
    if (!o.outcomes.length) { assert.ok(avail); continue; }
    let at = 0;
    for (const x of o.outcomes) { assert.equal(x.start, at); assert.ok(x.bp > 0); at = x.end; assert.equal(x.end - x.start, x.bp); }
    assert.equal(at, 10000, JSON.stringify({ ranks, avail }));
  }
});

test('boundary draws: first and last roll of every interval select exactly that outcome', () => {
  for (const ranks of [[0, 0, 0], [2, 2, 2, 2, 2], [0, 0, 2], [3, 3, 3], [1, 2, 3, 0]]) {
    const o = RF.computeOdds(ranks).outcomes;
    for (const x of o) {
      assert.equal(RF.sampleOutcome(o, rollRng(x.start)).outcome.rel, x.rel);
      assert.equal(RF.sampleOutcome(o, rollRng(x.end - 1)).outcome.rel, x.rel);
    }
    assert.equal(RF.sampleOutcome(o, rollRng(9999)).outcome, o[o.length - 1]);
  }
  assert.equal(RF.sampleOutcome(RF.computeOdds([0, 0, 0]).outcomes, () => 1), null);
});

test('monte carlo: 120k draws per configuration stay within 5 sigma of the displayed odds', () => {
  for (const [ranks, avail] of [[[0, 0, 0]], [[2, 2, 2, 2, 2]], [[0, 0, 2]], [[3, 3, 3]], [[1, 1, 1], [0, 2]], [[0, 1, 2, 3, 3, 1, 0]]]) {
    const o = RF.computeOdds(ranks, undefined, avail).outcomes, rng = seeded(41 + ranks.length), n = 120000, c = o.map(() => 0);
    for (let i = 0; i < n; i++) c[o.indexOf(RF.sampleOutcome(o, rng).outcome)]++;
    o.forEach((x, k) => {
      const p = x.bp / 10000, sd = Math.sqrt(n * p * (1 - p));
      assert.ok(Math.abs(c[k] - n * p) <= 5 * sd + 1, `${JSON.stringify(ranks)} ${x.rel}: ${c[k]} vs ${n * p}`);
    });
  }
});

test('groups come from slot and weaponType, never the name', () => {
  assert.equal(RF.groupOf({ slot: 'weapon', weaponType: 'axe', name: 'Sword of Doom' }), 'weapon:axe');
  assert.equal(RF.groupOf({ slot: 'weapon', weaponType: 'sword', name: 'Axe' }), 'weapon:sword');
  assert.equal(RF.groupOf({ slot: 'weapon', name: 'Sword' }), null);
  for (const s of ['armor', 'helm', 'gloves', 'boots', 'ring', 'amulet', 'trinket', 'charm']) assert.equal(RF.groupOf({ slot: s }), s);
  assert.equal(RF.groupOf({ name: 'Health Potion', kind: 'potion' }), null);
  assert.equal(RF.groupOf({ slot: 'flour' }), null);
  assert.equal(RF.groupOf(null), null);
});

test('rejects 0, 1 and 2 inputs and more than 10', () => {
  const items = Array.from({ length: 11 }, () => mk(0)), ctx = ctxOf(items), before = snap(ctx);
  for (const n of [0, 1, 2]) assert.equal(RF.getReforgeQuote(ctx, uidsOf(items.slice(0, n))).reason, 'too-few');
  assert.equal(RF.getReforgeQuote(ctx, uidsOf(items.slice(0, 10))).ok, true, '10 is allowed');
  assert.equal(RF.getReforgeQuote(ctx, uidsOf(items)).reason, 'too-many');
  assert.equal(RF.resolveReforge(ctx, uidsOf(items), 'x', 'op', Math.random, gen).reason, 'too-many');
  assert.equal(snap(ctx), before);
  assert.equal(RF.getReforgeQuote(ctx, 'abc').reason, 'invalid-request');
});

test('rejects mixed groups, repeated ids, missing ids, equipped, locked, quest, exclusive and non-equipment', () => {
  const a = mk(0), b = mk(1), c = mk(2);
  const axe = mk(1, { weaponType: 'axe' }), helm = mk(1, { slot: 'helm', weaponType: undefined });
  const equipped = mk(0), locked = mk(0, { locked: true }), quest = mk(0, { quest: true });
  const excl = mk(4, { casinoExclusive: true }), byId = mk(4, { id: 'fortunes-edge' }), potion = { uid: nextUid++, kind: 'potion', rarity: 0 };
  const ctx = ctxOf([a, b, c, axe, helm, equipped, locked, quest, excl, byId, potion]);
  ctx.equipment.weapon = equipped;
  const before = snap(ctx), cfg = { exclusiveIds: ['fortunes-edge'] };
  const q = (...u) => RF.getReforgeQuote(ctx, u, cfg);
  assert.equal(q(a.uid, b.uid, axe.uid).reason, 'mixed-group');
  assert.equal(q(a.uid, b.uid, helm.uid).reason, 'mixed-group');
  assert.equal(q(a.uid, b.uid, a.uid).reason, 'duplicate');
  assert.equal(q(a.uid, b.uid, String(a.uid)).reason, 'duplicate');
  assert.equal(q(a.uid, b.uid, 99999).reason, 'missing');
  assert.equal(q(a.uid, b.uid, equipped.uid).reason, 'equipped');
  assert.equal(q(a.uid, b.uid, locked.uid).reason, 'locked');
  assert.equal(q(a.uid, b.uid, quest.uid).reason, 'quest');
  assert.equal(q(a.uid, b.uid, excl.uid).reason, 'exclusive');
  assert.equal(q(a.uid, b.uid, byId.uid).reason, 'exclusive');
  assert.equal(q(a.uid, b.uid, potion.uid).reason, 'not-equipment');
  assert.equal(RF.getReforgeQuote(ctx, [a.uid, b.uid, mk(9, {}).uid]).reason, 'missing');
  assert.equal(q(a.uid, b.uid, c.uid).ok, true);
  // equipped via the item flag
  const flagged = mk(0, { equipped: true });
  assert.equal(RF.getReforgeQuote(ctxOf([a, b, flagged]), [a.uid, b.uid, flagged.uid]).reason, 'equipped');
  assert.equal(snap(ctx), before, 'quotes never mutate');
});

test('canSelect filters to the first pick\'s group and gives disabled reasons', () => {
  const a = mk(0), axe = mk(0, { weaponType: 'axe' }), locked = mk(0, { locked: true }), b = mk(3);
  const ctx = ctxOf([a, axe, locked, b]);
  assert.deepEqual(RF.canSelect(ctx, a.uid, []), { ok: true, reason: null });
  assert.equal(RF.canSelect(ctx, axe.uid, [a.uid]).reason, 'mixed-group');
  assert.equal(RF.canSelect(ctx, locked.uid, [a.uid]).reason, 'locked');
  assert.equal(RF.canSelect(ctx, a.uid, [a.uid]).reason, 'duplicate');
  assert.equal(RF.canSelect(ctx, b.uid, [a.uid]).ok, true, 'rarity may be mixed');
  assert.equal(RF.canSelect(ctx, 12345, [a.uid]).reason, 'missing');
  assert.equal(RF.canSelect(ctx, axe.uid, []).ok, true, 'removing the first pick frees the group');
});

test('quote: versioned, median level, warnings, no fee, stale after any change', () => {
  const items = [mk(0, { ilvl: 4 }), mk(2, { ilvl: 20 }), mk(3, { ilvl: 12 })], ctx = ctxOf(items);
  const q = RF.getReforgeQuote(ctx, uidsOf(items));
  assert.equal(q.ok, true); assert.equal(q.outputLevel, 12); assert.equal(q.group, 'weapon:sword'); assert.equal(q.fee, 0);
  assert.equal(q.highestRank, 3); assert.equal(q.n, 3);
  assert.equal(q.outcomes.reduce((a, o) => a + o.bp, 0), 10000);
  assert.ok(q.warnings.length >= 2);
  const even = [mk(0, { ilvl: 4 }), mk(0, { ilvl: 9 }), mk(0, { ilvl: 10 }), mk(0, { ilvl: 20 })];
  assert.equal(RF.getReforgeQuote(ctxOf(even), uidsOf(even)).outputLevel, 9, 'floor of mean of the two middle values (9, 10)');
  const huge = [mk(0, { ilvl: 500 }), mk(0, { ilvl: 500 }), mk(0, { ilvl: 500 })];
  assert.equal(RF.getReforgeQuote(ctxOf(huge), uidsOf(huge)).outputLevel, 99, 'clamped to the game limit');
  assert.equal(RF.getReforgeQuote(ctx, uidsOf(items)).version, q.version, 'deterministic');
  assert.equal(RF.getReforgeQuote(ctx, uidsOf(items).reverse()).version, q.version, 'order of selection does not matter');
  items[1].rarity = 3; // an input changed
  assert.notEqual(RF.getReforgeQuote(ctx, uidsOf(items)).version, q.version);
  items[1].rarity = 2;
  ctx.revision = 5;
  assert.notEqual(RF.getReforgeQuote(ctx, uidsOf(items)).version, q.version, 'inventory revision is part of the version');
});

test('stale or wrong quote versions are rejected with nothing changed and no draw', () => {
  const items = [mk(0), mk(1), mk(2), mk(1)], ctx = ctxOf(items), ids = uidsOf(items).slice(0, 3);
  const q = RF.getReforgeQuote(ctx, ids), before = snap(ctx);
  let draws = 0, made = 0;
  const rng = () => { draws++; return 0.5; }, g = s => { made++; return gen(s); };
  assert.equal(RF.resolveReforge(ctx, ids, 'nope', 'op1', rng, g).reason, 'stale-quote');
  assert.equal(RF.resolveReforge(ctx, ids, undefined, 'op2', rng, g).reason, 'stale-quote');
  ctx.revision = 1; // inventory changed after the quote
  assert.equal(RF.resolveReforge(ctx, ids, q.version, 'op3', rng, g).reason, 'stale-quote');
  ctx.revision = undefined;
  // swapping an input for another also invalidates the quote
  assert.equal(RF.resolveReforge(ctx, [ids[0], ids[1], items[3].uid], q.version, 'op4', rng, g).reason, 'stale-quote');
  assert.equal(draws, 0); assert.equal(made, 0);
  assert.equal(snap(ctx), before);
  assert.deepEqual(ctx.reforgeLedger, {});
});

test('an accepted reforge consumes the inputs and yields exactly one output of the same group', () => {
  for (const [slot, wt] of [['weapon', 'bow'], ['helm', undefined], ['charm', undefined]]) {
    const items = [mk(0, { slot, weaponType: wt }), mk(1, { slot, weaponType: wt }), mk(1, { slot, weaponType: wt }), mk(3, { slot, weaponType: wt })];
    const other = mk(2, { weaponType: 'axe' }), keep = { uid: nextUid++, kind: 'potion' };
    const ctx = ctxOf([...items, other, keep]), ids = uidsOf(items), q = RF.getReforgeQuote(ctx, ids);
    const specs = [];
    const r = RF.resolveReforge(ctx, ids, q.version, 'op-' + slot, rollRng(q.outcomes[0].start), s => { specs.push(s); return gen(s); });
    assert.equal(r.ok, true); assert.equal(r.replay, false);
    assert.equal(specs.length, 1);
    assert.equal(specs[0].group, q.group); assert.equal(specs[0].ilvl, q.outputLevel);
    assert.equal(RF.groupOf(r.output), q.group);
    assert.equal(ctx.inventory.length, 3 - 0 + 0 + 0, 'inputs gone, one output added, others untouched');
    assert.ok(ctx.inventory.includes(r.output) && ctx.inventory.includes(other) && ctx.inventory.includes(keep));
    for (const it of items) assert.ok(!ctx.inventory.includes(it));
    assert.equal(r.consumed.length, 4);
    assert.equal(r.outcome, q.outcomes[0].rel); assert.equal(r.output.rarity, q.outcomes[0].rank);
  }
});

test('boundary draws through resolveReforge deliver the rank of the interval that was hit, with one draw each', () => {
  const base = [mk(2), mk(2), mk(2), mk(2), mk(2)];
  const q0 = RF.getReforgeQuote(ctxOf(base), uidsOf(base));
  for (const o of q0.outcomes) for (const roll of [o.start, o.end - 1]) {
    const items = base.map(i => ({ ...i })), ctx = ctxOf(items), q = RF.getReforgeQuote(ctx, uidsOf(items));
    let draws = 0;
    const r = RF.resolveReforge(ctx, uidsOf(items), q.version, 'b' + roll, () => { draws++; return (roll + 0.5) / 10000; }, gen);
    assert.equal(draws, 1);
    assert.equal(r.outcome, o.rel); assert.equal(r.output.rarity, o.rank); assert.equal(r.roll, roll);
  }
});

test('result labels: a higher tier with weaker stats is not called an upgrade', () => {
  const inputs = [mk(1, { stats: { dmg: 10 } }), mk(1, { stats: { dmg: 12 } }), mk(0, { stats: { dmg: 3 } })];
  assert.equal(RF.classifyResult(inputs, mk(2, { stats: { dmg: 20 } })), 'upgraded');
  assert.equal(RF.classifyResult(inputs, mk(2, { stats: { dmg: 5 } })), 'higher-tier-weaker-stats');
  assert.equal(RF.classifyResult(inputs, mk(1, { stats: { dmg: 1 } })), 'same-tier');
  assert.equal(RF.classifyResult(inputs, mk(0)), 'lower-tier');
});

test('a bad generator result, exclusive output or failed commit leaves inventory and ledger untouched', () => {
  const items = [mk(1), mk(1), mk(1)], bystander = mk(0), ctx = ctxOf([...items, bystander]), ids = uidsOf(items), q = RF.getReforgeQuote(ctx, ids), before = snap(ctx), rng = rollRng(0);
  const run = (g, opts) => RF.resolveReforge(ctx, ids, q.version, 'bad', rng, g, opts);
  assert.equal(run(() => { throw new Error('x'); }).reason, 'generator-failed');
  assert.equal(run(() => null).reason, 'generator-mismatch');
  assert.equal(run(s => ({ ...gen(s), weaponType: 'axe' })).reason, 'generator-mismatch');
  assert.equal(run(s => ({ ...gen(s), slot: 'helm', weaponType: undefined })).reason, 'generator-mismatch');
  assert.equal(run(s => ({ ...gen(s), rarity: s.rank + 1 })).reason, 'generator-mismatch');
  assert.equal(run(s => ({ ...gen(s), casinoExclusive: true })).reason, 'exclusive-output');
  assert.equal(run(s => ({ ...gen(s), id: 'fe' }), { cfg: { exclusiveIds: ['fe'] } }).reason, 'exclusive-output');
  assert.equal(run(s => ({ ...gen(s), uid: bystander.uid })).reason, 'duplicate-output-uid');
  assert.equal(run(gen, { commit: () => false }).reason, 'commit-failed');
  assert.equal(run(gen, { commit: () => { throw new Error('save'); } }).reason, 'commit-failed');
  assert.equal(snap(ctx), before);
  assert.deepEqual(ctx.reforgeLedger, {});
  assert.equal(run(gen).ok, true, 'the same operation can succeed once the fault is gone');
});

test('a repeated operationId replays without consuming or generating again', () => {
  const items = [mk(1), mk(1), mk(1), mk(0)], ctx = ctxOf(items), ids = uidsOf(items).slice(0, 3), q = RF.getReforgeQuote(ctx, ids);
  let made = 0;
  const g = s => { made++; return gen(s); };
  const a = RF.resolveReforge(ctx, ids, q.version, 'same', rollRng(0), g);
  const afterFirst = snap(ctx.inventory);
  const b = RF.resolveReforge(ctx, ids, q.version, 'same', rollRng(0), g);
  assert.equal(b.replay, true); assert.equal(b.outputUid, a.output.uid);
  assert.equal(made, 1); assert.equal(snap(ctx.inventory), afterFirst);
  assert.equal(RF.resolveReforge(ctx, ids, q.version, '', rollRng(0), g).reason, 'invalid-operation');
  // survives a save round trip
  const reload = JSON.parse(JSON.stringify({ inventory: ctx.inventory, equipment: {}, reforgeLedger: ctx.reforgeLedger, reforgeOrder: ctx.reforgeOrder }));
  assert.equal(RF.resolveReforge(reload, ids, q.version, 'same', rollRng(0), g).replay, true);
  assert.equal(made, 1);
});

test('the operation ledger stays bounded', () => {
  const ctx = ctxOf([]);
  for (let i = 0; i < RF.LEDGER_MAX + 10; i++) {
    const items = [mk(0), mk(0), mk(0)];
    ctx.inventory.push(...items);
    const q = RF.getReforgeQuote(ctx, uidsOf(items));
    assert.equal(RF.resolveReforge(ctx, uidsOf(items), q.version, 'o' + i, rollRng(0), s => ({ ...gen(s), uid: 100000 + i })).ok, true);
  }
  assert.equal(ctx.reforgeOrder.length, RF.LEDGER_MAX);
  assert.equal(Object.keys(ctx.reforgeLedger).length, RF.LEDGER_MAX);
});

test('rng must be a function giving [0,1); nothing is consumed otherwise', () => {
  const items = [mk(0), mk(0), mk(0)], ctx = ctxOf(items), ids = uidsOf(items), q = RF.getReforgeQuote(ctx, ids), before = snap(ctx);
  assert.equal(RF.resolveReforge(ctx, ids, q.version, 'r1', () => 1, gen).reason, 'bad-rng');
  assert.equal(RF.resolveReforge(ctx, ids, q.version, 'r2', () => NaN, gen).reason, 'bad-rng');
  assert.equal(RF.resolveReforge(ctx, ids, q.version, 'r3', null, gen).reason, 'invalid-request');
  assert.equal(RF.resolveReforge(ctx, ids, q.version, 'r4', rollRng(0), null).reason, 'invalid-request');
  assert.equal(snap(ctx), before);
});
