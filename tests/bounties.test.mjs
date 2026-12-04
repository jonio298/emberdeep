import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function boot() {
  const values = new Map();
  const world = { console, Date, Math, JSON, Object, Array, Number, String, isFinite,
    localStorage: { getItem: k => values.has(k) ? values.get(k) : null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) } };
  world.window = world;
  world.CC = { state: { mode: 'town', area: 'town', gold: 10, kills: 0, player: { classId: 'wizard', name: 'Tester', level: 10, hp: 20, x: 1, y: 2 } } };
  runInNewContext(read('save_game.js'), world, { filename: 'save_game.js' });
  runInNewContext(read('bounties.js'), world, { filename: 'bounties.js' });
  world.CC.loadSavedGame = data => { world.loaded = data; return true; };
  return { CC: world.CC, world };
}

test('bounties use real enemy types, accept one quest, track kills, and reject bad ids', () => {
  const { CC } = boot(), B = CC.Bounties;
  const enemySource = read('enemies.js');
  const types = new Set([...enemySource.matchAll(/^\s{4}([a-z]+):\s*\{/gm)].map(m => m[1]));
  assert.ok(B.list().length >= 4);
  for (const bounty of B.list()) for (const type of bounty.targets) assert.ok(types.has(type), 'enemy type exists: ' + type);
  assert.equal(B.accept('bogus'), false);
  assert.equal(B.accept('bat-hunt'), true);
  assert.equal(B.accept('slime-cleanup'), false, 'only one bounty can be active');
  assert.equal(B.onKill('slime'), false);
  assert.equal(B.state().active.kills, 0);
  assert.equal(B.onKill('bat'), false);
  assert.equal(B.state().active.kills, 1);
  assert.equal(B.abandon('wrong-id'), false);
  assert.equal(B.abandon('bat-hunt'), true);
  assert.equal(B.state().active, null);
});

test('claimed bounty is repeatable and each completed run pays once', () => {
  const { CC } = boot(), B = CC.Bounties;
  const bounty = B.list().find(b => b.id === 'bat-hunt');
  assert.equal(B.accept(bounty.id), true);
  for (let i = 0; i < bounty.count; i++) B.onKill('bat');
  assert.equal(B.state().active.complete, true);
  assert.deepEqual(JSON.parse(JSON.stringify(B.claim(bounty.id))), { ok: true, id: bounty.id, gold: bounty.gold, xp: bounty.xp });
  assert.equal(CC.state.gold, 10 + bounty.gold);
  assert.equal(CC.state.player.xp, bounty.xp);
  assert.equal(B.claim(bounty.id).ok, false);
  assert.equal(CC.state.gold, 10 + bounty.gold, 'repeat claim gives no extra gold');
  assert.equal(B.list().find(b => b.id === bounty.id).claimed, false, 'the board offers claimed bounties again');
  assert.equal(B.accept(bounty.id), true, 'claimed bounties can be accepted again');
  assert.equal(B.state().active.kills, 0);
  B.onKill('bat'); B.onKill('bat');
  const saved = B.serialize();
  B.reset();
  B.restore(saved);
  assert.equal(B.state().active.id, bounty.id, 're-accepted bounty remains active after restore');
  assert.equal(B.state().active.kills, 2, 're-accepted bounty progress survives restore');
  assert.equal(B.list().find(b => b.id === bounty.id).claimed, false);
});

test('claim routes xp through Classes.gainXp and falls back when unavailable', () => {
  const { CC } = boot(), B = CC.Bounties;
  const bounty = B.list().find(b => b.id === 'bat-hunt');
  let call;
  CC.state.player.xp = 0;
  CC.Classes = { gainXp: (amount, player) => { call = [amount, player]; player.xp += amount; } };
  B.accept(bounty.id);
  for (let i = 0; i < bounty.count; i++) B.onKill('bat');
  B.claim(bounty.id);
  assert.deepEqual(call, [bounty.xp, CC.state.player]);
  assert.equal(CC.state.player.xp, bounty.xp);

  delete CC.Classes;
  B.accept(bounty.id);
  for (let i = 0; i < bounty.count; i++) B.onKill('bat');
  B.claim(bounty.id);
  assert.equal(CC.state.player.xp, bounty.xp * 2, 'missing gainXp falls back to direct XP');
});

test('restores legacy { active, claimed } bounty saves', () => {
  const { CC } = boot(), B = CC.Bounties;
  assert.doesNotThrow(() => B.restore({ active: { id: 'bat-hunt', kills: 2 }, claimed: ['slime-cleanup'] }));
  assert.deepEqual(JSON.parse(JSON.stringify(B.state())), {
    active: { id: 'bat-hunt', kills: 2, complete: false },
    claimed: ['slime-cleanup']
  });
});

test('active bounty progress survives SaveGame save/load round trip', () => {
  const { CC } = boot(), B = CC.Bounties, Save = CC.SaveGame;
  Save.newGame();
  assert.equal(B.accept('bat-hunt'), true);
  B.onKill('bat'); B.onKill('bat');
  assert.equal(Save.save(), true);
  const saved = Save.slotData(1);
  assert.equal(saved.bounties.active.kills, 2);
  B.reset();
  assert.equal(Save.load(1), true);
  assert.equal(CC.Bounties.state().active.id, 'bat-hunt');
  assert.equal(CC.Bounties.state().active.kills, 2);
  CC.Bounties.onKill('bat');
  assert.equal(CC.Bounties.state().active.kills, 3);
});
