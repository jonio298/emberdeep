import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot(withPaint) {
  const sandbox = vm.createContext({ console, Date, Math }); sandbox.window = sandbox;
  for (const f of ['dungeon.js', 'realm.js', 'town.js', 'town_interiors.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
  const CC = sandbox.CC, Town = CC.Town; Town.load();
  const saved = new URL('../assets/town/town_layout.json', import.meta.url); if (withPaint && existsSync(saved)) Town.applyLayout(JSON.parse(readFileSync(saved, 'utf8')));
  CC.state = { mode: 'town', area: 'town', bridgeDown: false, player: { x: 0, y: 0, r: 8, hp: 100, maxHp: 100 } }; CC.Dungeon = Town.map;
  return { CC, Town };
}
const BESIDE = { x: 1040, y: 840 }; // just left of the notice board (solid rect x 1062-1184, y 788-890)
const FAR = { x: 873, y: 775 };     // the town entrance, well away from the board

function drawPrompt(CC, Town) { // collect everything the town panel writes while the hero stands where they are
  const said = [], ctx = new Proxy({}, { get: (t, k) => k === 'measureText' ? (s => ({ width: String(s).length * 6 })) : k === 'fillText' ? ((s) => said.push(String(s))) : (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  Town.hintT = 0; Town.drawPanel(ctx, 800, 600, () => {}); return said;
}

for (const withPaint of [false, true]) {
  test('notice board: F beside the board opens the bounty board once' + (withPaint ? ' (painted layout)' : ''), () => {
    const { CC, Town } = boot(withPaint); const p = CC.state.player;
    Object.assign(p, BESIDE);
    assert.equal(Town.walkAt(p.x, p.y), true, 'the spot beside the board is walkable');
    assert.equal(Town.atBoard(p), true, 'and in range of the board');
    assert.equal(Town.nearAction(p), true, 'the shell shows the ACTION prompt');
    assert.ok(drawPrompt(CC, Town).includes('Read the notice board [F]'), 'the prompt is drawn');
    let opened = 0; CC.BulletinBoard = { open() { opened++; } };
    Town.dialog = null; Town.interact();
    assert.equal(opened, 1, 'CC.BulletinBoard.open was called exactly once');
    assert.equal(Town.dialog, null, 'no dialog opened instead');
  });

  test('notice board: no prompt and no open out of range' + (withPaint ? ' (painted layout)' : ''), () => {
    const { CC, Town } = boot(withPaint); const p = CC.state.player;
    Object.assign(p, FAR);
    assert.equal(Town.atBoard(p), false);
    assert.equal(drawPrompt(CC, Town).includes('Read the notice board [F]'), false, 'no prompt away from the board');
    let opened = 0; CC.BulletinBoard = { open() { opened++; } };
    Town.dialog = null; Town.interact();
    assert.equal(opened, 0, 'F elsewhere does not open the board');
  });
}

test('notice board: nothing breaks when CC.BulletinBoard is undefined', () => {
  const { CC, Town } = boot(false); const p = CC.state.player; Object.assign(p, BESIDE);
  assert.equal(CC.BulletinBoard, undefined);
  assert.doesNotThrow(() => Town.interact());
  assert.match(Town.note.text, /notice board/i, 'a short note instead of a crash');
  assert.doesNotThrow(() => drawPrompt(CC, Town));
});
