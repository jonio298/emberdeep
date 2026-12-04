import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

function boot() {
  const values = new Map();
  const sandbox = vm.createContext({ console, Date, Math, JSON, Object, Array, Number, String, isFinite,
    localStorage: { getItem: k => values.has(k) ? values.get(k) : null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) } });
  sandbox.window = sandbox;
  for (const f of ['dungeon.js', 'realm.js', 'town.js', 'town_interiors.js', 'save_game.js', 'bounties.js', 'bulletin_board.js']) vm.runInContext(read(f), sandbox, { filename: f });
  const CC = sandbox.CC, Town = CC.Town; Town.load();
  CC.state = { mode: 'town', area: 'town', bridgeDown: false, gold: 10, kills: 0, player: { x: 1040, y: 840, r: 8, hp: 100, maxHp: 100, level: 10, xp: 0 } }; CC.Dungeon = Town.map;
  return { CC, Town };
}

// a canvas that does nothing but remember the text it was asked to draw
function fakeCanvas(said) {
  const gradient = { addColorStop() {} };
  return new Proxy({}, { get: (t, k) => k === 'measureText' ? (s => ({ width: String(s).length * 6 })) : /^create/.test(String(k)) ? (() => gradient) : k === 'fillText' ? (s => said.push(String(s))) : (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}
function paint(CC) { // draws the open board once and returns the registered hit areas (in draw order) and every string it painted
  const hits = [], said = [];
  CC.BulletinBoard.draw(fakeCanvas(said), 800, 600, (x, y, w, h, cb) => hits.push({ x, y, w, h, cb }));
  return { hits, said, buttons: hits.filter(h => h.w === 92), close: hits.find(h => h.w === 42) }; // row buttons are 92 wide, the close button's hit area 42
}

test('bounty board flow: F beside the notice board, accept, kill, claim once, Esc', async () => {
  const { CC, Town } = boot(), B = CC.Bounties, BB = CC.BulletinBoard;
  const bounty = B.list().find(b => b.id === 'bat-hunt');

  // 1. F beside the board opens it
  assert.equal(BB.isOpen(), false);
  Town.dialog = null; Town.interact();
  assert.equal(BB.isOpen(), true, 'Town.interact opened the bounty board');

  // the tap that opened the board does nothing in it
  let p = paint(CC); assert.ok(p.buttons.length >= 1, 'the board draws action buttons');
  assert.ok(p.said.includes('Accept'), 'the first bounty offers Accept');
  p.buttons[0].cb(); assert.equal(B.state().active, null, 'a tap right after opening is ignored');
  await wait(260);

  // 2. Accept starts the bounty
  p = paint(CC); p.buttons[0].cb();
  assert.equal(B.state().active.id, bounty.id, 'Accept started the first bounty');
  p = paint(CC); assert.ok(p.said.includes('Abandon'), 'the active bounty now offers Abandon');

  // 3. the kills fill it (other enemy types do not)
  assert.equal(B.onKill('slime'), false); assert.equal(B.state().active.kills, 0);
  for (let i = 0; i < bounty.count - 1; i++) assert.equal(B.onKill(bounty.targets[0]), false);
  assert.equal(B.state().active.complete, false);
  assert.equal(B.onKill(bounty.targets[0]), true, 'the last kill completes it');
  p = paint(CC); assert.ok(p.said.includes('Claim'), 'a finished bounty offers Claim');

  // 4. Claim grants the reward exactly once
  p.buttons[0].cb();
  assert.equal(CC.state.gold, 10 + bounty.gold, 'gold reward granted');
  assert.equal(CC.state.player.xp, bounty.xp, 'xp reward granted');
  assert.equal(B.state().active, null);
  p = paint(CC); assert.ok(!p.said.includes('Claim'), 'no Claim button is left after claiming');
  assert.ok(p.said.includes('Accept'), 'bounties are repeatable: the board offers Accept again');
  assert.equal(B.claim(bounty.id).ok, false, 'a second claim is refused');
  p.buttons.forEach(b => b.cb()); // every remaining button is an Accept: none of them can pay out again
  assert.equal(CC.state.gold, 10 + bounty.gold, 'no extra gold from repeat presses');

  // 5. Esc closes the board
  assert.equal(BB.handleKey('Escape'), true);
  assert.equal(BB.isOpen(), false);
});

test('bounty board flow: the close button closes it and F away from the board does not open it', async () => {
  const { CC, Town } = boot(), BB = CC.BulletinBoard;
  Object.assign(CC.state.player, { x: 873, y: 775 }); Town.dialog = null; Town.interact();
  assert.equal(BB.isOpen(), false, 'F at the town entrance does not open the board');
  Object.assign(CC.state.player, { x: 1040, y: 840 }); Town.interact();
  assert.equal(BB.isOpen(), true);
  await wait(260);
  paint(CC).close.cb();
  assert.equal(BB.isOpen(), false, 'the close button closes the board');
});
