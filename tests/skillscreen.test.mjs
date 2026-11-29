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
  const player = { classId, level, x: 0, y: 0, hp: 100, maxHp: 100, mana: 500, maxMana: 500, color: '#7fb4ff', mods: { dmgPct: 0, spellCdr: 0 }, flags: {}, stats: { dmg: 10, cdr: 0 }, skills: { ranks: {}, spent: 0 },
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
  // pointer helpers: the topmost hit under the point gets the press; moves go to that same callback; release reports to dragEnd
  const top = (x, y) => hits.filter(q => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h).pop();
  const tapAt = (x, y) => { const q = top(x, y); if (!q) return false; q.cb(x, y); CC.SkillScreen.dragEnd(x, y, true); return true; };
  const find = label => texts.find(t => t.s === label && top(t.x, t.y)) || texts.find(t => t.s === label);
  const has = label => texts.some(t => t.s === label);
  const arr = a => JSON.stringify(a);
  const tapText = label => { const t = find(label); assert.ok(t, 'text not found: ' + label); assert.ok(tapAt(t.x, t.y), 'nothing to tap at ' + label); draw(); };
  const drawWith = fn => { fn(); draw(); };
  draw();
  return { arr, CC, player, draw, tapAt, top, find, has, tapText, texts, hits: () => hits, SS: CC.SkillScreen, Sk: CC.Skills, T: CC.SkillTree, drawWith };
}

const ROMAN = /^(?:LEVEL |LV |RANK |SLOT |BUTTON )?[IVXLC]{1,6}(?:\s*\/\s*[IVXLC]{1,6})?$/;

test('the new three tabs draw for every class with plain numbers, no Roman numerals', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 30);
    for (const tab of ['abilities', 'talents', 'training']) {
      env.SS.setTab(tab); env.draw();
      assert.ok(env.has('ABILITIES') && env.has('TALENTS') && env.has('TRAINING'), cls + ' ' + tab);
      assert.ok(env.has('LEVEL 30'), cls + ' ' + tab + ' shows the level as 30');
      const roman = env.texts.filter(t => ROMAN.test(t.s) && !/^[CLV]$/.test(t.s));
      assert.deepEqual(roman.map(t => t.s), [], cls + ' ' + tab + ' has Roman numerals');
    }
  }
});

test('the Charges tab is gone and there are exactly three tabs', () => {
  const env = boot('thief', 20);
  assert.equal(env.has('CHARGES'), false); assert.equal(env.has('PASSIVES'), false);
  env.SS.setTab('charges'); assert.equal(env.SS.state().tab, 'abilities');
});

test('the collection lists every ability of the class, straight from the real definitions', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 50);
    env.draw();
    for (const a of env.Sk.list(cls)) assert.ok(env.has(a.name), cls + ' lists ' + a.name);
    assert.ok(env.has(env.Sk.list(cls).length + ' of ' + env.Sk.list(cls).length + ' unlocked') || env.texts.some(t => /of \d+ unlocked/.test(t.s)));
  }
  const nec = boot('necromancer', 45); assert.equal(nec.Sk.list('necromancer').length, 15);
});

test('locked abilities are inspectable but cannot be equipped or upgraded', () => {
  const env = boot('necromancer', 20);
  env.tapText('Soul Stitch'); // level 13: unlocked; pick a locked one instead
  env.tapText('The Undertaker'); // level 45
  assert.equal(env.SS.state().ab, 'undertaker');
  env.draw();
  assert.ok(env.has('LOCKED  ·  UNLOCKS AT LEVEL 45  ·  YOU ARE LEVEL 20') || env.texts.some(t => /LOCKED/.test(t.s)));
  const before = env.player.slots.slice();
  // the Equip button is disabled (no hit on its label), and no assignment is possible
  const lbl = env.find('LOCKED'); assert.ok(lbl, 'the action button reads LOCKED');
  env.tapAt(lbl.x, lbl.y); env.draw();
  assert.equal(env.SS.state().mode, null);
  assert.equal(env.arr(env.player.slots), env.arr(before));
  assert.equal(env.Sk.canBuy(env.player, 'undertaker', 'pow').ok, false);
});

test('tap and hold sit side by side with the real mana and cooldown', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 60);
    const p = env.player; p.stats.cdr = 0.2; env.Sk.ensure(p);
    for (const a of env.Sk.list(cls)) {
      env.SS.state().ab = a.id; env.SS.state().view = 'list'; env.draw();
      const inf = env.CC.SpellCharge.abilityInfo(p, a.id);
      assert.ok(inf, a.id + ' has info');
      assert.ok(env.has('TAP') && env.has('HOLD'), a.id + ' shows TAP and HOLD');
      assert.ok(env.has('Hold the same ability button, aim, then release to cast the charged version. It is not a separate ability: there is nothing extra to equip.') || env.texts.some(t => /Hold the same ability button/.test(t.s)) || !inf.hold, a.id);
      if (inf.tap.mana != null) assert.ok(env.texts.some(t => t.s === String(Math.round(inf.tap.mana * 10) / 10)), a.id + ' tap mana ' + inf.tap.mana);
      if (inf.tap.cd != null) assert.ok(env.has(String(Math.round(inf.tap.cd * 10) / 10) + 's'), a.id + ' tap cooldown ' + inf.tap.cd);
      if (inf.hold && inf.hold.mana != null) assert.ok(env.texts.some(t => t.s === String(Math.round(inf.hold.mana * 10) / 10)), a.id + ' hold mana ' + inf.hold.mana);
      if (inf.hold && inf.hold.cd != null) assert.ok(env.has(String(Math.round(inf.hold.cd * 10) / 10) + 's'), a.id + ' hold cooldown ' + inf.hold.cd);
    }
  }
});

test('SpellCharge.abilityInfo follows the same maths as a real cast (Haste ranks and hero cooldown reduction)', () => {
  const env = boot('necromancer', 60);
  const p = env.player; p.stats.cdr = 0.2; p.skills.ranks['ab:curse:cdr'] = 3;
  const inf = env.CC.SpellCharge.abilityInfo(p, 'curse'), a = env.Sk.AB.curse;
  p.mana = 500; p.cd = {}; p.cdMax = p.cdMax || {};
  const before = p.mana;
  assert.ok(env.Sk.cast(p, 'curse'), 'the real cast went off');
  assert.equal(before - p.mana, inf.tap.mana);
  assert.ok(Math.abs(p.cd.ab_curse - inf.tap.cd) < 1e-9, 'cooldown ' + p.cd.ab_curse + ' vs ' + inf.tap.cd);
  const reg = env.CC.SpellPairs.get('curse');
  if (reg && inf.hold) assert.equal(inf.hold.mana, Math.ceil(inf.tap.mana * (reg.manaMul || 1.65)));
  assert.equal(inf.tap.baseCd, a.cd);
});

test('every ability reports a hold (a distinct charged version) or says it has none', () => {
  for (const cls of CLASSES) {
    const env = boot(cls, 60);
    for (const a of env.Sk.list(cls)) {
      const inf = env.CC.SpellCharge.abilityInfo(env.player, a.id);
      assert.ok(inf && inf.tap && inf.tap.mana != null && inf.tap.cd != null, a.id);
      assert.ok(inf.hold && inf.hold.name && inf.hold.mana > 0 && inf.hold.cd > 0, a.id + ' hold');
    }
  }
});

test('equip: choose a button for an ability, empty buttons assign at once', () => {
  const env = boot('wizard', 30); const p = env.player;
  p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', null]; env.draw();
  env.drawWith(() => { env.SS.state().ab = 'arcaneward'; });
  env.tapText('EQUIP'); // the action button in the ability's page
  assert.equal(env.SS.state().mode.type, 'assign');
  assert.ok(env.has('Choose a button for Arcane Ward'));
  env.tapText('EMPTY'); // button 4
  assert.equal(p.slots[3], 'arcaneward'); assert.equal(env.SS.state().mode, null);
});

test('equip onto an occupied button asks first, shows what is replaced, and Back changes nothing', () => {
  const env = boot('wizard', 30); const p = env.player;
  p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', 'orb']; env.draw();
  env.drawWith(() => { env.SS.state().ab = 'arcaneward'; });
  env.tapText('EQUIP');
  const bar = env.texts.filter(t => t.s === 'Fireball').sort((a, b) => a.y - b.y)[0]; env.tapAt(bar.x, bar.y); env.draw();
  assert.equal(env.SS.state().mode.pick, 0);
  assert.ok(env.texts.some(t => /Arcane Ward replaces Fireball on button 1/.test(t.s)), 'explains the replacement');
  assert.equal(p.slots[0], 'wizard_spell1', 'nothing changed yet');
  env.tapText('BACK'); assert.equal(env.SS.state().mode.pick, null); assert.equal(p.slots[0], 'wizard_spell1');
  env.SS.back(); assert.equal(env.SS.state().mode, null); // Escape cancels
  assert.equal(env.arr(p.slots), env.arr(['wizard_spell1', 'wizard_spell2', 'bolt', 'orb']));
  // confirming replaces it; the replaced ability stays unlocked and is simply no longer on a button
  env.tapText('EQUIP'); const bar2 = env.texts.filter(t => t.s === 'Fireball').sort((a, b) => a.y - b.y)[0]; env.tapAt(bar2.x, bar2.y); env.draw(); env.tapText('CONFIRM');
  assert.equal(p.slots[0], 'arcaneward'); assert.equal(p.slots.includes('wizard_spell1'), false);
});

test('moving an ability that is already on a button swaps the two (CC.Skills.assign semantics)', () => {
  const env = boot('wizard', 30); const p = env.player;
  p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', 'orb']; env.draw();
  env.drawWith(() => { env.SS.state().ab = 'wizard_spell2'; });
  env.tapText('MOVE');
  const bar = env.texts.filter(t => t.s === 'Fireball').sort((a, b) => a.y - b.y)[0]; env.tapAt(bar.x, bar.y); env.draw();
  assert.ok(env.texts.some(t => /Fireball trades to button 2; Frost Nova takes button 1/.test(t.s)));
  env.tapText('CONFIRM');
  assert.equal(env.arr(p.slots.slice(0, 2)), env.arr(['wizard_spell2', 'wizard_spell1']));
  assert.equal(new Set(p.slots.filter(Boolean)).size, p.slots.filter(Boolean).length, 'no duplicates');
});

test('clear a button: asks first, keeps the ability unlocked, KEEP cancels', () => {
  const env = boot('wizard', 30); const p = env.player;
  env.drawWith(() => { env.SS.state().ab = 'bolt'; });
  env.tapText('CLEAR'); assert.equal(env.SS.state().mode.type, 'clear'); assert.equal(p.slots[2], 'bolt');
  env.tapText('KEEP'); assert.equal(env.SS.state().mode, null); assert.equal(p.slots[2], 'bolt');
  env.tapText('CLEAR'); env.tapText('CLEAR'.padEnd(5)); // the confirm button reads CLEAR too
  assert.equal(p.slots[2], null);
  assert.ok(env.Sk.AB.bolt.lvl <= p.level);
});

test('tapping an empty loadout card lets you pick an ability for that button', () => {
  const env = boot('wizard', 30); const p = env.player;
  p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', null]; env.draw();
  env.tapText('EMPTY'); // the loadout card for button 4
  assert.equal(env.SS.state().mode.type, 'fill'); assert.equal(env.SS.state().mode.slot, 3);
  assert.ok(env.has('Choose an ability for button 4'));
  env.tapText('Arcane Orb');
  assert.equal(p.slots[3], 'orb'); assert.equal(env.SS.state().mode, null);
});

test('carrying a card onto a button assigns it; letting go elsewhere changes nothing; nothing is ever cleared by a drop', () => {
  const env = boot('wizard', 30); const p = env.player;
  p.slots = ['wizard_spell1', 'wizard_spell2', 'bolt', null]; env.draw();
  const card = env.texts.filter(t => t.s === 'Arcane Orb').find(t => env.top(t.x, t.y)); const q = env.top(card.x, card.y);
  const realNow = Date.now; let fake = realNow(); Date.now = () => fake;
  try { q.cb(card.x, card.y); fake += 400; q.cb(card.x + 40, card.y + 40); } finally { Date.now = realNow; }
  assert.ok(env.SS.state().drag, 'picked up after a short hold');
  env.draw(); // the drop buttons appear above the lists
  const target = env.texts.filter(t => t.s === 'EMPTY').sort((a, b) => a.y - b.y)[0];
  env.SS.dragEnd(target.x, target.y, true);
  assert.equal(p.slots[3], 'orb');
  // a drop in empty space does nothing, not even a clear
  const snap = env.arr(p.slots);
  env.SS.state().drag = { id: 'wizard_spell1', from: 0, x: 5, y: 5 };
  env.SS.dragEnd(2, 2, true); assert.equal(env.arr(p.slots), snap);
  // a quick drag is a scroll, not a pick-up
  env.draw(); const c2 = env.texts.filter(t => t.s === 'Frost Nova').find(t => env.top(t.x, t.y)); const q2 = env.top(c2.x, c2.y);
  q2.cb(c2.x, c2.y); q2.cb(c2.x, c2.y + 50); assert.equal(env.SS.state().drag, null); env.SS.dragEnd(c2.x, c2.y + 50, true); assert.equal(env.arr(p.slots), snap);
});

test('a drag that scrolls never taps or buys', () => {
  const env = boot('wizard', 30, 700, 500); const p = env.player;
  env.SS.setTab('training'); env.draw();
  const pts = env.T.points(p), spent = p.skills.spent;
  const row = env.texts.find(t => t.s === 'Might'); const q = env.top(row.x + 10, row.y + 6);
  q.cb(row.x, row.y); q.cb(row.x, row.y - 60); q.cb(row.x, row.y - 120); env.SS.dragEnd(row.x, row.y - 120, true);
  assert.equal(p.skills.spent, spent); assert.equal(env.T.points(p), pts);
  env.draw();
  assert.ok(env.SS.state().sc.training.v > 0, 'the list scrolled');
});

test('training: one tap spends exactly one point and the header updates at once', () => {
  const env = boot('swordsman', 30); const p = env.player;
  env.SS.setTab('training'); env.draw();
  const pts = env.T.points(p);
  assert.ok(env.has(pts + ' SKILL POINTS'));
  const plus = env.texts.filter(t => t.s === '+1')[0]; assert.ok(plus);
  env.tapAt(plus.x, plus.y); env.draw();
  assert.equal(env.T.points(p), pts - 1);
  assert.ok(env.has((pts - 1) + ' SKILL POINTS') || env.has((pts - 1) === 1 ? '1 SKILL POINT' : 'NO SKILL POINTS'));
  assert.equal(p.skills.ranks['t:might'], 1);
});

test('talents: inspect first, then Learn spends one point; prerequisites and level gates stay', () => {
  const env = boot('wizard', 12); const p = env.player;
  env.SS.setTab('talents'); env.draw();
  for (const t of ['OFFENSE', 'DEFENSE', 'UTILITY', 'CLASS MASTERY']) assert.ok(env.has(t), t);
  const pts = env.T.points(p);
  env.tapText('Might'); // inspect only
  assert.equal(env.T.rank(p, 'might'), 0); assert.equal(env.T.points(p), pts);
  assert.ok(env.has('LEARN  ·  1 POINT'));
  env.tapText('LEARN  ·  1 POINT');
  assert.equal(env.T.rank(p, 'might'), 1); assert.equal(env.T.points(p), pts - 1);
  // Executioner needs Precision and level 9; Bloodlust needs level 20
  assert.equal(env.T.canBuy(p, 'bloodlust').ok, false);
  env.tapText('Bloodlust'); assert.ok(env.texts.some(t => /Character level 20/.test(t.s)));
  assert.ok(env.texts.some(t => /Learn Executioner first/.test(t.s)));
});

test('ability upgrades: +1 buys one rank, shows the next rank and the real gates', () => {
  const env = boot('wizard', 30); const p = env.player;
  env.drawWith(() => { env.SS.state().ab = 'wizard_spell1'; });
  env.tapText('UPGRADES');
  assert.ok(env.has('SKILL POINTS'));
  for (const n of ['Power', 'Reach', 'Haste', 'Immolation', 'Mastery']) assert.ok(env.has(n), n);
  assert.ok(env.texts.some(t => /Next rank: Damage ×1\.00 → ×1\.10/.test(t.s)));
  const pts = env.T.points(p), plus = env.texts.filter(t => t.s === '+1')[0];
  env.tapAt(plus.x, plus.y); env.draw();
  assert.equal(env.Sk.rank(p, 'wizard_spell1', 'pow'), 1); assert.equal(env.T.points(p), pts - 1);
  assert.ok(env.has('1 / 20'));
  assert.ok(env.texts.some(t => /Power rank 5 {2}\(you have 1\)/.test(t.s)), 'Mastery shows its real requirements');
  assert.ok(env.texts.some(t => /Synergy|SYNERGY/.test(t.s)) || env.has('SYNERGY  ·  FROST NOVA'));
});

test('upgrades of a locked ability cannot be bought', () => {
  const env = boot('swordsman', 10); const p = env.player;
  env.drawWith(() => { env.SS.state().ab = 'cry'; env.SS.state().sub = 'upgrades'; });
  const before = p.skills.spent; const plus = env.texts.filter(t => t.s === '+1');
  for (const t of plus) env.tapAt(t.x, t.y);
  assert.equal(p.skills.spent, before);
  assert.ok(env.texts.some(t => /UPGRADES OPEN AT LEVEL 26/.test(t.s)));
});

test('Hold Basic Attack: change opens the picker; inspect, then select an unlocked charge; locked ones cannot be chosen', () => {
  const env = boot('swordsman', 12); const p = env.player;
  assert.ok(env.has('HOLD BASIC ATTACK') && env.has('Earthsplitter'));
  env.tapText('CHANGE'); assert.equal(env.SS.state().view, 'charge');
  for (const n of ['Earthsplitter', 'Blade Storm', 'Dragon Rush', 'Sky Cleaver']) assert.ok(env.has(n), n);
  env.tapText('Blade Storm'); assert.equal(env.T.chargeSelected(p), 0, 'inspecting does not select');
  assert.ok(env.has('SELECT BLADE STORM'));
  env.tapText('SELECT BLADE STORM'); assert.equal(env.T.chargeSelected(p), 1); assert.equal(p.chargeSel, 1);
  env.tapText('Dragon Rush'); assert.ok(env.texts.some(t => /Unlocks at character level 20/.test(t.s)));
  assert.equal(env.T.selectCharge(p, 2), false);
  assert.equal(p.slots.length, 4); // the four spell slots are untouched by this
});

test('narrow screens show one view at a time with a Back button; Escape steps back before closing', () => {
  const env = boot('thief', 30, 400, 700);
  assert.equal(env.SS.state().narrow, true);
  env.tapText('Shadow Step'); assert.equal(env.SS.state().view, 'detail');
  assert.ok(env.has('BACK') && env.has('TAP') && env.has('HOLD'));
  assert.equal(env.SS.back(), true); assert.equal(env.SS.state().view, 'list');
  assert.equal(env.SS.back(), false, 'with nothing open, Escape is left to close the window');
});

test('wide screens split list and page; Skills opens on Abilities and keeps the selection', () => {
  const env = boot('necromancer', 45, 900);
  assert.equal(env.SS.state().narrow, false);
  assert.ok(env.has('EQUIPPED') && env.has('TAP') && env.has('HOLD')); // list and page side by side
  env.tapText('Unburial'); assert.equal(env.SS.state().ab, 'unbury');
  env.SS.setTab('talents'); env.SS.onOpen(); env.draw();
  assert.equal(env.SS.state().tab, 'abilities'); assert.equal(env.SS.state().ab, 'unbury');
});

test('changing hero resets the selection; keys 1 2 3 switch tabs', () => {
  const env = boot('wizard', 30);
  env.tapText('Arcane Orb'); assert.equal(env.SS.state().ab, 'orb');
  assert.equal(env.SS.key('Digit2'), true); assert.equal(env.SS.state().tab, 'talents');
  assert.equal(env.SS.key('Digit3'), true); assert.equal(env.SS.state().tab, 'training');
  assert.equal(env.SS.key('Digit1'), true); assert.equal(env.SS.state().tab, 'abilities');
  assert.equal(env.SS.key('KeyZ'), false);
  env.player.classId = 'thief'; env.CC.state.player = { ...env.player, classId: 'thief', slots: null, slotSeen: null };
  env.CC.state.player.skills = { ranks: {}, spent: 0 };
  env.drawWith(() => {});
  env.SS.draw(makeCtx().ctx, () => {}, 0, 0, 900, 600, env.CC.state.player, { mouse: { x: 0, y: 0 } });
  assert.ok(env.Sk.AB[env.SS.state().ab].cls === 'thief');
});

test('short landscape phones: 640x360, 844x390, 932x430 all draw and keep the tabs and the close-to-back path', () => {
  for (const [W, H] of [[640, 360], [844, 390], [932, 430]]) {
    const env = boot('necromancer', 45, Math.min(W - 16, 900), Math.min(H - 16, 720) - 58);
    for (const tab of ['abilities', 'talents', 'training']) { env.SS.setTab(tab); env.draw(); assert.ok(env.has('ABILITIES') && env.has('TALENTS') && env.has('TRAINING'), W + 'x' + H + ' ' + tab); }
    env.SS.setTab('abilities'); env.draw();
    const unburial = env.find('Unburial'); assert.ok(unburial);
  }
});

test('the HUD slot labels are plain 1 to 4', () => {
  const src = read('main.js');
  assert.ok(src.includes("name==='spell1'?'1':name==='spell2'?'2':name==='spell3'?'3':name==='spell4'?'4'"));
});
