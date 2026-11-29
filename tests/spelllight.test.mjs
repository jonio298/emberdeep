import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function boot(ambient = '0,0,0,0') {
  const CC = { state: { map: { ambient } }, Classes: { projectiles: [] }, Enemies: { list: [], projectiles: [] } };
  runInNewContext(readFileSync(new URL('../spelllight.js', import.meta.url), 'utf8'), { CC, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) } });
  return CC;
}
function ctx() { // records the additive blits
  const drawn = [], stops = [];
  const c = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', drawn,
    getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }), setTransform() {}, save() {}, restore() {},
    createRadialGradient() { return { addColorStop(o, col) { stops.push([o, col]); } }; },
    drawImage(_s, x, y, w, h) { drawn.push({ x, y, w, h, a: c.globalAlpha, op: c.globalCompositeOperation }); }, fillRect() {}
  };
  return c;
}

test('every projectile gives off light in its own colour; a PERFECT shot glows a big gold', () => {
  const CC = boot(), SL = CC.SpellLight;
  CC.Classes.projectiles.push({ x: 50, y: 40, life: 1, r: 4, col: '#52ceff' }, { x: 80, y: 40, life: 1, r: 6, col: '#ffd34a', perfect: true }, { x: 90, y: 90, life: 0, r: 4, col: '#fff' });
  const c = ctx(); SL.draw(c, { x: 0, y: 0 });
  assert.equal(c.drawn.length, 2, 'two live shots, the spent one gives none'); const ws = c.drawn.map(d => d.w).sort((a, b) => a - b); assert.ok(ws[1] > ws[0] * 1.2, 'the perfect shot glows bigger'); assert.equal(c.drawn[0].op, 'lighter', 'light adds');
});

test('light shows by day but stronger in the dark', () => {
  const draw = amb => { const CC = boot(amb); CC.Classes.projectiles.push({ x: 5, y: 5, life: 1, r: 4, col: '#ff8a3c' }); const c = ctx(); CC.SpellLight.draw(c, { x: 0, y: 0 }); return c.drawn[0].a; };
  const day = draw('0,0,0,0'), night = draw('10,10,30,0.7'); assert.ok(day > 0.1, 'a faint glow by day'); assert.ok(night > day * 2, 'much brighter at night');
});

test('glows a spell draws are captured as coloured lights (through the transform), and shadows / tiny or screen-wide gradients are not', () => {
  const CC = boot(), SL = CC.SpellLight, c = ctx();
  SL.begin(c);
  let g = c.createRadialGradient(5, 5, 0, 5, 5, 20); g.addColorStop(0, 'rgba(255,40,70,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  g = c.createRadialGradient(0, 0, 0, 0, 0, 20); g.addColorStop(0, 'rgba(0,0,0,0.8)'); // a shadow
  g = c.createRadialGradient(0, 0, 0, 0, 0, 3); g.addColorStop(0, '#9aff7a'); // too small
  g = c.createRadialGradient(0, 0, 0, 0, 0, 900); g.addColorStop(0, '#9aff7a'); // a screen-wide wash
  g = c.createRadialGradient(1, 1, 0, 1, 1, 12); g.addColorStop(0, '#9aff7a');
  SL.end(c);
  const l = SL.lights().shots; assert.equal(l.length, 2); assert.equal(l[0].c, '255,32,64', 'colours snap to 8 levels a channel'); assert.equal(l[0].x, 5 * 2 + 10); assert.ok(Math.abs(l[0].r - 20 * 2 * SL.TUNE.scale * 1.2) < 1e-9, 'positioned through the canvas transform');
  assert.equal(l[1].c, '160,255,128');
  SL.draw(c, { x: 0, y: 0 }); assert.equal(SL.lights().shots.length, 0, 'the frame list is consumed');
});

test('burning monsters and enemy shots glow too, and a hidden or dead one does not', () => {
  const CC = boot(), c = ctx();
  CC.Enemies.list.push({ x: 1, y: 1, burn: 2 }, { x: 2, y: 2, burn: 2, dead: true }, { x: 3, y: 3, burn: 2, hidden: true }); CC.Enemies.projectiles.push({ x: 9, y: 9, col: '#b06aff', r: 4 });
  CC.SpellLight.draw(c, { x: 0, y: 0 }); assert.equal(c.drawn.length, 2);
});

test('a spell-heavy screen never paints more than a few pools, merges stacked ones and skips off-screen ones', () => {
  const CC = boot(), c = ctx(); c.canvas = { width: 800, height: 600 };
  for (let i = 0; i < 60; i++) CC.SpellLight.add(40 + i * 12, 40 + (i % 5) * 80, 40, '#ff8a3c', 0.4);
  for (let i = 0; i < 10; i++) CC.SpellLight.add(100, 100, 40, '#ff8a3c', 0.4); // ten stacked on one spot
  CC.SpellLight.add(5000, 5000, 40, '#ff8a3c', 0.4); // far off screen
  CC.SpellLight.draw(c, { x: 0, y: 0 }); assert.ok(c.drawn.length <= CC.SpellLight.TUNE.draw, 'capped: ' + c.drawn.length);
  assert.ok(c.drawn.every(d => d.x + d.w > 0 && d.x < 800 * 1.0 + 200), 'nothing off screen');
});
