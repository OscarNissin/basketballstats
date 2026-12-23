// Laskennan testit (node --test). Vain synteettistä dataa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, advanced, teamFouls, pct, isThree, inPaint, parseRoster, migrate, other, queue, lineups, plusMinus, rebOff, applyOp, checkOp, ID_BLOCK, childOp, beforeOp, resultOps, periodScores, gameFile, readGameFile, checkGame } from '../src/core/game.js';

/** Ottelu, jossa tapahtumat annetaan ilman id:tä ja jaksoa (oletus Q1). */
function game(events, period = 'Q1') {
  return {
    home: { name: 'TESTI Koti', players: [{ id: 'h1', num: '4', name: 'Aatu' }, { id: 'h2', num: '7', name: 'Onni' }] },
    away: { name: 'TESTI Vieras', players: [{ id: 'a1', num: '5', name: 'Joona' }] },
    period, seq: events.length + 1,
    events: events.map((e, i) => ({ id: i + 1, period: 'Q1', pid: null, ...e })),
  };
}
const shot = (team, pid, pts, made, extra = {}) => ({ type: 'shot', team, pid, pts, made, kind: 'jump', x: 750, y: 900, ...extra });

test('stats: heitot, vapaaheitot ja muut tilastot pelaajalle ja joukkueelle', () => {
  const g = game([
    shot('home', 'h1', 2, true), shot('home', 'h1', 3, true), shot('home', 'h1', 3, false),
    { type: 'ft', team: 'home', pid: 'h1', made: true }, { type: 'ft', team: 'home', pid: 'h1', made: false },
    { type: 'reb', team: 'home', pid: 'h2', off: true }, { type: 'reb', team: 'home', pid: 'h2', off: false },
    { type: 'ast', team: 'home', pid: 'h2' }, { type: 'stl', team: 'home', pid: 'h2' }, { type: 'blk', team: 'home', pid: 'h2' },
    { type: 'tov', team: 'home', pid: 'h2' }, { type: 'foul', team: 'home', pid: 'h2' }, { type: 'fd', team: 'home', pid: 'h2' },
  ]);
  const st = stats(g);
  assert.deepEqual({ ...st.home.h1 }, { pts: 6, fgm: 2, fga: 3, tpm: 1, tpa: 2, ftm: 1, fta: 2, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fd: 0 });
  assert.deepEqual({ ...st.home.h2 }, { pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 1, dreb: 1, ast: 1, stl: 1, blk: 1, tov: 1, pf: 1, fd: 1 });
  assert.equal(st.tot.home.pts, 6);
  assert.equal(st.tot.away.pts, 0);
});

test('stats: joukkueelle kirjattu ja poistetun pelaajan tapahtuma vain yhteensä-rivillä', () => {
  const g = game([{ type: 'reb', team: 'away', pid: null, off: false }, shot('away', 'poistettu', 2, true)]);
  const st = stats(g);
  assert.equal(st.tot.away.dreb, 1);
  assert.equal(st.tot.away.pts, 2);
  assert.equal(st.away.a1.dreb + st.away.a1.pts, 0);
  assert.equal(st.away.poistettu, undefined);
});

test('advanced: toisen mahdollisuuden pisteet, pisteet menetyksistä, maalialue ja nopea hyökkäys', () => {
  const g = game([
    shot('home', 'h1', 2, false), { type: 'reb', team: 'home', pid: 'h2', off: true },
    shot('home', 'h2', 2, true, { x: 750, y: 200 }),                       // toinen mahdollisuus, maalialue
    { type: 'tov', team: 'away', pid: 'a1' }, shot('home', 'h1', 3, true, { fb: true }), // menetyksestä, nopea hyökkäys
    { type: 'stl', team: 'away', pid: 'a1' }, { type: 'ft', team: 'away', pid: 'a1', made: true }, // oma riisto → pisteet menetyksistä
  ]);
  const { r } = advanced(g);
  assert.deepEqual(r.home, { paint: 2, sc: 2, pot: 3, fb: 3, lead: 5 });
  assert.deepEqual(r.away, { paint: 0, sc: 0, pot: 1, fb: 0, lead: 0 });
});

test('advanced: puolustuslevypallo ja vastustajan heitto nollaavat toisen mahdollisuuden', () => {
  const g = game([
    { type: 'reb', team: 'home', pid: 'h1', off: true }, { type: 'reb', team: 'away', pid: 'a1', off: false }, shot('home', 'h1', 2, true),
    { type: 'reb', team: 'home', pid: 'h1', off: true }, shot('away', 'a1', 2, false), shot('home', 'h1', 2, true),
  ]);
  assert.equal(advanced(g).r.home.sc, 0);
});

test('advanced: suurin johto, johdon vaihdot ja tasatilanteet', () => {
  const g = game([
    shot('home', 'h1', 2, true), shot('away', 'a1', 3, true), shot('home', 'h1', 2, true), // 2–0, 2–3, 4–3
    shot('away', 'a1', 2, false), { type: 'ft', team: 'away', pid: 'a1', made: true },       // 4–4
    shot('home', 'h1', 3, true), shot('home', 'h1', 3, true),                                 // 10–4
  ]);
  const a = advanced(g);
  assert.equal(a.r.home.lead, 6);
  assert.equal(a.r.away.lead, 1);
  assert.equal(a.changes, 2);
  assert.equal(a.ties, 1);
});

test('teamFouls: vain pelaajien virheet kyseisessä jaksossa', () => {
  const g = game([{ type: 'foul', team: 'home', pid: 'h1' }, { type: 'foul', team: 'home', pid: null },
    { type: 'foul', team: 'home', pid: 'h2', period: 'Q2' }, { type: 'foul', team: 'away', pid: 'a1' }]);
  assert.equal(teamFouls(g, 'home', 'Q1'), 1);
  assert.equal(teamFouls(g, 'home', 'Q2'), 1);
  assert.equal(teamFouls(g, 'away', 'Q1'), 1);
});

test('isThree ja inPaint: rajat FIBA-mitoin', () => {
  assert.equal(isThree(89, 299), true);    // kulma, viivan ulkopuolella
  assert.equal(isThree(90, 299), false);   // kulman viiva
  assert.equal(isThree(1411, 100), true);
  assert.equal(isThree(750, 157.5 + 675), false); // kaarella
  assert.equal(isThree(750, 157.5 + 676), true);
  assert.equal(inPaint(505, 580), true);
  assert.equal(inPaint(504, 300), false);
  assert.equal(inPaint(750, 581), false);
});

test('pct ja other', () => {
  assert.equal(pct(1, 3), '33%');
  assert.equal(pct(0, 0), '–');
  assert.equal(other('home'), 'away');
});

test('parseRoster: numero ja nimi eri muodoissa, tyhjät rivit pois', () => {
  assert.deepEqual(parseRoster('4 Matti\n\n#7 - Juho\n12\nVille', 'home'), [
    { id: 'h1', num: '4', name: 'Matti' }, { id: 'h2', num: '7', name: 'Juho' },
    { id: 'h3', num: '12', name: '#12' }, { id: 'h4', num: '', name: 'Ville' },
  ]);
  assert.deepEqual(parseRoster('  ', 'away'), []);
});

test('migrate: vanhat heittotyypit avaimiksi', () => {
  const g = game([shot('home', 'h1', 2, true, { kind: 'Jump shot' }), shot('home', 'h1', 2, true, { kind: 'layup' })]);
  assert.deepEqual(migrate(g).events.map(e => e.kind), ['jump', 'layup']);
});

test('migrate: versionumero; vanhat tapahtumat kelpaavat sellaisinaan', () => {
  const g = game([shot('home', 'h1', 2, true)]);
  assert.equal(migrate(g).v, 2);
  assert.equal(stats(g).home.h1.pts, 2);
});

test('queue: puuttuva pelaaja ja Myöhemmin-jatkokysymykset, vanhin ensin; täytetty poistuu', () => {
  const g = game([shot('home', null, 2, true, { open: ['pid'] }), shot('away', 'a1', 3, false, { open: ['reb'] }),
    shot('home', 'h1', 2, true, { open: [] }), shot('home', 'h2', 2, true)]);
  assert.deepEqual(queue(g).map(e => e.id), [1, 2]);
  assert.equal(stats(g).tot.home.pts, 6, 'pisteet tulokseen heti, vaikka heittäjä puuttuu');
  g.events[0].pid = 'h1'; g.events[0].open = [];
  assert.deepEqual(queue(g).map(e => e.id), [2]);
  assert.equal(stats(g).home.h1.pts, 4);
});

test('lineups: aloittajat, vaihdot ja vaihtoon tulot; virheelliset vaihdot eivät kaada', () => {
  const g = game([
    { type: 'lineup', team: 'home', pids: ['h1'] }, { type: 'lineup', team: 'away', pids: ['a1'] },
    { type: 'sub', team: 'home', out: ['h1'], in: ['h2'] },
    { type: 'sub', team: 'home', out: ['ei-kentällä'], in: ['h1', 'h2'] }, // h2 jo kentällä, ulos vaihdettu ei kentällä
  ]);
  const l = lineups(g);
  assert.deepEqual(l.after.get(3), { home: ['h2'], away: ['a1'] });
  assert.deepEqual(l.now.home.sort(), ['h1', 'h2']);
  assert.deepEqual(l.entries, { 'home:h1': 2, 'away:a1': 1, 'home:h2': 1 });
});

test('plusMinus: pisteet kentällä olleille; penkillä olevan tilasto ei muuta kokoonpanoa', () => {
  const g = game([
    { type: 'lineup', team: 'home', pids: ['h1'] }, { type: 'lineup', team: 'away', pids: ['a1'] },
    shot('home', 'h1', 3, true), { type: 'ft', team: 'away', pid: 'a1', made: true },
    { type: 'sub', team: 'home', out: ['h1'], in: ['h2'] },
    shot('away', 'a1', 2, true), shot('home', 'h1', 2, true), // h1 penkillä: pisteet hänelle, +/- kentällä olleille
  ]);
  assert.deepEqual(plusMinus(g), { 'home:h1': 2, 'away:a1': -2, 'home:h2': 0 });
  assert.equal(stats(g).home.h1.pts, 5);
});

test('rebOff: hyökkäyslevypallo vain oman ohiheiton tai -vapaaheiton jälkeen', () => {
  assert.equal(rebOff(game([]), 'home'), false);
  const miss = game([shot('home', 'h1', 2, false)]);
  assert.equal(rebOff(miss, 'home'), true);
  assert.equal(rebOff(miss, 'away'), false);
  assert.equal(rebOff(game([{ type: 'ft', team: 'away', pid: 'a1', made: false }, { type: 'foul', team: 'home', pid: 'h1' }]), 'away'), true);
  assert.equal(rebOff(game([shot('home', 'h1', 2, false), { type: 'reb', team: 'home', pid: 'h2', off: true }]), 'home'), false);
  assert.equal(rebOff(game([shot('home', 'h1', 2, false), shot('home', 'h1', 2, true)]), 'home'), false);
});

const applyAll = (g, ops) => { for (const op of ops) applyOp(g, op); return g; };

test('childOp: täydennys emon ja sen aiempien liitosten perään, emon jaksoon', () => {
  const g = game([shot('home', 'h1', 2, false, { open: ['reb'] }), { type: 'ast', team: 'home', pid: 'h2', parent: 1 }, shot('away', 'a1', 2, true)]);
  g.events[2].period = 'Q2';
  const op = childOp(g, 1, { type: 'reb', team: 'home', pid: 'h2', off: true });
  applyOp(g, op);
  assert.deepEqual(g.events.map(e => e.id), [1, 2, 4, 3]);
  assert.equal(g.events[2].period, 'Q1');
  assert.equal(g.events[2].parent, 1);
  assert.equal(g.seq, 5);
  assert.throws(() => childOp(g, 99, { type: 'reb', team: 'home', pid: null }));
});

test('resolve: aukko poistuu ja tyhjä lista katoaa; jono päivittyy', () => {
  const g = game([shot('home', null, 2, true, { open: ['pid', 'ast'] })]);
  assert.equal(stats(g).tot.home.pts, 2);
  applyOp(g, { op: 'resolve', id: 1, item: 'pid' });
  assert.deepEqual(g.events[0].open, ['ast']);
  applyOp(g, { op: 'resolve', id: 1, item: 'ast' });
  assert.equal('open' in g.events[0], false);
  assert.equal(queue(g).length, 0);
  applyOp(g, { op: 'open', id: 1, item: 'reb' });
  applyOp(g, { op: 'open', id: 1, item: 'reb' });
  assert.deepEqual(g.events[0].open, ['reb']);
});

test('resultOps: tuloksen korjaus poistaa sopimattomat liitokset ja aukot', () => {
  const g = game([shot('home', 'h1', 2, false, { open: ['blk'] }), { type: 'reb', team: 'away', pid: 'a1', off: false, parent: 1 }, { type: 'foul', team: 'away', pid: 'a1', parent: 1 }]);
  const ops = resultOps(g, 1, true);
  assert.deepEqual(ops.filter(o => o.op === 'del').map(o => o.id), [2]);
  applyAll(g, ops);
  assert.deepEqual(g.events.map(e => e.type), ['shot', 'foul']);
  assert.equal('open' in g.events[0], false);
  assert.equal(stats(g).tot.home.pts, 2);
  assert.equal(stats(g).tot.away.dreb, 0);
  const g2 = game([shot('home', 'h1', 2, true, { open: ['ast'] }), { type: 'ast', team: 'home', pid: 'h2', parent: 1 }]);
  applyAll(g2, resultOps(g2, 1, false));
  assert.equal(stats(g2).home.h2.ast, 0);
  assert.equal('open' in g2.events[0], false);
  assert.throws(() => resultOps(g2, 99, true));
});

test('beforeOp: unohtunut vaihto ennen tilastoa, jolloin +/- ja vaihtoon tulot lasketaan oikein', () => {
  const g = game([{ type: 'lineup', team: 'home', pid: null, pids: ['h1'] }, shot('home', 'h2', 2, true)]);
  applyOp(g, beforeOp(g, 2, { type: 'sub', team: 'home', pid: null, in: ['h2'], out: ['h1'] }));
  assert.deepEqual(g.events.map(e => e.type), ['lineup', 'sub', 'shot']);
  assert.equal(g.events[1].period, 'Q1');
  assert.deepEqual(plusMinus(g), { 'home:h2': 2 });
  assert.deepEqual(lineups(g).entries, { 'home:h1': 1, 'home:h2': 1 });
  assert.throws(() => beforeOp(g, 99, { type: 'sub', team: 'home', pid: null }));
});

test('applyOp: sama muutoslista antaa saman ottelun; toistettu lisäys ja puuttuva kohde eivät kaada', () => {
  const ops = [
    { op: 'add', ev: { id: 1, period: 'Q1', ...shot('home', null, 2, false), open: ['pid'] } },
    { op: 'open', id: 1, item: 'reb' },
    { op: 'set', id: 1, patch: { pid: 'h1' } },
    { op: 'resolve', id: 1, item: 'pid' },
    { op: 'meta', patch: { period: 'Q2', homeLeft: false } },
    { op: 'add', ev: { id: 2, period: 'Q2', type: 'foul', team: 'away', pid: 'a1' } },
    { op: 'add', child: true, ev: { id: 3, period: 'Q1', type: 'reb', team: 'away', pid: 'a1', off: false, parent: 1 } },
    { op: 'resolve', id: 1, item: 'reb' },
    { op: 'add', ev: { id: 2, period: 'Q2', type: 'foul', team: 'away', pid: 'a1' } },
    { op: 'set', id: 99, patch: { pid: 'h2' } },
    { op: 'add', before: 99, ev: { id: 4, period: 'Q2', type: 'stl', team: 'home', pid: 'h2' } },
    { op: 'add', ev: { id: 5, period: 'Q2', type: 'tov', team: 'away', pid: null, parent: 4 } },
    { op: 'del', id: 4 },
  ];
  const a = applyAll(game([]), ops), b = applyAll(game([]), structuredClone(ops));
  assert.deepEqual(a, b);
  assert.deepEqual(a.events.map(e => e.id), [1, 3, 2]);
  assert.equal(a.events[0].pid, 'h1');
  assert.equal('open' in a.events[0], false);
  assert.equal(a.period, 'Q2');
  assert.equal(a.homeLeft, false);
  assert.equal(a.seq, 6);
  assert.equal(ops[0].ev.pid, null);
});

test('applyOp: toisen laitteen id-lohko ei siirrä tämän laitteen seuraavaa id:tä', () => {
  const g = game([]);
  applyOp(g, { op: 'add', ev: { id: 2 * ID_BLOCK + 1, period: 'Q1', type: 'foul', team: 'home', pid: 'h1' } });
  assert.equal(g.seq, 1);
  applyOp(g, { op: 'add', ev: { id: 3, period: 'Q1', type: 'foul', team: 'home', pid: 'h1' } });
  assert.equal(g.seq, 4);
  const j = game([]); j.seq = ID_BLOCK + 1;
  applyOp(j, { op: 'add', ev: { id: 5, period: 'Q1', type: 'foul', team: 'home', pid: 'h1' } });
  applyOp(j, { op: 'add', ev: { id: ID_BLOCK + 1, period: 'Q1', type: 'foul', team: 'home', pid: 'h1' } });
  assert.equal(j.seq, ID_BLOCK + 2);
});

test('checkOp: toiselta laitteelta tuleva muutos tarkistetaan ennen soveltamista', () => {
  const g = game([shot('home', 'h1', 2, true)]);
  const ev = { id: 9, period: 'Q1', ...shot('home', 'h1', 3, false, { x: 100, y: 100 }) };
  assert.equal(checkOp(g, { op: 'add', ev }), true);
  assert.equal(checkOp(g, { op: 'add', ev: { ...ev, x: '<script>' } }), false);
  assert.equal(checkOp(g, { op: 'add', ev: { ...ev, type: 'dance' } }), false);
  assert.equal(checkOp(g, { op: 'add', ev: { ...ev, id: 1.5 } }), false);
  assert.equal(checkOp(g, { op: 'set', id: 1, patch: { x: 200, pts: 3 } }), true);
  assert.equal(checkOp(g, { op: 'set', id: 1, patch: { pts: 4 } }), false);
  assert.equal(checkOp(g, { op: 'set', id: 1, patch: { made: 'yes' } }), false);
  assert.equal(checkOp(g, { op: 'set', id: 1, patch: { type: 'ft' } }), false);
  assert.equal(checkOp(g, { op: 'set', id: 77, patch: { pid: 'h2' } }), true);
  assert.equal(checkOp(g, { op: 'del', id: 1 }), true);
  assert.equal(checkOp(g, { op: 'open', id: 1, item: 'reb' }), true);
  assert.equal(checkOp(g, { op: 'open', id: 1, item: 'x' }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { period: 'Q3', homeLeft: false } }), true);
  assert.equal(checkOp(g, { op: 'meta', patch: { period: 'Q9' } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { home: { name: 'x', players: [] } } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { delegate: ['reb', 'fd'] } }), true);
  assert.equal(checkOp(g, { op: 'meta', patch: { delegate: ['pid'] } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { delegate: ['reb', 'reb'] } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { delegate: 'reb' } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { ended: '2026-12-23T18:30:00.000Z' } }), true);
  assert.equal(checkOp(g, { op: 'meta', patch: { ended: null } }), true);
  assert.equal(checkOp(g, { op: 'meta', patch: { ended: 'eilen' } }), false);
  assert.equal(checkOp(g, { op: 'meta', patch: { ended: 1 } }), false);
  assert.equal(checkOp(g, { op: 'drop' }), false);
  assert.equal(checkOp(g, null), false);
});

test('isThree: heitto omalta puoliskolta (syvyys yli 1400 cm) on aina kolmonen', () => {
  assert.equal(isThree(750, 1401), true);
  assert.equal(isThree(750, 2700), true);
  assert.equal(inPaint(750, 2000), false);
});

test('periodScores: jaksot viimeiseen käytettyyn asti, pisteet heitoista ja vapaaheitoista', () => {
  const g = game([shot('home', 'h1', 3, true), shot('away', 'a1', 2, true), { type: 'ft', team: 'home', pid: 'h1', made: true }, shot('away', 'a1', 2, false)], 'Q1');
  g.events[1].period = 'Q3';
  assert.deepEqual(periodScores(g), [{ period: 'Q1', home: 4, away: 0 }, { period: 'Q2', home: 0, away: 0 }, { period: 'Q3', home: 0, away: 2 }]);
  assert.deepEqual(periodScores(game([], 'Q2')).map(r => r.period), ['Q1', 'Q2']);
});

test('ottelutiedosto: tallennus ja avaus palauttavat saman ottelun', () => {
  const g = game([shot('home', 'h1', 3, true, { x: 100, y: 200 }), { type: 'lineup', team: 'away', pid: null, pids: ['a1'] }]);
  g.started = '2026-12-22T16:00:00.000Z'; g.ended = '2026-12-22T17:30:00.000Z';
  const back = readGameFile(gameFile(g));
  assert.deepEqual(back.events, g.events);
  assert.equal(back.started, g.started);
  assert.equal(back.ended, g.ended);
  assert.equal(back.seq, 3);
  assert.deepEqual(stats(back), stats(g));
});

test('ottelutiedosto: virheelliset tiedostot hylätään koodilla', () => {
  const code = /** @param {string} t */ t => { try { readGameFile(t); return 'ok'; } catch (e) { return e.message; } };
  assert.equal(code('ei json'), 'format');
  assert.equal(code(JSON.stringify({ format: 'muu', v: 2, game: {} })), 'format');
  assert.equal(code(JSON.stringify({ format: 'bbstats-ottelu', v: 99, game: game([]) })), 'newer');
  const evil = game([shot('home', 'h1', 2, true, { x: '"/><script>', y: 1 })]);
  assert.equal(code(gameFile(evil)), 'invalid');
  assert.equal(code(gameFile(game([{ type: 'poisto', team: 'home' }]))), 'invalid');
  assert.equal(code(gameFile({ ...game([]), delegate: ['<b>'] })), 'invalid');
  assert.equal(code('x'.repeat(5000001)), 'size');
});

test('checkGame: korjaa laskurin ja jakson, poistaa virheellisen päivämäärän', () => {
  const g = /** @type {any} */ (game([shot('home', 'h1', 2, true)]));
  g.seq = 1; g.period = 'Q9'; g.started = 'eilen'; g.ended = { x: 1 };
  checkGame(g);
  assert.equal(g.seq, 2);
  assert.equal(g.period, 'Q1');
  assert.equal('started' in g, false);
  assert.equal('ended' in g, false);
});
