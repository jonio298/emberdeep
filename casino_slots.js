/* CC.CasinoSlots - the Gilded Hollow slot engine (pure logic, no DOM). Brief: Emberdeep_Shops_Casino_PhAize_Implementation.md section 7.
 *
 * One spin = ONE rng() draw. The draw is a roll 0..9999 (basis points). The roll picks the outcome from the tier's paytable, and the reels, the
 * equipment rarity, the potion kind and so on are all derived from the position of that same roll inside its outcome interval. Nothing animates or
 * rolls a second time, so the reels can only show what was already decided. Odds are integer basis points and every tier totals exactly 10000.
 *
 *   BETS / OUTCOMES / SYMBOLS                 the 25 / 75 / 150 gold tiers, the 8 outcome ids, the reel symbol ids
 *   getPaytable()                             frozen, UI-ready odds + paytable summary (also CC.CasinoSlots.PAYTABLE for the raw data)
 *   outcomeForRoll(bet, roll)                 -> { outcome, start, end, bp, offset }   the exact sampling interval of a roll
 *   getSlotQuote(state, bet, opts)            -> { ok, reason, bet, stake, gold, canAfford, odds[] }   no mutation, no draw
 *   stakeFor(bet, level)                      the gold a tier costs at the hero's level (pass it as opts.stake; without it a tier costs its own number)
 *   resolveSlotSpin(state, bet, opId, rng, opts)
 *        state = { gold, ledger?, order?, inFlight? } (mutated only on success).  opts = { deliver, preflight, legendaryItemId }
 *        preflight(bet, ctx) -> true | false | { ok:false, reason }   run BEFORE the draw/charge (inventory capacity for every possible prize)
 *        deliver(reward, ctx) -> true | { ok:true } | false | { ok:false, reason }   the atomic award + persistence boundary (economy module);
 *                                if it fails or throws nothing is charged and nothing is recorded
 *        -> { ok:true, replay, operationId, bet, roll, outcome, reward, symbols[3], win, goldBefore, goldAfter } or { ok:false, reason }
 *        A repeated operationId returns the stored result with replay:true and charges / awards nothing.
 *   createSlotMachine(state, opts)            the cabinet state machine idle -> spinning -> stopping -> result -> idle with an in-flight guard
 *
 * The legendary id is injected (opts.legendaryItemId); this module never names or generates the item. A jackpot with no id configured is rejected
 * before charging (reason 'legendary-unavailable') rather than silently turned into a loss. Reel symbols for a loss are three DIFFERENT symbols, so
 * there is no fabricated near-miss pair, and the legendary sigil only ever appears on a legendary win. */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, S = CC.CasinoSlots = {};

  var BETS = [25, 75, 150];
  var OUTCOMES = ['none', 'gold', 'potion', 'gear', 'rare', 'charm', 'epic', 'legendary'];
  var SYMBOLS = ['coin', 'potion', 'sword', 'shield', 'charm', 'gem', 'crown', 'sigil'];
  var WIN_SYMBOL = { gold: 'coin', potion: 'potion', gear: 'sword', rare: 'shield', charm: 'charm', epic: 'gem', legendary: 'sigil' };
  var LOSS_SYMBOLS = ['coin', 'potion', 'sword', 'shield', 'charm', 'gem', 'crown'];
  var LABEL = {
    none: 'No reward', gold: 'Gold payout', potion: 'Potions', gear: 'Common or uncommon equipment', rare: 'Rare equipment',
    charm: 'Charm', epic: 'Epic equipment', legendary: 'Casino-exclusive legendary'
  };
  /* basis points, order = OUTCOMES. Brief 7.2. */
  var ODDS = {
    25: [3800, 2000, 1700, 1500, 600, 300, 90, 10],
    75: [3500, 1900, 1700, 1600, 800, 350, 130, 20],
    150: [3200, 1800, 1600, 1700, 1000, 450, 210, 40]
  };
  /* Conditional distributions inside a category (basis points of that category). */
  var GEAR_RARITY = [['common', 7000], ['uncommon', 3000]];
  var CHARM_RARITY = [['common', 5000], ['uncommon', 3500], ['rare', 1500]];
  var POTION_QTY = { 25: 1, 75: 2, 150: 3 };
  var GOLD_MULT = 2;               // gross payout = 2x stake, net +stake
  var LEDGER_MAX = 256;            // bounded operation ledger
  var REEL_STOPS = [900, 1150, 1400];  // ms, staggered reel stops; total 0.9-1.4 s
  /* The three tiers keep their odds; the gold a tier costs grows with the hero's level (prizes are made at your level, so a fixed 25 gold
   * would pay out more than it takes from level 5 on). stake = tier x (1 + 0.17 x (level - 1)), rounded to 5 gold; always shown before a spin. */
  var STAKE_PER_LEVEL = 0.17;
  function stakeFor(bet, level) { var L = Math.max(1, Math.floor(+level || 1)); return Math.max(bet, Math.round(bet * (1 + STAKE_PER_LEVEL * (L - 1)) / 5) * 5); }
  function costOf(bet, opts) { var c = opts && opts.stake; return typeof c === 'number' && c === Math.floor(c) && c > 0 ? c : bet; }

  function sum(a) { var t = 0; for (var i = 0; i < a.length; i++) t += Array.isArray(a[i]) ? a[i][1] : a[i]; return t; }
  BETS.forEach(function (b) {
    if (ODDS[b].length !== OUTCOMES.length || sum(ODDS[b]) !== 10000) throw new Error('CasinoSlots: odds for bet ' + b + ' must total 10000 bp');
  });
  if (sum(GEAR_RARITY) !== 10000 || sum(CHARM_RARITY) !== 10000) throw new Error('CasinoSlots: conditional odds must total 10000 bp');

  var INTERVALS = {};
  BETS.forEach(function (b) {
    var at = 0;
    INTERVALS[b] = ODDS[b].map(function (bp, i) { var iv = { outcome: OUTCOMES[i], start: at, end: at + bp, bp: bp }; at += bp; return iv; });
  });

  function isBet(b) { return BETS.indexOf(b) >= 0; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function deepFreeze(o) { Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]); }); return Object.freeze(o); }

  function outcomeForRoll(bet, roll) {
    if (!isBet(bet) || roll !== Math.floor(roll) || roll < 0 || roll > 9999) return null;
    var iv = INTERVALS[bet];
    for (var i = 0; i < iv.length; i++) if (roll < iv[i].end) return { outcome: iv[i].outcome, start: iv[i].start, end: iv[i].end, bp: iv[i].bp, offset: roll - iv[i].start };
    return null;
  }

  function pickCond(list, p) {
    var at = 0;
    for (var i = 0; i < list.length; i++) { at += list[i][1]; if (p < at) return list[i][0]; }
    return list[list.length - 1][0];
  }

  /* Reel symbols for the outcome. A loss maps the roll offset onto one of the 7*6*5 ordered triples of distinct non-sigil symbols. */
  function symbolsFor(outcome, offset) {
    if (outcome !== 'none') { var s = WIN_SYMBOL[outcome]; return [s, s, s]; }
    var idx = offset % 210, list = LOSS_SYMBOLS.slice();
    var a = list.splice(Math.floor(idx / 30), 1)[0];
    var b = list.splice(Math.floor((idx % 30) / 5), 1)[0];
    return [a, b, list[idx % 5]];
  }

  /* Prize descriptor for an outcome. Sub-choices come from the offset inside the interval (same single draw). */
  function rewardFor(bet, hit, legendaryItemId, cost) {
    var width = hit.end - hit.start, off = hit.offset, p = Math.floor(off * 10000 / width), o = hit.outcome;
    switch (o) {
      case 'none': return { kind: 'none' };
      case 'gold': return { kind: 'gold', amount: (cost || bet) * GOLD_MULT };
      case 'potion': return { kind: 'potion', potion: off % 2 ? 'mana' : 'health', quantity: POTION_QTY[bet] };
      case 'gear': return { kind: 'equipment', rarity: pickCond(GEAR_RARITY, p), slotKind: off % 2 ? 'armor' : 'weapon' };
      case 'rare': return { kind: 'equipment', rarity: 'rare', slotKind: off % 2 ? 'armor' : 'weapon' };
      case 'epic': return { kind: 'equipment', rarity: 'epic', slotKind: off % 2 ? 'armor' : 'weapon' };
      case 'charm': return { kind: 'charm', rarity: pickCond(CHARM_RARITY, p) };
      case 'legendary': return { kind: 'legendary', itemId: legendaryItemId };
    }
    return { kind: 'none' };
  }

  function oddsRows(bet) {
    return INTERVALS[bet].map(function (iv) {
      return { outcome: iv.outcome, label: LABEL[iv.outcome], symbols: symbolsFor(iv.outcome, 0), bp: iv.bp, percent: iv.bp / 100 };
    });
  }

  var PAYTABLE = deepFreeze({
    bets: BETS.slice(),
    outcomes: OUTCOMES.slice(),
    symbols: SYMBOLS.slice(),
    odds: { 25: ODDS[25].slice(), 75: ODDS[75].slice(), 150: ODDS[150].slice() },
    conditional: { gear: GEAR_RARITY.map(function (r) { return { rarity: r[0], bp: r[1] }; }), charm: CHARM_RARITY.map(function (r) { return { rarity: r[0], bp: r[1] }; }) },
    potionQuantity: { 25: 1, 75: 2, 150: 3 },
    goldMultiplier: GOLD_MULT,
    reelStopsMs: REEL_STOPS.slice()
  });

  function getPaytable() {
    var rows = {};
    BETS.forEach(function (b) { rows[b] = oddsRows(b); });
    return deepFreeze({
      title: 'The Gilded Hollow - odds and rewards',
      bets: BETS.slice(),
      rows: rows,
      payout: {
        none: 'Three different symbols. No reward.',
        gold: 'Three coins: ' + GOLD_MULT + 'x your stake back in gold (net +1x).',
        potion: 'Three vials: ' + POTION_QTY[25] + ' / ' + POTION_QTY[75] + ' / ' + POTION_QTY[150] + ' health or mana potions at the low / middle / high stake.',
        gear: 'Three swords: a common (70%) or uncommon (30%) weapon or armor, level-appropriate.',
        rare: 'Three shields: a rare weapon or armor, level-appropriate. (The shield is only a symbol.)',
        charm: 'Three charms: a common (50%), uncommon (35%) or rare (15%) charm.',
        epic: 'Three gems: an epic weapon or armor, level-appropriate.',
        legendary: 'Three sigils: the casino-exclusive legendary. Only obtainable from the Gilded Hollow slots.'
      },
      notes: [
        'Every spin costs exactly the bet shown, in gold only. One press, one spin; no autoplay.',
        'The result is decided before the reels move. The animation cannot change it, and closing or skipping never rerolls it.',
        'Odds are the same for every spin; there is no hidden adjustment or pity system.'
      ],
      conditional: PAYTABLE.conditional
    });
  }

  function getSlotQuote(state, bet, opts) {
    opts = opts || {};
    var q = { ok: false, bet: bet, stake: costOf(bet, opts), gold: state && state.gold, canAfford: false, odds: [] };
    if (!isBet(bet)) { q.reason = 'invalid-bet'; return q; }
    q.odds = oddsRows(bet);
    var gold = state && state.gold;
    if (typeof gold !== 'number' || gold !== Math.floor(gold) || gold < 0) { q.reason = 'invalid-gold'; return q; }
    q.canAfford = gold >= q.stake;
    if (!q.canAfford) { q.reason = 'insufficient-gold'; return q; }
    if (!opts.legendaryItemId) { q.reason = 'legendary-unavailable'; return q; }
    q.ok = true;
    return q;
  }

  function fail(reason) { return { ok: false, reason: reason }; }
  function verdict(v, dflt) {
    if (v === true || (v && v.ok === true)) return null;
    return (v && v.reason) || dflt;
  }

  function resolveSlotSpin(state, bet, operationId, rng, opts) {
    opts = opts || {};
    if (!state || typeof state !== 'object') return fail('invalid-state');
    if (!isBet(bet)) return fail('invalid-bet');
    if (typeof operationId !== 'string' || !operationId) return fail('invalid-operation');
    state.ledger = state.ledger || {}; state.order = state.order || [];
    if (Object.prototype.hasOwnProperty.call(state.ledger, operationId)) { var old = clone(state.ledger[operationId]); old.replay = true; return old; }
    if (state.inFlight) return fail('in-flight');
    var gold = state.gold;
    if (typeof gold !== 'number' || gold !== Math.floor(gold) || gold < 0) return fail('invalid-gold');
    var cost = costOf(bet, opts);
    if (gold < cost) return fail('insufficient-gold');
    if (!opts.legendaryItemId) return fail('legendary-unavailable');
    if (typeof rng !== 'function') return fail('bad-rng');
    state.inFlight = true;
    try {
      var ctx = { bet: bet, stake: cost, operationId: operationId };
      if (opts.preflight) {
        var pre;
        try { pre = opts.preflight(bet, ctx); } catch (e) { pre = { ok: false, reason: 'preflight-failed' }; }
        var pr = verdict(pre, 'preflight-rejected');
        if (pr) return fail(pr);
      }
      var r = rng();
      if (typeof r !== 'number' || !(r >= 0 && r < 1)) return fail('bad-rng');
      var roll = Math.floor(r * 10000), hit = outcomeForRoll(bet, roll);
      var reward = rewardFor(bet, hit, opts.legendaryItemId, cost);
      ctx.outcome = hit.outcome; ctx.roll = roll;
      if (reward.kind !== 'none' && reward.kind !== 'gold' && opts.deliver) {
        var del;
        try { del = opts.deliver(clone(reward), ctx); } catch (e) { del = { ok: false, reason: 'delivery-failed' }; }
        var dr = verdict(del, 'delivery-failed');
        if (dr) return fail(dr);
      }
      var payout = reward.kind === 'gold' ? reward.amount : 0;
      var res = {
        ok: true, replay: false, operationId: operationId, bet: bet, stake: cost, roll: roll, outcome: hit.outcome, reward: reward,
        symbols: symbolsFor(hit.outcome, hit.offset), win: hit.outcome !== 'none', goldBefore: gold, goldAfter: gold - cost + payout
      };
      state.gold = res.goldAfter;
      state.ledger[operationId] = clone(res); state.order.push(operationId);
      while (state.order.length > LEDGER_MAX) delete state.ledger[state.order.shift()];
      return res;
    } finally { state.inFlight = false; }
  }

  /* Cabinet state machine. spin() resolves (and charges) immediately and exactly once; the phases only replay the stored result.
   * tick(ms) advances the animation, skip() jumps to the result, dismiss() returns to idle, close() = skip + dismiss. None of them roll again. */
  function createSlotMachine(state, opts) {
    opts = opts || {};
    var m = { phase: 'idle', elapsed: 0, reelsStopped: [false, false, false], result: null, reducedMotion: !!opts.reducedMotion, lastError: null };
    function stops() { return m.reducedMotion ? [0, 0, 0] : REEL_STOPS; }
    function refresh() {
      var st = stops(), i;
      for (i = 0; i < 3; i++) m.reelsStopped[i] = m.elapsed >= st[i];
      if (m.elapsed >= st[2]) m.phase = 'result';
      else if (m.elapsed >= st[0]) m.phase = 'stopping';
      else m.phase = 'spinning';
    }
    m.setReducedMotion = function (on) { m.reducedMotion = !!on; };
    m.spin = function (bet, operationId, rng) {
      if (m.phase !== 'idle') return fail('busy');
      var res = resolveSlotSpin(state, bet, operationId, rng, opts);
      if (!res.ok) { m.lastError = res.reason; return res; }
      m.lastError = null; m.result = res; m.elapsed = 0; refresh();
      return res;
    };
    m.tick = function (ms) {
      if (m.phase === 'idle' || m.phase === 'result') return m.phase;
      m.elapsed += Math.max(0, +ms || 0); refresh(); return m.phase;
    };
    m.skip = function () {
      if (m.phase === 'idle') return m.phase;
      m.elapsed = REEL_STOPS[2]; refresh(); return m.phase;
    };
    m.dismiss = function () {
      if (m.phase !== 'result') return false;
      m.phase = 'idle'; m.elapsed = 0; m.reelsStopped = [false, false, false]; return true;
    };
    m.close = function () { m.skip(); return m.dismiss(); };
    m.busy = function () { return m.phase !== 'idle'; };
    return m;
  }

  S.BETS = BETS; S.OUTCOMES = OUTCOMES; S.SYMBOLS = SYMBOLS; S.WIN_SYMBOL = WIN_SYMBOL; S.REEL_STOPS = REEL_STOPS; S.LEDGER_MAX = LEDGER_MAX;
  S.PAYTABLE = PAYTABLE;
  S.getPaytable = getPaytable; S.outcomeForRoll = outcomeForRoll; S.getSlotQuote = getSlotQuote; S.resolveSlotSpin = resolveSlotSpin;
  S.createSlotMachine = createSlotMachine; S.symbolsFor = symbolsFor; S.stakeFor = stakeFor; S.STAKE_PER_LEVEL = STAKE_PER_LEVEL;
})(typeof window !== 'undefined' ? window : globalThis);
