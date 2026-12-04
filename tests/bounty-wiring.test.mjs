import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('index.html'), main = read('main.js'), bounties = read('bounties.js'), enemies = read('enemies.js');

/* Each check takes the text it inspects and throws when the wiring is wrong, so the mutation tests below can run the very same
 * check on a damaged in-memory copy of the text (the source files are never touched). */

function scriptList(text) { return [...text.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]); }

function checkLoadOrder(text) {
  const list = scriptList(text), at = name => list.indexOf(name);
  for (const name of ['save_game.js', 'egg_quest.js', 'bounties.js', 'bulletin_board.js', 'main.js']) assert.ok(at(name) >= 0, name + ' is loaded by index.html');
  assert.equal(new Set(list).size, list.length, 'no script tag is duplicated: ' + list.filter((s, i) => list.indexOf(s) !== i).join(', '));
  assert.ok(at('bounties.js') > at('save_game.js') && at('bounties.js') > at('egg_quest.js'), 'bounties.js loads after save_game.js and egg_quest.js');
  assert.ok(at('bulletin_board.js') > at('bounties.js') || at('bulletin_board.js') > at('save_game.js'), 'bulletin_board.js loads after save_game.js');
  assert.ok(at('bounties.js') < at('main.js') && at('bulletin_board.js') < at('main.js'), 'both load before main.js');
}

// a line of main.js that contains `needle` must also contain `token` (the guard that routes it through the board)
function lineHas(text, needle, token) {
  const lines = text.split(/\r?\n/).filter(l => l.includes(needle));
  assert.ok(lines.length > 0, 'main.js has a line with ' + needle);
  assert.ok(lines.some(l => l.includes(token)), 'the line with ' + needle + ' also has ' + token);
}

function checkBoardRouting(text) {
  assert.match(text, /function boardOpen\(\)\s*\{[^}]*CC\.BulletinBoard[^}]*isOpen/, 'main.js defines boardOpen() on CC.BulletinBoard.isOpen');
  lineHas(text, 'CC.BulletinBoard.handleKey(', 'boardOpen()');   // keys
  lineHas(text, 'CC.BulletinBoard.wheel(', 'boardOpen()');       // wheel
  lineHas(text, 'CC.BulletinBoard.close()', 'boardOpen()');      // back / Escape on the phone
  lineHas(text, 'CC.BulletinBoard.draw(', 'boardOpen()');        // drawn over the town
  lineHas(text, 'pending[name] = true', '!boardOpen()');         // attack / action presses are ignored while it is up
  lineHas(text, 'var campOpen', 'boardOpen()');                  // the world holds still like the camp menu
  lineHas(text, 'paused || uiOpen() || shopOpen()', 'boardOpen()');
  lineHas(text, 'return !!(uiOpen() || shopOpen()', 'boardOpen()');
  lineHas(text, 'drawControls()', '!boardOpen()');               // the joystick hides behind it
}

function checkKillHook(text) {
  const start = text.indexOf('CC.addKill = function'); assert.ok(start >= 0, 'CC.addKill is defined');
  const body = text.slice(start, text.indexOf('\n  };', start) + 5);
  assert.match(body, /if \(enemy && enemy\.type && CC\.Bounties && CC\.Bounties\.onKill\)/, 'only an enemy with a type, and only when CC.Bounties exists');
  assert.match(body, /CC\.Bounties\.onKill\(enemy\.type\)/, 'the kill passes the enemy type');
  assert.match(body, /try\s*\{[^}]*CC\.Bounties\.onKill[^}]*\}\s*catch/, 'a throwing bounty never breaks a kill');
}

function bountyTargets(text) { return [...new Set([...text.matchAll(/targets:\s*\[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])))]; }
function enemyTypes(text) { return new Set([...text.matchAll(/^\s{4}([a-z]+):\s*\{/gm)].map(m => m[1])); }
function checkTargets(bountyText, enemyText) {
  const targets = bountyTargets(bountyText), types = enemyTypes(enemyText);
  assert.ok(targets.length >= 4, 'bounties.js names target types (found ' + targets.length + ')');
  for (const t of targets) assert.ok(types.has(t), 'enemies.js has an enemy type "' + t + '"');
}

test('index.html loads bounties.js and bulletin_board.js after save_game.js and egg_quest.js, before main.js, with no duplicates', () => checkLoadOrder(html));
test('main.js routes keys, wheel, back, draw, attack gating and pause through boardOpen()', () => checkBoardRouting(main));
test('CC.addKill credits CC.Bounties.onKill only for an enemy with a type, guarded', () => checkKillHook(main));
test('every enemy type a bounty targets exists in enemies.js', () => checkTargets(bounties, enemies));

/* the checks must really bite: damage an in-memory copy of the text and expect the same check to throw */
test('mutation: removing either script tag, or moving one after main.js, fails the load-order check', () => {
  for (const name of ['bounties.js', 'bulletin_board.js']) {
    const tag = `<script src="${name}"></script>`; assert.ok(html.includes(tag), 'the source has the tag ' + name);
    assert.throws(() => checkLoadOrder(html.replace(tag, '')), undefined, 'removed ' + name);
    assert.throws(() => checkLoadOrder(html.replace(tag, '').replace('<script src="main.js"></script>', '<script src="main.js"></script>\n' + tag)), undefined, name + ' after main.js');
    assert.throws(() => checkLoadOrder(html.replace('<script src="main.js"></script>', tag + '\n<script src="main.js"></script>')), undefined, 'duplicated ' + name);
  }
  assert.throws(() => checkLoadOrder(html.replace('<script src="bounties.js"></script>', '').replace('<script src="save_game.js"></script>', '<script src="save_game.js"></script>\n<script src="bounties.js"></script>').replace('<script src="egg_quest.js"></script>', '')), undefined, 'egg_quest.js missing');
});

test('mutation: dropping boardOpen() from the key, wheel, back, draw, attack or pause paths fails the routing check', () => {
  const cut = (needle, token) => main.split(/\r?\n/).map(l => l.includes(needle) ? l.split(token).join(token === '!boardOpen()' ? '' : 'false') : l).join('\n');
  const damaged = [['CC.BulletinBoard.handleKey(', 'boardOpen()'], ['CC.BulletinBoard.wheel(', 'boardOpen()'], ['CC.BulletinBoard.close()', 'boardOpen()'], ['CC.BulletinBoard.draw(', 'boardOpen()'],
    ['pending[name] = true', '!boardOpen()'], ['var campOpen', 'boardOpen()'], ['paused || uiOpen() || shopOpen()', 'boardOpen()'], ['return !!(uiOpen() || shopOpen()', 'boardOpen()'], ['drawControls()', '!boardOpen()']];
  for (const [needle, token] of damaged) { const text = cut(needle, token); assert.notEqual(text, main, 'mutation changed the text for ' + needle); assert.throws(() => checkBoardRouting(text), undefined, 'dropped from ' + needle); }
});

test('mutation: an unguarded or typeless kill hook fails the kill-hook check, and an unknown target type fails the target check', () => {
  assert.throws(() => checkKillHook(main.replace('enemy && enemy.type && CC.Bounties && CC.Bounties.onKill', 'CC.Bounties.onKill')), undefined, 'guard removed');
  assert.throws(() => checkKillHook(main.replace('CC.Bounties.onKill(enemy.type)', 'CC.Bounties.onKill()')), undefined, 'type not passed');
  assert.throws(() => checkTargets(bounties.replace("targets:['bat']", "targets:['dragonfly']"), enemies), undefined, 'unknown target type');
});
