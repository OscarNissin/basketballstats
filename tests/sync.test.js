// Yhteiskirjauksen testit: kaksi laitetta (sync.js kahtena moduuli-instanssina) muistissa toimivaa palvelinta vasten, joka
// jäljittelee migraation funktioita (share_game, join_game, push_ops, pull_ops). Vain synteettistä dataa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ID_BLOCK, applyOp } from '../src/core/game.js';

const server = { games: new Map(), online: true };
globalThis.fetch = async (url, init) => {
  if (!server.online) throw new TypeError('offline');
  const name = String(url).split('/rpc/')[1], a = JSON.parse(init.body);
  const json = (status, body) => ({ ok: status === 200, status, json: async () => body });
  if (name === 'share_game') { const token = 'T' + server.games.size; server.games.set(token, { base: a.p_base, devices: 1, ops: [] }); return json(200, { token }); }
  const g = server.games.get(a.p_token);
  if (!g) return json(400, { message: 'err_not_found' });
  if (name === 'join_game') return json(200, { slot: g.devices++, base: structuredClone(g.base) });
  if (name === 'push_ops') { for (const p of a.p_ops) if (!g.ops.some(o => o.cid === p.cid)) g.ops.push({ n: g.ops.length + 1, ...structuredClone(p) }); return json(200, null); }
  if (name === 'pull_ops') return json(200, { ops: g.ops.filter(o => o.n > a.p_since).slice(0, 2), more: g.ops.filter(o => o.n > a.p_since).length > 2 });
};
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };

let instance = 0;
/** Uusi laite: oma moduuli-instanssi ja tyhjä muisti latauksen ajan. */
async function device() { store.clear(); return import('../src/app/sync.js?d' + instance++); }

const game = () => ({ v: 2, home: { name: 'TESTI Koti', players: [{ id: 'h1', num: '4', name: 'Aatu' }] },
  away: { name: 'TESTI Vieras', players: [{ id: 'a1', num: '5', name: 'Joona' }] }, period: 'Q1', events: [], seq: 1 });
const foul = (g, team, pid) => ({ op: 'add', ev: { id: g.seq, period: g.period, type: 'foul', team, pid } });

test('kaksi laitetta: samanaikaiset kirjaukset päätyvät samaan järjestykseen ilman id-törmäyksiä', async () => {
  const A = await device(), B = await device();
  const ga = game();
  await A.share(ga);
  const gb = await B.join(A.token());
  assert.equal(gb.seq, ID_BLOCK + 1);
  // Molemmat kirjaavat ennen kuin näkevät toistensa muutokset
  for (const [D, g, t] of [[A, ga, 'home'], [B, gb, 'away']]) for (let i = 0; i < 2; i++) {
    const op = foul(g, t, t[0] + '1');
    applyOp(g, op); D.record(op);
  }
  assert.equal(A.pendingCount(), 2);
  assert.equal(await A.tick(), null, 'vain omia muutoksia: näkymä ei muutu');
  assert.equal(A.pendingCount(), 0);
  const vb = await B.tick(), va = await A.tick();
  assert.deepEqual(vb.events.map(e => e.id), [1, 2, ID_BLOCK + 1, ID_BLOCK + 2]);
  assert.deepEqual(va.events, vb.events);
  assert.equal(va.seq, 3);
  assert.equal(vb.seq, ID_BLOCK + 3);
});

test('ilman yhteyttä muutokset jäävät jonoon ja lähtevät, kun yhteys palaa; virheellinen muutos ohitetaan', async () => {
  const A = await device(), B = await device();
  const ga = game();
  await A.share(ga);
  const gb = await B.join(A.token());
  server.online = false;
  const op = foul(gb, 'away', 'a1');
  B.record(op);
  assert.equal(await B.tick(), null);
  assert.equal(B.getStatus().state, 'offline');
  assert.equal(B.pendingCount(), 1);
  server.online = true;
  server.games.get(A.token()).ops.push({ n: 99, cid: 'x.1', op: { op: 'add', ev: { id: 5, period: 'Q1', type: 'shot', team: 'home', pid: null, x: '<svg>', y: 1, pts: 2, kind: 'jump' } } });
  await B.tick();
  assert.equal(B.getStatus().state, 'ok');
  assert.equal(B.pendingCount(), 0);
  const va = await A.tick();
  assert.deepEqual(va.events.map(e => e.type), ['foul']);
});

test('tuntematon jakoavain ja jakamisen lopetus', async () => {
  const A = await device();
  await assert.rejects(A.join('ei-ole'), /err_not_found/);
  assert.equal(A.shared(), false);
  await A.share(game());
  assert.equal(A.shared(), true);
  A.stop();
  assert.equal(A.shared(), false);
  assert.equal(store.has('bbstats-sync'), false);
});
