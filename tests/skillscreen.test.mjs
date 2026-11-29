import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const FILES = ['skilltree.js', 'abilities.js', 'spell_charge.js', 'spells_swordsman.js', 'spells_wizard.js', 'spells_necromancer.js', 'spells_necro2.js', 'spells_thief.js', 'skillscreen.js'];
const CLASSES = ['swordsman', 'wizard', 'necromancer', 'thief'];

// a canvas that accepts anything and remembers where text was drawn (in screen coordinates, following translate / save / restore)
function makeCtx() {
  const texts = [], stack = []; let ty = 0;
  const gradient = { addColorStop() {} };
  const base = {
    canvas: {}, createLinearGradient: () => gradient, createRadialGradient: () => gradient, createPattern: () => ({}),
    measureText(s) { return { width: String(s).length * 6.5 }; },
    fillText(s, x, y) { texts.push({ s: String(s), x, y: y + ty }); },
    save() { stack.push(ty); }, restore() { ty = stack.pop() ?? 0; }, translate(dx, dy) { ty += dy; }
  };
  const ctx = new Proxy(base, { get(t, m) { return m in t ? t[m] : () => {}; }, set(t, m, v) { t[m] = v; return true; } });
  return { ctx, texts, reset() { texts.length = 0; ty = 0; stack.length = 0; } };
}

function boot(classId = 'wizard', level = 30, W = 900, H = 2200) {
  const world = { performance, console, Date, Math, setTimeout, clearTimeout };
  world.window = world; world.CC = {};
  for (const f of FILES) runInNewContext(read(f), world, { filename: f });
  const CC = world.CC;
  const player = { classId, level, x: 0, y: 0, hp: 100, maxHp: 100, mana: 500, maxMana: 500, color: '#7fb4ff', mods: { dmgPct: 0, spellCdr: 0, hpPct: 0, armor: 0 }, flags: {}, stats: { dmg: 10, cdr: 0 }, skills: { ranks: {}, spent: 0 },
    cost: { spell1: 20, spell2: 25 }, cdMax: { spell1: 2.5, spell2: 7 }, cd: {} };
  CC.state = { player, mode: 'dungeon' };
  CC.Classes = { applyItemStats() {}, _h: {} };
  CC.fx = { text() {}, burst() {} };
  CC.Skills.ensure(player);
  const { ctx, texts, reset } = makeCtx();
  let hits = [];
  const hit = (x, y, w, h, cb, drag) => hits.push({ x, y, w, h, cb, drag: !!drag });
  const U = { mouse: { x: -1, y: -1 }, clock: 0, say() {} };
  const draw = () => { reset(); hits = []; CC.SkillScreen.draw(ctx, hit, 8, 8, W - 16, H - 16, player, U); };
  const top = (x, y) => hits.filter(q => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h).pop();
  const tapAt = (x, y) => { const q = top(x, y); if (!q) return false; q.cb(x, y); CC.SkillScreen.dragEnd(x, y, true); return true; };
  const find = label => texts.find(t => t.s === label && top(t.x, t.y)) || texts.find(t => t.s === label);
  const has = label => texts.some(t => t.s === label);
  const said = re => re.test(texts.map(t => t.s).join(' '));
  const arr = a => JSON.stringify(a);
  const tapText = label => { const t = find(label); assert.ok(t, 'text not found: ' + label); assert.ok(tapAt(t.x, t.y), 'nothing to tap at ' + label); draw(); };
  const tapRight = label => { const t = texts.filter(q => q.s === label && top(q.x, q.y)).sort((a, b) => b.x - a.x)[0]; assert.ok(t, 'no ' + label); tapAt(t.x, t.y); draw(); };
  const select = id => { CC.SkillScreen.state().ab = id; draw(); };
  draw();
  return { arr, CC, player, draw, tapAt, top, find, has, said, tapText, tapRight, select, texts, hits: () => hits, SS: CC.SkillScreen, Sk: CC.Skills, T: CC.SkillTree };
}

const ROMAN = /^(?:LEVEL |LV |RANK |SLOT |BUTTON )?[IVXLC]{1,6}(?:\s*\/\s*[IVXLC]{1,6})?$/;
const give = (env, id, lv) => { env.player.skills.ranks['sp:' + id] = lv; };
const totalLevels = env => env.Sk.list(env.player.classId).reduce((n, a) => n + env.Sk.level(env.player, a.id), 0);

test('all three tabs draw for every class with plain numbers, no Roman numerals', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 30);
    for (const tab of ['abilities', 'passives', 'masteries']) {
      env.SS.setTab(tab); env.draw();
      assert.ok(env.has('SPELLS') && env.has('PASSIVES') && env.has('MASTERIES'), cls + ' ' + tab);
      assert.ok(env.has('LEVEL 30'), cls + ' ' + tab + ' shows the level as 30');
      assert.deepEqual(env.texts.filter(t => ROMAN.test(t.s) && !/^[CLV]$/.test(t.s)).map(t => t.s), [], cls + ' ' + tab + ' has Roman numerals');
    }
  }
});

test('Spells / Passives / Masteries are three icon trees with arrows and branch headings', () => {
  const env = boot('necromancer', 30);
  for (const gone of ['TALENTS', 'CHARGES', 'TRAINING', 'ABILITIES']) assert.equal(env.has(gone), false, gone + ' is not a tab');
  const words = name => name.split(' ').every(w => env.texts.some(t => t.s.split(' ').includes(w)));
  env.SS.setTab('passives'); env.draw();
  for (const n of ['OFFENSE', 'DEFENSE', 'UTILITY']) assert.ok(env.has(n), n + ' heading');
  for (const n of ['Might', 'Ferocity', 'Accuracy', 'Sorcery', 'Bloodlust', 'Vigor', 'Bulwark', 'Mending', 'Unbreakable', 'Tempo', 'Swiftness', 'Focus', 'Scholar', 'Quickening']) assert.ok(words(n), n + ' is a node');
  assert.equal(env.has('Toughness') || env.has('Plating') || env.has('Precision') || env.has('Executioner'), false, 'the duplicate talents are retired');
  env.SS.setTab('masteries'); env.draw();
  assert.ok(env.has('DEATHCALLER'), 'the class heading');
  for (const n of ['Bone Mastery', 'Soul Mastery', 'Bone Legion', 'Deadly Minions', 'Dark Rhythm', 'Soul Feast', 'Soul Harvest']) assert.ok(words(n), n + ' is a node');
  assert.equal(env.has('OFFENSE'), false);
});

test('passive trees: select a node to read it, + on the icon or the page button buys one rank; prerequisites are enforced', () => {
  const env = boot('swordsman', 30); const { player: p, T, Sk } = env; env.SS.setTab('passives'); env.draw();
  env.tapText('Bloodlust'); assert.equal(env.SS.state().psel.passives, 'talent:bloodlust'); assert.ok(env.said(/Needs Might 5/), 'the page says why it is locked'); assert.equal(env.said(/WHAT IT DOES|TO RAISE IT/), false, 'no section headings');
  assert.equal(T.canBuy(p, 'bloodlust').ok, false, 'locked until Might 5');
  for (let i = 0; i < 5; i++) Sk.train(p, Sk.TRAIN.find(t => t.id === 'might')); p.level = 30; env.draw();
  env.tapText('Bloodlust'); assert.equal(T.canBuy(p, 'bloodlust').ok, true); const pts = T.points(p); env.tapRight('LEARN'); assert.equal(T.rank(p, 'bloodlust'), 1); assert.equal(T.points(p), pts - 1);
});

test('masteries: the necromancer has Soul Harvest (four ranks), no other class does', () => {
  const env = boot('necromancer', 30); const { T, player: p } = env; env.SS.setTab('masteries'); env.draw();
  env.tapText('Soul Harvest'); assert.ok(env.said(/3% chance/));
  const node = T.node('necromancer', 'm_harvest'); assert.equal(node.max, 4); assert.equal(T.canBuy(p, 'm_harvest').ok, true);
  const w = boot('wizard', 30); w.SS.setTab('masteries'); w.draw(); assert.equal(w.said(/Soul Harvest/), false);
});

test('the spell tree: every spell of the class has a place, arrows only come from earlier spells', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 99);
    const tree = env.Sk.TREE[cls], list = env.Sk.list(cls);
    assert.equal(Object.keys(tree).length, list.length, cls + ' places every spell');
    const seen = new Set();
    for (const a of list) {
      const n = tree[a.id]; assert.ok(n, a.id + ' is in the tree'); const key = n.c + ',' + n.r; assert.equal(seen.has(key), false, a.id + ' has its own cell'); seen.add(key);
      for (const q of n.req) { assert.ok(tree[q], 'prerequisite ' + q + ' exists'); assert.ok(env.Sk.AB[q].lvl <= a.lvl, q + ' unlocks no later than ' + a.id); assert.ok(tree[q].r < n.r, q + ' sits above ' + a.id); }
    }
    env.draw(); for (const a of list) assert.ok(a.name.split(' ').every(w => env.texts.some(t => t.s === w || t.s.split(' ').includes(w))), cls + ' shows ' + a.name);
  }
  assert.equal(boot('necromancer', 45).Sk.list('necromancer').length, 15);
});

test('learning needs the character level and the spell before it; one point is one level up to 99', () => {
  const env = boot('necromancer', 50); const { Sk, player: p } = env;
  assert.equal(Sk.level(p, 'necromancer_spell1'), 1, 'the first spell starts learned, for free');
  assert.equal(Sk.canBuy(p, 'cannon').ok, false); assert.match(Sk.canBuy(p, 'cannon').reason, /Learn Bone Spear first/);
  assert.equal(Sk.canBuy(p, 'spear').ok, true);
  const before = Sk.points(p); assert.equal(before, 49);
  assert.ok(Sk.buy(p, 'spear')); assert.equal(Sk.level(p, 'spear'), 1); assert.equal(Sk.points(p), before - 1);
  assert.equal(Sk.canBuy(p, 'cannon').ok, true, 'one level in Bone Spear opens the Corpse Cannon');
  const low = boot('necromancer', 5); assert.match(low.Sk.canBuy(low.player, 'spear').reason, /Unlocks at level 8/);
  const hi = boot('wizard', 99); give(hi, 'wizard_spell1', 97);
  assert.equal(hi.Sk.level(hi.player, 'wizard_spell1'), 98); assert.ok(hi.Sk.buy(hi.player, 'wizard_spell1')); assert.equal(hi.Sk.level(hi.player, 'wizard_spell1'), 99);
  assert.equal(hi.Sk.canBuy(hi.player, 'wizard_spell1').ok, false); assert.match(hi.Sk.canBuy(hi.player, 'wizard_spell1').reason, /Maxed/);
});

test('skill points and training points are two pools, one of each per character level', () => {
  const env = boot('swordsman', 20); const { Sk, T, player: p } = env;
  assert.equal(Sk.points(p), 19); assert.equal(T.points(p), 19);
  assert.ok(Sk.buy(p, 'leap')); assert.equal(Sk.points(p), 18); assert.equal(T.points(p), 19, 'training points are untouched');
  const might = Sk.TRAIN.find(t => t.id === 'might'); assert.ok(Sk.train(p, might)); assert.equal(T.points(p), 18); assert.equal(Sk.points(p), 18);
});

test('levels add damage, reach and haste; effects grow every 10 levels; synergy is +5% per partner level above 1', () => {
  const env = boot('wizard', 60); const { Sk, player: p } = env;
  assert.equal(Sk.dmgMul(p, 'wizard_spell1').toFixed(2), '1.00');
  give(env, 'wizard_spell1', 19);
  assert.equal(Sk.dmgMul(p, 'wizard_spell1').toFixed(2), (1 + 1.9).toFixed(2));
  give(env, 'wizard_spell1', 49);
  assert.equal(Sk.dmgMul(p, 'wizard_spell1').toFixed(2), (1 + 1.9 + 30 * 0.07).toFixed(2));
  assert.equal(Sk.effRank(p, 'wizard_spell1'), 5); give(env, 'wizard_spell1', 9); assert.equal(Sk.effRank(p, 'wizard_spell1'), 1);
  assert.ok(Sk.radMul(p, 'wizard_spell1') > 1 && Sk.radMul(p, 'wizard_spell1') <= 1.4); assert.ok(Sk.cdMul(p, 'wizard_spell1') < 1 && Sk.cdMul(p, 'wizard_spell1') >= 0.75);
  const syn = Sk.AB.wizard_spell1.syn; give(env, syn, 11);
  assert.equal(Sk.synBonus(p, 'wizard_spell1').toFixed(2), (0.05 * (Sk.level(p, syn) - 1)).toFixed(2));
});

test('an unlearned spell cannot be cast and shows as not learned on its button', () => {
  const env = boot('necromancer', 50); const { Sk, player: p } = env;
  p.slots = ['necromancer_spell1', 'curse', null, null];
  assert.equal(Sk.cast(p, 'curse'), false); assert.equal(Sk.slotInfo(p, 'spell2').unlearned, true);
  give(env, 'curse', 1); p.mana = 500; p.cd = {}; assert.equal(Sk.cast(p, 'curse'), true); assert.equal(Sk.slotInfo(p, 'spell2').unlearned, false);
});

test('learning a spell puts it on the first empty button', () => {
  const env = boot('wizard', 30); const { Sk, player: p } = env;
  p.slots = ['wizard_spell1', null, null, null]; p.slotSeen = { wizard_spell1: 1 };
  assert.ok(Sk.buy(p, 'wizard_spell2')); assert.equal(p.slots[1], 'wizard_spell2');
});

test('old saves: spell upgrades are refunded once, used spells stay learned, talents and training are kept', () => {
  const env = boot('necromancer', 40); const { Sk, T, player: p } = env;
  p.skills = { ranks: { 'ab:necromancer_spell1:pow': 6, 'ab:necromancer_spell1:eff': 2, 'ab:necromancer_spell2:eff': 1, 'ab:spear:pow': 3, 'm_bone': 2, 't:might': 4, tough: 1 }, spent: 19 };
  p.flags = { legion: 4, vampirism: 1, other: 1 }; p.slots = ['necromancer_spell1', 'necromancer_spell2', 'spear', null]; p.slotSeen = {};
  Sk.ensure(p);
  assert.equal(p.skills.v, 2);
  assert.equal(Object.keys(p.skills.ranks).some(k => k.startsWith('ab:')), false, 'old upgrade ranks are gone');
  assert.equal(p.flags.legion, 2); assert.equal(p.flags.vampirism, 0); assert.equal(p.flags.other, 1);
  assert.equal(Sk.level(p, 'spear'), 1); assert.equal(Sk.level(p, 'necromancer_spell2'), 1); assert.equal(Sk.level(p, 'necromancer_spell1'), 1);
  assert.equal(Sk.points(p), 39 - 2, 'two learned spells cost a point each; the first spell is free');
  assert.equal(T.rank(p, 'm_bone'), 2); assert.equal(T.rank(p, 'tough'), 1); assert.equal(T.points(p), 39 - 7, 'training points: 2 + 4 + 1 already spent');
  Sk.ensure(p); assert.equal(Sk.points(p), 37, 'it only happens once');
});

test('retired talents cannot be bought but keep working; Bloodlust and Mending ask for Training ranks', () => {
  const env = boot('swordsman', 40); const { T, Sk, player: p } = env;
  for (const id of ['might', 'precision', 'executioner', 'tough', 'plating']) assert.equal(T.canBuy(p, id).ok, false, id);
  assert.match(T.canBuy(p, 'bloodlust').reason, /Needs Might 5/); assert.match(T.canBuy(p, 'mending').reason, /Needs Vigor 3/);
  for (const t of ['might', 'vigor']) { const tr = Sk.TRAIN.find(q => q.id === t); for (let i = 0; i < 5; i++) Sk.train(p, tr); }
  assert.equal(T.canBuy(p, 'bloodlust').ok, true); assert.equal(T.canBuy(p, 'mending').ok, true);
  assert.ok(T.buy(p, 'bloodlust')); assert.equal(T.rank(p, 'bloodlust'), 1);
});

test('tapping the + on a spell icon learns it: one click, one level, one point', () => {
  const env = boot('wizard', 30); const { player: p, Sk } = env;
  p.slots = ['wizard_spell1', null, null, null]; p.slotSeen = { wizard_spell1: 1 }; env.draw();
  const before = Sk.points(p), levels = totalLevels(env);
  const plus = env.texts.filter(t => t.s === '+' && env.top(t.x, t.y)); assert.ok(plus.length >= 1, 'a + shows on learnable spells');
  env.tapAt(plus[0].x, plus[0].y); env.draw();
  assert.equal(Sk.points(p), before - 1); assert.equal(totalLevels(env), levels + 1, 'exactly one level was added');
});

test("a spell's page: LEARN, then LEVEL UP, with the reason when it cannot", () => {
  const env = boot('wizard', 30); const { player: p, Sk } = env;
  env.select('orb'); assert.ok(env.said(/Learn Icicle Cannon first/));
  env.tapRight('LEARN'); assert.equal(Sk.level(p, 'orb'), 0, 'the disabled button does nothing');
  give(env, 'wizard_spell2', 1); env.select('bolt'); env.tapRight('LEARN'); assert.equal(Sk.level(p, 'bolt'), 1);
  assert.ok(env.said(/LEVEL 1 \/ 99/)); env.tapRight('LEVEL UP'); assert.equal(Sk.level(p, 'bolt'), 2); assert.ok(env.said(/LEVEL 2 \/ 99/));
  env.select('orb'); env.tapRight('LEARN'); assert.equal(Sk.level(p, 'orb'), 1, 'its prerequisite is learned, so it opens');
});

test('one tap puts a learned spell on a button, and a second spell on the same button trades places', () => {
  const env = boot('wizard', 30); const { player: p } = env;
  give(env, 'bolt', 1); give(env, 'arcaneward', 1); p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', null]; p.slotSeen = { wizard_spell1: 1, wizard_spell2: 1, bolt: 1, orb: 1, arcaneward: 1 }; env.draw();
  env.select('arcaneward');
  const row = () => env.texts.filter(t => /^[1-4]$/.test(t.s) && env.top(t.x, t.y) && t.x > 450 && t.y > 200 && t.y < 460).sort((a, b) => a.x - b.x).filter((t, i, all) => all.findIndex(q => q.s === t.s) === i);
  assert.ok(row().length >= 4, 'the four button choices are in the page');
  let r = row(); env.tapAt(r[3].x, r[3].y); env.draw(); assert.equal(p.slots[3], 'arcaneward');
  r = row(); env.tapAt(r[0].x, r[0].y); env.draw(); assert.equal(p.slots[0], 'arcaneward'); assert.equal(p.slots[3], 'wizard_spell1', 'the one that was there trades places');
  assert.equal(new Set(p.slots.filter(Boolean)).size, p.slots.filter(Boolean).length, 'never a duplicate');
  env.tapText('TAKE OFF BUTTON 1'); assert.equal(p.slots[0], null);
  env.select('orb'); assert.equal(row().length, 0, 'a spell you have not learned has no button row'); assert.ok(env.has('Learn it first, then it can go on a button.'));
});

test('tap and hold show the real mana and cooldown', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 60); const p = env.player; p.stats.cdr = 0.2;
    for (const a of env.Sk.list(cls)) {
      env.select(a.id);
      const inf = env.CC.SpellCharge.abilityInfo(p, a.id); assert.ok(inf, a.id);
      assert.ok(env.has('TAP') && env.has('HOLD'), a.id);
      if (inf.tap.mana != null) assert.ok(env.texts.some(t => t.s === String(Math.round(inf.tap.mana * 10) / 10)), a.id + ' tap mana');
      if (inf.tap.cd != null) assert.ok(env.has(String(Math.round(inf.tap.cd * 10) / 10) + 's'), a.id + ' tap cooldown');
      if (inf.hold && inf.hold.mana != null) assert.ok(env.texts.some(t => t.s === String(Math.round(inf.hold.mana * 10) / 10)), a.id + ' hold mana');
      if (inf.hold && inf.hold.cd != null) assert.ok(env.has(String(Math.round(inf.hold.cd * 10) / 10) + 's'), a.id + ' hold cooldown');
    }
  }
});

test('abilityInfo follows the same maths as a real cast (spell level and hero cooldown reduction)', () => {
  const env = boot('necromancer', 60); const p = env.player; p.stats.cdr = 0.2; give(env, 'curse', 20);
  const inf = env.CC.SpellCharge.abilityInfo(p, 'curse'), a = env.Sk.AB.curse; p.mana = 500; p.cd = {}; p.cdMax = p.cdMax || {};
  const before = p.mana; assert.ok(env.Sk.cast(p, 'curse'));
  assert.equal(before - p.mana, inf.tap.mana); assert.ok(Math.abs(p.cd.ab_curse - inf.tap.cd) < 1e-9, p.cd.ab_curse + ' vs ' + inf.tap.cd);
  assert.equal(inf.tap.baseCd, a.cd); assert.ok(inf.tap.cd < a.cd);
  const reg = env.CC.SpellPairs.get('curse'); if (reg && inf.hold) assert.equal(inf.hold.mana, Math.ceil(inf.tap.mana * (reg.manaMul || 1.65)));
});

test('every spell reports a hold with a real cost', () => {
  for (const cls of CLASSES) { const env = boot(cls, 60); for (const a of env.Sk.list(cls)) { const inf = env.CC.SpellCharge.abilityInfo(env.player, a.id); assert.ok(inf && inf.tap.mana != null && inf.tap.cd != null, a.id); assert.ok(inf.hold && inf.hold.mana > 0 && inf.hold.cd > 0, a.id + ' hold'); } }
});

test('synergies show both ways and the partner can be opened', () => {
  const env = boot('wizard', 30); env.select('bolt');
  assert.ok(env.said(/Frost Nova boosts Icicle Cannon: \+5% damage for every level it has above 1/));
  assert.ok(env.said(/Icicle Cannon boosts Arcane Orb the same way/));
  env.tapText('SHOW FROST NOVA'); assert.equal(env.SS.state().ab, 'wizard_spell2');
});

test('Hold Basic Attack: the ATK chip opens the picker; inspect, then select an unlocked charge', () => {
  const env = boot('swordsman', 12); const p = env.player;
  env.tapText('ATK HOLD'); assert.equal(env.SS.state().view, 'charge');
  for (const n of ['Earthsplitter', 'Blade Storm', 'Dragon Rush', 'Sky Cleaver']) assert.ok(env.has(n), n);
  env.tapText('Blade Storm'); assert.equal(env.T.chargeSelected(p), 0, 'inspecting does not select');
  env.tapText('SELECT BLADE STORM'); assert.equal(p.chargeSel, 1);
  env.tapText('Dragon Rush'); assert.ok(env.said(/Unlocks at character level 20/)); assert.equal(env.T.selectCharge(p, 2), false);
  assert.equal(env.SS.back(), true); assert.equal(env.SS.state().view, 'tree'); assert.equal(env.SS.back(), false);
});

test('training: + spends exactly one training point on a repeatable skill, and a talent', () => {
  const env = boot('swordsman', 30); const { player: p, T, Sk } = env;
  env.SS.setTab('training'); env.draw();
  const pts = T.points(p), plus = env.texts.filter(t => t.s === '+' && env.top(t.x, t.y));
  assert.ok(plus.length >= 4);
  env.tapAt(plus[0].x, plus[0].y); env.draw(); assert.equal(T.points(p), pts - 1); assert.equal(p.skills.ranks['t:might'], 1);
  assert.equal(Sk.points(p), 29, 'skill points are untouched');
  assert.equal(T.canBuy(p, 'swift').ok, true); T.buy(p, 'swift'); env.draw(); assert.equal(T.rank(p, 'swift'), 1);
});

test('a drag that scrolls never taps or buys', () => {
  const env = boot('swordsman', 30, 700, 420); const { player: p, T } = env;
  env.SS.setTab('training'); env.draw();
  const pts = T.points(p), row = env.texts.find(t => t.s === 'Might' && env.top(t.x, t.y)); const q = env.top(row.x + 10, row.y + 6);
  q.cb(row.x, row.y); q.cb(row.x, row.y - 60); q.cb(row.x, row.y - 120); env.SS.dragEnd(row.x, row.y - 120, true);
  assert.equal(T.points(p), pts);
});

test('narrow screens stack the tree over the spell page; wide ones put them side by side', () => {
  const narrow = boot('thief', 30, 400, 1000); assert.equal(narrow.SS.state().narrow, true);
  assert.ok(narrow.has('LEVEL UP') || narrow.has('LEARN')); assert.ok((narrow.has('Throwing') || narrow.has('Throwing Knives')));
  const wide = boot('necromancer', 45, 900); assert.equal(wide.SS.state().narrow, false);
  wide.tapText('Unburial'); assert.equal(wide.SS.state().ab, 'unbury');
  wide.SS.setTab('training'); wide.SS.onOpen(); wide.draw(); assert.equal(wide.SS.state().tab, 'abilities'); assert.equal(wide.SS.state().ab, 'unbury');
});

test('keys 1 and 2 switch tabs; changing hero resets the selection', () => {
  const env = boot('wizard', 30);
  assert.equal(env.SS.key('Digit2'), true); assert.equal(env.SS.state().tab, 'passives'); assert.equal(env.SS.key('Digit3'), true); assert.equal(env.SS.state().tab, 'masteries'); assert.equal(env.SS.key('Digit1'), true); assert.equal(env.SS.state().tab, 'abilities'); assert.equal(env.SS.key('Digit4'), false);
  env.select('orb'); env.player.classId = 'thief'; env.player.slots = null; env.player.slotSeen = null; env.draw();
  assert.equal(env.Sk.AB[env.SS.state().ab].cls, 'thief');
});

test('short landscape phones draw both tabs with the pools and tabs in one row', () => {
  for (const [W, H] of [[640, 360], [844, 390], [932, 430]]) {
    const env = boot('necromancer', 45, Math.min(W - 16, 900), Math.min(H - 16, 720) - 58);
    for (const tab of ['abilities', 'training']) { env.SS.setTab(tab); env.draw(); assert.ok(env.has('SPELLS') && env.has('TRAINING'), W + 'x' + H + ' ' + tab); assert.ok(env.has('SKILL POINTS'), W + 'x' + H); }
  }
});

test('test mode learns the spells it slots', () => {
  const env = boot('necromancer', 70); const { Sk, player: p } = env;
  Sk.autoSlot(p); for (const id of p.slots) assert.ok(Sk.level(p, id) >= 1, id + ' is learned');
});

test('the HUD slot labels are plain 1 to 4 and unlearned spells say so', () => {
  const src = read('main.js');
  assert.ok(src.includes("name==='spell1'?'1':name==='spell2'?'2':name==='spell3'?'3':name==='spell4'?'4'"));
  assert.ok(src.includes('LEARN IT'));
});

test('narrow screens: the tree fills the height; picking a spell shows a bottom bar; DETAILS slides the page up over the tree and back down', () => {
  const env = boot('thief', 30, 400, 900); const st = env.SS.state();
  assert.equal(st.narrow, true); assert.equal(st.picked, false);
  assert.equal(env.has('LEVEL UP'), false, 'no bar until a spell is tapped');
  assert.equal(env.has('DETAILS'), false);
  const tree = () => env.hits().find(h => h.h > 400 && h.w >= 380); // the tree scrolls over the whole body
  assert.ok(tree(), 'the tree pane stretches to the bottom');
  env.tapText(env.has('Throwing Knives') ? 'Throwing Knives' : 'Throwing'); assert.equal(st.picked, true);
  assert.ok(env.has('DETAILS') && (env.has('LEVEL UP') || env.has('LEARN')), 'the bar appears with DETAILS and the level button');
  assert.equal(env.has('PUT ON A BUTTON'), false, 'the page is closed');
  env.tapText('DETAILS'); assert.equal(st.sheet, 1); st.sheetT = 1; env.draw();
  assert.ok(env.has('PUT ON A BUTTON') && env.has('TAP'), 'the page now covers the tree');
  assert.equal(env.SS.back(), true); assert.equal(st.sheet, 0);
  st.sheetT = 0; env.draw(); assert.equal(env.has('PUT ON A BUTTON'), false);
  env.tapText('DETAILS'); st.sheetT = 1; env.draw(); env.tapText('DETAILS'); assert.equal(st.sheet, 0, 'the same button slides it back down');
});

test('hold a learned spell icon in the tree and drag it onto button 1-4; letting go anywhere else changes nothing', () => {
  const env = boot('wizard', 30); const { player: p, SS } = env;
  give(env, 'wizard_spell2', 1); give(env, 'bolt', 1); p.slots = ['wizard_spell1', null, null, null]; p.slotSeen = { wizard_spell1: 1, wizard_spell2: 1, bolt: 1 }; env.draw();
  const node = env.texts.filter(t => t.s === 'Icicle' || t.s === 'Icicle Cannon' || t.s === 'Cannon').find(t => env.top(t.x, t.y));
  assert.ok(node, 'the icon is in the tree');
  const q = env.top(node.x, node.y - 30), realNow = Date.now; let fake = realNow(); Date.now = () => fake;
  try { q.cb(node.x, node.y - 30); fake += 400; q.cb(node.x + 30, node.y - 10); } finally { Date.now = realNow; }
  assert.ok(SS.state().drag, 'picked up after a short hold'); assert.equal(SS.state().drag.id, 'bolt');
  env.draw();
  const chip = env.texts.filter(t => t.s === '4').sort((a, b) => a.y - b.y)[0];
  SS.dragEnd(chip.x + 20, chip.y + 14, true);
  assert.equal(p.slots[3], 'bolt'); assert.equal(SS.state().drag, null);
  // a drop on empty ground, and an immediate drag, leave the buttons as they are
  const snap = env.arr(p.slots); env.draw();
  const n2 = env.texts.find(t => t.s === 'Frost Nova' && env.top(t.x, t.y)); const q2 = env.top(n2.x, n2.y - 30);
  q2.cb(n2.x, n2.y - 30); q2.cb(n2.x, n2.y + 20); assert.ok(SS.state().drag, 'a plain press and drag picks it up'); SS.dragEnd(2, 2, true); assert.equal(env.arr(p.slots), snap);
  SS.state().drag = { id: 'wizard_spell2', from: -1, x: 3, y: 3 }; SS.dragEnd(3, 3, true); assert.equal(env.arr(p.slots), snap);
  // an unlearned spell cannot be picked up
  const orb = env.texts.find(t => t.s === 'Arcane Orb' && env.top(t.x, t.y)); assert.ok(orb);
  const q3 = env.top(orb.x, orb.y - 30); fake = Date.now(); Date.now = () => fake;
  try { q3.cb(orb.x, orb.y - 30); fake += 400; q3.cb(orb.x + 40, orb.y); } finally { Date.now = realNow; }
  assert.equal(SS.state().drag, null); SS.dragEnd(0, 0, false);
});

test('the spell tree is drawn 40% smaller', () => {
  const env = boot('necromancer', 45, 900); const size = h => Math.max(...env.hits().map(q => q.h));
  const hit = env.hits().find(q => q.w < 100 && q.h > 40 && q.h < 90);
  assert.ok(hit, 'a tree cell exists'); assert.ok(hit.h <= 122 * 0.6 + 1, 'a row is 60% of its old height (' + hit.h + ')');
});

test('tapping blank ground in the tree deselects the spell and removes the bottom bar; a scroll does not', () => {
  const env = boot('thief', 30, 400, 900); const st = env.SS.state();
  env.tapText(env.has('Throwing Knives') ? 'Throwing Knives' : 'Throwing'); assert.equal(st.picked, true);
  st.sheet = 1; st.sheetT = 1; env.draw();
  const treeHit = env.hits().find(h => h.h > 400 && h.w >= 380 && h.cb);
  assert.ok(treeHit, 'the tree pane is there');
  env.SS.back(); st.sheetT = 0; env.draw(); assert.equal(st.sheet, 0);
  const blankX = treeHit.x + treeHit.w - 12, blankY = treeHit.y + treeHit.h - 110;
  const q = env.top(blankX, blankY); q.cb(blankX, blankY); q.cb(blankX, blankY - 60); env.SS.dragEnd(blankX, blankY - 60, true); // a drag is a scroll
  assert.equal(st.picked, true, 'a scroll does not deselect');
  env.draw(); env.tapAt(blankX, blankY); env.draw();
  assert.equal(st.picked, false, 'the tap on blank ground deselects'); assert.equal(st.sheet, 0);
  assert.equal(env.has('LEVEL UP') || env.has('DETAILS'), false, 'the bottom bar is gone');
});

test('passive details: the plain description, then what you have now in green with the real number', () => {
  const env = boot('swordsman', 30); const { player: p, Sk } = env;
  for (let i = 0; i < 3; i++) Sk.train(p, Sk.TRAIN.find(t => t.id === 'vigor'));
  p.maxHp = 224; // 200 base health plus the 12% just trained
  env.SS.setTab('passives'); env.draw(); env.tapText('Vigor');
  assert.ok(env.said(/\+4% max health per rank/)); assert.ok(env.said(/\+12% max health/)); assert.ok(env.said(/\+24 Health/), 'the health number added');
  assert.equal(env.said(/WHAT IT DOES|TO RAISE IT|You may own/), false);
  assert.ok(env.texts.some(t => t.s.includes('+12% max health')), 'drawn as one line');
});

test('spell details: summons show their count, health, damage and how long they last', () => {
  const env = boot('necromancer', 40); env.CC.TamedSouls = { facts: () => [['Souls', '3, never expire'], ['Soul health', '240'], ['Damage', '30 per strike, every 0.75 s'], ['Frenzy', '5 s, 60 per pass']] };
  env.select('necromancer_spell2');
  assert.ok(env.has('DETAILS')); assert.equal(env.has('WHAT EACH LEVEL ADDS'), false);
  for (const t of ['Soul health', '240', 'Frenzy']) assert.ok(env.texts.some(x => x.s === t || x.s.includes(t)), t);
  const plain = boot('wizard', 30); plain.select('bolt'); assert.ok(plain.has('DETAILS') && plain.has('Damage') && plain.has('Reach'), 'every spell has a details card');
});
