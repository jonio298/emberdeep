import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* Run in this realm (not a separate vm context) so deepEqual sees the same Object/Array prototypes. */
function boot() {
  vm.runInThisContext(read('casino_slots.js'), { filename: 'casino_slots.js' });
  return globalThis.CC.CasinoSlots;
}
const Slots = boot();
const LEG = 'fortunes-edge';
const OPTS = { legendaryItemId: LEG };
const rollRng = roll => () => (roll + 0.5) / 10000;
const OUT = ['none', 'gold', 'potion', 'gear', 'rare', 'charm', 'epic', 'legendary'];
const WIN = { gold: 'coin', potion: 'potion', gear: 'sword', rare: 'shield', charm: 'charm', epic: 'gem', legendary: 'sigil' };

test('every tier totals exactly 10000 bp and the intervals tile 0..9999', () => {
  assert.deepEqual([...Slots.BETS], [25, 75, 150]);
  for (const b of Slots.BETS) {
    const odds = [...Slots.PAYTABLE.odds[b]];
    assert.equal(odds.length, 8);
    assert.equal(odds.reduce((a, c) => a + c, 0), 10000);
    let at = 0;
    for (let i = 0; i < 8; i++) {
      const lo = Slots.outcomeForRoll(b, at);
      assert.equal(lo.outcome, OUT[i]); assert.equal(lo.start, at);
      at += odds[i];
      assert.equal(Slots.outcomeForRoll(b, at - 1).outcome, OUT[i]);
    }
    assert.equal(at, 10000);
    assert.equal(Slots.outcomeForRoll(b, 10000), null);
    assert.equal(Slots.outcomeForRoll(b, -1), null);
  }
  assert.equal(Slots.outcomeForRoll(30, 5), null);
});

test('published odds match the brief 7.2 table', () => {
  assert.deepEqual([...Slots.PAYTABLE.odds[25]], [3800, 2000, 1700, 1500, 600, 300, 90, 10]);
  assert.deepEqual([...Slots.PAYTABLE.odds[75]], [3500, 1900, 1700, 1600, 800, 350, 130, 20]);
  assert.deepEqual([...Slots.PAYTABLE.odds[150]], [3200, 1800, 1600, 1700, 1000, 450, 210, 40]);
});

test('boundary draws map to the right outcome, reward and symbols for all 8 categories at all 3 tiers', () => {
  for (const b of Slots.BETS) {
    for (let i = 0; i < 8; i++) {
      const first = [...Slots.PAYTABLE.odds[b]].slice(0, i).reduce((a, c) => a + c, 0);
      const last = first + Slots.PAYTABLE.odds[b][i] - 1;
      for (const roll of [first, last]) {
        const st = { gold: 1000 };
        const res = Slots.resolveSlotSpin(st, b, `op-${b}-${i}-${roll}`, rollRng(roll), OPTS);
        assert.ok(res.ok, `${b}/${OUT[i]}/${roll}`);
        assert.equal(res.outcome, OUT[i]); assert.equal(res.roll, roll);
        assert.equal(res.win, i > 0);
        if (i === 0) {
          assert.equal(new Set(res.symbols).size, 3, 'a loss shows three different symbols');
          assert.ok(!res.symbols.includes('sigil'));
        } else assert.deepEqual(res.symbols, [WIN[OUT[i]], WIN[OUT[i]], WIN[OUT[i]]]);
        const pay = res.reward.kind === 'gold' ? res.reward.amount : 0;
        assert.equal(st.gold, 1000 - b + pay);
      }
    }
  }
});

test('reward descriptors by category', () => {
  const spin = (b, o, pos) => {
    const first = [...Slots.PAYTABLE.odds[b]].slice(0, o).reduce((a, c) => a + c, 0);
    return Slots.resolveSlotSpin({ gold: 1000 }, b, 'x', rollRng(first + pos), OPTS).reward;
  };
  for (const b of Slots.BETS) {
    assert.deepEqual(spin(b, 1, 0), { kind: 'gold', amount: b * 2 });
    assert.equal(spin(b, 2, 0).quantity, { 25: 1, 75: 2, 150: 3 }[b]);
    assert.equal(spin(b, 4, 0).rarity, 'rare');
    assert.equal(spin(b, 6, 0).rarity, 'epic');
    assert.deepEqual(spin(b, 7, 0), { kind: 'legendary', itemId: LEG });
    assert.equal(spin(b, 3, 0).rarity, 'common');
    const gw = Slots.PAYTABLE.odds[b][3];
    assert.equal(spin(b, 3, gw - 1).rarity, 'uncommon');
    assert.equal(spin(b, 5, 0).rarity, 'common');
    assert.equal(spin(b, 5, Slots.PAYTABLE.odds[b][5] - 1).rarity, 'rare');
  }
});

test('zero gold and short gold: nothing charged, no draw, no award', () => {
  let draws = 0, delivered = 0;
  const rng = () => { draws++; return 0.999; };
  const opts = { legendaryItemId: LEG, deliver: () => { delivered++; return true; } };
  for (const gold of [0, 24]) {
    const st = { gold };
    assert.deepEqual(Slots.resolveSlotSpin(st, 25, 'z', rng, opts), { ok: false, reason: 'insufficient-gold' });
    assert.equal(st.gold, gold);
  }
  assert.equal(Slots.getSlotQuote({ gold: 0 }, 25, OPTS).reason, 'insufficient-gold');
  assert.equal(Slots.getSlotQuote({ gold: 25 }, 25, OPTS).ok, true);
  assert.equal(Slots.getSlotQuote({ gold: 500 }, 30, OPTS).reason, 'invalid-bet');
  assert.equal(draws, 0); assert.equal(delivered, 0);
});

test('invalid inputs are rejected before any mutation', () => {
  const st = { gold: 500 };
  for (const [bet, op, rng] of [[30, 'a', Math.random], [25, '', Math.random], [25, 7, Math.random], [25, 'a', null], [25, 'a', () => 1], [25, 'a', () => NaN]]) {
    assert.equal(Slots.resolveSlotSpin(st, bet, op, rng, OPTS).ok, false);
  }
  assert.equal(st.gold, 500);
  assert.equal(Slots.resolveSlotSpin({ gold: 12.5 }, 25, 'a', Math.random, OPTS).reason, 'invalid-gold');
  assert.equal(Slots.resolveSlotSpin({ gold: 500 }, 25, 'a', Math.random, {}).reason, 'legendary-unavailable');
});

test('rng is drawn exactly once per spin', () => {
  let draws = 0;
  const rng = () => { draws++; return 0.5; };
  Slots.resolveSlotSpin({ gold: 100 }, 75, 'once', rng, OPTS);
  assert.equal(draws, 1);
});

test('in-flight double spin (re-entrant from deliver) charges and awards at most once', () => {
  const st = { gold: 1000 };
  let delivered = 0, inner = null;
  const opts = {
    legendaryItemId: LEG,
    deliver: () => { delivered++; inner = Slots.resolveSlotSpin(st, 25, 'second', rollRng(3800 + 2000 + 1700), opts); return true; }
  };
  const res = Slots.resolveSlotSpin(st, 25, 'first', rollRng(3800 + 2000 + 1700), opts); // gear outcome
  assert.ok(res.ok);
  assert.deepEqual(inner, { ok: false, reason: 'in-flight' });
  assert.equal(delivered, 1);
  assert.equal(st.gold, 975);
  assert.equal(st.inFlight, false);
});

test('a repeated operationId replays the stored result without charging or awarding again', () => {
  const st = { gold: 1000 };
  let delivered = 0, draws = 0;
  const opts = { legendaryItemId: LEG, deliver: () => { delivered++; return true; } };
  const rng = () => { draws++; return (3800 + 2000 + 1700 + 5.5) / 10000; };
  const a = Slots.resolveSlotSpin(st, 25, 'same', rng, opts);
  const b = Slots.resolveSlotSpin(st, 25, 'same', rng, opts);
  assert.equal(a.replay, false); assert.equal(b.replay, true);
  assert.deepEqual({ ...b, replay: false }, a);
  assert.equal(st.gold, 975); assert.equal(delivered, 1); assert.equal(draws, 1);
  // a different bet under the same id is still the stored spin
  assert.equal(Slots.resolveSlotSpin(st, 150, 'same', rng, opts).bet, 25);
  assert.equal(st.gold, 975);
});

test('the ledger survives a JSON save round trip and stays bounded', () => {
  const st = { gold: 1e9 };
  for (let i = 0; i < Slots.LEDGER_MAX + 20; i++) Slots.resolveSlotSpin(st, 25, 'op' + i, rollRng(0), OPTS);
  assert.equal(st.order.length, Slots.LEDGER_MAX);
  assert.equal(Object.keys(st.ledger).length, Slots.LEDGER_MAX);
  const reload = JSON.parse(JSON.stringify(st));
  const gold = reload.gold;
  assert.equal(Slots.resolveSlotSpin(reload, 25, 'op' + (Slots.LEDGER_MAX + 19), rollRng(0), OPTS).replay, true);
  assert.equal(reload.gold, gold);
});

test('failed preflight, failed delivery or a throwing delivery leave gold and ledger untouched', () => {
  const gearRoll = 3800 + 2000 + 1700;
  let st = { gold: 100 };
  assert.equal(Slots.resolveSlotSpin(st, 25, 'p', rollRng(gearRoll), { ...OPTS, preflight: () => ({ ok: false, reason: 'inventory-full' }) }).reason, 'inventory-full');
  assert.equal(Slots.resolveSlotSpin(st, 25, 'p', rollRng(gearRoll), { ...OPTS, preflight: () => false }).reason, 'preflight-rejected');
  assert.equal(Slots.resolveSlotSpin(st, 25, 'd', rollRng(gearRoll), { ...OPTS, deliver: () => ({ ok: false, reason: 'save-failed' }) }).reason, 'save-failed');
  assert.equal(Slots.resolveSlotSpin(st, 25, 't', rollRng(gearRoll), { ...OPTS, deliver: () => { throw new Error('boom'); } }).reason, 'delivery-failed');
  assert.equal(st.gold, 100);
  assert.deepEqual(st.ledger, {}); assert.deepEqual(st.order, []);
  // the same operation can then be retried and succeeds once
  const ok = Slots.resolveSlotSpin(st, 25, 'd', rollRng(gearRoll), { ...OPTS, deliver: () => true });
  assert.ok(ok.ok); assert.equal(st.gold, 75);
});

test('preflight runs before the draw so a rejected spin never consumes randomness', () => {
  let draws = 0;
  Slots.resolveSlotSpin({ gold: 100 }, 25, 'pf', () => { draws++; return 0.5; }, { ...OPTS, preflight: () => false });
  assert.equal(draws, 0);
});

test('jackpot with no injected legendary id is rejected, never downgraded to a loss', () => {
  const st = { gold: 100 };
  assert.equal(Slots.resolveSlotSpin(st, 25, 'j', rollRng(9999), {}).reason, 'legendary-unavailable');
  assert.equal(st.gold, 100);
});

test('deliver receives the legendary item id only on a jackpot, and gold/loss never call deliver', () => {
  const seen = [];
  const opts = { ...OPTS, deliver: r => { seen.push(r); return true; } };
  Slots.resolveSlotSpin({ gold: 100 }, 25, 'l', rollRng(0), opts);
  Slots.resolveSlotSpin({ gold: 100 }, 25, 'g', rollRng(3800), opts);
  assert.equal(seen.length, 0);
  Slots.resolveSlotSpin({ gold: 100 }, 25, 'jp', rollRng(9999), opts);
  assert.deepEqual(seen, [{ kind: 'legendary', itemId: LEG }]);
});

test('monte carlo: 100k+ full spins per tier land within 5 sigma of the published odds', () => {
  for (const b of Slots.BETS) {
    const rng = seeded(1000 + b), n = 120000, counts = new Array(8).fill(0);
    const gear = { common: 0, uncommon: 0 }, st = { gold: 1e12 };
    for (let i = 0; i < n; i++) {
      const r = Slots.resolveSlotSpin(st, b, 'mc' + i, rng, OPTS);
      counts[OUT.indexOf(r.outcome)]++;
      if (r.outcome === 'gear') gear[r.reward.rarity]++;
      assert.equal(r.win, r.outcome !== 'none');
    }
    for (let k = 0; k < 8; k++) {
      const p = Slots.PAYTABLE.odds[b][k] / 10000, sd = Math.sqrt(n * p * (1 - p));
      assert.ok(Math.abs(counts[k] - n * p) <= 5 * sd + 1, `bet ${b} ${OUT[k]}: ${counts[k]} vs ${n * p}`);
    }
    const g = counts[3], sdg = Math.sqrt(g * 0.7 * 0.3);
    assert.ok(Math.abs(gear.common - g * 0.7) <= 5 * sdg + 1, `bet ${b} gear common ${gear.common}/${g}`);
    // faucet/sink sanity: expected gold paid out is below the stake
    const expGold = Slots.PAYTABLE.odds[b][1] / 10000 * b * 2;
    assert.ok(expGold < b);
  }
});

test('cabinet state machine: phases, single in-flight spin, skip/close never reroll', () => {
  const st = { gold: 500 };
  let draws = 0;
  const rng = () => { draws++; return (3800 + 2000 + 1700 + 1) / 10000; };
  const m = Slots.createSlotMachine(st, OPTS);
  assert.equal(m.phase, 'idle');
  const res = m.spin(75, 'm1', rng);
  assert.ok(res.ok); assert.equal(m.phase, 'spinning'); assert.equal(st.gold, 425);
  assert.deepEqual(m.spin(75, 'm2', rng), { ok: false, reason: 'busy' });
  assert.equal(st.gold, 425); assert.equal(draws, 1);
  assert.equal(m.dismiss(), false, 'cannot dismiss mid-spin');
  assert.equal(m.tick(900), 'stopping');
  assert.deepEqual(m.reelsStopped, [true, false, false]);
  assert.equal(m.tick(250), 'stopping');
  assert.deepEqual(m.reelsStopped, [true, true, false]);
  assert.equal(m.tick(250), 'result');
  assert.deepEqual(m.reelsStopped, [true, true, true]);
  assert.equal(m.result.symbols.join(), 'sword,sword,sword');
  assert.equal(m.dismiss(), true); assert.equal(m.phase, 'idle');
  // close during animation: result stays, nothing rerolled or recharged
  m.spin(25, 'm3', rng); m.tick(100);
  assert.equal(m.close(), true);
  assert.equal(m.phase, 'idle'); assert.equal(st.gold, 425 - 25); assert.equal(draws, 2);
  assert.equal(st.ledger.m3.ok, true);
});

test('cabinet: reduced motion goes straight to the result; a refused spin stays idle', () => {
  const st = { gold: 20 };
  const m = Slots.createSlotMachine(st, { ...OPTS, reducedMotion: true });
  assert.equal(m.spin(25, 'r0', Math.random).reason, 'insufficient-gold');
  assert.equal(m.phase, 'idle'); assert.equal(m.lastError, 'insufficient-gold');
  st.gold = 100;
  m.spin(25, 'r1', rollRng(0));
  assert.equal(m.phase, 'result'); assert.deepEqual(m.reelsStopped, [true, true, true]);
  m.dismiss();
  m.setReducedMotion(false);
  m.spin(25, 'r2', rollRng(0));
  assert.equal(m.phase, 'spinning');
  const total = Slots.REEL_STOPS[2];
  assert.ok(total >= 900 && total <= 1400);
});

test('exported paytable summary is UI-ready, frozen and consistent with the odds', () => {
  const pt = Slots.getPaytable();
  assert.deepEqual([...pt.bets], [25, 75, 150]);
  for (const b of pt.bets) {
    const rows = pt.rows[b];
    assert.equal(rows.length, 8);
    assert.equal(rows.reduce((a, r) => a + r.bp, 0), 10000);
    rows.forEach((r, i) => { assert.equal(r.outcome, OUT[i]); assert.equal(r.percent, r.bp / 100); assert.ok(r.label); });
    assert.deepEqual([...rows[7].symbols], ['sigil', 'sigil', 'sigil']);
  }
  for (const o of OUT) assert.ok(pt.payout[o], o);
  assert.match(pt.payout.legendary, /Only obtainable from the Gilded Hollow slots/);
  assert.ok(Object.isFrozen(pt)); assert.ok(Object.isFrozen(Slots.PAYTABLE));
  assert.throws(() => { 'use strict'; Slots.PAYTABLE.odds[25][0] = 0; });
});

test('a level-scaled stake: the tier keeps its odds, the stake is what is charged and what a coin win doubles', () => {
  assert.equal(Slots.stakeFor(25, 1), 25); assert.equal(Slots.stakeFor(150, 1), 150);
  assert.ok(Slots.stakeFor(25, 12) > 25 && Slots.stakeFor(25, 12) % 5 === 0);
  for (let l = 1; l < 80; l++) assert.ok(Slots.stakeFor(25, l + 1) >= Slots.stakeFor(25, l), 'never cheaper as you level');
  const stake = Slots.stakeFor(75, 12), goldRoll = Slots.PAYTABLE.odds[75][0] + 1;
  const st = { gold: stake * 3 }, q = Slots.getSlotQuote(st, 75, { ...OPTS, stake });
  assert.equal(q.stake, stake); assert.ok(q.canAfford);
  const r = Slots.resolveSlotSpin(st, 75, 'stake-1', rollRng(goldRoll), { ...OPTS, stake });
  assert.equal(r.outcome, 'gold'); assert.equal(r.stake, stake); assert.equal(r.reward.amount, stake * 2); assert.equal(st.gold, stake * 3 + stake);
  const poor = { gold: stake - 1 };
  assert.equal(Slots.resolveSlotSpin(poor, 75, 'stake-2', rollRng(0), { ...OPTS, stake }).reason, 'insufficient-gold'); assert.equal(poor.gold, stake - 1);
});
