/* CC.Economy - the town merchants' stock, prices and buy / sell transactions (pure logic, no DOM). Brief: Emberdeep_Shops_Casino_PhAize_Implementation.md 4-6.
 *
 * State lives in CC.state (saved by save_game.js): gold, inventory[] (equipment, max 40), potions, manaPotions, materials { id: qty } and
 * economy = { v, stock: { merchantId: { level, revision, entries[] } }, ops: { opId: result }, opOrder[] }.
 *
 *   MERCHANTS[id]                         tabs and the stock policy of smith (Blacksmith), trader (General Goods), arcane (Magic Shop), herb (Apothecary)
 *   MATERIALS / materialDef(id)           cooking and fishing goods: stable ids, stack sizes, prices, sell values, tags (future recipes use them)
 *   priceOf(item) / sellPriceOf(item)     one pricing rule for every merchant: buy = ceil(2.5 x value) + 5, sell = value (the pack's own sale price),
 *                                         so nothing can be bought and sold back at a profit
 *   ilvlForReq(level)                     the highest item level a hero of that level can wear (required level = ceil(ilvl x 0.8))
 *   ensure(s)                             creates / repairs s.economy and s.materials (old saves have neither)
 *   getStock(s, merchantId, ctx)          the saved stock; generated once and again only when the hero's level changes (reopening never rerolls)
 *        ctx = { level, classId, makeItem(ilvl, rarity, slot, cls, level), usableBy(item, cls), rng }
 *   buy(s, merchantId, stockId, qty, opId, ctx)   -> { ok, reason, charged, item?, ... }   validate everything, then charge and deliver together
 *   sell(s, ref, qty, opId, ctx)                  -> { ok, reason, credited }   ref = { uid } (equipment) or { material: id }
 *   canBuy(s, entry, qty, ctx)                    -> null | reason   (the UI shows the reason on the disabled button)
 * A repeated operation id returns the stored result and changes nothing (double taps, retries). Failed validation changes nothing. */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, E = CC.Economy = {};

  var PACK_MAX = 40, STACK_MAX = 99, LEDGER_MAX = 64;
  var RARITY_MIX = [5500, 3000, 1300, 200];   // common / uncommon / rare / epic, basis points; legendary is never sold
  var RARE_MIN_ILVL = 2, EPIC_MIN_ILVL = 4;   // the same gates as monster drops (droptables.js)
  var REQ_FACTOR = 0.8;
  var POTION_PRICE = { health: 30, mana: 30 };
  var REASONS = {
    'insufficient-gold': 'Not enough gold', 'inventory-full': 'Your pack is full (40)', 'level-locked': 'Your level is too low',
    'wrong-class': 'Another class only', 'sold-out': 'Sold out', 'stack-full': 'You cannot carry more', 'preview': 'Coming soon',
    'stale-stock': 'The stock changed - look again', 'invalid-quantity': 'Pick a quantity', 'missing-item': 'That item is gone',
    'equipped': 'Take it off first', 'protected': 'This item cannot be sold', 'coop': 'Trading is single player only for now'
  };
  E.REASONS = REASONS; E.PACK_MAX = PACK_MAX; E.STACK_MAX = STACK_MAX; E.RARITY_MIX = RARITY_MIX;

  /* cooking and fishing goods. future: true -> no use yet (recipes / fishing are coming); preview: true -> shown, not sold yet */
  var MATERIALS = [
    // cooking staples
    { id: 'cook:flour', name: 'Sack of Flour', tab: 'cooking', price: 4, stack: 99, tags: ['grain', 'staple'], desc: 'Fine-milled flour for bread and batter.' },
    { id: 'cook:salt', name: 'Salt', tab: 'cooking', price: 3, stack: 99, tags: ['seasoning', 'staple'], desc: 'Coarse rock salt from the hills.' },
    { id: 'cook:oil', name: 'Cooking Oil', tab: 'cooking', price: 6, stack: 99, tags: ['fat', 'staple'], desc: 'A stoppered flask of pressed oil.' },
    { id: 'cook:onion', name: 'Onions', tab: 'cooking', price: 3, stack: 99, tags: ['vegetable'], desc: 'Sharp yellow onions, still papery.' },
    { id: 'cook:potato', name: 'Potatoes', tab: 'cooking', price: 3, stack: 99, tags: ['vegetable', 'staple'], desc: 'Earthy potatoes for stews and roasting.' },
    { id: 'cook:garlic', name: 'Garlic', tab: 'cooking', price: 4, stack: 99, tags: ['seasoning', 'vegetable'], desc: 'A braid of strong garlic.' },
    { id: 'cook:herbs', name: 'Bundle of Herbs', tab: 'cooking', price: 5, stack: 99, tags: ['seasoning', 'herb'], desc: 'Thyme, sage and bitterleaf, tied with string.' },
    { id: 'cook:mushroom', name: 'Dried Mushrooms', tab: 'cooking', price: 8, stack: 99, tags: ['fungus'], desc: 'Cave mushrooms, dried on the line.' },
    // cooking proteins
    { id: 'cook:meat', name: 'Dried Meat', tab: 'cooking', price: 10, stack: 99, tags: ['protein', 'meat'], desc: 'Salted strips of smoked meat.' },
    { id: 'cook:eggs', name: 'Eggs', tab: 'cooking', price: 6, stack: 99, tags: ['protein'], desc: 'Half a dozen brown eggs, packed in straw.' },
    { id: 'cook:fish', name: 'Raw Fish', tab: 'cooking', price: 9, stack: 99, tags: ['protein', 'fish'], desc: 'River trout, wrapped in leaves.' },
    // cooking equipment (shown, not sold until cooking arrives)
    { id: 'cook:pot', name: 'Cooking Pot', tab: 'cooking', price: 60, stack: 1, tags: ['tool', 'cookware'], preview: true, desc: 'A heavy iron pot. Sold when cooking arrives.' },
    { id: 'cook:kit', name: 'Camp Cooking Kit', tab: 'cooking', price: 120, stack: 1, tags: ['tool', 'cookware'], preview: true, desc: 'Skillet, spit and tinderbox. Sold when cooking arrives.' },
    // fishing
    { id: 'fish:rod', name: 'Willow Fishing Rod', tab: 'fishing', price: 45, stack: 1, tags: ['tool', 'rod'], desc: 'A supple willow rod with a brass reel.' },
    { id: 'fish:worms', name: 'Worms', tab: 'fishing', price: 2, stack: 99, tags: ['bait'], desc: 'A tin of fat red worms.' },
    { id: 'fish:bait', name: 'Fish Bait', tab: 'fishing', price: 3, stack: 99, tags: ['bait'], desc: 'Dough balls rolled with fish oil.' },
    { id: 'fish:tackle', name: 'Tackle Box', tab: 'fishing', price: 8, stack: 20, tags: ['tackle'], desc: 'Hooks, sinkers and waxed line.' },
    { id: 'fish:rod2', name: 'Ironwood Rod', tab: 'fishing', price: 240, stack: 1, tags: ['tool', 'rod'], preview: true, desc: 'A stiff ironwood rod for deep water. Sold when fishing arrives.' }
  ];
  MATERIALS.forEach(function (m) { m.future = true; m.sell = Math.max(1, Math.floor(m.price * 0.4)); Object.freeze(m.tags); Object.freeze(m); });
  var MAT = {}; MATERIALS.forEach(function (m) { MAT[m.id] = m; });
  E.MATERIALS = MATERIALS; E.materialDef = function (id) { return MAT[id] || null; };

  /* what each merchant sells. kind 'gear' entries are generated per level; 'potion' and 'material' entries are fixed lists */
  var MERCHANTS = {
    smith: { name: 'The Forge', tabs: [['weapons', 'Weapons'], ['armor', 'Armor'], ['sell', 'Sell']],
      gear: [{ tab: 'weapons', slots: ['weapon'], near: 5, high: 2 }, { tab: 'armor', slots: ['armor', 'helm', 'gloves', 'boots'], near: 4, high: 1 }] },
    trader: { name: 'General Goods', tabs: [['supplies', 'Supplies'], ['cooking', 'Cooking'], ['fishing', 'Fishing'], ['sell', 'Sell']],
      potions: 'supplies', materials: ['cooking', 'fishing'] },
    arcane: { name: 'Arcane Curios', tabs: [['arcana', 'Arcana'], ['charms', 'Charms'], ['potions', 'Potions'], ['sell', 'Sell']],
      gear: [{ tab: 'arcana', slots: ['ring', 'amulet', 'trinket'], near: 3, high: 1, casterWeapons: 2 }, { tab: 'charms', slots: ['charm'], near: 3, high: 1 }], potions: 'potions' },
    herb: { name: 'Apothecary', tabs: [['potions', 'Potions'], ['sell', 'Sell']], potions: 'potions' }
  };
  E.MERCHANTS = MERCHANTS;
  var CASTERS = { wizard: 1, necromancer: 1 }, CASTER_TYPES = { staff: 1, wand: 1 };
  // the weapon families each class is built around (anyone may carry an unrestricted weapon, but the forge stocks your own kind)
  var FAMILY = { swordsman: ['sword', 'axe', 'mace', 'spear'], wizard: ['staff', 'wand'], necromancer: ['staff', 'wand'], thief: ['dagger', 'bow'] };
  E.FAMILY = FAMILY;
  E.weaponFits = function (it, cls) { var f = FAMILY[cls]; return !it || it.slot !== 'weapon' || !f || f.indexOf(it.weaponType) >= 0; };

  function copy(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function rnd(ctx) { return (ctx && ctx.rng) || Math.random; }
  function validQty(q) { return typeof q === 'number' && q === Math.floor(q) && q > 0 && q <= 999; }

  E.priceOf = function (item) { return Math.ceil(Math.max(1, +item.value || 1) * 2.5) + 5; };
  E.sellPriceOf = function (item) { return Math.max(0, Math.floor(+item.value || 0)); };
  E.ilvlForReq = function (level) { return Math.max(1, Math.floor((Math.max(1, level | 0) + 0.0001) / REQ_FACTOR)); };
  E.rollRarity = function (rng, ilvl) {
    var roll = Math.floor(rng() * 10000), r = 0, at = 0;
    for (var i = 0; i < RARITY_MIX.length; i++) { at += RARITY_MIX[i]; if (roll < at) { r = i; break; } }
    if (r === 3 && ilvl < EPIC_MIN_ILVL) r = 2;
    if (r === 2 && ilvl < RARE_MIN_ILVL) r = 1;
    return r;
  };

  E.ensure = function (s) {
    if (!s) throw new TypeError('state is required');
    var e = s.economy;
    if (!e || typeof e !== 'object' || Array.isArray(e)) e = s.economy = {};
    e.v = 1;
    if (!e.stock || typeof e.stock !== 'object') e.stock = {};
    if (!e.ops || typeof e.ops !== 'object') e.ops = {};
    if (!Array.isArray(e.opOrder)) e.opOrder = [];
    if (!s.materials || typeof s.materials !== 'object' || Array.isArray(s.materials)) s.materials = {};
    if (!Array.isArray(s.inventory)) s.inventory = [];
    return e;
  };
  function remember(e, opId, res) {
    e.ops[opId] = copy(res); e.opOrder.push(opId);
    while (e.opOrder.length > LEDGER_MAX) delete e.ops[e.opOrder.shift()];
    return res;
  }
  function replay(e, opId) { if (!Object.prototype.hasOwnProperty.call(e.ops, opId)) return null; var r = copy(e.ops[opId]); r.replay = true; return r; }

  /* ---------- stock ---------- */
  function gearEntry(id, item, level, tab) {
    return { id: id, kind: 'gear', tab: tab, item: item, price: E.priceOf(item), qty: 1, reqLevel: item.reqLevel || 1, aspirational: (item.reqLevel || 1) > level };
  }
  function makeGear(ctx, ilvl, rarity, slot, want) {
    var cls = ctx.classId || null, it = null;
    for (var tries = 0; tries < 30; tries++) {
      it = ctx.makeItem(ilvl, rarity, slot, cls, ctx.level);
      if (!it || it.legendary || it.casinoExclusive) { it = null; continue; }
      if (ctx.usableBy && !ctx.usableBy(it, cls)) { it = null; continue; }
      if (want && !want(it)) { it = null; continue; }
      return it;
    }
    return it;
  }
  function generate(m, mid, ctx, revision) {
    var rng = rnd(ctx), L = Math.max(1, ctx.level | 0), out = [], n = 0;
    function id() { return mid + ':' + revision + ':' + (n++); }
    (m.gear || []).forEach(function (g) {
      var total = g.near + g.high, i, list = [];
      // usable now: required level L-2 .. L; aspirational: L+1 or L+2 (shown locked until you reach it)
      for (i = 0; i < total; i++) {
        var high = i >= g.near, req = high ? L + 1 + Math.floor(rng() * 2) : Math.max(1, L - Math.floor(rng() * 3)), ilvl = E.ilvlForReq(req);
        var rar = E.rollRarity(rng, ilvl), slot = g.slots[Math.floor(rng() * g.slots.length)];
        var it = makeGear(ctx, ilvl, rar, slot, function (x) { return E.weaponFits(x, ctx.classId); });
        if (it) list.push(gearEntry(id(), it, L, g.tab));
      }
      if (g.casterWeapons && CASTERS[ctx.classId]) for (i = 0; i < g.casterWeapons; i++) { // the wizard and the necromancer find staves and wands here
        var il = E.ilvlForReq(Math.max(1, L - Math.floor(rng() * 3))), w = makeGear(ctx, il, E.rollRarity(rng, il), 'weapon', function (x) { return CASTER_TYPES[x.weaponType]; });
        if (w && CASTER_TYPES[w.weaponType]) list.push(gearEntry(id(), w, L, g.tab));
      }
      // at least one plain, cheap piece you can wear right now
      if (g.slots[0] !== 'charm' && !list.some(function (e) { return !e.aspirational && e.item.rarity === 0; })) {
        var c = makeGear(ctx, E.ilvlForReq(Math.max(1, L - 2)), 0, g.slots[0], function (x) { return E.weaponFits(x, ctx.classId); }); if (c) list.unshift(gearEntry(id(), c, L, g.tab));
      }
      list.sort(function (a, b) { return a.aspirational - b.aspirational || a.price - b.price; });
      out = out.concat(list);
    });
    if (m.potions) ['health', 'mana'].forEach(function (k) {
      out.push({ id: mid + ':potion:' + k, kind: 'potion', tab: m.potions, potion: k, name: k === 'health' ? 'Health Potion' : 'Mana Potion', price: POTION_PRICE[k], qty: 99,
        desc: k === 'health' ? 'Restores 40% of your health. Use it from the potion button.' : 'Restores half your mana. Use it from the mana potion button.' });
    });
    (m.materials || []).forEach(function (tab) {
      MATERIALS.forEach(function (d) { if (d.tab === tab) out.push({ id: mid + ':' + d.id, kind: 'material', tab: tab, mat: d.id, name: d.name, price: d.price, qty: d.preview ? 0 : 999, preview: !!d.preview, desc: d.desc }); });
    });
    return out;
  }
  E.getStock = function (s, mid, ctx) {
    var m = MERCHANTS[mid]; if (!m) throw new TypeError('unknown merchant ' + mid);
    if (!ctx || (m.gear && typeof ctx.makeItem !== 'function')) throw new TypeError('ctx.makeItem is required');
    var e = E.ensure(s), L = Math.max(1, ctx.level | 0), st = e.stock[mid];
    if (!st || st.level !== L || !Array.isArray(st.entries)) { // a level up brings new stock; reopening the shop never rerolls it
      var rev = ((st && st.revision) | 0) + 1;
      st = e.stock[mid] = { level: L, revision: rev, entries: generate(m, mid, ctx, rev) };
    }
    return st;
  };

  /* ---------- buying ---------- */
  function owned(s, entry) { return entry.kind === 'potion' ? (entry.potion === 'health' ? s.potions | 0 : s.manaPotions | 0) : entry.kind === 'material' ? (s.materials[entry.mat] | 0) : 0; }
  E.owned = function (s, entry) { E.ensure(s); return owned(s, entry); };
  E.maxQty = function (s, entry) { // how many you could buy right now (gold, stock and carrying limits)
    E.ensure(s); if (entry.kind === 'gear') return 1;
    var byGold = Math.floor((s.gold | 0) / entry.price), cap = entry.kind === 'material' ? (MAT[entry.mat].stack - owned(s, entry)) : 99;
    return Math.max(0, Math.min(byGold, cap, entry.qty, 99));
  };
  E.canBuy = function (s, entry, qty, ctx) {
    E.ensure(s); ctx = ctx || {};
    if (!entry) return 'stale-stock';
    if (entry.preview) return 'preview';
    if (!validQty(qty)) return 'invalid-quantity';
    if (entry.qty < qty) return 'sold-out';
    if (entry.kind === 'gear') {
      if (qty !== 1) return 'invalid-quantity';
      if (ctx.usableBy && !ctx.usableBy(entry.item, ctx.classId)) return 'wrong-class';
      if ((entry.item.reqLevel || 1) > (ctx.level || 1)) return 'level-locked';
      if (s.inventory.length >= PACK_MAX) return 'inventory-full';
    }
    if (entry.kind === 'material' && owned(s, entry) + qty > MAT[entry.mat].stack) return 'stack-full';
    if ((s.gold | 0) < entry.price * qty) return 'insufficient-gold';
    return null;
  };
  E.buy = function (s, mid, stockId, qty, opId, ctx) {
    if (typeof opId !== 'string' || !opId) return { ok: false, reason: 'invalid-operation' };
    var e = E.ensure(s), prev = replay(e, opId); if (prev) return prev;
    var st = e.stock[mid], entry = st && st.entries.filter(function (x) { return x.id === stockId; })[0];
    var why = E.canBuy(s, entry, qty, ctx);
    if (why) return remember(e, opId, { ok: false, reason: why });
    var total = entry.price * qty, res = { ok: true, stockId: stockId, qty: qty, charged: total };
    // everything is checked: charge and deliver together
    s.gold = (s.gold | 0) - total; entry.qty -= qty;
    if (entry.kind === 'gear') { var it = copy(entry.item); if (ctx && ctx.newUid) it.uid = ctx.newUid(); if (ctx && ctx.hydrate) ctx.hydrate(it); s.inventory.push(it); res.itemUid = it.uid; res.itemName = it.name; }
    else if (entry.kind === 'potion') { if (entry.potion === 'health') s.potions = (s.potions | 0) + qty; else s.manaPotions = (s.manaPotions | 0) + qty; }
    else s.materials[entry.mat] = (s.materials[entry.mat] | 0) + qty;
    return remember(e, opId, res);
  };

  /* ---------- selling (to any merchant, at the pack's own price) ---------- */
  function isProtected(it) { return !!(it && (it.casinoExclusive || it.locked || it.quest || it.bound)); }
  E.isProtected = isProtected;
  E.sellable = function (s, it, equipment) {
    if (!it) return 'missing-item';
    if (isProtected(it)) return 'protected';
    if (equipment) for (var k in equipment) if (equipment[k] && equipment[k].uid === it.uid) return 'equipped';
    return null;
  };
  E.sell = function (s, ref, qty, opId, ctx) {
    if (typeof opId !== 'string' || !opId) return { ok: false, reason: 'invalid-operation' };
    var e = E.ensure(s), prev = replay(e, opId); if (prev) return prev;
    if (!validQty(qty)) return remember(e, opId, { ok: false, reason: 'invalid-quantity' });
    if (ref && ref.material) {
      var d = MAT[ref.material], have = s.materials[ref.material] | 0;
      if (!d || have < qty) return remember(e, opId, { ok: false, reason: 'missing-item' });
      s.materials[ref.material] = have - qty; if (!s.materials[ref.material]) delete s.materials[ref.material];
      s.gold = (s.gold | 0) + d.sell * qty;
      return remember(e, opId, { ok: true, credited: d.sell * qty, material: ref.material, qty: qty });
    }
    if (qty !== 1) return remember(e, opId, { ok: false, reason: 'invalid-quantity' });
    var idx = -1, i; for (i = 0; i < s.inventory.length; i++) if (s.inventory[i] && ref && s.inventory[i].uid === ref.uid) { idx = i; break; }
    var it = idx >= 0 ? s.inventory[idx] : null, why = E.sellable(s, it, ctx && ctx.equipment);
    if (why) return remember(e, opId, { ok: false, reason: why });
    var price = E.sellPriceOf(it);
    s.inventory.splice(idx, 1); s.gold = (s.gold | 0) + price;
    return remember(e, opId, { ok: true, credited: price, uid: it.uid, name: it.name });
  };
})(typeof window !== 'undefined' ? window : globalThis);
