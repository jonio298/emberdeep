/* Plains Survival director: the endless "cow level".
 *
 * There is no wave timer driving enemies at you. The Rolling Plains are carved into zones; while you run around, packs of monsters appear
 * in zones that are OUT OF SIGHT (ahead of you and to the sides first, then behind you once you have left them), so you meet something new every
 * few seconds, forever. The shared Endless lifecycle owns the clock; everything here is a pure function of that clock plus the seeded RNG.
 *
 *   PACKS     swarms of weak things, mixed packs, brute packs and champion packs (an elite leader with its minions). They sleep until you get
 *             close (Enemies' own wake distance), then the whole pack comes. Packs far behind you quietly vanish so the budget is always spent
 *             where you are. The living-enemy cap rises with time.
 *   THREAT    health, damage and speed climb smoothly with the minute (the "virtual floor"), and so do the elite chance and the roster of types.
 *   HORDES    twice per five minutes a warning arrow, then a rush of enemies from one side.
 *   BOSSES    a guardian hunts you down at 2:50 of every five minutes (four bosses, each with a bigger body than the last, sized to YOUR damage
 *             so a fight lasts a while). Slain: a chest (better each time) on top of the boss drops.
 *   NIGHT     the first five minutes are day. From 5:00 on, every five minutes the sun goes down for 100 s: the light closes in, monsters hit
 *             harder and come thicker, and night stalkers (up to three) hunt you through the dark. At dawn the survivors slip away.
 *   LOOT      enemies carry a "loot level" that follows the minute AND your level (so drops are always worth wearing) and a Magic Find bonus
 *             grows with the minute; champions, bosses and stalkers use the normal Diablo II style tier tables.
 * Every number is in TUNING.
 */
(function (root) {
  'use strict';
  const CC = root.CC;
  const TAU = Math.PI * 2;
  const TUNING = {
    cycle: 300,
    step: 0.25,
    night: { length: 100, fade: 6, damage: 1.15, packRate: 1.3, luck: 15, firstStalker: 12, stalkerEvery: 26, maxStalkers: 3, firstAmbientLevel: 2, stalkerHp: 6, stalkerDmg: 1.5, bearFrom: 1, bearWeight: 3, wolfWeight: 3 }, // (night stalkers: +500% health, +50% damage; bears and extra werewolves roam at night)
    darknessByLevel: [1, 0.85, 0.70, 0.55, 0.42, 0.32, 0.25],
    heroLightRadius: 150,
    scale: { floorPerMinute: 0.55, speedPerMinute: 0.008, maxSpeed: 1.35, damageSoftCap: 1.0 },
    cap: { base: 70, perMinute: 3.5, max: 240 }, // (the ceiling is only reached after minute 10: see ramp.capPerMin)
    zones: { size: 240, outOfSight: 80, far: 800, despawn: 1500, cooldown: 40, tries: 7, gap: 14, radius: 14, viewPad: 90, fallbackView: 520 },
    packs: { initial: 5, interval: 2.6, intervalMin: 0.7, intervalPerMinute: 0.05, target: 4, targetPerMinute: 0.3, targetMax: 12, sizeNear: 1300,
      swarm: [7, 0.5, 24], mixed: [5, 0.25, 12], brute: [2, 0.16, 6], champion: [4, 0.2, 9],
      weights: { swarm: 40, mixed: 30, brute: 18, champion: 12 }, bruteFrom: 3, championPerMinute: 0.4, championMax: 24, spread: 34 },
    camp: { radius: 220, after: 12, wakeEvery: 2, range: 1150 }, // standing still is not safe: sleeping packs start to hunt you
    elite: { chance: 0.03, perMinute: 0.004, max: 0.14 },
    horde: { at: [70, 215], warning: 4, size: 14, perMinute: 1.2, max: 44, arc: 1.4, spread: 160 },
    boss: { at: 170, hitsBase: 18, hitsPerBoss: 3, entourage: 4, entourageMax: 10, bannerSeconds: 7, count: 4, hpMul: 6, dmgMul: 1.5 }, // (guardians: +500% health, +50% damage)
    // monsters keep getting tougher with the clock: from minute 1 to minute 10 their health climbs to x4 (+300%) and their damage to x1.5, and past minute 10 it keeps climbing
    toughen: { from: 1, to: 10, hp: 3, dmg: 0.5, hpAfter: 0.4, dmgAfter: 0.04 },
    // from minute 10 it gets properly hard: packs arrive faster and bigger, hordes come far more often and are huge, the monster cap rises
    ramp: { from: 10, over: 5, packInterval: 0.6, packTarget: 0.7, hordeSizePerMin: 3, hordeMax: 110, capPerMin: 5, hordeCount: [2, 4, 6, 8, 9], hordeSpan: [40, 285] },
    // the pace of levelling: an average player should reach level 45 after 25 minutes; XP per kill rises when you are behind that line and eases when you are ahead
    pace: { level: 45, minutes: 25, gain: 0.5, min: 0.7, max: 10 },
    loot: { levelPerHero: 0.35, base: 2, luckPerMinute: 0.7, luckMax: 36 }, // (gear quality now climbs a little slower, so it stops outrunning the monsters)
    snowball: { start: 1.25, hp: 0.65, hpMax: 2.6, dmg: 0.5, dmgMax: 1.8 }, // the monsters answer a hero whose gear is far above the curve for their level: health and damage grow with the excess
    banner: { seconds: 5 },
    unlock: { crow: 0, bat: 0, scarecrow: 0, slime: 0, spider: 3, direwolf: 3, skeleton: 6, ghoul: 6, snake: 6, mawworm: 9, charger: 9,
      ghost: 12, scorpion: 12, archer: 12, demon: 16 },
    swarm: ['crow', 'bat', 'spider', 'snake', 'slime', 'scarecrow', 'skeleton'],
    heavy: ['direwolf', 'ghoul', 'charger', 'scorpion', 'mawworm', 'demon', 'skeleton', 'ghost']
  };
  const H = CC.Hordes = { TUNING, state: null };
  /* The levelling pace (see TUNING.pace): the level an average player should have by now is a straight line to level 45 at minute 25; XP per kill is scaled by how far you are
     behind (up to x10) or ahead (down to x0.7) of it, so a run reaches level 45 about when the 25 minutes are up. */
  H.xpMul = () => {
    const s = H.state, run = CC.Endless?.state, hero = CC.state?.player, p = TUNING.pace; if (!s || !run || !hero || !(run.seconds >= 0)) return 1;
    const target = p.level * Math.max(0.2, run.seconds / 60) / p.minutes, lag = target - (hero.level || 1);
    return clamp(1.5 + p.gain * lag, p.min, p.max);
  };
  // saving and continuing a run (runsaves.js): the counters the director needs, and the way back in without replaying the minutes
  H.save = () => H.state ? { bossesMade: H.state.bossesMade || 0, stalkersMade: H.state.stalkersMade || 0 } : null;
  H.resume = (ctx, d) => {
    const st = H.state; if (!st) return;
    const seconds = ctx.run.seconds, L = levelOf(seconds), cs = seconds % TUNING.cycle, night = nightInfo(seconds);
    st.tick = Math.floor(seconds / TUNING.step); // no catching up on the minutes already played
    hordeTimes(L).forEach((at, i) => { if (cs >= at - TUNING.horde.warning) st.fired.add(L + ':h' + i + 'w'); if (cs >= at) st.fired.add(L + ':h' + i); });
    if (cs >= TUNING.boss.at) st.fired.add(L + ':boss');
    st.bossesMade = d.bossesMade || 0; st.stalkersMade = d.stalkersMade || 0; st.lastNight = night.night; st.isNight = night.night;
    st.packTimer = 0;
  };
  H.snowball = h => snowball(Array.isArray(h) ? h : [h]);
  const engines = () => CC.Enemies;
  const alive = e => e && !e.dead && e.hp > 0;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const smooth = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

  function seeded(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6D2B79F5) >>> 0;
      let n = Math.imul(value ^ value >>> 15, value | 1);
      n ^= n + Math.imul(n ^ n >>> 7, n | 61);
      return ((n ^ n >>> 14) >>> 0) / 0x100000000;
    };
  }

  /* ---------- time -> everything ---------- */
  const minutesOf = seconds => seconds / 60;
  const levelOf = seconds => Math.floor(seconds / TUNING.cycle);
  function nightInfo(seconds) { // pure function of the clock, so guests light the same night
    const { cycle, night } = TUNING, level = levelOf(seconds), t = seconds % cycle;
    if (level < 1 || t >= night.length) return { night: false, level, t, amount: 0 };
    const f = night.fade;
    const amount = t < f ? smooth(t / f) : t < night.length - f ? 1 : smooth((night.length - t) / f);
    return { night: true, level, t, amount };
  }
  function floorAt(minutes) { return Math.max(1, Math.round(1 + TUNING.scale.floorPerMinute * minutes)); }
  const rampK = minutes => { const r = TUNING.ramp; return clamp((minutes - r.from) / r.over, 0, 1); }; // 0 until minute 10, 1 by minute 15
  function capAt(minutes, party) {
    const c = TUNING.cap, r = TUNING.ramp;
    const raw = c.base + c.perMinute * minutes + r.capPerMin * Math.max(0, minutes - r.from);
    return Math.round(Math.min(c.max, raw) * party.enemyCount);
  }
  function eliteChance(minutes) { const e = TUNING.elite; return Math.min(e.max, e.chance + e.perMinute * minutes); }
  function packInterval(minutes, night) {
    const p = TUNING.packs;
    return Math.max(p.intervalMin, p.interval - p.intervalPerMinute * minutes) * (1 - (1 - TUNING.ramp.packInterval) * rampK(minutes)) / (night ? TUNING.night.packRate : 1);
  }
  function packTarget(minutes, night, party) {
    const p = TUNING.packs;
    return Math.round(Math.min(p.targetMax, p.target + p.targetPerMinute * minutes) * (1 + TUNING.ramp.packTarget * rampK(minutes)) * (night ? TUNING.night.packRate : 1) * (1 + (party.enemyCount - 1) * 0.6));
  }

  /* ---------- setup ---------- */
  function bounds(map) {
    const T = CC.TILE || 32;
    if (map.w && map.h) return { x0: 2 * T, y0: 2 * T, x1: (map.w - 2) * T, y1: (map.h - 2) * T };
    const pts = map.enemySpawns?.length ? map.enemySpawns : [map.spawn];
    return { x0: Math.min(...pts.map(p => p.x)) - 30, y0: Math.min(...pts.map(p => p.y)) - 30, x1: Math.max(...pts.map(p => p.x)) + 30, y1: Math.max(...pts.map(p => p.y)) + 30 };
  }
  function makeZones(map) {
    const b = bounds(map), size = TUNING.zones.size, zones = [];
    for (let y = b.y0; y < b.y1; y += size) for (let x = b.x0; x < b.x1; x += size) {
      zones.push({ x0: x, y0: y, x1: Math.min(b.x1, x + size), y1: Math.min(b.y1, y + size), x: x + size / 2, y: y + size / 2, cool: 0, pack: null });
    }
    return zones;
  }

  function start(ctx) {
    const map = CC.Plains.generateSurvival(ctx.run.seed);
    ctx.setMap(map, 'plains');
    H.state = {
      map, random: seeded(ctx.run.seed), tick: 0, zones: makeZones(map), packs: [], groupId: 0, packTimer: 0, packsMade: 0,
      tracked: new WeakMap(), anchors: new WeakMap(), nextWake: 0, fired: new Set(), banner: null, horde: null, boss: null, bossesMade: 0, wasNight: false, nightLevel: 0,
      stalkersMade: 0, lastNight: false,
      powerups: CC.PlainsPowerups.create(ctx.run, map, seeded(ctx.run.seed ^ 0x1F33E0A1), hasOpenApproach)
    };
    if (ctx.run.role !== 'guest') {
      // Keep bone decals: a risen skeleton would be an enemy outside the director's cap.
      const enemies = engines();
      const pileChance = enemies.pileChance;
      enemies.pileChance = () => 0;
      const roll = CC.Loot?.roll;
      const restores = [() => { enemies.pileChance = pileChance; }];
      if (roll) { // Magic Find grows with the minute (a little more at night), for every drop this run makes
        CC.Loot.roll = function (src, floor, luck, opts) { return roll.call(this, src, floor, (luck || 0) + lootLuck(), opts); };
        restores.push(() => { if (CC.Loot) CC.Loot.roll = roll; });
      }
      H.state.restore = () => restores.forEach(fn => fn());
    }
  }

  function cleanup() {
    H.state?.restore?.();
    H.state = null;
  }

  function lootLuck() {
    const seconds = CC.Endless?.state?.seconds || 0, l = TUNING.loot;
    return Math.min(l.luckMax, l.luckPerMinute * minutesOf(seconds)) + (nightInfo(seconds).night ? TUNING.night.luck : 0);
  }

  function partyMultipliers(ctx) {
    return ctx.run.role !== 'solo' && ctx.livingHeroes().length > 1
      ? CC.Endless.TUNING.coop : { enemyCount: 1, enemyHealth: 1 };
  }

  /* ---------- geometry ---------- */
  const distanceSquared = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  function walkable(map, point, radius) {
    if (map.isSolid(point.x, point.y)) return false;
    for (let i = 0; i < 8; i++) {
      const angle = i * TAU / 8;
      if (map.isSolid(point.x + Math.cos(angle) * radius, point.y + Math.sin(angle) * radius)) return false;
    }
    return true;
  }
  function hasOpenApproach(map, hero, point, distance) {
    const samples = Math.ceil(distance / 8);
    for (let i = 1; i < samples; i++) {
      const f = i / samples;
      if (map.isSolid(hero.x + f * (point.x - hero.x), hero.y + f * (point.y - hero.y))) return false;
    }
    return true;
  }
  function viewRadius() { // how far from a hero is certainly out of sight
    const cam = CC.getCamera?.();
    const half = cam && cam.w && cam.h ? Math.hypot(cam.w, cam.h) / 2 : TUNING.zones.fallbackView - TUNING.zones.outOfSight;
    return half + TUNING.zones.outOfSight;
  }
  function inView(point, cam) {
    if (!cam || !cam.w) return false;
    const pad = TUNING.zones.viewPad;
    return point.x >= cam.x - pad && point.x <= cam.x + cam.w + pad && point.y >= cam.y - pad && point.y <= cam.y + cam.h + pad;
  }
  function nearestHero(point, heroes) {
    let best = null, bd = Infinity;
    for (const hero of heroes) { const d = Math.hypot(hero.x - point.x, hero.y - point.y); if (d < bd) { bd = d; best = hero; } }
    return { hero: best, distance: bd };
  }
  function heroVelocity(hero) {
    const local = hero === CC.state.player;
    return { x: local ? CC.input?.moveX ?? 0 : hero.vx ?? 0, y: local ? CC.input?.moveY ?? 0 : hero.vy ?? 0 };
  }
  function valid(state, heroes, point, radius, cam, view, live) {
    if (!walkable(state.map, point, radius)) return false;
    if (inView(point, cam)) return false;
    if (nearestHero(point, heroes).distance < view) return false;
    return !live.some(e => distanceSquared(e, point) < (e.r + radius + TUNING.zones.gap) ** 2);
  }
  const liveEnemies = () => engines().list.filter(alive);

  /* ---------- scaling ---------- */
  function lootLevel(minutes, heroes) {
    const l = TUNING.loot, level = Math.max(1, ...heroes.map(h => h.level || 1));
    return Math.max(1, Math.round(floorAt(minutes) + level * l.levelPerHero + l.base));
  }

  /* How far a hero's gear is above what the balance curve expects at their level (damage and toughness), and how much tougher the monsters become in answer.
     A hero on the curve (ratio 1) changes nothing; the excess beyond 25% adds 65% of itself to monster health (to x2.6) and 50% to monster damage (to x1.8). */
  function powerRatio(hero) {
    const B = CC.Balance?.hero; if (!B || !hero?.stats) return { off: 1, def: 1 };
    const L = Math.max(1, hero.level || 1), eff = (hero.maxHp || hero.stats.hp || 0) * (1 + (hero.stats.armor || 0) / 100);
    return { off: (hero.stats.dmg || 0) / B.dmg(L), def: eff / B.effHp(L) };
  }
  function snowball(heroes) {
    const s = TUNING.snowball; let off = 1, def = 1;
    for (const h of heroes || []) { const r = powerRatio(h); off = Math.max(off, r.off); def = Math.max(def, r.def); }
    return { hp: Math.min(s.hpMax, 1 + s.hp * Math.max(0, off - s.start)), dmg: Math.min(s.dmgMax, 1 + s.dmg * Math.max(0, def - s.start)), off, def };
  }
  function toughness(minutes) { // the monsters' health and damage multipliers at this minute of the run
    const t = TUNING.toughen, k = clamp((minutes - t.from) / (t.to - t.from), 0, 1), over = Math.max(0, minutes - t.to);
    return { hp: 1 + t.hp * k + t.hpAfter * over, dmg: 1 + t.dmg * k + t.dmgAfter * over };
  }
  function spawnEnemy(state, heroes, party, time, type, point, options = {}) {
    const minutes = minutesOf(time), floor = floorAt(minutes), night = nightInfo(time).night;
    const enemy = engines().spawn(type, point.x, point.y, options.boss ? Math.max(5, floor) : floor,
      { awake: !!options.awake, elite: !!options.elite, bossIdx: options.boss ? options.bossIdx : undefined });
    if (!enemy) return null;
    enemy.group = options.group || 0;
    enemy.floor = lootLevel(minutes, heroes); // what it drops and how much XP it is worth follow the minute and your level
    const s = TUNING.scale;
    enemy.spd *= Math.min(s.maxSpeed, 1 + s.speedPerMinute * minutes);
    const snow = snowball(heroes), tough = options.boss ? { hp: 1, dmg: 1 } : toughness(minutes); // (guardians have their own, bigger numbers below)
    enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * party.enemyHealth * snow.hp * tough.hp)); enemy.hp = enemy.maxHp;
    enemy.dmg = Math.max(1, Math.round(enemy.dmg * snow.dmg * tough.dmg));
    state.tracked.set(enemy, { damage: enemy.dmg });
    if (night) enemy.dmg = Math.round(enemy.dmg * TUNING.night.damage);
    return enemy;
  }

  /* ---------- packs ---------- */
  function unlocked(list, minutes) {
    return list.filter(type => engines().TYPES[type] && (TUNING.unlock[type] ?? 0) <= minutes);
  }
  function pools(minutes) { // the monster kinds to draw from; at night bears join the heavy kinds and werewolves (dire wolves) come far more often
    const swarm = unlocked(TUNING.swarm, minutes), heavy = unlocked(TUNING.heavy, minutes), night = !!H.state?.isNight, n = TUNING.night, T = engines().TYPES;
    if (night) { if (T.bear && minutes >= n.bearFrom) for (let i = 0; i < n.bearWeight; i++) heavy.push('bear'); if (heavy.includes('direwolf')) for (let i = 0; i < n.wolfWeight; i++) heavy.push('direwolf'); }
    return { swarm, heavy, night };
  }
  function pick(state, list) { return list[Math.floor(state.random() * list.length)]; }
  function size(range, minutes, party) {
    const [base, perMinute, max] = range;
    return Math.max(1, Math.round(Math.min(max, base + perMinute * minutes) * party.enemyCount));
  }
  function chooseKind(state, minutes) {
    const p = TUNING.packs, w = { ...p.weights };
    if (minutes < p.bruteFrom) { w.brute = 0; w.champion = minutes < 1 ? 0 : w.champion * 0.4; }
    w.champion = Math.min(p.championMax, w.champion + p.championPerMinute * minutes);
    let r = state.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const [kind, weight] of Object.entries(w)) if ((r -= weight) < 0) return kind;
    return 'swarm';
  }
  function buildPack(state, minutes, party, kind) {
    const p = TUNING.packs, { swarm, heavy, night } = pools(minutes), chance = eliteChance(minutes), out = [];
    const all = night ? [...swarm, ...heavy] : [...new Set([...swarm, ...heavy])];
    if (kind === 'swarm') {
      const type = pick(state, swarm);
      for (let i = 0, n = size(p.swarm, minutes, party); i < n; i++) out.push({ type });
    } else if (kind === 'mixed') {
      const kinds = [pick(state, all), pick(state, all), pick(state, swarm)];
      for (let i = 0, n = size(p.mixed, minutes, party); i < n; i++) out.push({ type: kinds[i % kinds.length] });
    } else if (kind === 'brute') {
      const type = pick(state, heavy.length ? heavy : swarm);
      for (let i = 0, n = size(p.brute, minutes, party); i < n; i++) out.push({ type });
    } else { // champion pack: an elite leader and its escort, sometimes a second elite
      const leader = pick(state, heavy.length ? heavy : swarm), escort = pick(state, swarm);
      out.push({ type: leader, elite: true });
      for (let i = 0, n = size(p.champion, minutes, party); i < n; i++) out.push({ type: i % 3 === 0 ? leader : escort });
      if (minutes >= 10 && state.random() < 0.4) out.push({ type: leader, elite: true });
    }
    for (const member of out) if (!member.elite && state.random() < chance) member.elite = true;
    return out;
  }

  function pickSite(state, heroes, time) { // an out-of-sight zone, ahead of / beside the player first
    const z = TUNING.zones, cam = CC.getCamera?.(), view = viewRadius(), live = liveEnemies();
    let best = null, bestScore = Infinity;
    for (const zone of state.zones) {
      if (zone.cool > time || zone.pack?.members.some(alive)) continue;
      const { hero, distance } = nearestHero(zone, heroes);
      if (!hero || distance < view || distance > view + z.far) continue;
      const v = heroVelocity(hero), moving = Math.hypot(v.x, v.y) > 0.1, fit = moving ? (v.x * (zone.x - hero.x) + v.y * (zone.y - hero.y)) / (Math.hypot(v.x, v.y) * distance) : 0;
      const score = Math.abs(distance - (view + 260)) - 240 * fit + state.random() * 220;
      if (score >= bestScore) continue;
      for (let i = 0; i < z.tries; i++) {
        const point = { x: zone.x0 + state.random() * (zone.x1 - zone.x0), y: zone.y0 + state.random() * (zone.y1 - zone.y0) };
        if (valid(state, heroes, point, z.radius, cam, view, live)) { best = { zone, point, hero }; bestScore = score; break; }
      }
    }
    return best;
  }

  function scatter(state, heroes, center, radius, cam, view, taken) {
    const spread = TUNING.packs.spread;
    for (let i = 0; i < 8; i++) {
      const a = state.random() * TAU, d = Math.sqrt(state.random()) * spread * (1 + i * 0.15);
      const point = { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d };
      if (!walkable(state.map, point, radius)) continue;
      if (taken.some(q => distanceSquared(q, point) < (radius * 2 + 3) ** 2)) continue;
      return point;
    }
    return null;
  }

  function makePack(state, heroes, party, time, kind) {
    const minutes = minutesOf(time), room = capAt(minutes, party) - liveEnemies().length;
    if (room < 3) return false;
    const site = pickSite(state, heroes, time);
    if (!site) return false;
    kind = kind || chooseKind(state, minutes);
    const comps = buildPack(state, minutes, party, kind).slice(0, room), cam = CC.getCamera?.(), view = viewRadius();
    const pack = { id: ++state.groupId, kind, members: [], zone: site.zone, born: time }, taken = [];
    for (const comp of comps) {
      const radius = engines().TYPES[comp.type].r;
      const point = taken.length ? scatter(state, heroes, site.point, radius, cam, view, taken) : site.point;
      if (!point) continue;
      const enemy = spawnEnemy(state, heroes, party, time, comp.type, point, { group: pack.id, elite: comp.elite, awake: false });
      if (!enemy) continue;
      taken.push({ x: enemy.x, y: enemy.y });
      pack.members.push(enemy);
    }
    if (!pack.members.length) return false;
    state.packs.push(pack);
    site.zone.pack = pack;
    site.zone.cool = time + TUNING.zones.cooldown;
    state.packsMade++;
    return true;
  }

  function nearPackCount(state, heroes) {
    let n = 0;
    for (const pack of state.packs) {
      const lead = pack.members.find(alive);
      if (lead && nearestHero(lead, heroes).distance <= TUNING.packs.sizeNear) n++;
    }
    return n;
  }

  function prune(state, heroes, time) {
    state.packs = state.packs.filter(pack => pack.members.some(alive));
    // Quietly retire anything far behind you so the cap is always spent near you. Bosses and stalkers stay.
    const far = TUNING.zones.despawn ** 2, list = engines().list;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (!alive(e) || e.boss || e.nightStalker || e.miniBoss) continue;
      if (!state.tracked.has(e)) continue;
      if (heroes.every(h => distanceSquared(h, e) > far)) list.splice(i, 1);
    }
  }

  function campStep(state, heroes, time) { // a hero that has not moved for a while draws the nearest sleeping pack down on itself
    const c = TUNING.camp;
    for (const hero of heroes) {
      const anchor = state.anchors.get(hero);
      if (!anchor || Math.hypot(hero.x - anchor.x, hero.y - anchor.y) > c.radius) { state.anchors.set(hero, { x: hero.x, y: hero.y, time }); continue; }
      if (time - anchor.time < c.after || time < state.nextWake) continue;
      let best = null, bd = c.range;
      for (const pack of state.packs) {
        const lead = pack.members.find(alive);
        if (!lead || !pack.members.some(e => alive(e) && e.asleep)) continue;
        const d = Math.hypot(lead.x - hero.x, lead.y - hero.y);
        if (d < bd) { bd = d; best = pack; }
      }
      if (best) { for (const e of best.members) if (alive(e)) e.asleep = false; state.nextWake = time + c.wakeEvery; }
    }
  }

  /* ---------- hordes, bosses, stalkers ---------- */
  function banner(state, time, label, detail, extra) { state.banner = { time, until: time + (extra?.seconds ?? TUNING.banner.seconds), label, detail, angle: extra?.angle }; }

  function spawnHorde(state, heroes, party, time, angle) {
    const h = TUNING.horde, minutes = minutesOf(time), cam = CC.getCamera?.(), view = viewRadius(), live = liveEnemies();
    const want = Math.min(Math.round(Math.min(TUNING.ramp.hordeMax, h.size + h.perMinute * minutes + TUNING.ramp.hordeSizePerMin * Math.max(0, minutes - TUNING.ramp.from)) * party.enemyCount), capAt(minutes, party) - live.length);
    const { swarm, heavy } = pools(minutes), chance = eliteChance(minutes);
    const hero = heroes[Math.floor(state.random() * heroes.length)];
    const type = pick(state, swarm), partner = pick(state, heavy.length ? heavy : swarm);
    let made = 0;
    for (let i = 0; i < want * 3 && made < want; i++) {
      const a = angle + (state.random() - 0.5) * h.arc, d = view + 40 + state.random() * h.spread;
      const point = { x: hero.x + Math.cos(a) * d, y: hero.y + Math.sin(a) * d };
      if (!valid(state, heroes, point, TUNING.zones.radius, cam, view, live)) continue;
      const kind = made % 5 === 4 ? partner : type;
      const enemy = spawnEnemy(state, heroes, party, time, kind, point, { awake: true, elite: state.random() < chance });
      if (!enemy) continue;
      live.push(enemy); made++;
    }
    return made;
  }

  function bossHealth(heroes, number, party) {
    const dmg = Math.max(10, ...heroes.map(h => h.stats?.dmg || 10));
    return Math.round(dmg * (TUNING.boss.hitsBase + TUNING.boss.hitsPerBoss * (number - 1)) * party.enemyHealth);
  }

  function spawnBoss(state, heroes, party, time) {
    const b = TUNING.boss, number = ++state.bossesMade, idx = (number - 1) % b.count, minutes = minutesOf(time);
    const site = pickSite(state, heroes, time) || (() => { // no free zone: any open spot out of sight
      const hero = heroes[0], view = viewRadius(), cam = CC.getCamera?.(), live = liveEnemies();
      for (let i = 0; i < 40; i++) {
        const a = state.random() * TAU, point = { x: hero.x + Math.cos(a) * (view + 120), y: hero.y + Math.sin(a) * (view + 120) };
        if (valid(state, heroes, point, 22, cam, view, live)) return { point };
      }
      return null;
    })();
    if (!site) { state.bossesMade--; return false; }
    const enemy = spawnEnemy(state, heroes, party, time, 'boss', site.point, { boss: true, bossIdx: idx, awake: true });
    if (!enemy) { state.bossesMade--; return false; }
    const { def } = enemy;
    enemy.def = { ...def, p1: def.p1.filter(a => a !== 'summon'), p2: def.p2.filter(a => a !== 'summon') }; // the entourage below replaces the boss's own adds
    enemy.miniBoss = true; enemy.number = number;
    enemy.maxHp = enemy.hp = Math.round(Math.max(enemy.maxHp, bossHealth(heroes, number, party)) * b.hpMul);
    const base = Math.round(state.tracked.get(enemy).damage * (1 + 0.08 * (number - 1)) * b.dmgMul);
    state.tracked.set(enemy, { damage: base });
    enemy.dmg = nightInfo(time).night ? Math.round(base * TUNING.night.damage) : base;
    engines().bossBar = enemy.bar; engines().boss = enemy;
    state.boss = enemy;
    const family = def.minion && engines().TYPES[def.minion] ? def.minion : pick(state, unlocked(TUNING.swarm, minutes));
    const group = ++state.groupId, cam = CC.getCamera?.(), view = viewRadius(), live = liveEnemies(), taken = [{ x: enemy.x, y: enemy.y }];
    for (let i = 0, n = Math.min(b.entourageMax, b.entourage + number); i < n; i++) {
      const point = scatter(state, heroes, site.point, engines().TYPES[family].r, cam, view, taken);
      if (!point) continue;
      const minion = spawnEnemy(state, heroes, party, time, family, point, { awake: true, elite: i < 2, group });
      if (minion) taken.push({ x: minion.x, y: minion.y });
    }
    // (the game's own boss intro, health bar and edge arrow announce it)
    CC.Audio?.event?.('thunder', { vol: 0.3 });
    if (!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) CC.fx?.shake?.(4);
    return true;
  }

  function hordeTimes(level) { // the seconds into a 5-minute cycle at which a horde arrives: two a cycle at first, then many more from minute 10
    const r = TUNING.ramp, base = TUNING.horde.at, cycles = r.from / TUNING.cycle * 60;
    if (level < cycles) return base;
    const count = r.hordeCount[Math.min(r.hordeCount.length - 1, level - cycles + 1)] || base.length;
    if (count <= base.length) return base;
    const [a, b] = r.hordeSpan, out = []; for (let i = 0; i < count; i++) out.push(Math.round(a + (b - a) * i / (count - 1))); return out;
  }
  function stalkerStep(state, time, night) {
    const NS = CC.NightStalkers, n = TUNING.night;
    if (!NS?.spawn) return;
    const want = Math.min(n.maxStalkers, 1 + Math.floor((night.level - 1) / 2));
    if (state.stalkersMade < want && night.t >= n.firstStalker + state.stalkersMade * n.stalkerEvery) {
      const type = NS.ids?.length ? NS.ids[Math.floor(state.random() * NS.ids.length)] : undefined;
      const enemy = type && NS.spawn(type);
      if (enemy) { enemy.testSpawn = true; state.stalkersMade++; enemy.maxHp = enemy.hp = Math.round(enemy.maxHp * n.stalkerHp); enemy.dmg = Math.round(enemy.dmg * n.stalkerDmg); if (enemy.contactDmg) enemy.contactDmg = Math.round(enemy.contactDmg * n.stalkerDmg); CC.fx?.text?.(CC.state.player.x, CC.state.player.y - 40, 'SOMETHING STIRS IN THE DARK...', '#c8a0ff', 12); }
      else state.stalkersMade++; // a failed placement is not retried forever
    }
  }
  function stalkersLeave(list) { // dawn: what is left of the night slips away
    for (const e of list) if (e.nightStalker && alive(e) && !e.leaving) e.leaving = 1;
  }
  function sweepStalkers(list) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].nightStalker && list[i].leaving && list[i].ns && list[i].ns.alpha <= 0.02) list.splice(i, 1);
  }

  function applyNightDamage(state, night) {
    for (const e of engines().list) {
      const base = state.tracked.get(e);
      if (base && alive(e)) e.dmg = Math.round(base.damage * (night ? TUNING.night.damage : 1));
    }
  }

  /* ---------- the loop ---------- */
  function update(dt, ctx) {
    const state = H.state, heroes = ctx.livingHeroes();
    if (!heroes.length) return;
    const party = partyMultipliers(ctx), step = TUNING.step, targetTick = Math.floor(ctx.run.seconds / step + 1e-8);
    while (state.tick < targetTick) {
      const time = ++state.tick * step, minutes = minutesOf(time), night = nightInfo(time), cycleSecond = time % TUNING.cycle, L = night.level;
      state.packTimer -= step; state.isNight = night.night;
      // initial population: the plains are never empty
      if (state.tick === 1) for (let i = 0; i < TUNING.packs.initial; i++) makePack(state, heroes, party, time);
      const live = liveEnemies().length, limit = capAt(minutes, party);
      if (state.packTimer <= 0 && live < limit && nearPackCount(state, heroes) < packTarget(minutes, night.night, party)) {
        if (makePack(state, heroes, party, time)) state.packTimer = packInterval(minutes, night.night);
        else state.packTimer = 0.5;
      } else if (state.packTimer <= 0) state.packTimer = 0.5;
      // night falls / dawn breaks
      if (night.night !== state.lastNight) {
        state.lastNight = night.night; applyNightDamage(state, night.night);
        if (night.night) {
          state.stalkersMade = 0;
          banner(state, time, 'NIGHT ' + roman(L), 'The dark closes in. Something hunts you.');
          CC.Audio?.event?.('thunder', { vol: 0.35 });
        } else {
          stalkersLeave(engines().list);
          banner(state, time, 'DAWN', 'The night creatures slip away.');
        }
      }
      if (night.night) stalkerStep(state, time, night);
      // hordes (warned) and the guardian
      hordeTimes(L).forEach((at, index) => {
        const key = L + ':h' + index;
        if (cycleSecond >= at - TUNING.horde.warning && !state.fired.has(key + 'w')) {
          state.fired.add(key + 'w');
          const hero = heroes[0], angle = state.random() * TAU;
          state.horde = { key, angle, at: time + TUNING.horde.warning };
          banner(state, time, 'HORDE INCOMING', '', { seconds: TUNING.horde.warning + 1, angle });
          CC.Audio?.event?.('thunder', { vol: 0.22 });
        }
        if (cycleSecond >= at && !state.fired.has(key) && state.horde?.key === key) {
          state.fired.add(key);
          spawnHorde(state, heroes, party, time, state.horde.angle);
          state.horde = null;
        }
      });
      const bossKey = L + ':boss';
      if (cycleSecond >= TUNING.boss.at && !state.fired.has(bossKey)) { state.fired.add(bossKey); spawnBoss(state, heroes, party, time); }
      campStep(state, heroes, time);
      if (state.tick % 8 === 0) { prune(state, heroes, time); sweepStalkers(engines().list); }
    }
    state.powerups.update(dt, heroes);
  }

  /* ---------- reading the run ---------- */
  function roman(level) {
    let label = '';
    for (const [amount, symbol] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'],
      [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) {
      label += symbol.repeat(Math.floor(level / amount));
      level %= amount;
    }
    return label;
  }

  function depth(ctx) {
    const seconds = ctx.run.seconds, info = nightInfo(seconds), level = info.level;
    return { level, label: info.night ? 'NIGHT ' + roman(level) : level ? 'THREAT ' + roman(level + 1) : 'ROLLING PLAINS' };
  }

  function lighting(ctx) { // one smoothly fading ambient value, shared by guests (a pure function of the clock)
    const info = nightInfo(ctx.run.seconds), levels = TUNING.darknessByLevel;
    const dark = levels[Math.min(levels.length - 1, TUNING.night.firstAmbientLevel + info.level - 1)] ?? levels[levels.length - 1];
    let ambient = 1 + (dark - 1) * info.amount;
    if (CC.Settings?.get?.('reduceDarkness')) ambient = Math.max(ambient, levels[3]);
    return { levels: [ambient], level: 0, radius: TUNING.heroLightRadius };
  }

  function draw(canvas, cam, ctx) {
    H.state.powerups.draw(canvas, cam);
  }

  H.snapshot = function () {
    return { banner: H.state.banner, powerups: H.state.powerups.snapshot() };
  };

  H.syncGuest = function (data) {
    if (!data) return;
    H.state.banner = data.banner;
    H.state.powerups.syncGuest(data.powerups);
  };

  function clock(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function drawHud(canvas, width, height, _button, ctx) {
    const time = ctx.run.seconds, state = H.state, info = nightInfo(time);
    state.powerups.drawHud(canvas, width, CC.state.player);
    canvas.save();
    // a thin line under the timer: when the next night comes, or when this one ends
    const next = CC.Multiplayer?.waitingForPartner?.() ? 'WAITING FOR PARTNER' :
      info.night ? 'NIGHT ENDS ' + clock(TUNING.night.length - info.t) : 'NIGHT IN ' + clock((info.level + 1) * TUNING.cycle - time);
    canvas.font = 'bold 10px sans-serif'; canvas.textAlign = 'center';
    const w = Math.max(70, canvas.measureText ? canvas.measureText(next).width + 18 : 96);
    canvas.fillStyle = info.night ? 'rgba(48,18,70,0.9)' : 'rgba(13,8,23,0.8)';
    canvas.fillRect(width / 2 - w / 2, 56, w, 15);
    canvas.fillStyle = info.night ? '#d6b8ff' : '#c9b99a';
    canvas.fillText(next, width / 2, 67);
    const banner = state.banner;
    if (banner && time < banner.until) {
      const fade = clamp((banner.until - time) / 0.8, 0, 1);
      canvas.globalAlpha = fade;
      canvas.fillStyle = 'rgba(20, 10, 24, 0.9)';
      canvas.fillRect(width / 2 - 150, height * 0.22, 300, 48);
      canvas.fillStyle = '#fff0d5';
      canvas.textAlign = 'center';
      canvas.font = 'bold 16px sans-serif';
      canvas.fillText(banner.label, width / 2, height * 0.22 + 20);
      canvas.font = '12px sans-serif';
      if (banner.detail) canvas.fillText(banner.detail, width / 2, height * 0.22 + 37);
      if (banner.angle !== undefined) { // which way the horde comes from, as seen from the hero
        canvas.translate(width / 2, height * 0.22 + 36);
        canvas.rotate(banner.angle);
        canvas.beginPath(); canvas.moveTo(12, 0); canvas.lineTo(-6, 7); canvas.lineTo(-6, -7); canvas.closePath(); canvas.fill();
      }
    }
    canvas.restore();
  }

  function kill(enemy) {
    const state = H.state;
    if (!state) return;
    if (state.tracked.has(enemy)) state.powerups.onKill(enemy);
    if (!enemy.boss || !state.tracked.has(enemy)) return;
    const number = enemy.number || state.bossesMade;
    state.map.chests.push({ x: enemy.x, y: enemy.y, opened: false, tier: Math.min(2, Math.floor((number - 1) / 2)) });
    banner(state, CC.Endless.state.seconds, 'GUARDIAN SLAIN', 'It left a chest behind.');
    if (engines().boss !== enemy) return;
    engines().boss = engines().list.find(e => e.boss && alive(e)) || null;
    engines().bossBar = engines().boss?.bar || null;
    if (state.boss === enemy) state.boss = null;
  }

  Object.assign(H, { start, startGuest: start, update, cleanup, depth, lighting, draw, drawHud, kill, nightInfo, floorAt, lootLevel, bossHealth, capAt, hordeTimes, packInterval, packTarget, pools, toughness });
  H.powerupActive = (kind, hero) => H.state?.powerups.active(kind, hero) ?? false;
  CC.Endless.registerDirector('plains', H);
})(typeof window !== 'undefined' ? window : globalThis);
