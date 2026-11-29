import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture() {
  const store = {}, sandbox = vm.createContext({ console }); sandbox.window = sandbox; sandbox.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  const load = file => vm.runInContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), sandbox, { filename: file });
  for (const file of ['classes.js', 'save_game.js', 'enemies.js', 'plains.js', 'wounds.js', 'endless.js']) load(file);
  const { CC } = sandbox; CC.state = { mode: 'title' }; CC.Dungeon = { campaign: true }; CC.Audio = { event() {} };
  CC.Plains.generateSurvival = () => { const enemySpawns = []; for (let y = 62; y <= 1530; y += 60) for (let x = 62; x <= 2330; x += 60) enemySpawns.push({ x, y }); return { spawn: { x: 1200, y: 800 }, enemySpawns, chests: [], isSolid(x, y) { return x < 30 || y < 30 || x > 2400 || y > 1600; } }; };
  load('plains_powerups.js'); load('hordes.js'); load('runsaves.js');
  return { CC, E: CC.Endless, RS: CC.RunSaves, H: CC.Hordes, store };
}

test('a Survival run saves into one of five slots and continues where it was: same map, clock, kills, hero and position', () => {
  const { CC, E, RS, store } = fixture();
  assert.equal(RS.canSave(), false, 'no run, nothing to save'); assert.equal(RS.slots().length, 5); assert.ok(RS.slots().every(s => !s.info));
  assert.equal(E.start({ mode: 'plains', classId: 'necromancer', seed: 4242, role: 'solo' }), true);
  const hero = CC.state.player; hero.level = 12; hero.xp = 77; for (let t = 0; t < 400; t += 0.5) { E.update(0.5); hero.hp = hero.maxHp = 1e9; } E.state.kills = 321; hero.x = 900; hero.y = 700;
  assert.equal(RS.canSave(), true); assert.equal(RS.save(3), true); const s3 = RS.slots()[2].info; assert.equal(s3.level, 12); assert.ok(s3.seconds >= 399 && s3.kills === 321); assert.equal(RS.slots()[0].info, null);
  assert.equal(RS.save(9), false, 'only five slots'); assert.ok(JSON.parse(store['emberdeep-runs']).length === 5);
  E.exit(); assert.equal(E.state, null);
  assert.equal(RS.load(3), true); assert.ok(Math.abs(E.state.seconds - s3.seconds) < 1e-6, 'the clock is where it was'); assert.equal(E.state.kills, 321); assert.equal(E.state.seed, 4242, 'the same map'); assert.equal(CC.state.player.level, 12); assert.equal(CC.state.player.xp, 77); assert.equal(CC.state.player.classId, 'necromancer');
  assert.ok(Math.hypot(CC.state.player.x - 900, CC.state.player.y - 700) < 1, 'standing where you saved'); assert.equal(E.state.saveSlot, 3);
  for (let t = 0; t < 30; t += 0.5) { assert.equal(E.update(0.5), true); CC.state.player.hp = CC.state.player.maxHp = 1e9; } assert.ok(E.state.seconds > 429, 'it keeps going'); assert.ok(CC.Enemies.list.filter(e => !e.dead).length > 0, 'a fresh crowd gathers');
  assert.ok(!CC.Enemies.list.some(e => e.boss), 'no guardian replays for a minute already passed');
});

test('Save and Exit?: Y saves (this run\'s slot, else the first empty, else the oldest) and leaves; N goes back; co-op runs cannot be saved', () => {
  const { CC, E, RS } = fixture(); let left = 0;
  E.start({ mode: 'plains', classId: 'wizard', seed: 5, role: 'solo' }); for (let t = 0; t < 20; t += 0.5) E.update(0.5);
  assert.equal(RS.autoSlot(), 1, 'the first empty slot'); RS.askExit(); assert.equal(RS.isOpen(), true); assert.equal(RS.isAsking(), true);
  const buttons = []; const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  RS.drawOverlay(ctx, 800, 600, (x, y, w, h, label, col, cb) => buttons.push({ label, cb }), () => { left++; });
  assert.ok(buttons.some(b => /Yes/.test(b.label)) && buttons.some(b => /No/.test(b.label)));
  RS.key('KeyN'); assert.equal(RS.isOpen(), false, 'N: back to the pause menu'); assert.equal(left, 0);
  RS.askExit(); RS.drawOverlay(ctx, 800, 600, () => {}, () => { left++; }); RS.key('KeyY'); assert.equal(left, 1, 'Y: saved and exited'); assert.ok(RS.slots()[0].info, 'slot 1 holds the run'); assert.equal(E.state.saveSlot, 1);
  assert.equal(RS.autoSlot(), 1, 'the next save goes to the same slot'); for (let n = 1; n <= 5; n++) { E.state.saveSlot = 0; RS.save(RS.autoSlot()); } assert.ok(RS.slots().every(s => s.info), 'all five can fill');
  E.state.saveSlot = 0; const oldest = RS.slots().reduce((a, b) => a.info.savedAt <= b.info.savedAt ? a : b).n; assert.equal(RS.autoSlot(), oldest, 'then the oldest is overwritten');
  E.state.role = 'host'; assert.equal(RS.canSave(), false, 'co-op: no saving');
});
