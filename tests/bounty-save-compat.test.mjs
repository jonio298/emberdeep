import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function boot({ bounties = true } = {}) {
  const values = new Map();
  const world = { console, Date, Math, JSON, Object, Array, Number, String, isFinite,
    localStorage: { getItem: k => values.has(k) ? values.get(k) : null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) } };
  world.window = world;
  world.CC = { state: { mode: 'town', area: 'town', gold: 10, kills: 0, player: { classId: 'wizard', name: 'Tester', level: 10, hp: 20, x: 1, y: 2 } } };
  runInNewContext(read('save_game.js'), world, { filename: 'save_game.js' });
  if (bounties) runInNewContext(read('bounties.js'), world, { filename: 'bounties.js' });
  world.CC.loadSavedGame = () => true; // the shell's own loader is not under test here
  return { CC: world.CC, Save: world.CC.SaveGame };
}
const plain = o => JSON.parse(JSON.stringify(o)); // host-realm copy so deepEqual compares values only

test('a new game starts with no active or claimed bounty', () => {
  const { CC, Save } = boot(), B = CC.Bounties;
  assert.equal(B.accept('bat-hunt'), true);
  for (let i = 0; i < 6; i++) B.onKill('bat');
  assert.equal(B.claim('bat-hunt').ok, true);
  assert.equal(B.accept('slime-cleanup'), true);
  B.onKill('slime');
  assert.ok(B.state().active, 'a bounty is in progress before the new game');
  Save.newGame();
  assert.deepEqual(plain(B.state()), { active: null, claimed: [] });
});

test('loading a save without a bounties key leaves bounties empty, even over stale state', () => {
  const { CC, Save } = boot(), B = CC.Bounties;
  Save.newGame(); assert.equal(Save.save(), true);
  delete Save.slotData(1).bounties; // an older save: the key was never written
  assert.equal('bounties' in Save.slotData(1), false);
  assert.equal(B.accept('bat-hunt'), true); B.onKill('bat');
  assert.equal(Save.load(1), true);
  assert.deepEqual(plain(B.state()), { active: null, claimed: [] }, 'stale bounty state does not survive loading an old save');
});

test('loading a save with bounties restores them', () => {
  const { CC, Save } = boot(), B = CC.Bounties;
  assert.equal(B.accept('bat-hunt'), true); B.onKill('bat'); B.onKill('bat');
  Save.newGame(); // starts clean ...
  assert.equal(B.accept('bat-hunt'), true); B.onKill('bat'); B.onKill('bat'); // ... then earns the progress that gets saved
  assert.equal(Save.save(), true);
  assert.equal(Save.slotData(1).bounties.active.kills, 2);
  B.reset();
  assert.equal(Save.load(1), true);
  assert.equal(B.state().active.id, 'bat-hunt');
  assert.equal(B.state().active.kills, 2);
});

test('save_game.js works with CC.Bounties undefined (new game, save, load)', () => {
  const { CC, Save } = boot({ bounties: false });
  assert.equal(CC.Bounties, undefined);
  assert.doesNotThrow(() => Save.newGame());
  assert.equal(Save.save(), true);
  assert.equal(Save.slotData(1).bounties, null);
  assert.equal(Save.load(1), true);
});
