import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import server from '../api/ws.js';
import '../p2p.js';

function client(url) {
  const socket = new WebSocket(url), inbox = [];
  socket.on('message', data => {
    try { inbox.push(JSON.parse(data.toString())); } catch {}
  });
  const send = message => socket.send(JSON.stringify(message));
  const next = async (type, timeout = 3000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const i = inbox.findIndex(message => message.type === type);
      if (i !== -1) return inbox.splice(i, 1)[0];
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Timeout waiting for ' + type);
  };
  return {socket, send, next};
}

test('two players can create/join a room, chat, sync combat and trade', async () => {
  // The test runs in single-instance development mode, without REDIS_URL.
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'ws://127.0.0.1:' + server.address().port + '/api/ws';
  const host = client(url), guest = client(url), stranger = client(url);
  try {
    await Promise.all([once(host.socket, 'open'), once(guest.socket, 'open'), once(stranger.socket, 'open')]);
    host.send({type:'create',name:'Host',hero:'wizard',private:false});
    const welcome = await host.next('welcome');
    assert.equal(welcome.role,'host');
    assert.match(welcome.code,/^[A-F0-9]{6}$/);

    guest.send({type:'join',name:'Guest',hero:'thief',code:welcome.code});
    const join = await guest.next('welcome');
    assert.equal(join.room.players,2);

    host.send({type:'chat',text:'hello'});
    assert.equal((await guest.next('chat')).text,'hello');

    host.send({type:'scene',scene:{area:'cave',floor:1,seed:13579}});
    assert.equal((await guest.next('scene')).scene.seed,13579);

    host.send({type:'snapshot',snapshot:{enemies:[{id:10,x:10,y:10,hp:99}],drops:[]}});
    assert.equal((await guest.next('snapshot')).snapshot.enemies[0].hp,99);

    guest.send({type:'position',player:{x:12,y:13,hp:30,maxHp:30,classId:'thief'}});
    assert.equal((await host.next('position')).player.x,12);

    guest.send({type:'hit',id:10,damage:12,kind:'slash'});
    assert.equal((await host.next('hit')).damage,12);

    host.send({type:'kill',xp:30});
    assert.equal((await guest.next('kill')).xp,30);

    host.send({type:'trade_offer',item:{mpTradeId:'x1',name:'Sword',slot:'weapon'}});
    const offer = await guest.next('trade_offer');
    guest.send({type:'trade_accept',id:offer.id});
    assert.equal((await host.next('trade_commit')).id,offer.id);

    stranger.send({type:'join',name:'Stranger',hero:'wizard',code:welcome.code});
    assert.match((await stranger.next('error')).message,/full/i);
  } finally {
    for (const peer of [host,guest,stranger]) peer.socket.terminate();
    await new Promise(resolve=>server.close(resolve));
  }
});

const runId = 'survival-test';
const scene = { area: 'plains', seed: 13579, floor: 1, runId };
const wave = {
  full: 1,
  enemies: Array.from({ length: 290 }, (_, id) => ({ id, type: 'direwolf', hp: 100 })),
  progress: { id: runId, mode: 'plains', seconds: 45, kills: 8 }
};
const hitBatch = {
  type: 'hit_batch', runId,
  hits: Array.from({ length: 80 }, (_, id) => ({ id, damage: 800, kind: 'frost' }))
};
const spell = {
  type: 'fx', k: 'sv', runId,
  d: { NecromancerSpells: { siphons: [{ player: { x: 10, y: 10 }, primary: { x: 20, y: 20 }, branches: [{ x: 25, y: 25 }] }] } }
};
const pickupBatch = {
  type: 'pickup_batch', runId,
  grants: [{ id: 'loot-1', reward: { kind: 'gold', amount: 45 } }, { id: 'loot-2', reward: { kind: 'potion' } }]
};

test('Survival WebSocket rooms relay dense waves, batched spell hits and nested spell art', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'ws://127.0.0.1:' + server.address().port + '/api/ws';
  const host = client(url), guest = client(url);
  try {
    await Promise.all([once(host.socket, 'open'), once(guest.socket, 'open')]);
    host.send({ type: 'create', mode: 'plains', name: 'Host', hero: 'wizard' });
    const welcome = await host.next('welcome');
    assert.equal(welcome.room.mode, 'plains');
    host.send({ type: 'scene', scene });
    await host.next('scene');
    host.send({ type: 'snapshot', snapshot: wave });
    await host.next('snapshot');
    host.send({ type: 'snapshot', snapshot: { d: 1, enemies: [], progress: wave.progress } });
    await host.next('snapshot');
    guest.send({ type: 'join', name: 'Guest', hero: 'necromancer', code: welcome.code });
    const join = await guest.next('welcome');
    assert.deepEqual(join.scene, scene);
    assert.equal(join.snapshot.enemies.length, 290);
    guest.send(hitBatch);
    assert.deepEqual(await host.next('hit_batch'), hitBatch);
    guest.send(spell);
    assert.deepEqual((await host.next('fx')).d, spell.d);
    host.send(pickupBatch);
    assert.deepEqual(await guest.next('pickup_batch'), pickupBatch);
  } finally {
    host.socket.terminate();
    guest.socket.terminate();
    await new Promise(resolve => server.close(resolve));
  }
});

test('Direct Survival rooms preserve the full snapshot for a joining or resuming guest', () => {
  const hub = new globalThis.CC.P2P.Hub();
  hub.code = 'A12345';
  const host = [], guest = [];
  hub.attach('host', text => host.push(JSON.parse(text)));
  hub.attach('guest', text => guest.push(JSON.parse(text)));
  const send = (role, data) => hub.handle(role, JSON.stringify(data));
  send('host', { type: 'create', mode: 'plains', name: 'Host', hero: 'wizard' });
  send('host', { type: 'scene', scene });
  send('host', { type: 'snapshot', snapshot: wave });
  send('host', { type: 'snapshot', snapshot: { d: 1, enemies: [], progress: wave.progress } });
  send('guest', { type: 'join', code: hub.code, name: 'Guest', hero: 'necromancer' });
  const joined = guest.find(message => message.type === 'welcome');
  assert.equal(joined.room.mode, 'plains');
  assert.deepEqual(joined.scene, scene);
  assert.deepEqual(joined.snapshot, wave);
  send('guest', hitBatch);
  assert.deepEqual(host.at(-1), hitBatch);
  send('guest', spell);
  assert.deepEqual(host.at(-1).d, spell.d);
  send('host', pickupBatch);
  assert.deepEqual(guest.at(-1), pickupBatch);
  hub.guestDropped();
  const ended = { ...wave, enemies: [], reason: 'retire' };
  send('host', { type: 'snapshot', snapshot: ended });
  hub.attach('guest', text => guest.push(JSON.parse(text)));
  send('guest', { type: 'resume', code: hub.code, token: joined.token });
  assert.deepEqual(guest.filter(message => message.type === 'welcome').at(-1).snapshot, ended);
});
