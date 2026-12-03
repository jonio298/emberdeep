import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot() {
  const sandbox = vm.createContext({ console, Date, Math }); sandbox.window = sandbox;
  for (const f of ['heroart_data.js', 'heroart.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
  return sandbox.CC;
}
const CLASSES = ['swordsman', 'wizard', 'necromancer', 'thief'];

test('every class has its sheet atlas and the animations the game asks for', () => {
  const D = boot().HeroArtData;
  for (const cls of CLASSES) {
    assert.ok(existsSync(new URL('../assets/heroes/' + cls + '.png', import.meta.url)), cls + ' atlas');
    const set = D.classes[cls];
    for (const n of ['idle', 'walk', 'attack', 'cast', 'hurt', 'death', 'up', 'down']) assert.ok(set[n] && set[n].length, cls + ' has ' + n);
    for (const n in set) for (const f of set[n]) { assert.equal(f.length, 6); assert.ok(f[2] > 4 && f[3] > 4, cls + ' ' + n + ' frame size'); assert.ok(f[5] > f[3] * 0.5 && f[5] <= f[3] + 1, cls + ' ' + n + ' feet near the bottom'); }
  }
});

test('the hero animation follows what the hero is doing', () => {
  const A = boot().HeroArt;
  const p = { classId: 'swordsman', x: 100, y: 100, hp: 50, maxHp: 50, anim: 1, moving: false, atkAnim: 0, castFlash: 0, speed: 92 };
  let t = 10;
  assert.equal(A.pick(p, t).name, 'idle');
  p.moving = true; for (let i = 0; i < 8; i++) { p.x += 2; A.pick(p, t += 0.016); } assert.equal(A.pick(p, t).name, 'walk', 'walking sideways');
  for (let i = 0; i < 12; i++) { p.y -= 2; A.pick(p, t += 0.016); } assert.equal(A.pick(p, t).name, 'up', 'walking away from the camera');
  p.moving = false; p.atkAnim = 0.25; const a = A.pick(p, t += 0.016); assert.ok(a.name === 'attack' || a.name === 'attack2'); assert.equal(a.frame, 0, 'a swing starts at its first frame');
  p.atkAnim = 0.1; assert.equal(A.pick(p, t += 0.1).name, a.name, 'and plays on as the swing timer runs down');
  p.atkAnim = 0; A.pick(p, t += 1); p.castFlash = 0.3; assert.equal(A.pick(p, t += 0.016).name, 'cast');
  p.castFlash = 0; p.whirlT = 0.5; assert.equal(A.pick(p, t += 1).name, 'spin'); p.whirlT = 0;
  p.hp = 0; assert.equal(A.pick(p, t += 0.016).name, 'death'); const last = A.pick(p, t += 5); assert.equal(last.frame, 6, 'death ends on its last frame and stays there');
});
