import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function boot({ bounties = true } = {}) {
  const sandbox = vm.createContext({ console, Date, Math, JSON, Object, Array, Number, String, isFinite }); sandbox.window = sandbox;
  const CC = sandbox.CC = { state: { mode: 'town', area: 'town', player: { x: 0, y: 0 } } };
  CC.EggQuest = { stage: () => 'unstarted', tunnelUnlocked: () => false, journal: 0, drawJournal() { CC.EggQuest.journal++; } };
  const rows = [{ id: 'bat-hunt', title: 'Quiet the Caves', text: 'Thin the bat swarms near the old road.', target: 'bat', count: 6, progress: 0, active: false, complete: false, gold: 35, xp: 20 },
    { id: 'slime-cleanup', title: 'Green Slime', text: 'Clear the ooze.', target: 'slime', count: 5, progress: 0, active: false, complete: false, gold: 45, xp: 28 }];
  let active = null;
  if (bounties) CC.Bounties = { state: () => ({ active: active && { id: active }, claimed: [] }), list: () => rows.map(r => ({ ...r, active: r.id === active, progress: r.id === active ? r.progress : 0 })) };
  vm.runInContext(readFileSync(new URL('../questnav.js', import.meta.url), 'utf8'), sandbox, { filename: 'questnav.js' });
  return { CC, QN: CC.QuestNav, rows, accept: id => { active = id; }, clear: () => { active = null; } };
}
function paint(QN) { // draws the Quests tab as the shell would, returns what was written
  const said = [], c = new Proxy({}, { get: (t, k) => k === 'measureText' ? (s => ({ width: String(s).length * 6 })) : k === 'fillText' ? (s => said.push(String(s))) : (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  QN.QuestLog.draw(c, 0, 0, 600, 400, () => {}); return said;
}
const names = QN => Array.from(QN.questList(), q => q.name); // plain host-realm array, so deepEqual compares values only

test('quests log: an active bounty appears with its title and n / N progress, updates, and disappears', () => {
  const { QN, rows, accept, clear } = boot();
  assert.deepEqual(names(QN), ['The Unhatched'], 'no bounty, no entry');
  accept('bat-hunt');
  assert.deepEqual(names(QN), ['The Unhatched', 'Bounty']);
  QN.QuestLog.select('bounty');
  let said = paint(QN);
  assert.ok(said.includes('QUIET THE CAVES'), 'the title is shown');
  assert.ok(said.includes('0 / 6 bat'), 'progress is shown as n / N target');
  assert.ok(said.includes('Reward: 35 gold, 20 xp'));
  assert.ok(!said.includes('Claim at the notice board'), 'not yet complete');
  rows[0].progress = 4; said = paint(QN);
  assert.ok(said.includes('4 / 6 bat'), 'the entry updates with progress');
  rows[0].progress = 6; rows[0].complete = true; said = paint(QN);
  assert.ok(said.includes('6 / 6 bat'));
  assert.ok(said.includes('Claim at the notice board'), 'a finished bounty says where to claim it');
  assert.equal(QN.questList().find(q => q.id === 'bounty').done, true);
  clear();
  assert.deepEqual(names(QN), ['The Unhatched'], 'the entry disappears when the bounty is claimed or abandoned');
  assert.doesNotThrow(() => paint(QN), 'a selected bounty that is gone does not break the log');
});

test('quests log: nothing shown and nothing thrown when CC.Bounties is undefined or throws', () => {
  const { CC, QN } = boot({ bounties: false });
  assert.equal(CC.Bounties, undefined);
  assert.deepEqual(names(QN), ['The Unhatched']);
  assert.doesNotThrow(() => paint(QN));
  CC.Bounties = { state() { throw new Error('boom'); }, list() { throw new Error('boom'); } };
  assert.deepEqual(names(QN), ['The Unhatched']);
  assert.doesNotThrow(() => paint(QN));
  QN.QuestLog.select('bounty'); assert.doesNotThrow(() => paint(QN));
});

test('quests log: the Egg Quest entry and its journal are unchanged', () => {
  const { CC, QN, accept } = boot();
  accept('bat-hunt');
  const first = QN.questList()[0];
  assert.deepEqual({ id: first.id, name: first.name, color: first.color, done: first.done }, { id: 'unhatched', name: 'The Unhatched', color: '#ffd24a', done: false });
  QN.QuestLog.select('unhatched'); paint(QN);
  assert.equal(CC.EggQuest.journal, 1, 'the Egg Quest journal is still drawn by CC.EggQuest.drawJournal');
  QN.QuestLog.select('bounty'); paint(QN);
  assert.equal(CC.EggQuest.journal, 1, 'and only for the Egg Quest');
});
