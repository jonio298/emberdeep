/* CC.Skills - abilities, the spell tree (Diablo II style), synergies, repeatable training and the four skill slots.
 *
 * SPELLS: every spell has a LEVEL from 1 to 99. One skill point buys one level (click +). A hero gets one skill point per character level.
 *   Learning a spell (level 0 -> 1) needs its character level AND at least one level in each prerequisite spell (the arrows on the Skills screen).
 *   Each class starts with its first spell already at level 1.
 *   Each level adds damage (10% for levels 2-20, then 7%, then 4% a level), reach (+2% a level up to +40%) and haste (-1% cooldown a level up to -25%);
 *   the spell's Effect (burn, freeze, bleed, poison...) grows one rank every 10 levels. SYNERGY: every level a partner spell has above 1 adds +5% damage.
 * TRAINING (class-independent repeatable passives) and the passive masteries live in CC.SkillTree / TRAIN below and are bought with TRAINING points
 *   (also one per character level) - a separate pool from skill points.
 * Four slots (keys Q, E, R, T / buttons 1-4) hold any learned spell; choose them on the Skills screen.
 *
 * Hooks: classes.js calls S.preHit / S.onHit from hitEnemy, S.route for the cast keys, S.update each frame; classes.js PERKS get the unique perks
 * appended here; main.js draws S.draw (ground effects) and the slot buttons through S.slotInfo / S.cdKey.
 */
(function (root) {
  'use strict';
  var CC = root.CC = root.CC || {}, S = CC.Skills = {}, TAU = Math.PI * 2;
  function R() { return Math.random(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function H() { return CC.Classes && CC.Classes._h || {}; }
  function ST() { return CC.SkillTree; }
  function hero() { var s = CC.state; return s && s.player && !s.player.stub ? s.player : null; }
  function txt(x, y, s, c, z) { if (CC.fx && CC.fx.text) CC.fx.text(x, y, s, c, z); }
  function burst(x, y, c, n, v) { if (CC.fx && CC.fx.burst) CC.fx.burst(x, y, c, n, v); }
  function shake(n) { if (CC.fx && CC.fx.shake) CC.fx.shake(n); }

  /* ---------- the abilities ---------- */
  // id, name, unlock level, mana, cooldown (s), kind, colour, description, effect {id,name,desc}, synergy partner
  var AB = {};
  function full(cls, id) { return id === 'spell1' || id === 'spell2' ? cls + '_' + id : id; } // the two original spells exist once per class
  function N(p, id) { return full(p && p.classId || 'swordsman', id); }
  function def(cls, id, name, lvl, cost, cd, kind, col, desc, eff, syn) { var fid = full(cls, id); AB[fid] = { id: fid, orig: kind === 'orig' ? id : null, cls: cls, name: name, lvl: lvl, cost: cost, cd: cd, kind: kind, col: col, desc: desc, eff: eff, syn: full(cls, syn) }; }
  // swordsman
  def('swordsman', 'spell1', 'Shield Bash', 1, 8, 4, 'orig', '#6bb8ff', 'Smash foes in front of you; stuns.', { id: 'stun', name: 'Concussion', desc: 'Stuns 0.35s longer per rank' }, 'leap');
  def('swordsman', 'spell2', 'Whirlwind', 4, 18, 7, 'orig', '#e8d8a0', 'Spin with your blade, cutting everything around you.', { id: 'bleed', name: 'Rending Winds', desc: 'Hits open bleeding wounds' }, 'wave');
  def('swordsman', 'leap', 'Leap Slam', 8, 22, 9, 'leap', '#ffb060', 'Leap forward and crash down, damaging and staggering foes.', { id: 'slow', name: 'Quake', desc: 'Slows foes hit, longer per rank' }, 'spell1');
  def('swordsman', 'wave', 'Blade Wave', 16, 20, 6, 'wave', '#9fd8ff', 'Send a piercing crescent of force through a line of foes.', { id: 'bleed', name: 'Razor Edge', desc: 'Opens bleeding wounds' }, 'spell2');
  def('swordsman', 'cry', 'War Cry', 26, 30, 22, 'cry', '#ff9a5a', 'A bellow that boosts your damage and speed for 8s.', { id: 'heal', name: 'Rally', desc: 'Heals 6% of max health per rank' }, 'leap');
  // wizard
  def('wizard', 'spell1', 'Fireball', 1, 20, 2.5, 'orig', '#ff8a3c', 'Hurl an exploding ball of fire.', { id: 'burn', name: 'Immolation', desc: 'Burns targets for damage over time' }, 'spell2');
  def('wizard', 'spell2', 'Frost Nova', 4, 25, 7, 'orig', '#9fe3ff', 'A ring of frost that damages and slows.', { id: 'freeze', name: 'Deep Freeze', desc: 'Briefly freezes foes solid' }, 'spell1');
  def('wizard', 'bolt', 'Icicle Cannon', 8, 24, 5, 'icicle', '#bfeaff', 'Fire a long icicle that pierces three foes and splinters on each hit.', { id: 'pierce', name: 'Deep Piercing', desc: '+1 foe pierced per rank (tap and charge)' }, 'spell2');
  def('wizard', 'orb', 'Arcane Orb', 16, 30, 8, 'orb', '#b08aff', 'A slow, massive orb that tears through everything.', { id: 'slow', name: 'Gravity', desc: 'Slows foes hit' }, 'bolt');
  def('wizard', 'arcaneward', 'Arcane Ward', 26, 26, 10, 'ward', '#c8a8ff', 'Raise a brief shield that absorbs incoming damage.', { id: 'resonance', name: 'Shield Resonance', desc: 'The ward absorbs more per rank' }, 'spell1');
  // necromancer
  def('necromancer', 'spell1', 'Raise Skeleton', 1, 25, 5, 'orig', '#d8d4c0', 'Raise skeleton warriors to fight for you.', { id: 'legion', name: 'Bone Legion', desc: '+1 skeleton cap per rank' }, 'spell2');
  def('necromancer', 'spell2', 'Summon Tamed Souls', 4, 40, 120, 'orig', '#7dff9a', 'Summon three tamed souls that fight at your side for a minute, then fade away. They cannot be hurt.', { id: 'souls', name: 'Lingering Souls', desc: 'Tamed souls last 10 seconds longer per rank' }, 'spell1');
  def('necromancer', 'blast', 'Corpse Blast', 16, 28, 7, 'blast', '#9aff7a', 'Detonate rot on the nearest foe; the blast poisons.', { id: 'poison', name: 'Plague', desc: 'Poisons harder and longer' }, 'rift');
  def('necromancer', 'curse', 'Hex of Weakness', 26, 30, 14, 'curse', '#b06aff', 'A curse over a wide area: foes take extra damage and slow.', { id: 'vuln', name: 'Withering', desc: 'Foes take more damage' }, 'spell2');
  // necromancer grave arts (spells_necro2.js): id, name, unlock level, mana, cooldown, kind 'necro2', colour, description, upgrade, synergy partner
  function nec(id, name, short, lvl, cost, cd, col, desc, eff, syn) { def('necromancer', id, name, lvl, cost, cd, 'necro2', col, desc, eff, syn); AB[id].short = short; }
  nec('rift', 'Nether Rift', 'Rift', 8, 28, 8, '#ff6a2a', 'Open a portal to the nether beside the nearest foe: a demon hand rips up to three foes through it, then they are hurled out of a second portal at their friends.', { id: 'rift_fire', name: 'Hellfire Exit', desc: 'Foes thrown out of the rift set everything they hit alight' }, 'blast');
  nec('maw', 'Coffin Maw', 'Maw', 10, 18, 5, '#e8e0c8', 'A skeletal jaw erupts under a foe and snaps shut.', { id: 'maw_mana', name: 'Marrow Feast', desc: 'Foes killed by the jaws restore mana' }, 'rift');
  nec('stitch', 'Soul Stitch', 'Stitch', 13, 22, 7, '#7dff9a', 'Sew two foes together: they share a part of the damage.', { id: 'stitch_pulse', name: 'Frayed Ends', desc: 'A dying foe sends a damaging pulse through its thread' }, 'spell2');
  nec('cannon', 'Corpse Cannon', 'Cannon', 18, 20, 3.5, '#e8e6d0', 'Tear bone shards from the ground and blast them in a tight spread.', { id: 'cannon_corpse', name: 'Charnel Rounds', desc: 'Nearby corpses add ammunition and damage' }, 'blast');
  nec('bell', 'Grave Bell', 'Bell', 21, 26, 8, '#b9ffd8', 'A ghostly funeral bell tolls a heavy shockwave: foes are hurled back, stunned and confused.', { id: 'bell_exec', name: 'Final Toll', desc: 'The last toll executes weakened foes' }, 'curse');
  nec('unbury', "Death's Grasp", 'Grasp', 28, 24, 9, '#c8b6a0', 'Cursed bone hands tear out of the grave, seize a foe and hold it still while the dark squeezes.', { id: 'unbury_elite', name: 'Crushing Grip', desc: 'Elites take extra damage instead of being held' }, 'maw');
  nec('serpent', 'Marrow Serpent', 'Serpent', 31, 28, 7, '#d8ffb0', 'A snake of living vertebrae slithers out and bites a foe.', { id: 'serpent_grow', name: 'Growing Coil', desc: 'The serpent grows longer for every kill' }, 'rift');
  nec('echo', 'Death Echo', 'Echo', 38, 12, 2.3, '#c0a0ff', 'Pulse soul-smoke into every cursed foe for a small hit (nothing happens with No Targets). Hold to curse a whole circle.', { id: 'echo_chain', name: 'Chain Echo', desc: 'Echoes set off other marked foes' }, 'blast');
  nec('puppet', 'Flesh Marionette', 'Puppet', 42, 32, 12, '#ffb0dc', 'Strings seize a foe and force it to attack others.', { id: 'puppet_boom', name: 'Burst Seams', desc: 'Puppets explode when the spell ends' }, 'unbury');
  nec('undertaker', 'The Reaper', 'Reaper', 45, 34, 14, '#e0506a', 'The Reaper descends on the nearest foe and cuts it down with one great slash: a 1 in 10 chance of instant death (bosses are only hurt).', { id: 'undertaker_souls', name: 'Grave Dust', desc: 'Foes slain in the trench release homing souls' }, 'bell');
  // thief
  def('thief', 'spell1', 'Throwing Knives', 1, 12, 2.2, 'orig', '#cfd8e6', 'Throw a fan of knives.', { id: 'poison', name: 'Venom Tips', desc: 'Knives poison' }, 'razorwire');
  def('thief', 'spell2', 'Smoke Bomb', 4, 20, 8, 'orig', '#8a90a8', 'A smoke cloud for 5s: foes are blinded and confused, you cannot be hit by melee or shots, +7% crit, every hit is a backstab.', { id: 'slow', name: 'Choking Smoke', desc: 'Smoke lasts 0.8s longer and +1% crit per rank' }, 'step');
  def('thief', 'step', 'Shadow Step', 8, 18, 6, 'step', '#a078ff', 'Vanish and reappear behind a foe with a vicious backstab.', { id: 'bleed', name: 'Gutter', desc: 'The stab leaves a bleeding wound' }, 'spell2');
  def('thief', 'razorwire', 'Razor Wire', 16, 24, 7, 'wire', '#e6edf7', 'Throw a hooked wire that cuts and slows foes crossing it.', { id: 'bleed', name: 'Barbed Wire', desc: 'The wire opens bleeding wounds' }, 'spell1');
  def('thief', 'venom', 'Venom Flask', 26, 28, 12, 'venom', '#9aff3a', 'Shatter a flask: a toxic cloud that sickens foes.', { id: 'vuln', name: 'Weakening Toxin', desc: 'Poisoned foes take more damage' }, 'step');
  var ORDER = { swordsman: ['spell1', 'spell2', 'leap', 'wave', 'cry'], wizard: ['spell1', 'spell2', 'bolt', 'orb', 'arcaneward'], necromancer: ['spell1', 'spell2', 'rift', 'blast', 'curse', 'maw', 'stitch', 'cannon', 'bell', 'unbury', 'serpent', 'echo', 'puppet', 'undertaker'], thief: ['spell1', 'spell2', 'step', 'razorwire', 'venom'] };
  S.AB = AB; S.ORDER = ORDER;
  function list(cls) { var c = ORDER[cls] ? cls : 'swordsman'; return ORDER[c].map(function (id) { return AB[full(c, id)]; }); }
  S.list = list;

  /* ---------- spell levels: one point is one level, 1 to 99 ---------- */
  function sk(p) { if (!p.skills) p.skills = { ranks: {}, spent: 0 }; if (!p.skills.ranks) p.skills.ranks = {}; return p.skills; }
  function rk(p, key) { return p && p.skills && p.skills.ranks && p.skills.ranks[key] || 0; }
  var MAXLV = 99;
  function spKey(id) { return 'sp:' + id; }
  function free(id) { return /_spell1$/.test(id) ? 1 : 0; } // each class starts with its first spell learned
  S.MAXLV = MAXLV;
  S.level = function (p, id) { id = N(p, id); return p && AB[id] ? rk(p, spKey(id)) + free(id) : 0; };
  S.spent = function (p) { var r = p && p.skills && p.skills.ranks, n = 0, k; if (r) for (k in r) if (k.indexOf('sp:') === 0 && AB[k.slice(3)]) n += r[k]; return n; }; // (a spell that no longer exists refunds its points)
  S.points = function (p) { return Math.max(0, ST().total(p) - S.spent(p)); }; // skill points: one per character level above 1
  S.dmgBonus = function (L) { if (L <= 1) return 0; var n = L - 1; return 0.10 * Math.min(n, 19) + 0.07 * Math.max(0, Math.min(n, 49) - 19) + 0.04 * Math.max(0, n - 49); };
  S.nextDmgBonus = function (L) { return S.dmgBonus(L + 1) - S.dmgBonus(L); };
  function tree(cls, map) { // id: [column, row, [prerequisite spells]] -> full ids
    var out = {}; Object.keys(map).forEach(function (k) { out[full(cls, k)] = { c: map[k][0], r: map[k][1], req: (map[k][2] || []).map(function (q) { return full(cls, q); }) }; }); return out;
  }
  // the spell trees: column, row, prerequisites (each needs at least level 1)
  var TREE = {
    swordsman: tree('swordsman', { spell1: [0, 0], spell2: [2, 0], leap: [0, 1, ['spell1']], wave: [2, 1, ['spell2']], cry: [1, 2, ['leap', 'wave']] }),
    wizard: tree('wizard', { spell1: [0, 0], spell2: [2, 0], arcaneward: [0, 1, ['spell1']], bolt: [2, 1, ['spell2']], orb: [2, 2, ['bolt']] }),
    thief: tree('thief', { spell1: [0, 0], spell2: [2, 0], razorwire: [0, 1, ['spell1']], step: [2, 1, ['spell2']], venom: [1, 2, ['razorwire', 'step']] }),
    necromancer: tree('necromancer', { spell1: [0.75, 0], spell2: [3.5, 0],
      maw: [0, 1, ['spell1']], rift: [1.5, 1, ['spell1']], stitch: [3.5, 1, ['spell2']],
      unbury: [0, 2, ['maw']], blast: [1, 2, ['rift']], cannon: [2, 2, ['rift']], bell: [3, 2, ['stitch']], curse: [4, 2, ['stitch']],
      serpent: [0, 3, ['unbury']], puppet: [1, 3, ['unbury']], echo: [2, 3, ['cannon']], undertaker: [3, 3, ['bell']] })
  };
  S.TREE = TREE;
  S.node = function (p, id) { var c = p && p.classId || (AB[id] && AB[id].cls) || 'swordsman'; id = full(c, id); return (TREE[c] || TREE.swordsman)[id] || { c: 0, r: 0, req: [] }; };
  S.req = function (p, id) { return S.node(p, N(p, id)).req.slice(); };
  function synBonus(p, ab) { ab = N(p, ab); var a = AB[ab], q = a && AB[a.syn]; return q ? 0.05 * Math.max(0, S.level(p, q.id) - 1) : 0; }
  S.synBonus = synBonus;
  S.dmgMul = function (p, ab) { ab = N(p, ab); return 1 + S.dmgBonus(S.level(p, ab)) + synBonus(p, ab) + (p.mods && p.mods.allSpellPct || 0); };
  S.radMul = function (p, ab) { ab = N(p, ab); var L = S.level(p, ab); return 1 + (L > 1 ? Math.min(0.4, 0.02 * (L - 1)) : 0); };
  S.cdMul = function (p, ab) { ab = N(p, ab); var L = S.level(p, ab); return 1 - (L > 1 ? Math.min(0.25, 0.01 * (L - 1)) : 0); };
  S.effRank = function (p, ab) { ab = N(p, ab); var L = S.level(p, ab); return L >= 1 ? Math.min(5, Math.floor(L / 10)) : 0; };
  S.rank = function (p, ab, k) { // old-style readers (smokebomb.js): the same numbers, as ranks
    ab = N(p, ab); var L = S.level(p, ab);
    return k === 'pow' ? Math.max(0, L - 1) : k === 'rad' ? Math.round((S.radMul(p, ab) - 1) / 0.08) : k === 'cdr' ? Math.round((1 - S.cdMul(p, ab)) / 0.05) : k === 'eff' ? S.effRank(p, ab) : 0;
  };
  S.canBuy = function (p, ab) { // can one more point go into this spell? (learning it, or levelling it)
    ab = N(p, ab); var a = AB[ab];
    if (!p || !a) return { ok: false, reason: 'Unknown' };
    var L = S.level(p, ab);
    if ((p.level || 1) < a.lvl) return { ok: false, reason: 'Unlocks at level ' + a.lvl };
    if (L < 1) { var miss = S.req(p, ab).filter(function (q) { return S.level(p, q) < 1; }); if (miss.length) return { ok: false, reason: 'Learn ' + miss.map(function (q) { return AB[q].name; }).join(' and ') + ' first' }; }
    if (L >= MAXLV) return { ok: false, reason: 'Maxed (level ' + MAXLV + ')' };
    if (S.points(p) < 1) return { ok: false, reason: 'No skill points' };
    return { ok: true, reason: '' };
  };
  function spendPoint(p, key) { var s = sk(p); s.ranks[key] = (s.ranks[key] || 0) + 1; s.spent = (s.spent || 0) + 1; var C = CC.Classes; if (C && C.applyItemStats) C.applyItemStats(p); }
  S.buy = function (p, ab) {
    ab = N(p, ab); if (!S.canBuy(p, ab).ok) return false;
    var a = AB[ab], before = S.effRank(p, ab); p.flags = p.flags || {};
    spendPoint(p, spKey(ab));
    var gained = S.effRank(p, ab) - before;
    if (gained > 0 && a.eff.id === 'legion') p.flags.legion = (p.flags.legion || 0) + gained;
    if (gained > 0 && a.eff.id === 'leech') p.flags.vampirism = (p.flags.vampirism || 0) + gained;
    var L = S.level(p, ab); txt(p.x, p.y - 22, a.name + ' ' + (L === 1 ? 'learned' : 'level ' + L), '#9be36b', 11);
    S.ensure(p); return true;
  };
  /* Auto level: spend every free skill point the best way the numbers allow.
   *   1. LEARN FIRST: every spell you can learn right now (level reached, the spells before it learned) gets its first point, earliest unlock first,
   *      so the tree keeps opening up.
   *   2. THEN the best next level, point by point: each candidate is scored for what one more level really buys and the best one gets it, so the points
   *      swing back and forth between spells (diminishing returns) instead of piling into one:
   *        - a level adds damage, and reach / haste until those cap (reach at level 21, haste at 26), but less and less the higher the spell already is;
   *        - the Effect rune ranks up every 10 levels (to 50), so a spell closing in on its next multiple of ten is worth more, and finishing it most of all;
   *        - synergy: every learned spell this one is the partner of gets +5% per level (more if that spell is on your buttons);
   *        - a spell on a button is worth far more than one you never cast; a spell at level 50+ is worth about half.
   * Returns how many points were spent. */
  S.autoScore = function (p, id) {
    var L = S.level(p, id), score = 1 / (1 + L / 7), i, a, q;
    score += (L < 21 ? 0.12 : 0) + (L < 26 ? 0.08 : 0); // reach and haste are still growing
    if (L < 50) { var into = L % 10; score += 0.07 * (into + 1) + (into === 9 ? 0.9 : 0); } // heading for the next Effect rank
    var slots = p.slots || [], list2 = list(p.classId);
    for (i = 0; i < list2.length; i++) { q = list2[i]; if (q.syn === id && S.level(p, q.id) >= 1) score += slots.indexOf(q.id) >= 0 ? 0.3 : 0.1; } // spells that grow with this one
    a = AB[id]; if (slots.indexOf(id) >= 0) score *= 1.5; else score *= 0.8;
    if (L >= 50) score *= 0.5;
    return score;
  };
  S.autoSpend = function (p) {
    if (!p) return 0; S.ensure(p);
    var spent = 0, guard = 0, i, ids, best, bs, sc;
    while (S.points(p) > 0 && guard++ < 400) {
      ids = list(p.classId).filter(function (a) { return S.level(p, a.id) < 1 && S.canBuy(p, a.id).ok; }); // learn what can be learned, the earliest unlock first
      if (ids.length) { ids.sort(function (x, y) { return x.lvl - y.lvl; }); if (!S.buy(p, ids[0].id)) break; spent++; continue; }
      best = null; bs = -1;
      list(p.classId).forEach(function (a) { if (S.level(p, a.id) >= 1 && S.canBuy(p, a.id).ok) { sc = S.autoScore(p, a.id); if (sc > bs) { bs = sc; best = a.id; } } });
      if (!best || !S.buy(p, best)) break; spent++;
    }
    return spent;
  };
  // Training: class-independent repeatable passives; the number of ranks you may own grows with level, so damage cannot be piled up early
  var TRAIN = [
    { id: 'might', name: 'Might', desc: '+3% damage per rank', start: 6, step: 4, max: 24, apply: function (m) { m.dmgPct += 0.03; } },
    { id: 'vigor', name: 'Vigor', desc: '+4% max health per rank', start: 5, step: 4, max: 24, apply: function (m) { m.hpPct += 0.04; } },
    { id: 'ferocity', name: 'Ferocity', desc: '+4% crit damage per rank', start: 10, step: 5, max: 18, apply: function (m) { m.critDmg += 0.04; } },
    { id: 'accuracy', name: 'Accuracy', desc: '+0.6% crit chance per rank', start: 8, step: 6, max: 14, apply: function (m) { m.critPct += 0.006; } },
    { id: 'tempo', name: 'Tempo', desc: '+1% cooldown reduction per rank', start: 12, step: 6, max: 12, apply: function (m) { m.cdrPct += 0.01; } },
    { id: 'sorcery', name: 'Sorcery', desc: '+3% damage on all abilities per rank', start: 9, step: 4, max: 22, apply: function (m) { m.allSpellPct = (m.allSpellPct || 0) + 0.03; } },
    { id: 'bulwark', name: 'Bulwark', desc: '+1 armor per rank', start: 7, step: 3, max: 30, apply: function (m) { m.armor += 1; } }
  ];
  S.TRAIN = TRAIN;
  S.trainMax = function (p, t) { return clamp(Math.floor(((p.level || 1) - t.start) / t.step) + 1, 0, t.max); };
  S.trainNext = function (t, r) { return t.start + r * t.step; };
  S.canTrain = function (p, t) {
    var r = rk(p, 't:' + t.id);
    if (r >= t.max) return { ok: false, reason: 'Maxed' };
    if (r >= S.trainMax(p, t)) return { ok: false, reason: 'Next rank at level ' + S.trainNext(t, r) };
    if (ST().points(p) < 1) return { ok: false, reason: 'No training points' };
    return { ok: true, reason: '' };
  };
  S.train = function (p, t) { if (!S.canTrain(p, t).ok) return false; t.apply(p.mods); spendPoint(p, 't:' + t.id); txt(p.x, p.y - 22, t.name + ' ' + rk(p, 't:' + t.id), '#9be36b', 11); return true; };

  /* ---------- slots ---------- */
  var SLOT_ACT = ['spell1', 'spell2', 'spell3', 'spell4'];
  // Old saves: Blink became Arcane Ward, Blade Fan became Razor Wire, Chain Lightning's 'Forked' ranks are refunded once. Runs once per hero (p.spellMig).
  var RENAMED = { blink: 'arcaneward', fan: 'razorwire' };
  S.migrate = function (p) {
    if (!p || p.spellMig >= 1) return false;
    p.spellMig = 1;
    var k, sk = p.skills, id;
    if (p.slots) p.slots = p.slots.map(function (x) { return RENAMED[x] || x; });
    if (p.slotSeen) for (id in RENAMED) if (p.slotSeen[id]) { p.slotSeen[RENAMED[id]] = 1; delete p.slotSeen[id]; }
    if (p.cd) for (id in RENAMED) if (p.cd['ab_' + id] !== undefined) { p.cd['ab_' + RENAMED[id]] = p.cd['ab_' + id]; delete p.cd['ab_' + id]; }
    if (sk && sk.ranks) {
      for (k in sk.ranks) { var m = /^ab:(blink|fan):(.+)$/.exec(k); if (m) { sk.ranks['ab:' + RENAMED[m[1]] + ':' + m[2]] = sk.ranks[k]; delete sk.ranks[k]; } }
      var forked = sk.ranks['ab:bolt:eff'] || 0; // Chain Lightning's obsolete effect: refund the points
      if (p.classId === 'wizard' && forked > 0) { delete sk.ranks['ab:bolt:eff']; sk.spent = Math.max(0, (sk.spent || 0) - forked); if (txt && p.x !== undefined) txt(p.x, p.y - 30, 'Skill refunded: ' + forked, '#9be36b', 11); }
    }
    return true;
  };
  // Old saves (before spell levels): every spell upgrade is refunded once, and the spells the hero was using stay learned at level 1.
  S.migrate2 = function (p) {
    if (!p) return false;
    var s = sk(p); if (s.v >= 2) return false;
    s.v = 2; p.flags = p.flags || {};
    var ranks = s.ranks, k, had = {}, refunded = 0, m;
    for (k in ranks) {
      m = /^ab:([^:]+):(.+)$/.exec(k); if (!m) continue;
      had[m[1]] = 1; refunded += ranks[k];
      var oa = AB[m[1]]; if (m[2] === 'eff' && oa) { if (oa.eff.id === 'legion') p.flags.legion = Math.max(0, (p.flags.legion || 0) - ranks[k]); if (m[1] === 'necromancer_spell2') p.flags.vampirism = Math.max(0, (p.flags.vampirism || 0) - ranks[k]); }
      delete ranks[k];
    }
    s.spent = Math.max(0, (s.spent || 0) - refunded);
    (p.slots || []).forEach(function (id) { if (id) had[id] = 1; });
    list(p.classId || 'swordsman').forEach(function (a) { if (had[a.id] && (p.level || 1) >= a.lvl && !free(a.id)) ranks[spKey(a.id)] = Math.max(1, ranks[spKey(a.id)] || 0); });
    if (refunded > 0 && p.x !== undefined) txt(p.x, p.y - 30, 'Spell upgrades refunded: ' + refunded + ' points', '#9be36b', 11);
    var C = CC.Classes; if (C && C.applyItemStats && p.stats) { try { C.applyItemStats(p); } catch (e) { /* the next stat refresh will catch up */ } }
    return true;
  };
  S.ensure = function (p) {
    S.migrate(p); S.migrate2(p);
    if (!p) return;
    var c0 = p.classId || 'swordsman', f1 = full(c0, 'spell1'), f2 = full(c0, 'spell2');
    if (!p.slots) p.slots = [f1, f2, null, null]; else if (p.slots.some(function (id) { return id && !AB[id]; })) p.slots = p.slots.map(function (id) { return id && !AB[id] ? null : id; }); // a removed spell just empties its slot
    if (!p.slotSeen) p.slotSeen = {}; p.slotSeen[f1] = 1; if (p.slots.indexOf(f2) >= 0) p.slotSeen[f2] = 1;
    var auto = !(CC.Settings && CC.Settings.get && CC.Settings.get('autoAssign') === false); // Settings > Auto Assign Spells (on by default)
    if (auto) list(p.classId).forEach(function (a) { // a spell you have just learned takes the first empty button; with all four full it replaces your weakest extra spell (the lowest unlock level) if it is newer
      if (S.level(p, a.id) >= 1 && !p.slotSeen[a.id]) {
        p.slotSeen[a.id] = 1; if (p.slots.indexOf(a.id) >= 0) return;
        var i = p.slots.indexOf(null), old = null;
        if (i < 0) p.slots.forEach(function (sid, k) { var o = sid && AB[sid]; if (o && sid !== f1 && sid !== f2 && o.lvl < a.lvl && (!old || o.lvl < old.lvl)) { old = o; i = k; } });
        if (i >= 0) { p.slots[i] = a.id; txt(p.x, p.y - 40, a.name + (old ? ' replaces ' + old.name : ' ready!'), '#9fe3ff', 12); }
      }
    });
  };
  S.assign = function (p, slot, id) {
    S.ensure(p); id = N(p, id); var a = AB[id]; if (!a || (p.level || 1) < a.lvl) return false;
    var cur = p.slots.indexOf(id); if (cur >= 0) p.slots[cur] = p.slots[slot]; p.slots[slot] = id; return true;
  };
  // Put the four highest-level unlocked abilities in the four slots (used by test mode after it sets a level).
  S.autoSlot = function (p) {
    if (!p) return false;
    var lv = p.level || 1, pick = list(p.classId).filter(function (a) { return lv >= a.lvl; }).sort(function (a, b) { return b.lvl - a.lvl; }).slice(0, 4), rr = sk(p).ranks;
    p.slots = [0, 1, 2, 3].map(function (i) { return pick[i] ? pick[i].id : null; });
    pick.forEach(function (a) { if (!free(a.id) && !rr[spKey(a.id)]) rr[spKey(a.id)] = 1; }); // test mode: the spells it slots are learned
    if (!p.slotSeen) p.slotSeen = {};
    list(p.classId).forEach(function (a) { if (lv >= a.lvl) p.slotSeen[a.id] = 1; else delete p.slotSeen[a.id]; });
    return true;
  };
  S.slotAct = function (name) { return SLOT_ACT.indexOf(name); };
  S.chargeOk = function (name) { var p = hero(); if (!p) return true; S.ensure(p); var i = SLOT_ACT.indexOf(name); return p.slots[i] === full(p.classId, name); }; // the hold-to-aim charge belongs to a spell sitting in its own slot
  S.cdKey = function (p, name) { var id = p && p.slots && p.slots[SLOT_ACT.indexOf(name)], a = AB[id]; return a && a.orig ? a.orig : id ? 'ab_' + id : name; };
  S.slotInfo = function (p, name) {
    S.ensure(p); var id = p.slots[SLOT_ACT.indexOf(name)], a = AB[id];
    if (!a) return { name: '', empty: true, cost: null, cdMax: 0 };
    var cost = a.kind === 'orig' ? (p.cost && p.cost[a.orig]) : a.cost;
    return { name: a.name, empty: false, cost: cost, locked: (p.level || 1) < a.lvl, unlearned: S.level(p, a.id) < 1, lvl: a.lvl, key: S.cdKey(p, name), cdMax: p.cdMax && p.cdMax[S.cdKey(p, name)] || a.cd, col: a.col };
  };
  // the cast keys: slot i fires the ability sitting in it
  S.route = function (p, inp, fn) {
    S.ensure(p);
    for (var i = 0; i < 4; i++) {
      if (!inp[SLOT_ACT[i]]) continue;
      var id = p.slots[i], a = AB[id]; if (!a) continue;
      if (S.level(p, id) < 1) { if (!S._nl || S._nl < Date.now()) { txt(p.x, p.y - 18, a.name + ' is not learned', '#ffd36b', 10); S._nl = Date.now() + 900; } continue; }
      if (a.orig === 'spell1') { if (p.cd.spell1 <= 0) fn.doSpell1(p); }
      else if (a.orig === 'spell2') { if (p.cd.spell2 <= 0 && p.level >= 4) fn.doSpell2(p); }
      else S.cast(p, id);
    }
  };

  /* ---------- effects ---------- */
  function foes() { return (H().foes ? H().foes() : (CC.Enemies && CC.Enemies.list) || []).filter(function (e) { return e && e.hp > 0 && !e.dead && !e.hidden && !e.asleepHidden; }); }
  S.eff = function (p, e, abId, mult) { // apply an ability's effect to a foe it hit
    var a = AB[abId]; if (!a || !e || e.hp <= 0) return;
    var r = S.effRank(p, abId); if (r <= 0 && !(a.kind !== 'orig' && a.eff.id === 'vuln')) return;
    var C = CC.Classes, dps = (p.stats.dmg || 10) * 0.3 * Math.max(1, r) * (mult || 1);
    switch (a.eff.id) {
      case 'stun': if (C.status) C.status(e, 'stun', 0.35 * r); break;
      case 'slow': if (C.status) C.status(e, 'slow', 1.5 + r, 0.55 - 0.05 * Math.min(r, 5)); break;
      case 'freeze': if (C.status) { C.status(e, 'stun', 0.45 * r); C.status(e, 'slow', 2 + r, 0.5); } break;
      case 'burn': if (H().ignite) H().ignite(e, 3 + r, dps, '#ff8a3c', 'fire'); break;
      case 'poison': if (H().ignite) H().ignite(e, 4 + r, dps * 0.9, '#9aff3a', 'poison'); break;
      case 'bleed': if (CC.Wounds && R() < 0.35 + 0.15 * r) CC.Wounds.apply(e, { dur: 2.5 + 0.6 * r, dps: Math.max(2, dps * 0.8), src: 'skill' }); break;
      case 'vuln': e.vulnT = 5 + r; e.vulnMul = Math.max(e.vulnMul || 1, 1.1 + 0.05 * r); break;
    }
  };
  function hit(p, e, mult, type, abId) {
    var dmg = Math.max(1, Math.round(p.stats.dmg * mult * S.dmgMul(p, abId)));
    var d = CC.Classes.hitEnemy(e, dmg, type, { ability: abId }); S.eff(p, e, abId); return d;
  }
  function area(p, cx, cy, rad, mult, type, abId) { var n = 0; foes().forEach(function (e) { if (Math.hypot(e.x - cx, e.y - cy) <= rad + (e.r || 8)) { hit(p, e, mult, type, abId); n++; } }); return n; }
  function nearestFoe(x, y, range, not) { var best = null, bd = range; foes().forEach(function (e) { if (not && not.indexOf(e) >= 0) return; var d = Math.hypot(e.x - x, e.y - y); if (d < bd) { bd = d; best = e; } }); return best; }
  function ring(p, x, y, r, col) { if (H().addFx) H().addFx({ kind: 'ring', x: x, y: y, r: r, t: 0.4, max: 0.4, col: col }); }
  function move(p, dx, dy) { var D = CC.Dungeon; if (D && D.moveWithCollision) { var st = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 8)); for (var i = 0; i < st; i++) D.moveWithCollision(p, dx / st, dy / st); } else { p.x += dx; p.y += dy; } }
  S.zones = [];

  /* ---------- casting the new abilities ---------- */
  S.cast = function (p, id) {
    id = N(p, id); var a = AB[id]; if (!a || a.cls !== p.classId || a.kind === 'orig' || (p.level || 1) < a.lvl) return false;
    if (S.level(p, id) < 1) return false; // not learned yet
    var key = 'ab_' + id; p.cd[key] = p.cd[key] || 0; if (p.cd[key] > 0) return false;
    if (p.mana < a.cost) { if (!S._nm || S._nm < Date.now()) { txt(p.x, p.y - 18, 'No mana', '#6bb8ff', 10); S._nm = Date.now() + 600; } return false; }
    var dir = H().aimDir ? H().aimDir(p, 240) : { x: p.face || 1, y: 0, a: 0 }, rm = S.radMul(p, id), ok = true, t, i, e;
    p.mana -= a.cost; p.castFlash = 0.3;
    switch (a.kind) {
      case 'leap': {
        var d = Math.min(150, dir.target ? Math.hypot(dir.target.x - p.x, dir.target.y - p.y) : 130);
        move(p, dir.x * d, dir.y * d); p.iframes = Math.max(p.iframes || 0, 0.45);
        var rr = 62 * rm; area(p, p.x, p.y, rr, 2.0, 'slash', id); ring(p, p.x, p.y, rr, '#ffb060'); burst(p.x, p.y, '#ffb060', 22, 150); shake(7); break;
      }
      case 'wave': {
        H().shoot(p, dir.a, 250, 0.95, 1.7 * S.dmgMul(p, id), 11 * rm, 'wave', 'wave', '#9fd8ff', { pierce: true, ability: id }); break;
      }
      case 'cry': {
        var r = S.effRank(p, id); p.skBuff = { t: 8, dmg: 0.25 + Math.min(0.25, 0.005 * Math.max(0, S.level(p, id) - 1)), spd: 0.15 };
        if (a.eff.id === 'heal' && r > 0 && CC.Classes.heal) CC.Classes.heal(p, p.maxHp * 0.06 * r);
        ring(p, p.x, p.y, 70, '#ff9a5a'); burst(p.x, p.y, '#ff9a5a', 24, 120); txt(p.x, p.y - 26, 'WAR CRY!', '#ffb070', 13); shake(4); break;
      }
      case 'chain': {
        t = dir.target || nearestFoe(p.x, p.y, 260); if (!t) { ok = false; break; }
        var seen = [t], from = { x: p.x, y: p.y }, jumps = 2 + S.effRank(p, id), mult = 1.4, cur = t;
        for (i = 0; cur && i <= jumps; i++) { hit(p, cur, mult, 'shock', id); if (H().addFx) H().addFx({ kind: 'beam', x: from.x, y: from.y, x2: cur.x, y2: cur.y, t: 0.25, max: 0.25, col: '#8fd0ff' }); burst(cur.x, cur.y, '#bfe9ff', 6, 90); from = { x: cur.x, y: cur.y }; mult *= 0.85; cur = nearestFoe(cur.x, cur.y, 120 * rm, seen); if (cur) seen.push(cur); }
        break;
      }
      case 'orb': { H().shoot(p, dir.a, 95, 2.5, 2.2 * S.dmgMul(p, id), 12 * rm, 'orb', 'orb', '#b08aff', { pierce: true, ability: id }); break; }
      case 'blink': {
        var ox = p.x, oy = p.y; area(p, ox, oy, 50 * rm, 0.9, 'frost', id); ring(p, ox, oy, 50 * rm, '#c8a8ff');
        move(p, dir.x * 150, dir.y * 150); p.iframes = Math.max(p.iframes || 0, 0.4); area(p, p.x, p.y, 50 * rm, 0.9, 'fire', id); ring(p, p.x, p.y, 50 * rm, '#c8a8ff'); burst(p.x, p.y, '#c8a8ff', 20, 140); break;
      }
      case 'blast': {
        t = dir.target || nearestFoe(p.x, p.y, 260); if (!t) { ok = false; break; }
        var br = 70 * rm; area(p, t.x, t.y, br, 1.9, 'poison', id); ring(p, t.x, t.y, br, '#9aff7a'); burst(t.x, t.y, '#9aff7a', 24, 150); burst(t.x, t.y, '#d8d4c0', 10, 120); shake(5); break;
      }
      case 'curse': {
        var cr = 130 * rm; foes().forEach(function (e2) { if (Math.hypot(e2.x - p.x, e2.y - p.y) <= cr) { e2.vulnT = 6 + S.effRank(p, id); e2.vulnMul = 1.15 + 0.05 * S.effRank(p, id); if (CC.Classes.status) CC.Classes.status(e2, 'slow', 3, 0.6); hit(p, e2, 0.5, 'curse', id); } });
        ring(p, p.x, p.y, cr, '#b06aff'); burst(p.x, p.y, '#b06aff', 24, 120); txt(p.x, p.y - 26, 'HEX', '#d0a0ff', 12); break;
      }
      case 'step': {
        t = dir.target || nearestFoe(p.x, p.y, 260); var bk = t ? (t.face || 1) : 1;
        if (t) { burst(p.x, p.y, '#a078ff', 14, 100); p.x = t.x - bk * 18; p.y = t.y; var D = CC.Dungeon; if (D && D.isSolid && D.isSolid(p.x, p.y)) { p.x = t.x + bk * 18; } p.face = t.x >= p.x ? 1 : -1; p.ambushT = 1; hit(p, t, 2.4, 'slash', id); burst(t.x, t.y, '#ff4a5c', 14, 130); }
        else { move(p, dir.x * 110, dir.y * 110); }
        p.iframes = Math.max(p.iframes || 0, 0.45); burst(p.x, p.y, '#a078ff', 14, 100); break;
      }
      case 'fan': { for (i = 0; i < 12; i++) H().shoot(p, i / 12 * TAU, 280, 0.55, 0.75 * S.dmgMul(p, id), 3 * rm, 'shard', 'knife', '#e6edf7', { ability: id }); ring(p, p.x, p.y, 30, '#e6edf7'); break; }
      case 'necro2': { ok = !!(CC.NecroSpells2 && CC.NecroSpells2.tap(p, id, dir)); break; }
      case 'venom': {
        var tx = dir.target ? dir.target.x : p.x + dir.x * 120, ty = dir.target ? dir.target.y : p.y + dir.y * 120;
        S.zones.push({ x: tx, y: ty, r: 64 * rm, t: 5, tick: 0.3, id: id, p: p }); burst(tx, ty, '#9aff3a', 18, 100); ring(p, tx, ty, 64 * rm, '#9aff3a'); break;
      }
    }
    if (!ok) { p.mana += a.cost; return false; }
    var cdv = a.cd * S.cdMul(p, id) * (1 - Math.min(0.5, p.stats.cdr || 0)); p.cd[key] = cdv; p.cdMax[key] = cdv;
    return true;
  };

  /* ---------- hooks from classes.js ---------- */
  var TYPE_AB = { swordsman: { bash: 'spell1' }, wizard: { fire: 'spell1', frost: 'spell2' }, thief: { knife: 'spell1', smoke: 'spell2' }, necromancer: { drain: 'spell2' } };
  S.preHit = function (p, e, type, opts) { // damage multipliers, applied before the hit lands
    var m = 1, f = p.flags || {}, melee = type === 'slash' || type === 'melee' || type === 'physical';
    if (e.vulnT > 0) m *= e.vulnMul || 1.2;
    if (p.skBuff && p.skBuff.t > 0) m *= 1 + p.skBuff.dmg;
    if (f.warlord && p.hp < p.maxHp * 0.5) m *= 1.2;
    if (f.execute && e.maxHp && e.hp < e.maxHp * 0.3) m *= 1 + 0.5 * f.execute;
    if (f.reaper && e.maxHp && e.hp < e.maxHp * 0.35) m *= 1.4;
    if (f.overcharge && !melee && p.mana > p.maxMana * 0.8) m *= 1.25;
    return m;
  };
  S.onHit = function (p, e, dmg, type, opts) {
    if (!p || !e || S._busy || (opts && (opts.noCrit && !opts.basicAttack || opts.minion))) return;
    var f = p.flags || {}, melee = type === 'slash' || type === 'melee' || type === 'physical', basic = !!(opts && opts.basicAttack), cls = p.classId, i;
    S._busy = true;
    try {
      var ab = opts && opts.ability || (cls === 'swordsman' && melee && p.whirlT > 0 ? 'spell2' : TYPE_AB[cls] && TYPE_AB[cls][type]); if (ab) ab = full(cls, ab);
      if (ab && !(opts && opts.ability)) S.eff(p, e, ab);
      if (f.magicBlade && cls === 'swordsman' && melee && basic) { // the glowing blade adds 3-7 magic damage, scaled by Arcane Edge, spell mastery and level
        var syn = 0; list('swordsman').forEach(function (a) { syn += Math.max(0, S.level(p, a.id) - 1) * 0.004; });
        var mg = Math.round((3 + R() * 4) * (1 + 0.5 * (f.arcane || 0)) * (1 + syn + (p.mods.allSpellPct || 0)) + (p.level || 1) * 0.12);
        if (CC.Enemies && CC.Enemies.damage && e.hp > 0) CC.Enemies.damage(e, mg, 'magic');
        txt(e.x + 8, e.y - (e.r || 8) - 12, '+' + mg, '#6fd2ff', 9); burst(e.x, e.y, '#6fd2ff', 5, 80);
        if (f.arcane) p.mana = Math.min(p.maxMana, p.mana + 1);
      }
      if (f.tempest && cls === 'swordsman' && melee && basic) { p.tempestN = (p.tempestN || 0) + 1; if (p.tempestN >= 5) { p.tempestN = 0; area(p, e.x, e.y, 56, 0.8, 'magic', 'leap'); ring(p, e.x, e.y, 56, '#9fd8ff'); burst(e.x, e.y, '#9fd8ff', 16, 140); txt(p.x, p.y - 26, 'TEMPEST', '#9fd8ff', 10); } }
      if (f.staticCharge && cls === 'wizard' && !melee && R() < 0.2) { var n2 = nearestFoe(e.x, e.y, 110, [e]); if (n2) { if (CC.Enemies && CC.Enemies.damage) CC.Enemies.damage(n2, Math.max(1, Math.round(dmg * 0.5)), 'shock'); if (H().addFx) H().addFx({ kind: 'beam', x: e.x, y: e.y, x2: n2.x, y2: n2.y, t: 0.2, max: 0.2, col: '#8fd0ff' }); } }
      if (f.emberheart && type === 'fire' && H().ignite) H().ignite(e, 3, (p.stats.dmg || 10) * 0.25, '#ff8a3c', 'fire');
      if (f.frostbind && type === 'frost') { e.vulnT = Math.max(e.vulnT || 0, 4); e.vulnMul = Math.max(e.vulnMul || 1, 1.15); }
      if (f.plague && R() < 0.25 && H().ignite) H().ignite(e, 4, (p.stats.dmg || 10) * 0.2, '#9aff3a', 'poison');
      if (f.bloodletter && cls === 'thief' && basic && CC.Wounds && R() < 0.12) CC.Wounds.apply(e, { dur: 2.5, dps: Math.max(2, (p.stats.dmg || 10) * 0.22), src: 'blade' });
      if (f.thousandCuts && cls === 'thief' && basic && R() < 0.2) { var n3 = nearestFoe(e.x, e.y, 90, [e]); if (n3 && CC.Enemies && CC.Enemies.damage) { CC.Enemies.damage(n3, Math.max(1, Math.round(dmg * 0.4)), 'slash'); burst(n3.x, n3.y, '#e6edf7', 4, 80); } }
    } finally { S._busy = false; }
  };
  S.update = function (p, dt) {
    if (!p) return; S.ensure(p);
    if (p.skBuff) { p.skBuff.t -= dt; if (p.skBuff.t <= 0) p.skBuff = null; }
    if (p.stats) p.speed = p.stats.speed * (p.skBuff ? 1 + p.skBuff.spd : 1);
    if (p.flags && p.flags.boneArmor) { var n = (CC.Classes.minions || []).length; p.mods.armor = p.mods.armor; p.boneArmorN = n; }
    foes().forEach(function (e) { if (e.vulnT > 0) e.vulnT -= dt; });
    for (var i = S.zones.length - 1; i >= 0; i--) { // lingering venom clouds
      var z = S.zones[i]; z.t -= dt; z.tick -= dt;
      if (z.t <= 0) { S.zones.splice(i, 1); continue; }
      if (z.tick <= 0) { z.tick = 0.4; foes().forEach(function (e) { if (Math.hypot(e.x - z.x, e.y - z.y) <= z.r + (e.r || 8)) { CC.Classes.hitEnemy(e, Math.max(1, Math.round(p.stats.dmg * 0.3 * S.dmgMul(p, z.id))), 'poison', { noCrit: true, ability: z.id }); e.vulnT = Math.max(e.vulnT || 0, 2 + S.effRank(p, z.id)); e.vulnMul = Math.max(e.vulnMul || 1, S.effRank(p, z.id) > 0 ? 1.15 : 1); } }); }
    }
  };
  S.draw = function (c, cam) {
    var t = Date.now() / 1000;
    S.zones.forEach(function (z) {
      var x = z.x - cam.x, y = z.y - cam.y, a = Math.min(1, z.t / 1.2);
      var g = c.createRadialGradient(x, y, 4, x, y, z.r); g.addColorStop(0, 'rgba(150,255,60,' + 0.32 * a + ')'); g.addColorStop(1, 'rgba(90,200,40,0)'); c.fillStyle = g; c.fillRect(x - z.r, y - z.r, z.r * 2, z.r * 2);
      c.fillStyle = 'rgba(190,255,110,' + 0.5 * a + ')'; for (var i = 0; i < 6; i++) { var ph = (t * 0.6 + i / 6) % 1; c.beginPath(); c.arc(x + Math.cos(i * 2.4 + t) * z.r * 0.6, y - ph * 24 + Math.sin(i * 2.4) * z.r * 0.4, 2.2 - ph, 0, TAU); c.fill(); }
    });
    var p = hero(); if (p && p.flags && p.flags.magicBlade && p.classId === 'swordsman') { // sparks drifting off the glowing blade
      var x2 = p.x - cam.x + (p.face || 1) * 9, y2 = p.y - cam.y - 4; c.save(); c.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 4; k++) { var ph2 = (t * 1.2 + k / 4) % 1; c.fillStyle = 'rgba(110,210,255,' + (1 - ph2) * 0.8 + ')'; c.fillRect(x2 + Math.sin(k * 4 + t * 3) * 6, y2 - 8 - ph2 * 16, 1.6, 1.6); } c.restore();
    }
  };


  /* ---------- perks: lots more, and unique ones ---------- */
  function fl(p, k) { p.flags[k] = (p.flags[k] || 0) + 1; }
  function P(id, name, desc, fn, req) { return { id: id, name: name, desc: desc, apply: fn, req: req }; }
  var COMMON = [
    P('c_vit', 'Hardy', '+12% max health', function (p) { p.mods.hpPct += 0.12; }), P('c_mind', 'Deep Well', '+15% max mana', function (p) { p.mods.manaPct += 0.15; }),
    P('c_greed', 'Fortune', '+15% gold find', function (p) { p.goldFind = (p.goldFind || 0) + 15; }), P('c_study', 'Quick Study', '+10% experience', function (p) { p.mods.xpPct += 0.1; }),
    P('c_aim', 'Deadly Aim', '+6% crit chance', function (p) { p.mods.critPct += 0.06; }), P('c_brutal', 'Brutality', '+30% crit damage', function (p) { p.mods.critDmg += 0.3; }),
    P('c_hard', 'Hardened', '+5 armor', function (p) { p.mods.armor += 5; }), P('c_recover', 'Recovery', '+1 HP/s and +1 mana/s', function (p) { p.mods.regenHp += 1; p.mods.regenMana += 1; }),
    P('c_quick', 'Quickstep', '+8% move speed, -5% cooldowns', function (p) { p.mods.speedPct += 0.08; p.mods.cdrPct += 0.05; }), P('c_craft', 'Spellcraft', '+12% damage on all abilities', function (p) { p.mods.allSpellPct = (p.mods.allSpellPct || 0) + 0.12; }),
    P('c_sturdy', 'Second Wind II', 'Regenerate 2.5 HP/s', function (p) { p.mods.regenHp += 2.5; }), P('c_edge', 'Honed', '+10% damage', function (p) { p.mods.dmgPct += 0.1; }),
    P('c_vamp', 'Bloodthirst', 'Heal 4% of damage dealt', function (p) { p.mods.lifesteal += 0.04; }), P('c_focus', 'Mental Focus', '-8% cooldowns', function (p) { p.mods.cdrPct += 0.08; })
  ];
  var UNIQUE = {
    swordsman: [
      P('magicblade', 'Magic Blade', 'Your blade glows blue, slashes turn blue and every hit adds 3-7 magic damage (grows with level, Arcane Edge and spell training)', function (p) { fl(p, 'magicBlade'); }),
      P('arcane', 'Arcane Edge', 'Magic Blade damage +50% and each hit restores 1 mana', function (p) { fl(p, 'arcane'); }, 'magicblade'),
      P('tempest', 'Tempest', 'Every 5th sword hit releases a shockwave', function (p) { fl(p, 'tempest'); }),
      P('crimson', 'Crimson Edge', 'Sword wounds are twice as likely and bleed 40% harder', function (p) { fl(p, 'crimson'); fl(p, 'gash'); }),
      P('bulwark2', 'Shield Wall', '+8 armor, Shield Bash +30% damage', function (p) { p.mods.armor += 8; p.mods.spell1Pct += 0.3; }),
      P('warlord', 'Warlord', '+20% damage while below half health', function (p) { fl(p, 'warlord'); })
    ],
    wizard: [
      P('staticcharge', 'Static Charge', 'Spell hits have a 20% chance to arc to a nearby foe', function (p) { fl(p, 'staticCharge'); }),
      P('overcharge', 'Overcharge', '+25% ability damage while your mana is above 80%', function (p) { fl(p, 'overcharge'); }),
      P('emberheart', 'Emberheart', 'Fire sets targets ablaze', function (p) { fl(p, 'emberheart'); }),
      P('frostbind', 'Frostbind', 'Frozen foes take 15% more damage from everything', function (p) { fl(p, 'frostbind'); }),
      P('manafont', 'Mana Font', '+30% max mana, +2 mana regen', function (p) { p.mods.manaPct += 0.3; p.mods.regenMana += 2; })
    ],
    necromancer: [
      P('plague', 'Plague Touch', 'Your hits have a 25% chance to poison', function (p) { fl(p, 'plague'); }),
      P('bonearmor', 'Bone Armor', '+6 armor and +10% max health', function (p) { p.mods.armor += 6; p.mods.hpPct += 0.1; }),
      P('reaper', 'Reaper', '+40% damage to foes below 35% health', function (p) { fl(p, 'reaper'); }),
      P('soulharvest', 'Soul Harvest', 'Heal 8% of damage dealt', function (p) { p.mods.lifesteal += 0.08; }),
      P('darkpact', 'Dark Pact', '+25% ability damage, -10% max health', function (p) { p.mods.allSpellPct = (p.mods.allSpellPct || 0) + 0.25; p.mods.hpPct -= 0.1; })
    ],
    thief: [
      P('bloodletter', 'Bloodletter', 'Dagger hits open bleeding wounds 12% of the time', function (p) { fl(p, 'bloodletter'); }),
      P('execute', 'Assassin', '+50% damage to foes below 30% health', function (p) { fl(p, 'execute'); }),
      P('thousand', 'Thousand Cuts', '20% of hits also slash a second foe nearby', function (p) { fl(p, 'thousandCuts'); }),
      P('shadowdancer', 'Shadow Dancer', '-25% cooldowns, +8% move speed', function (p) { p.mods.cdrPct += 0.25; p.mods.speedPct += 0.08; }),
      P('deadlytoxin', 'Deadly Toxin', 'Poison and bleed effects hit 30% harder (+12% damage)', function (p) { p.mods.dmgPct += 0.12; })
    ]
  };
  S.installPerks = function () {
    var C = CC.Classes; if (!C || !C.PERKS) return;
    Object.keys(C.PERKS).forEach(function (cls) {
      var have = {}; C.PERKS[cls].forEach(function (k) { have[k.id] = 1; });
      COMMON.concat(UNIQUE[cls] || []).forEach(function (k) { if (!have[k.id]) C.PERKS[cls].push(k); });
    });
  };
  S.installPerks();
})(window);
