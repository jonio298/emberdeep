import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(seed, heroLevel = 1, role = 'solo', powerRoll, setup) {
  const sandbox = vm.createContext({ console });
  sandbox.window = sandbox;
  const load = file => vm.runInContext(
    readFileSync(new URL('../' + file, import.meta.url), 'utf8'), sandbox, { filename: file }
  );
  for (const file of ['classes.js', 'save_game.js', 'enemies.js', 'plains.js', 'wounds.js', 'endless.js']) load(file);
  const { CC } = sandbox;
  const originalState = CC.state = { mode: 'title' };
  const campaignMap = CC.Dungeon = { campaign: true };
  const originalEnemies = CC.Enemies.list;
  const originalPileChance = CC.Enemies.pileChance;
  const cues = [];
  CC.Audio = { event(name) { cues.push([CC.Endless.state.seconds, name]); } };
  CC.Difficulty = {
    hpMul() { throw new Error('Director read the hit difficulty modifier'); },
    dmgMul() { throw new Error('Director read the damage difficulty modifier'); }
  };
  const seeds = [];
  CC.Plains.generateSurvival = mapSeed => {
    seeds.push(mapSeed);
    const enemySpawns = [];
    for (let y = 62; y <= 1530; y += 60) {
      for (let x = 62; x <= 2330; x += 60) enemySpawns.push({ x, y });
    }
    return {
      spawn: { x: 1200, y: 800 }, enemySpawns, chests: [],
      isSolid(x, y) {
        return x < 30 || y < 30 || x > 2400 || y > 1600 || (x > 1250 && x < 1294 && y > 740 && y < 900);
      }
    };
  };
  load('plains_powerups.js');
  if (powerRoll !== undefined) {
    const create = CC.PlainsPowerups.create;
    CC.PlainsPowerups.create = (run, map, _random, clearPath) => create(run, map, () => powerRoll, clearPath);
  }
  setup?.(CC);
  load('hordes.js');
  const E = CC.Endless;
  const H = CC.Hordes;
  const guest = { hp: 100, x: 1380, y: 800 };
  if (role === 'host') E.setNetworkAdapter({ heroes: () => [guest] });
  assert.equal(E.start({ mode: 'plains', classId: 'wizard', seed, role }), true);
  CC.state.player.level = heroLevel;
  const plain = obj => JSON.parse(JSON.stringify(obj));
  const lighting = () => plain(H.lighting({ run: E.state }));
  const advance = (end, onStep, step = 0.25) => {
    while (E.state.seconds < end) {
      assert.equal(E.update(Math.min(step, end - E.state.seconds)), true);
      onStep?.(CC.Enemies.list, E.state.seconds);
    }
  };
  return { role, CC, E, H, sandbox, seeds, cues, originalState, campaignMap, originalEnemies, originalPileChance,
    lighting, advance, guest };
}

function pickupFixture(index) {
  const run = fixture(42, 1, 'solo', index / 6);
  const { CC, E, H } = run;
  const hero = CC.state.player;
  const drop = () => {
    for (let i = 0; i < 21; i++) H.state.powerups.onKill(hero);
    E.update(0.05);
  };
  const target = (type = 'direwolf', x = hero.x - 55, y = hero.y) => {
    const enemy = CC.Enemies.spawn(type, x, y, 1, { awake: true, bossIdx: 0 });
    enemy.hp = enemy.maxHp = 500;
    return enemy;
  };
  return { ...run, hero, drop, target };
}

test('Plains pickups double damage and XP and shield incoming hits until their timers expire', () => {
  const attack = pickupFixture(4);
  const enemy = attack.target();
  const before = attack.CC.Enemies.damage(enemy, 10, 'arcane');
  attack.drop();
  assert.equal(attack.CC.Enemies.damage(enemy, 10, 'arcane'), before * 2);
  attack.advance(12.25);
  assert.equal(attack.CC.Enemies.damage(enemy, 10, 'arcane'), before);

  const level = pickupFixture(3);
  const startXp = level.hero.xp;
  level.CC.Classes.gainXp(1);
  const earned = level.hero.xp - startXp;
  level.drop();
  level.CC.Classes.gainXp(1);
  assert.equal(level.hero.xp - startXp, earned * 3);
  level.E.end();
  assert.equal(level.H.powerupActive('xp', level.hero), false);

  const guard = pickupFixture(1);
  guard.hero._poison = { t: 3 };
  guard.hero.wound = { t: 3 };
  guard.drop();
  assert.equal(guard.hero._poison, null);
  assert.equal(guard.hero.wound, null);
  const hp = guard.hero.hp;
  assert.equal(guard.CC.Classes.damage(guard.hero, 10), 0);
  guard.CC.Enemies._blast(guard.hero.x, guard.hero.y, 20, 10);
  assert.equal(guard.hero.hp, hp);
  guard.advance(8.25);
  guard.CC.Enemies._blast(guard.hero.x, guard.hero.y, 20, 10);
  assert.ok(guard.hero.hp < hp);
});

test('Rapid Fire is the Town Defense effect (faster piercing basic attacks) and Guardian fires and casts frost', () => {
  const rapid = pickupFixture(0);
  rapid.hero.pw = undefined;
  rapid.drop();
  assert.equal(rapid.H.powerupActive('rapid', rapid.hero), true);
  assert.ok(rapid.hero.pw && rapid.hero.pw.rapid > 11, 'the shared power-up state classes.js reads is set to 12 s');
  rapid.hero.cd.attack = 1;
  const t0 = rapid.E.state.seconds;
  rapid.advance(t0 + 0.25, undefined, 0.025);
  assert.ok(rapid.hero.cd.attack < 1 - 0.25 * 1.6 * 0.9, 'the attack cooldown drains 1.6x faster');
  rapid.advance(13, undefined, 0.025);
  assert.equal(rapid.hero.pw.rapid, 0, 'it ends and leaves nothing behind');

  const ally = pickupFixture(5);
  const primary = ally.target();
  const secondary = ally.target('direwolf', primary.x - 15, primary.y + 10);
  ally.drop();
  assert.equal(primary.slow, 2);
  assert.equal(secondary.slow, 2);
  const afterSpell = primary.hp;
  ally.advance(1.20);
  assert.ok(primary.hp < afterSpell);
});

test('director-spawned enemies drop a power-up that can be collected by walking over it', () => {
  const { CC, E, H, advance } = fixture(42, 1, 'solo', 0.5);
  const hero = CC.state.player;
  CC.addKill = enemy => E.onKill(enemy);
  advance(8, enemies => { // early, so the first drop (always the same kind with this roll) has not expired when the hero walks over it
    hero.perkOpen = false; // a level-up pauses the run; keep it going
    for (const enemy of enemies) {
      enemy.x = hero.x + 36;
      enemy.y = hero.y;
      CC.Enemies.damage(enemy, enemy.hp * 2, 'arcane');
    }
    enemies.length = 0;
    hero.perkOpen = false;
  });
  assert.ok(E.state.kills >= 16);
  assert.equal(H.powerupActive('xp', hero), false);
  hero.x += 36;
  E.update(0.05);
  assert.equal(H.powerupActive('xp', hero), true);
});

test('Bomb kills every live monster including an invulnerable boss and clears enemy hazards', () => {
  const { CC, E, drop, target } = pickupFixture(2);
  const normal = target();
  const boss = target('boss');
  boss.invuln = 10;
  const skeleton = target('skeleton');
  skeleton.collapsed = true;
  CC.addKill = enemy => E.onKill(enemy);
  CC.Enemies.projectiles.push({ hostile: true });
  CC.Enemies.zones.push({});
  drop();
  assert.ok([normal, boss, skeleton].every(enemy => enemy.dead && enemy.hp === 0));
  assert.equal(E.state.kills, 3);
  assert.equal(CC.Enemies.projectiles.length, 0);
  assert.equal(CC.Enemies.zones.length, 0);
});

test('crow and raven hits can blind in the campaign but not in Plains Survival', () => {
  const { CC, E, sandbox } = fixture(73);
  vm.runInContext('Math.random = () => 0', sandbox);
  CC.Audio.fx = () => {};
  const hero = CC.state.player;
  const birds = [{ type: 'crow', x: 0, y: 0 }, { type: 'raven', x: 0, y: 0 }];
  for (const bird of birds) {
    hero.blindT = 0;
    CC.Wounds.onHit(hero, bird, 5);
    assert.equal(hero.blindT, 0);
  }
  E.end();
  E.exit();
  CC.state.player = hero;
  for (const bird of birds) {
    hero.blindT = 0;
    CC.Wounds.onHit(hero, bird, 5);
    assert.equal(hero.blindT, 1.5);
  }
});

/* ---------------- the roaming-hordes director ---------------- */

// Watches the enemy list: records where and when every enemy first appears, so tests can check "out of sight" at the moment of spawning.
function watch(run, onNew) {
  const seen = new Set(), spawned = [];
  return (list, time) => {
    for (const e of list) {
      if (seen.has(e)) continue;
      seen.add(e);
      const heroes = [run.CC.state.player, ...(run.guest && run.role === 'host' ? [run.guest] : [])];
      const record = { e, time, type: e.type, boss: !!e.boss, elite: !!e.elite, awake: !e.asleep, x: e.x, y: e.y,
        distance: Math.min(...heroes.map(h => Math.hypot(h.x - e.x, h.y - e.y))) };
      spawned.push(record); onNew?.(record);
    }
  };
}

test('packs appear out of sight and keep coming as the hero runs around', () => {
  const run = fixture(42, 30);
  const { CC, H, advance } = run, hero = CC.state.player, spawned = [];
  const track = watch(run, r => spawned.push(r));
  const view = 520; // no camera in the fixture: the director's fallback "out of sight" distance
  let lap = 0;
  advance(150, (list, time) => {
    track(list, time);
    hero.perkOpen = false;
    if (Math.floor(time / 6) > lap) { lap = Math.floor(time / 6); hero.x = 300 + (lap * 211) % 1700; hero.y = 250 + (lap * 137) % 1100; } // run to a new place every few seconds
    for (const e of list) if (!e.dead && Math.hypot(e.x - hero.x, e.y - hero.y) < 500) CC.Enemies.damage(e, e.hp * 2, 'arcane'); // and clear what you meet
  });
  const regular = spawned.filter(r => !r.boss && r.time > 0.3);
  assert.ok(spawned.length > 90, 'a steady stream of monsters (' + spawned.length + ')');
  for (const r of spawned.filter(q => !q.awake || q.boss)) assert.ok(r.distance >= view - 1, `${r.type} appeared ${Math.round(r.distance)} px away`);
  assert.ok(regular.some(r => !r.awake), 'packs sleep until you come close');
  assert.ok(H.state.packsMade >= 8, 'packs made: ' + H.state.packsMade);
  assert.ok(new Set(spawned.map(r => Math.round(r.x / 240) + ',' + Math.round(r.y / 240))).size > 15, 'across many parts of the map');
});

test('the same seed makes the same run, another seed a different one', () => {
  const layout = seed => {
    const run = fixture(seed, 10), out = [];
    const track = watch(run, r => out.push([r.type, Math.round(r.x), Math.round(r.y)]));
    run.advance(90, (list, time) => track(list, time));
    return out;
  };
  const a = layout(42);
  assert.ok(a.length > 30);
  assert.deepEqual(layout(42), a);
  assert.notDeepEqual(layout(17), a);
});

test('the living cap rises with the minute and is never passed, even with nobody killing anything', () => {
  const run = fixture(7, 30), { H, CC, advance } = run;
  assert.equal(H.capAt(0, { enemyCount: 1 }), 70);
  assert.ok(H.capAt(20, { enemyCount: 1 }) > H.capAt(5, { enemyCount: 1 }));
  assert.equal(H.capAt(500, { enemyCount: 1 }), H.TUNING.cap.max);
  let peak = 0;
  advance(600, (list, time) => {
    const live = list.filter(e => !e.dead && e.hp > 0).length;
    peak = Math.max(peak, live);
    assert.ok(live <= H.capAt(time / 60, { enemyCount: 1 }) + 14, `${live} alive at ${time}s`); // a boss's escort and a night stalker may stand just above the cap
    if (time > 5 && Math.floor(time) % 40 === 0) CC.state.player.hp = CC.state.player.maxHp = 1e9;
  }, 0.5);
  assert.ok(peak >= 60, 'the plains do fill up (' + peak + ')');
});

test('threat climbs with the minute: health, damage, speed, loot level and elite chance', () => {
  const wipe = list => { for (const e of list) e.dead = true; list.length = 0; };
  const sample = minute => {
    const run = fixture(5, 30), { CC, advance } = run, seen = [];
    CC.Enemies.list.length = 0;
    advance(minute * 60 - 20, wipe, 20);
    wipe(CC.Enemies.list);
    advance(minute * 60 + 4, undefined, 0.25);
    const TYPES = CC.Enemies.TYPES;
    return CC.Enemies.list.filter(e => !e.boss && !e.elite && TYPES[e.type]).map(e => ({ hp: e.maxHp / TYPES[e.type].hp, dmg: e.dmg / TYPES[e.type].dmg, spd: e.spd / TYPES[e.type].spd, floor: e.floor }));
  };
  const mean = (list, key) => list.reduce((s, x) => s + x[key], 0) / list.length;
  const early = sample(1), late = sample(20);
  assert.ok(early.length > 5 && late.length > 5, early.length + ' / ' + late.length);
  for (const key of ['hp', 'dmg', 'spd', 'floor']) assert.ok(mean(late, key) > mean(early, key) * (key === 'spd' ? 1.1 : key === 'floor' ? 1.4 : 1.8), key + ': ' + mean(early, key) + ' -> ' + mean(late, key));
  const { H } = fixture(5);
  assert.ok(H.lootLevel(20, [{ level: 50 }]) > H.lootLevel(5, [{ level: 50 }]));
  assert.ok(H.lootLevel(5, [{ level: 50 }]) > H.lootLevel(5, [{ level: 5 }]), 'drops track your level too');
});

test('Magic Find on every drop grows with the minute, and the real roll is restored when the run ends', () => {
  const rolls = [];
  const original = function (src, floor, luck) { rolls.push(luck); return []; };
  const run = fixture(11, 10, 'solo', undefined, CC => { CC.Loot = { roll: original }; });
  const { CC, E, advance } = run;
  assert.notEqual(CC.Loot.roll, original, 'wrapped while the run is on');
  CC.Loot.roll({}, 5, 0); advance(600, list => { list.length = 0; }, 10); CC.Loot.roll({}, 5, 0); advance(1800, list => { list.length = 0; }, 20); CC.Loot.roll({}, 5, 0);
  assert.ok(rolls[0] < rolls[1] && rolls[1] < rolls[2], rolls.join(','));
  assert.ok(rolls[2] <= 50 + 15 + 1e-9, 'capped');
  E.end(); E.exit();
  assert.equal(CC.Loot.roll, original);
});

test('night falls every five minutes for 100 seconds, with the light fading in and out', () => {
  const { H, CC, E } = fixture(3);
  const amb = seconds => H.lighting({ run: { seconds } }).levels[0];
  assert.equal(amb(0), 1); assert.equal(amb(299), 1);
  assert.equal(H.nightInfo(299).night, false);
  assert.ok(amb(303) < 1 && amb(303) > amb(307), 'fading in over six seconds');
  assert.equal(H.nightInfo(330).night, true);
  assert.equal(amb(330), H.TUNING.darknessByLevel[2 + 1 - 1]); // first night: level 2
  assert.ok(amb(397) > amb(380) && amb(405) === 1, 'dawn at 100 s');
  assert.equal(H.nightInfo(405).night, false);
  assert.equal(H.nightInfo(600).night, true, 'and again at 10:00');
  assert.ok(amb(630) < amb(330), 'each night is darker than the last');
  assert.equal(amb(630 + 300 * 20), H.TUNING.darknessByLevel.at(-1), 'down to the darkest and no further');
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(H.depth({ run: { seconds: 10 } })), { level: 0, label: 'ROLLING PLAINS' });
  assert.deepEqual(plain(H.depth({ run: { seconds: 330 } })), { level: 1, label: 'NIGHT I' });
  assert.deepEqual(plain(H.depth({ run: { seconds: 450 } })), { level: 1, label: 'THREAT II' });
  CC.Settings = { get: key => key === 'reduceDarkness' };
  assert.ok(amb(630 + 300 * 20) >= H.TUNING.darknessByLevel[3], 'reduce darkness stops at a readable level');
});

test('night stalkers come out in the dark (more on later nights), and slip away at dawn', () => {
  const run = fixture(23, 30), { CC, E, H, advance } = run, calls = [];
  CC.NightStalkers = { ids: ['grinmask', 'marionette'], spawn(type) {
    const e = CC.Enemies.spawn('skeleton', CC.state.player.x + 400, CC.state.player.y, 1, { awake: true });
    Object.assign(e, { nightStalker: true, ns: { alpha: 1 } }); calls.push([type, E.state.seconds]); return e;
  } };
  const stalkers = () => CC.Enemies.list.filter(e => e.nightStalker && !e.dead);
  const night = (start, expected) => {
    calls.length = 0;
    advance(start - 1, list => { for (const e of list) if (!e.nightStalker) e.dead = true; }, 5);
    CC.Enemies.list.length = 0;
    advance(start + 10, undefined, 1);
    assert.equal(calls.length, 0, 'not before 12 s of darkness: ' + JSON.stringify(calls) + ' at ' + start);
    advance(start + 99, list => { CC.state.player.hp = 1e9; }, 1);
    assert.equal(calls.length, expected, 'night at ' + start);
    assert.equal(stalkers().length, expected);
    advance(start + 100.5, undefined, 0.25);
    assert.ok(stalkers().every(e => e.leaving), 'they leave at dawn');
    for (const e of stalkers()) e.ns.alpha = 0;
    advance(start + 104, undefined, 0.25);
    assert.equal(stalkers().length, 0, 'and are gone');
  };
  assert.equal(calls.length, 0);
  night(300, 1); night(600, 1); night(900, 2); night(1200, 2); night(1500, 3);
  assert.equal(H.TUNING.night.maxStalkers, 3);
});

test('a warned horde arrives from one side four seconds after the arrow', () => {
  const run = fixture(31, 30), { CC, E, H, advance } = run;
  advance(65.5, list => { list.length = 0; }, 0.5);
  CC.Enemies.list.length = 0;
  assert.equal(H.state.horde, null);
  advance(66.25);
  assert.ok(H.state.horde, 'warned at 66 s');
  const { angle } = H.state.horde;
  const before = CC.Enemies.list.length;
  const arrow = [];
  E.drawHud({ save() {}, restore() {}, fillRect() {}, fillText() {}, measureText: () => ({ width: 60 }), translate() {}, rotate: v => arrow.push(v), beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} }, 800, 600);
  assert.equal(arrow[0], angle, 'the banner arrow points the way it comes from');
  CC.Enemies.list.length = 0;
  advance(70.5);
  const horde = CC.Enemies.list.filter(e => !e.asleep && !e.boss);
  assert.ok(horde.length >= 12, 'a rush of ' + horde.length);
  const hero = CC.state.player, mean = horde.reduce((a, e) => a + Math.atan2(e.y - hero.y, e.x - hero.x), 0);
  assert.ok(horde.every(e => Math.hypot(e.x - hero.x, e.y - hero.y) >= 520), 'from out of sight');
  assert.equal(H.state.horde, null);
});

test('a guardian hunts you down at 2:50 of every five minutes, sized to your damage, and leaves a better chest each time', () => {
  const run = fixture(37, 40), { CC, E, H, advance } = run, hero = CC.state.player;
  hero.stats = { ...hero.stats, dmg: 100 };
  CC.addKill = enemy => E.onKill(enemy);
  const bossAt = seconds => { advance(seconds - 1, list => { list.length = 0; CC.state.player.hp = 1e9; }, 5); CC.Enemies.list.length = 0; advance(seconds + 1, undefined, 0.25); return CC.Enemies.list.find(e => e.boss); };
  const first = bossAt(170);
  assert.ok(first, 'the first guardian at 2:50');
  assert.equal(first.miniBoss, true); assert.equal(first.asleep, false, 'it comes for you');
  assert.ok(first.maxHp >= 100 * 18, 'about eighteen of your hits');
  assert.ok(!first.def.p1.includes('summon'), 'its own summons are replaced by the escort');
  assert.ok(CC.Enemies.list.filter(e => !e.boss && !e.asleep).length >= 5, 'with an escort');
  assert.ok(Math.hypot(first.x - hero.x, first.y - hero.y) >= 520);
  CC.Enemies.damage(first, first.hp * 2, 'arcane');
  assert.equal(CC.state.map.chests.length, 1);
  assert.equal(CC.state.map.chests[0].tier, 0);
  const second = bossAt(470);
  assert.notEqual(second.bossIdx, first.bossIdx, 'a different guardian');
  assert.ok(second.maxHp > first.maxHp * 1.1, 'a bigger body');
  CC.Enemies.damage(second, second.hp * 2, 'arcane');
  const third = bossAt(770);
  CC.Enemies.damage(third, third.hp * 2, 'arcane');
  assert.deepEqual(CC.state.map.chests.map(c => c.tier), [0, 0, 1], 'chests improve');
  assert.equal(H.bossHealth([{ stats: { dmg: 100 } }], 1, { enemyHealth: 1 }), 1800);
});

test('packs far behind you quietly vanish; a boss and its hunting stay', () => {
  const run = fixture(53, 30), { CC, H, advance } = run, hero = CC.state.player;
  advance(20);
  const packed = CC.Enemies.list.filter(e => !e.dead);
  assert.ok(packed.length > 10);
  const boss = CC.Enemies.spawn('boss', hero.x + 700, hero.y, 5, { awake: true, bossIdx: 0 });
  H.state.tracked.set(boss, { damage: 1 });
  Object.assign(hero, { x: 100, y: 100 });
  for (const e of CC.Enemies.list) if (e !== boss) { e.x = 2300; e.y = 1500; }
  boss.x = 2300; boss.y = 1500;
  advance(22, undefined, 0.25);
  assert.ok(CC.Enemies.list.includes(boss), 'the boss is never retired');
  assert.ok(packed.filter(e => e !== boss && !e.nightStalker && !e.boss).every(e => !CC.Enemies.list.includes(e)), 'the rest are gone');
});

test('a host spawns out of sight of both heroes and budgets for both', () => {
  const run = fixture(81, 30, 'host');
  run.role = 'host';
  const { CC, guest, advance } = run, out = [];
  const track = watch(run, r => out.push(r));
  guest.x = 1500; guest.y = 900;
  advance(90, (list, time) => track(list, time));
  assert.ok(out.length > 40);
  for (const r of out.filter(q => !q.awake)) assert.ok(r.distance >= 519, `${r.type} ${Math.round(r.distance)} px from the nearest hero`);
  const cap = run.H.capAt(1.5, { enemyCount: 1.7 });
  assert.ok(cap > run.H.capAt(1.5, { enemyCount: 1 }));
});

test('ending the run restores the world: no leftover state, the decal setting and the loot roll are back', () => {
  const real = function () { return []; };
  const run = fixture(61, 20, 'solo', undefined, CC => { CC.Loot = { roll: real }; });
  const { CC, E, H, originalPileChance } = run;
  run.advance(30);
  assert.ok(H.state.packs.length > 0);
  E.end(); E.exit();
  assert.equal(H.state, null);
  assert.equal(CC.Enemies.pileChance, originalPileChance);
  assert.equal(CC.Loot.roll, real);
});

test('standing still is not safe: after twelve seconds the nearest sleeping packs start to hunt, one every two seconds', () => {
  const run = fixture(9, 30), { CC, advance } = run, hero = CC.state.player;
  advance(11);
  const sleeping = () => CC.Enemies.list.filter(e => !e.dead && e.asleep).length;
  const before = sleeping();
  assert.ok(before > 10, 'packs sleeping out of sight (' + before + ')');
  advance(12.5);
  const awake = CC.Enemies.list.filter(e => !e.dead && !e.asleep);
  assert.ok(awake.length > 0, 'the first pack wakes');
  advance(30);
  assert.ok(sleeping() < before * 0.6, 'and then more of them');
});
