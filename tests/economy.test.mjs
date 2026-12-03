import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

/* The town shops' economy (economy.js), Fortune's Edge (town_shops.js) and how they sit on the real item generator (loot.js). */
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function boot() {
  const store = {};
  const sb = { console, Math, Date, JSON, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } } };
  sb.window = sb; vm.createContext(sb);
  for (const f of ['loot.js', 'legendary_weapons.js', 'legendary.js', 'economy.js', 'casino_slots.js', 'reforge.js', 'town_shops.js']) vm.runInContext(read(f), sb, { filename: f });
  return sb.CC;
}
const CC = boot(), E = CC.Economy, L = CC.Loot;
const plain = o => JSON.parse(JSON.stringify(o));
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hero(level = 10, classId = 'swordsman', gold = 100000) {
  const s = { gold, inventory: [], potions: 0, manaPotions: 0 };
  const ctx = { level, classId, makeItem: L.makeItem, usableBy: L.usableBy, newUid: L.nextUid, hydrate: L.hydrate, equipment: {}, rng: seeded(level * 7 + classId.length) };
  return { s, ctx };
}
let op = 0; const id = () => 'op-' + (++op);

test('blacksmith stock: level-appropriate, class-usable, never legendary or casino-exclusive, at every level', () => {
  for (const cls of ['swordsman', 'wizard', 'thief', 'necromancer']) for (const level of [1, 5, 12, 30, 60]) {
    const { s, ctx } = hero(level, cls);
    const st = E.getStock(s, 'smith', ctx), weapons = st.entries.filter(e => e.tab === 'weapons'), armor = st.entries.filter(e => e.tab === 'armor');
    assert.ok(weapons.length >= 5, cls + ' L' + level + ' has at least 5 weapons');
    assert.ok(armor.length >= 3, cls + ' L' + level + ' has armor');
    for (const e of st.entries) {
      assert.equal(e.kind, 'gear');
      assert.ok(!e.item.legendary && !e.item.casinoExclusive, 'no legendary stock');
      assert.ok(L.usableBy(e.item, cls), 'usable by ' + cls);
      assert.ok(e.item.reqLevel <= level + 2, 'at most two levels above you');
      if (!e.aspirational) assert.ok(e.item.reqLevel <= level && e.item.reqLevel >= Math.max(1, level - 3), 'usable stock is near your level');
      assert.ok(e.price > E.sellPriceOf(e.item), 'sells back for less than it costs');
    }
    assert.ok(weapons.every(e => e.item.slot === 'weapon'));
    assert.ok(weapons.filter(e => E.weaponFits(e.item, cls)).length >= weapons.length - 1, cls + ' gets its own weapon families');
    assert.ok(weapons.some(e => !e.aspirational && e.item.rarity === 0), 'a plain piece you can wear now');
  }
});

test('stock is generated once, survives a save, and refreshes only when the hero levels up', () => {
  const { s, ctx } = hero(8);
  const a = plain(E.getStock(s, 'smith', ctx));
  const loaded = JSON.parse(JSON.stringify(s)); // what save_game.js writes and reads back
  const b = plain(E.getStock(loaded, 'smith', ctx));
  assert.deepEqual(b.entries.map(e => e.id), a.entries.map(e => e.id), 'reopening never rerolls');
  assert.equal(b.revision, a.revision);
  const c = E.getStock(loaded, 'smith', { ...ctx, level: 9 });
  assert.equal(c.revision, a.revision + 1, 'a level up brings new stock');
  assert.equal(c.level, 9);
});

test('buying: validation first, then one charge and one delivery; a repeated operation id changes nothing', () => {
  const { s, ctx } = hero(10, 'swordsman', 1000);
  const st = E.getStock(s, 'smith', ctx), e = st.entries.find(x => !x.aspirational);
  for (const q of [0, -1, 1.5, NaN]) assert.equal(E.buy(s, 'smith', e.id, q, id(), ctx).reason, 'invalid-quantity');
  assert.equal(E.buy(s, 'smith', 'smith:999:0', 1, id(), ctx).reason, 'stale-stock');
  assert.equal(s.gold, 1000);
  const opId = id(), r1 = E.buy(s, 'smith', e.id, 1, opId, ctx);
  assert.ok(r1.ok); assert.equal(s.gold, 1000 - e.price); assert.equal(s.inventory.length, 1);
  const r2 = E.buy(s, 'smith', e.id, 1, opId, ctx);
  assert.ok(r2.replay); assert.equal(s.gold, 1000 - e.price, 'charged once'); assert.equal(s.inventory.length, 1, 'delivered once');
  assert.equal(E.buy(s, 'smith', e.id, 1, id(), ctx).reason, 'sold-out', 'one of each piece');
  assert.equal(typeof s.inventory[0].compare, 'function', 'the bought item is hydrated');
});

test('buying is refused for too little gold, a full pack, a locked level and previews', () => {
  const { s, ctx } = hero(10, 'swordsman', 1000);
  const st = E.getStock(s, 'smith', ctx), e = st.entries.find(x => !x.aspirational), hi = st.entries.find(x => x.aspirational);
  s.gold = e.price - 1; assert.equal(E.buy(s, 'smith', e.id, 1, id(), ctx).reason, 'insufficient-gold');
  s.gold = 1e6; s.inventory = Array.from({ length: 40 }, () => ({ uid: L.nextUid(), slot: 'ring', rarity: 0, stats: {}, value: 1 }));
  assert.equal(E.buy(s, 'smith', e.id, 1, id(), ctx).reason, 'inventory-full');
  s.inventory = []; assert.equal(E.buy(s, 'smith', hi.id, 1, id(), ctx).reason, 'level-locked');
  const goods = E.getStock(s, 'trader', ctx), pot = goods.entries.find(x => x.mat === 'cook:pot');
  assert.ok(pot.preview); assert.equal(E.buy(s, 'trader', pot.id, 1, id(), ctx).reason, 'preview');
  assert.equal(s.gold, 1e6, 'nothing was charged');
});

test('general goods: potions and stackable cooking / fishing materials with stable ids and stack limits', () => {
  const { s, ctx } = hero(3, 'thief', 10000);
  const st = E.getStock(s, 'trader', ctx), tabs = new Set(st.entries.map(e => e.tab));
  for (const t of ['supplies', 'cooking', 'fishing']) assert.ok(tabs.has(t), t);
  const hp = st.entries.find(e => e.kind === 'potion' && e.potion === 'health');
  assert.ok(E.buy(s, 'trader', hp.id, 3, id(), ctx).ok); assert.equal(s.potions, 3);
  const worms = st.entries.find(e => e.mat === 'fish:worms'), rod = st.entries.find(e => e.mat === 'fish:rod');
  assert.ok(E.buy(s, 'trader', worms.id, 99, id(), ctx).ok); assert.equal(s.materials['fish:worms'], 99);
  assert.equal(E.buy(s, 'trader', worms.id, 1, id(), ctx).reason, 'stack-full');
  assert.ok(E.buy(s, 'trader', rod.id, 1, id(), ctx).ok);
  assert.equal(E.buy(s, 'trader', rod.id, 1, id(), ctx).reason, 'stack-full', 'one rod is enough');
  const saved = JSON.parse(JSON.stringify(s)); assert.equal(saved.materials['fish:worms'], 99, 'materials survive a save');
  for (const m of E.MATERIALS) { assert.match(m.id, /^(cook|fish):[a-z0-9]+$/); assert.ok(m.sell < m.price); assert.ok(m.stack >= 1); assert.ok(m.future); }
});

test('selling: the pack price, never an equipped or protected item, materials one by one', () => {
  const { s, ctx } = hero(10);
  const a = L.makeItem(8, 1, 'helm', 'swordsman', 10), worn = L.makeItem(8, 1, 'weapon', 'swordsman', 10), fe = CC.Shops.makeFortune(10);
  s.inventory.push(a, fe); s.materials = { 'cook:salt': 2 };
  assert.equal(E.sell(s, { uid: fe.uid }, 1, id(), ctx).reason, 'protected');
  s.inventory.push(worn); assert.equal(E.sell(s, { uid: worn.uid }, 1, id(), { equipment: { weapon: worn } }).reason, 'equipped');
  const g0 = s.gold, r = E.sell(s, { uid: a.uid }, 1, id(), {});
  assert.ok(r.ok); assert.equal(s.gold, g0 + a.value); assert.ok(!s.inventory.includes(a));
  assert.ok(E.sell(s, { material: 'cook:salt' }, 1, id(), {}).ok); assert.equal(s.materials['cook:salt'], 1);
  assert.equal(E.sell(s, { material: 'cook:salt' }, 2, id(), {}).reason, 'missing-item');
});

test("Fortune's Edge: casino exclusive, bound, never rolled by any generator, protected from the Crucible", () => {
  const fe = CC.Shops.makeFortune(14);
  assert.equal(fe.name, "Fortune's Edge"); assert.equal(fe.slot, 'weapon'); assert.equal(fe.weaponType, 'sword');
  assert.ok(fe.legendary && fe.casinoExclusive && fe.bound); assert.equal(fe.itemId, 'fortunes_edge');
  assert.equal(fe.reqLevel, 14, 'the winner can wield it'); assert.equal(fe.classReq, null, 'any class');
  assert.ok(!L.LEGENDS.some(l => l.name === "Fortune's Edge"), 'not in the legendary pool');
  const old = Math.random; let seed = seeded(99);
  L.setRandom(seed);
  for (let i = 0; i < 4000; i++) { const it = L.makeItem(1 + (i % 60), 4, i % 2 ? 'weapon' : undefined, null, 1 + (i % 60)); assert.notEqual(it.name, "Fortune's Edge"); }
  for (let i = 0; i < 4000; i++) { const it = L.rollItem(1 + (i % 40), 30, 0, null, 'boss', 60); assert.notEqual(it.name, "Fortune's Edge"); }
  L.setRandom(old);
  assert.equal(CC.Reforge.itemProblem({ inventory: [fe], equipment: {} }, fe, { exclusiveIds: ['fortunes_edge'] }), 'exclusive');
});

test('Loaded Fate: a 10% bonus strike for 60% of the hit, 1.5 s cooldown, never triggered by its own strike', () => {
  const H = CC.Legendary.HANDLERS.loaded_fate; assert.ok(H && H.onHit);
  const hits = [], X = { now: 0, st: p => p._lg || (p._lg = {}), hurt: (e, d) => hits.push(d), text() {}, burst() {}, ring() {} }, p = {}, e = { x: 0, y: 0 };
  const old = Math.random; Math.random = () => 0; // every roll would proc
  try {
    H.onHit(X, p, e, 100, 'slash', { melee: true }); assert.deepEqual(hits, [60]);
    X.now = 1.0; H.onHit(X, p, e, 100, 'slash', { melee: true }); assert.equal(hits.length, 1, 'cooldown');
    X.now = 1.6; H.onHit(X, p, e, 50, 'magic', { spell: true }); assert.equal(hits.length, 1, 'spells do not proc');
    H.onHit(X, p, e, 50, 'slash', { melee: true }); assert.deepEqual(hits, [60, 30]);
    Math.random = () => 0.1; X.now = 10; H.onHit(X, p, e, 100, 'slash', { melee: true }); assert.equal(hits.length, 2, 'exactly 10%: 0.10 does not proc');
  } finally { Math.random = old; }
});

test('economy review: no buy / sell / reforge loop pays, and the slots return less than the stake', (t) => {
  const level = 12, { s, ctx } = hero(level, 'swordsman');
  // every piece of stock costs more than it sells for, in every shop
  for (const m of Object.keys(E.MERCHANTS)) for (const e of E.getStock(s, m, ctx).entries) if (e.kind === 'gear') assert.ok(e.price > E.sellPriceOf(e.item));
  // buy three, reforge them: the average result sells for less than the three cost
  L.setRandom(seeded(5)); let cost = 0, back = 0;
  for (let i = 0; i < 400; i++) {
    const ins = [0, 0, 0].map(() => L.makeItem(E.ilvlForReq(level), 1, 'helm', 'swordsman', level)); cost += ins.reduce((a, it) => a + E.priceOf(it), 0);
    const odds = CC.Reforge.computeOdds([1, 1, 1]), r = Math.random() * 10000, o = odds.outcomes.find(x => r < x.end) || odds.outcomes.at(-1);
    back += E.sellPriceOf(L.makeItem(E.ilvlForReq(level), o.rank, 'helm', 'swordsman', level));
  }
  assert.ok(back < cost * 0.5, 'reforging bought gear loses gold (' + back + ' back for ' + cost + ')');
  L.setRandom(Math.random);
  // slots: expected gold back per spin at the level-scaled stake, counting coin payouts, potions at the shop price and the resale value of prizes
  const P = CC.CasinoSlots.PAYTABLE;
  for (const lv of [1, 5, 12, 30, 60]) {
    L.setRandom(seeded(lv));
    const gearVal = r => { let v = 0; for (let i = 0; i < 200; i++) v += L.makeItem(E.ilvlForReq(lv), r, i % 2 ? 'weapon' : 'helm', 'swordsman', lv).value; return v / 200; };
    const vC = gearVal(0), vU = gearVal(1), vR = gearVal(2), vE = gearVal(3);
    let charm = 0; for (let i = 0; i < 200; i++) charm += L.makeItem(E.ilvlForReq(lv), [0, 0, 1, 2][i % 4], 'charm').value; charm /= 200;
    L.setRandom(Math.random);
    for (const bet of P.bets) {
      const stake = CC.CasinoSlots.stakeFor(bet, lv), o = P.odds[bet].map(b => b / 10000), pot = P.potionQuantity[bet] * 30;
      const ev = o[1] * stake * 2 + o[2] * pot + o[3] * (0.7 * vC + 0.3 * vU) + o[4] * vR + o[5] * charm + o[6] * vE;
      t.diagnostic('level ' + lv + ', stake ' + stake + ' (tier ' + bet + '): expected return ' + ev.toFixed(1) + ' gold (' + (100 * ev / stake).toFixed(0) + '%), jackpot not counted');
      assert.ok(ev < stake * 0.95, 'the slots are a gold sink at level ' + lv + ', tier ' + bet);
    }
  }
});
