import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot() {
  const sandbox = vm.createContext({ console, Date, Math }); sandbox.window = sandbox;
  for (const f of ['heroart_data.js', 'heroart.js']) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
  return sandbox.CC;
}
const CLASSES = ['swordsman', 'wizard', 'necromancer', 'thief'], DIRS = ['down', 'left', 'right', 'up'];

test('every class has its sheet atlas and its own frames for every direction', () => {
  const D = boot().HeroArtData;
  for (const cls of CLASSES) {
    assert.ok(existsSync(new URL('../assets/heroes/' + cls + '.png', import.meta.url)), cls + ' atlas');
    const set = D.classes[cls];
    for (const n of ['idle', 'walk', 'run', 'hurt']) for (const d of DIRS) assert.ok(set[n + '_' + d] && set[n + '_' + d].length >= 2, cls + ' has ' + n + '_' + d);
    assert.ok(set.death || set.death_down, cls + ' can die');
    for (const n in set) for (const f of set[n]) { assert.equal(f.length, 6); assert.ok(f[2] > 2 && f[3] > 2, cls + ' ' + n + ' frame size'); }
  }
  for (const d of DIRS) { assert.equal(D.classes.swordsman['slash_' + d].length, 4, 'blue slash ' + d); assert.equal(D.classes.swordsman['attack_' + d].length, 4, 'knight attack ' + d); }
  for (const d of ['left', 'right']) assert.equal(D.classes.thief['slash_' + d].length, 4, 'red slash ' + d);
});

test('the hero animation follows what the hero is doing and which way they face, never mirrored', () => {
  const A = boot().HeroArt;
  const p = { classId: 'thief', x: 100, y: 100, hp: 50, maxHp: 50, anim: 1, moving: false, atkAnim: 0, castFlash: 0, speed: 108 };
  let t = 10;
  assert.equal(A.pick(p, t).name, 'idle_down');
  p.moving = true; for (let i = 0; i < 8; i++) { p.x -= 2; A.pick(p, t += 0.016); } const L = A.pick(p, t); assert.equal(L.name, 'run_left', 'a fast hero runs'); assert.ok(!L.flip);
  for (let i = 0; i < 12; i++) { p.y -= 2; A.pick(p, t += 0.016); } assert.equal(A.pick(p, t).name, 'run_up', 'running away from the camera');
  p.moving = false; assert.equal(A.pick(p, t += 0.016).name, 'idle_up', 'and stands facing that way');
  p.aimX = 1; p.aimY = 0; p.atkAnim = 0.25; const a = A.pick(p, t += 0.016); assert.match(a.name, /^attack2?_right$/, 'a swing turns toward where it is aimed'); assert.equal(a.frame, 0);
  p.atkAnim = 0; p.hp = 0; assert.equal(A.pick(p, t += 0.016).name, 'death_right', 'the thief dies facing the way he was');
  const k = { classId: 'swordsman', x: 0, y: 0, hp: 9, maxHp: 9, anim: 2, moving: true, speed: 92 };
  for (let i = 0; i < 8; i++) { k.x += 2; A.pick(k, t += 0.016); }
  assert.equal(A.pick(k, t).name, 'walk_right', 'the knight walks on his own side frames');
  k.moving = false; assert.equal(A.pick(k, t += 0.016).name, 'idle_right', 'and stands facing the way he walked');
  k.aimX = 0; k.aimY = -1; k.atkAnim = 0.2; const up = A.pick(k, t += 0.016); assert.equal(up.name, 'attack_up'); assert.ok(!up.flip, 'never mirrored');
  k.atkAnim = 0; k.whirlT = 0.4; assert.match(A.pick(k, t += 1).name, /^skill_/);
});
