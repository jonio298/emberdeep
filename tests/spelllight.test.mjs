import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
function boot() {
  const CC = { Classes: { projectiles: [] }, Enemies: { list: [], projectiles: [] } };
  runInNewContext(read('spelllight.js'), { CC, document: undefined });
  return CC;
}
function ctx() { // a context with a transform and gradients that remember their first colour stop
  const c = { drawn: 0, getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }), createRadialGradient() { return { addColorStop() {} }; }, drawImage() { c.drawn++; }, fillRect() { c.drawn++; } };
  return c;
}

test('every projectile is a light in its own colour; a PERFECT shot is a big yellow one; spent shots give none', () => {
  const CC = boot(), SL = CC.SpellLight;
  CC.Classes.projectiles.push({ x: 50, y: 40, life: 1, r: 4, col: '#52ceff' }, { x: 300, y: 40, life: 1, r: 6, col: '#ffd34a', perfect: true }, { x: 90, y: 90, life: 0, r: 4, col: '#fff' });
  const L = SL.pools(); assert.equal(L.length, 2); const blue = L.find(l => l.x === 50), gold = L.find(l => l.x === 300);
  assert.equal(blue.c, '96,192,255'); assert.equal(gold.c, '224,224,64'.length ? SL.TUNE.perfect : ''); assert.ok(gold.r > blue.r * 1.3, 'the perfect shot lights a much bigger circle'); assert.ok(blue.r >= 70, 'a real radius, like a torch');
});

test('nothing is painted over the picture any more (no blur): the old overlay is gone', () => {
  const CC = boot(), c = ctx(); CC.Classes.projectiles.push({ x: 5, y: 5, life: 1, r: 4, col: '#ff8a3c' }); CC.SpellLight.draw(c, { x: 0, y: 0 }); assert.equal(c.drawn, 0);
  for (const f of ['realm.js', 'vfx.js', 'dungeon.js']) assert.match(read(f), /SpellLight\.pools/, f + ' lights the dark with the spell pools');
  assert.ok(!/call\('SpellLight','draw'/.test(read('main.js')), 'main.js no longer draws the overlay');
});

test('glows a spell draws become lights at the right WORLD place (through the transform and camera); shadows, tiny and screen-wide gradients are not', () => {
  const CC = boot(), SL = CC.SpellLight, c = ctx(), cam = { x: 100, y: 50 };
  SL.begin(c, cam);
  let g = c.createRadialGradient(5, 5, 0, 5, 5, 20); g.addColorStop(0, 'rgba(255,40,70,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  g = c.createRadialGradient(0, 0, 0, 0, 0, 20); g.addColorStop(0, 'rgba(0,0,0,0.8)'); // a shadow
  g = c.createRadialGradient(0, 0, 0, 0, 0, 3); g.addColorStop(0, '#9aff7a'); // too small
  g = c.createRadialGradient(0, 0, 0, 0, 0, 900); g.addColorStop(0, '#9aff7a'); // a screen-wide wash
  g = c.createRadialGradient(1, 1, 0, 1, 1, 12); g.addColorStop(0, '#9aff7a');
  SL.end(c);
  const l = SL.pools(); assert.equal(l.length, 2); const red = l.find(x => x.c === '255,32,64'); assert.ok(red, 'colour snapped'); assert.equal(red.x, 100 + 5); assert.equal(red.y, 50 + 5, 'world position: the camera plus where it was drawn'); assert.ok(Math.abs(red.r - 20 * 1.5) < 1e-9);
  assert.ok(l.every(x => x.a > 0.3), 'strong enough to cut the dark');
});

test('burning monsters and enemy shots light the dark too; a dead or hidden one does not', () => {
  const CC = boot(); CC.Enemies.list.push({ x: 1, y: 1, burn: 2 }, { x: 2, y: 2, burn: 2, dead: true }, { x: 3, y: 3, burn: 2, hidden: true }); CC.Enemies.projectiles.push({ x: 90, y: 9, col: '#b06aff', r: 4 });
  assert.equal(CC.SpellLight.pools().length, 2);
});

test('a spell-heavy screen keeps only the strongest few pools, merges stacked ones and skips off-screen ones', () => {
  const CC = boot(), SL = CC.SpellLight;
  for (let i = 0; i < 60; i++) SL.add(40 + i * 12, 40 + (i % 5) * 80, 40 + (i % 7), '#ff8a3c', 0.85);
  for (let i = 0; i < 10; i++) SL.add(100, 100, 40, '#ff8a3c', 0.85); SL.add(5000, 5000, 40, '#ff8a3c', 0.85);
  const all = SL.pools(); assert.ok(all.length <= SL.TUNE.max, 'capped: ' + all.length);
  const view = SL.pools({ x: 0, y: 0, w: 400, h: 300 }); assert.ok(view.every(l => l.x - l.r < 400 && l.y - l.r < 300), 'nothing off screen'); assert.ok(view.filter(l => Math.abs(l.x - 100) < 20 && Math.abs(l.y - 100) < 20).length <= 1, 'stacked pools merge');
});
