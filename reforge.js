/* CC.Reforge - the Crucible of Fate: sacrifice 3+ same-type items for one new item of that type (pure logic, no DOM).
 * Brief: Emberdeep_Shops_Casino_PhAize_Implementation.md section 8. Item shape read from loot.js (read-only): { uid, slot, rarity 0..4, ilvl,
 * weaponType (weapons only), legendary, locked?, quest?, casinoExclusive? }. Inventory items are resolved by uid from ctx.inventory; the caller's
 * item objects are never trusted.
 *
 *   groupOf(item)                           -> 'weapon:sword' | 'armor' | 'helm' | 'gloves' | 'boots' | 'ring' | 'amulet' | 'trinket' | 'charm' | null
 *                                              derived from slot + weaponType, never from the display name
 *   itemProblem(ctx, item, cfg)             -> null | reason   (equipped, locked, quest, exclusive, not-equipment, bad-rarity)
 *   canSelect(ctx, uid, selectedUids, cfg)  -> { ok, reason }   for the UI filter / disabled reasons
 *   validateSelection(ctx, uids, cfg)       -> { ok, reason, group, items }
 *   computeOdds(ranks, cfg, availableRanks) -> { n, H, A, base, raw, outcomes[] }   brief 8.3 formula; outcomes = [{ rel, rank, bp, start, end }]
 *   sampleOutcome(outcomes, rng)            -> { outcome, roll }   the ONE sampling function (the quote and the draw share it)
 *   getReforgeQuote(ctx, uids, cfg)         -> { ok, reason, version, group, n, inputs, outputLevel, outcomes, warnings, fee }
 *   resolveReforge(ctx, uids, quoteVersion, operationId, rng, generate, opts)
 *        ctx = { inventory[], equipment{}, revision?, reforgeLedger?, reforgeOrder? } (mutated only on success)
 *        generate({ group, slot, weaponType, rank, ilvl }) -> item   injected item generator (the real one is wired later)
 *        opts = { cfg, commit(newInventory, summary) -> false to abort }
 *        -> { ok:true, replay, operationId, group, consumed[], output, outcome, roll, label } or { ok:false, reason }
 *
 * Odds (8.3): n items, H highest rank, A mean rank, qf=(A+1)/(H+1), up=clamp(30qf+5(n-3),10,65), down=max(5,15+15(1-qf)-2(n-3)), same=rest (percent).
 * Edges: no tier below rank 0 / above the highest reforge rank (cfg.maxOutputRank, default 3 = Epic; legendary is never an output) folds into
 * same-tier. A tier inside that range which the generator cannot make for the group (cfg.availableRanks) is dropped and the rest renormalised.
 * Everything is quantised to integer basis points by largest remainder (ties: same, higher, lower), so the shown table sums to 10000 and is
 * exactly the draw's sampling intervals. A legendary input is allowed (with a warning); the reference tier is then capped at maxOutputRank.
 * Output level = median input ilvl (even n: floor of the two middle values' mean), clamped to cfg.minLevel..maxLevel. No fee by default. */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, R = CC.Reforge = {};

  var RANK_NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
  var SLOTS = ['weapon', 'armor', 'helm', 'gloves', 'boots', 'ring', 'amulet', 'trinket', 'charm'];
  var DEFAULTS = { minInputs: 3, maxInputs: 10, maxOutputRank: 3, minLevel: 1, maxLevel: 99, availableRanks: null, exclusiveIds: [], fee: 0 };
  var LEDGER_MAX = 256;

  function cfgOf(c) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    if (c) for (k in c) if (c[k] !== undefined) o[k] = c[k];
    return o;
  }
  function fail(reason) { return { ok: false, reason: reason }; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function groupOf(it) {
    if (!it || typeof it !== 'object' || typeof it.slot !== 'string' || SLOTS.indexOf(it.slot) < 0) return null;
    if (it.slot === 'weapon') return typeof it.weaponType === 'string' && it.weaponType ? 'weapon:' + it.weaponType : null;
    return it.slot;
  }
  function isExclusive(it, cfg) {
    if (!it) return false;
    if (it.casinoExclusive === true || it.source === 'casino-exclusive') return true;
    var ids = cfg.exclusiveIds || [], keys = [it.id, it.defId, it.itemId, it.uniqueId];
    for (var i = 0; i < keys.length; i++) if (keys[i] != null && ids.indexOf(keys[i]) >= 0) return true;
    return false;
  }
  function isEquipped(ctx, it) {
    if (it.equipped === true) return true;
    var eq = ctx && ctx.equipment;
    if (eq) for (var k in eq) if (eq[k] && String(eq[k].uid) === String(it.uid)) return true;
    return false;
  }
  function itemProblem(ctx, it, cfg) {
    cfg = cfgOf(cfg);
    if (!groupOf(it)) return 'not-equipment';
    if (!(it.rarity === Math.floor(it.rarity) && it.rarity >= 0 && it.rarity < RANK_NAMES.length)) return 'bad-rarity';
    if (isExclusive(it, cfg)) return 'exclusive';
    if (isEquipped(ctx, it)) return 'equipped';
    if (it.locked === true || it.protected === true) return 'locked';
    if (it.quest || it.questItem || it.type === 'quest') return 'quest';
    return null;
  }
  function find(ctx, uid) {
    var inv = (ctx && ctx.inventory) || [];
    for (var i = 0; i < inv.length; i++) if (inv[i] && String(inv[i].uid) === String(uid)) return inv[i];
    return null;
  }

  function validateSelection(ctx, uids, cfg) {
    cfg = cfgOf(cfg);
    if (!ctx || !Array.isArray(ctx.inventory) || !Array.isArray(uids)) return fail('invalid-request');
    if (uids.length < cfg.minInputs) return fail('too-few');
    if (uids.length > cfg.maxInputs) return fail('too-many');
    var seen = {}, items = [], i, it, p, group = null;
    for (i = 0; i < uids.length; i++) {
      var key = String(uids[i]);
      if (seen[key]) return fail('duplicate');
      seen[key] = 1;
    }
    for (i = 0; i < uids.length; i++) {
      it = find(ctx, uids[i]);
      if (!it) return fail('missing');
      p = itemProblem(ctx, it, cfg);
      if (p) return fail(p);
      if (group === null) group = groupOf(it); else if (groupOf(it) !== group) return fail('mixed-group');
      items.push(it);
    }
    return { ok: true, group: group, items: items };
  }

  /* UI filter: may this inventory item join the current selection? After the first pick only the same group stays enabled. */
  function canSelect(ctx, uid, selectedUids, cfg) {
    cfg = cfgOf(cfg);
    var it = find(ctx, uid);
    if (!it) return { ok: false, reason: 'missing' };
    var p = itemProblem(ctx, it, cfg);
    if (p) return { ok: false, reason: p };
    var sel = selectedUids || [], first = sel.length ? find(ctx, sel[0]) : null;
    if (sel.some(function (u) { return String(u) === String(uid); })) return { ok: false, reason: 'duplicate' };
    if (first && groupOf(first) !== groupOf(it)) return { ok: false, reason: 'mixed-group' };
    if (sel.length >= cfg.maxInputs) return { ok: false, reason: 'too-many' };
    return { ok: true, reason: null };
  }

  /* Largest-remainder quantiser: weights (any positive scale) -> integers totalling exactly 10000. Ties go to the lower index. */
  function quantize(weights) {
    var total = 0, i;
    for (i = 0; i < weights.length; i++) total += weights[i];
    if (!(total > 0)) return null;
    var exact = weights.map(function (w) { return w * 10000 / total; }), out = exact.map(Math.floor), left = 10000;
    for (i = 0; i < out.length; i++) left -= out[i];
    var order = exact.map(function (e, j) { return { j: j, r: e - Math.floor(e) }; }).sort(function (a, b) { return b.r - a.r || a.j - b.j; });
    for (i = 0; i < left; i++) out[order[i % order.length].j]++;
    return out;
  }

  function availableSet(cfg, group, availableRanks) {
    var a = availableRanks !== undefined && availableRanks !== null ? availableRanks : cfg.availableRanks;
    if (typeof a === 'function') a = a(group);
    if (!a) { a = []; for (var r = 0; r <= cfg.maxOutputRank; r++) a.push(r); }
    return a;
  }

  function computeOdds(ranks, cfgIn, availableRanks, group) {
    var cfg = cfgOf(cfgIn), n = ranks.length, H = 0, sumR = 0, i;
    for (i = 0; i < n; i++) { H = Math.max(H, ranks[i]); sumR += ranks[i]; }
    var A = sumR / n, qf = (A + 1) / (H + 1);
    var up = clamp(30 * qf + 5 * (n - 3), 10, 65);
    var down = Math.max(5, 15 + 15 * (1 - qf) - 2 * (n - 3));
    var same = 100 - up - down;
    var base = Math.min(H, cfg.maxOutputRank), avail = availableSet(cfg, group, availableRanks);
    var hasUp = base + 1 <= cfg.maxOutputRank, hasDown = base - 1 >= 0;
    if (!hasUp) { same += up; up = 0; }        // top reforge tier: only a fresh roll of the same tier
    if (!hasDown) { same += down; down = 0; }  // lowest tier: nothing below
    var rows = [
      { rel: 'lower', rank: base - 1, w: down },
      { rel: 'same', rank: base, w: same },
      { rel: 'higher', rank: base + 1, w: up }
    ].filter(function (r) { return r.w > 0 && avail.indexOf(r.rank) >= 0; }); // a tier the generator cannot make is dropped, rest renormalised
    var res = { n: n, H: H, A: A, base: base, raw: { lower: down, same: same, higher: up }, outcomes: [] };
    if (!rows.length) return res;
    var bp = quantize(rows.map(function (r) { return r.w; })), at = 0;
    for (i = 0; i < rows.length; i++) {
      if (!bp[i]) continue;
      res.outcomes.push({ rel: rows[i].rel, rank: rows[i].rank, rankName: RANK_NAMES[rows[i].rank], bp: bp[i], start: at, end: at + bp[i] });
      at += bp[i];
    }
    return res;
  }

  function sampleOutcome(outcomes, rng) {
    var r = rng();
    if (typeof r !== 'number' || !(r >= 0 && r < 1)) return null;
    var roll = Math.floor(r * 10000);
    for (var i = 0; i < outcomes.length; i++) if (roll < outcomes[i].end) return { outcome: outcomes[i], roll: roll };
    return null;
  }

  function median(levels) {
    var a = levels.slice().sort(function (x, y) { return x - y; }), m = a.length >> 1;
    return a.length % 2 ? a[m] : Math.floor((a[m - 1] + a[m]) / 2);
  }
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  }

  function getReforgeQuote(ctx, uids, cfgIn) {
    var cfg = cfgOf(cfgIn), v = validateSelection(ctx, uids, cfg);
    if (!v.ok) return v;
    var ranks = v.items.map(function (it) { return it.rarity; });
    var odds = computeOdds(ranks, cfg, undefined, v.group);
    if (!odds.outcomes.length) return fail('no-valid-output'); // detected before anything is consumed
    var levels = v.items.map(function (it) { return Math.floor(+it.ilvl) || 1; });
    var outputLevel = clamp(median(levels), cfg.minLevel, cfg.maxLevel);
    var sig = v.items.map(function (it) { return it.uid + ':' + it.rarity + ':' + (Math.floor(+it.ilvl) || 1); }).sort().join(',');
    var version = hash([sig, v.group, (ctx.revision == null ? '' : ctx.revision), JSON.stringify(odds.outcomes), outputLevel, cfg.fee].join('|'));
    var warnings = [];
    if (odds.H >= 2) warnings.push('Rare or better items are among the sacrifices.');
    if (odds.H >= 4) warnings.push('A legendary item is among the sacrifices; the result cannot be legendary.');
    if (odds.outcomes.some(function (o) { return o.rel === 'lower'; })) warnings.push('The result can be a lower tier than your best sacrifice.');
    return {
      ok: true, version: version, group: v.group, n: ranks.length, highestRank: odds.H, meanRank: odds.A,
      inputs: v.items.map(function (it) { return { uid: it.uid, rank: it.rarity, rankName: RANK_NAMES[it.rarity], ilvl: Math.floor(+it.ilvl) || 1 }; }),
      outputLevel: outputLevel, outcomes: odds.outcomes, warnings: warnings, fee: cfg.fee
    };
  }

  function statTotal(it) {
    var t = 0, s = it && it.stats;
    if (s) for (var k in s) if (typeof s[k] === 'number') t += s[k];
    return t;
  }
  /* Honest label: a higher tier only counts as an upgrade if the rolled stats are not worse than the best sacrifice. */
  function classifyResult(inputs, output) {
    var best = inputs[0], i;
    for (i = 1; i < inputs.length; i++) if (inputs[i].rarity > best.rarity || (inputs[i].rarity === best.rarity && statTotal(inputs[i]) > statTotal(best))) best = inputs[i];
    if (output.rarity > best.rarity) return statTotal(output) >= statTotal(best) ? 'upgraded' : 'higher-tier-weaker-stats';
    if (output.rarity < best.rarity) return 'lower-tier';
    return 'same-tier';
  }

  function resolveReforge(ctx, uids, quoteVersion, operationId, rng, generate, opts) {
    opts = opts || {};
    var cfg = cfgOf(opts.cfg);
    if (!ctx || !Array.isArray(ctx.inventory)) return fail('invalid-request');
    if (typeof operationId !== 'string' || !operationId) return fail('invalid-operation');
    ctx.reforgeLedger = ctx.reforgeLedger || {}; ctx.reforgeOrder = ctx.reforgeOrder || [];
    if (Object.prototype.hasOwnProperty.call(ctx.reforgeLedger, operationId)) {
      var old = JSON.parse(JSON.stringify(ctx.reforgeLedger[operationId])); old.replay = true; return old;
    }
    if (typeof rng !== 'function' || typeof generate !== 'function') return fail('invalid-request');
    var q = getReforgeQuote(ctx, uids, cfg);
    if (!q.ok) return q;
    if (quoteVersion !== q.version) return fail('stale-quote');
    var s = sampleOutcome(q.outcomes, rng);   // the single random draw
    if (!s) return fail('bad-rng');
    var first = find(ctx, uids[0]), spec = { group: q.group, slot: first.slot, weaponType: first.weaponType || null, rank: s.outcome.rank, ilvl: q.outputLevel };
    var out;
    try { out = generate(spec); } catch (e) { return fail('generator-failed'); }
    if (!out || typeof out !== 'object' || groupOf(out) !== q.group) return fail('generator-mismatch');
    if (out.rarity !== s.outcome.rank) return fail('generator-mismatch');
    if (isExclusive(out, cfg) || out.legendary) return fail('exclusive-output');
    var consumed = {};
    uids.forEach(function (u) { consumed[String(u)] = 1; });
    var rest = ctx.inventory.filter(function (it) { return !consumed[String(it && it.uid)]; });
    if (rest.some(function (it) { return it && String(it.uid) === String(out.uid); })) return fail('duplicate-output-uid');
    var inputs = q.inputs.map(function (i) { return find(ctx, i.uid); });
    var label = classifyResult(inputs, out), newInv = rest.concat([out]);
    var summary = { ok: true, replay: false, operationId: operationId, group: q.group, consumed: uids.slice(), outputUid: out.uid, outcome: s.outcome.rel, outputRank: out.rarity, roll: s.roll, label: label };
    if (opts.commit) {
      var c;
      try { c = opts.commit(newInv, JSON.parse(JSON.stringify(summary))); } catch (e) { c = false; }
      if (c === false || (c && c.ok === false)) return fail('commit-failed');
    }
    ctx.inventory.length = 0; Array.prototype.push.apply(ctx.inventory, newInv);
    ctx.reforgeLedger[operationId] = summary; ctx.reforgeOrder.push(operationId);
    while (ctx.reforgeOrder.length > LEDGER_MAX) delete ctx.reforgeLedger[ctx.reforgeOrder.shift()];
    var res = {}; for (var k in summary) res[k] = summary[k];
    res.output = out;
    return res;
  }

  R.RANK_NAMES = RANK_NAMES; R.SLOTS = SLOTS; R.DEFAULTS = DEFAULTS; R.LEDGER_MAX = LEDGER_MAX;
  R.groupOf = groupOf; R.itemProblem = itemProblem; R.canSelect = canSelect; R.validateSelection = validateSelection;
  R.computeOdds = computeOdds; R.sampleOutcome = sampleOutcome; R.getReforgeQuote = getReforgeQuote; R.resolveReforge = resolveReforge;
  R.classifyResult = classifyResult; R.quantize = quantize;
})(typeof window !== 'undefined' ? window : globalThis);
