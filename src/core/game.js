// Ottelun laskenta ilman DOMia: box score, joukkueiden vertailu, joukkuevirheet, kentän alueet ja kokoonpanon jäsennys.
// Ottelu (Game) on sama rakenne, joka tallennetaan laitteelle (localStorage 'bbstats-v1').

/** @typedef {'home' | 'away'} Team */
/** @typedef {{id: string, num: string, name: string}} Player */
/**
 * Puuttuva tieto (aukko): 'pid' = kuka (pakollinen; tilasto lasketaan siihen asti joukkueelle), muut = Myöhemmin-napilla jätetty
 * jatkokysymys tapahtumaan: syöttö, levypallo, torjuja, menettäjä tai virheen kohde. Täytetty tieto poistuu listasta.
 * @typedef {'pid' | 'ast' | 'reb' | 'blk' | 'tov' | 'fd'} OpenItem
 */
/**
 * Tapahtuma. `pid` on null, kun tilasto kirjataan joukkueelle (tai pelaaja puuttuu, open sisältää 'pid'). `parent` = tapahtuma, johon
 * syöttö, levypallo, torjunta, menetys tai virheen kohde liittyy. Heitolla x ja y kentän koordinaatteina senttimetreinä (puolikenttä
 * 1500 × 1400, kori (750, 157.5)). Kokoonpano: 'lineup' = aloittajat (pids), 'sub' = vaihto (in sisään, out ulos).
 * @typedef {{id: number, period: string, type: 'shot' | 'ft' | 'reb' | 'ast' | 'stl' | 'blk' | 'tov' | 'foul' | 'fd' | 'lineup' | 'sub',
 *   team: Team, pid: string | null, parent?: number, pts?: 2 | 3, kind?: string, fb?: boolean, made?: boolean, off?: boolean,
 *   x?: number, y?: number, open?: OpenItem[], pids?: string[], in?: string[], out?: string[]}} GameEvent
 */
/**
 * Ottelu. `v` = tietomallin versio (2: aukot ja vaihdot; puuttuu = 1).
 * `started` = ottelun aloitushetki (ISO 8601, raportin päivämäärä). `ended` = päättymishetki; päättynyttä ottelua ei kirjata ennen kuin
 * kirjausta jatketaan (null).
 * `delegate` = jaetussa ottelussa avustajalaitteille siirretyt jatkokysymykset (pääkirjaajan laite ei kysy niitä).
 * @typedef {{v?: number, started?: string, ended?: string | null, home: {name: string, players: Player[]}, away: {name: string, players: Player[]}, period: string,
 *   events: GameEvent[], seq: number, homeLeft?: boolean, delegate?: OpenItem[]}} Game
 */
/** @typedef {{pts: number, fgm: number, fga: number, tpm: number, tpa: number, ftm: number, fta: number, oreb: number, dreb: number, ast: number, stl: number, blk: number, tov: number, pf: number, fd: number}} StatLine */

export const PERIODS = ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2', 'OT3'];
export const KINDS = ['layup', 'jump', 'dunk', 'hook', 'floater', 'tip'];

/**
 * Pisteet jaksoittain ensimmäisestä jaksosta viimeiseen käytettyyn (nykyinen jakso tai myöhäisin tapahtuma).
 * @param {Game} g @returns {{period: string, home: number, away: number}[]}
 */
export function periodScores(g) {
  let last = PERIODS.indexOf(g.period);
  for (const e of g.events) last = Math.max(last, PERIODS.indexOf(e.period));
  const rows = PERIODS.slice(0, last + 1).map(period => ({ period, home: 0, away: 0 }));
  for (const e of g.events) {
    if (!e.made || (e.type !== 'shot' && e.type !== 'ft')) continue;
    const r = rows[PERIODS.indexOf(e.period)];
    if (r) r[e.team] += e.type === 'shot' ? (e.pts ?? 2) : 1;
  }
  return rows;
}

/** @param {Team} t @returns {Team} */
export const other = t => t === 'home' ? 'away' : 'home';

export const VERSION = 2;

/** @returns {StatLine} */
export const blankStat = () => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fd: 0 });

/** @param {StatLine} r @param {GameEvent} e */
function count(r, e) {
  switch (e.type) {
    case 'shot': r.fga++; if (e.pts === 3) r.tpa++; if (e.made) { r.fgm++; r.pts += e.pts; if (e.pts === 3) r.tpm++; } break;
    case 'ft': r.fta++; if (e.made) { r.ftm++; r.pts++; } break;
    case 'reb': if (e.off) r.oreb++; else r.dreb++; break;
    case 'ast': r.ast++; break;
    case 'stl': r.stl++; break;
    case 'blk': r.blk++; break;
    case 'tov': r.tov++; break;
    case 'foul': r.pf++; break;
    case 'fd': r.fd++; break;
  }
}

/**
 * Box score: pelaajittain ja joukkueen yhteensä. Joukkueelle kirjattu (pid null) tai poistetun pelaajan tapahtuma lasketaan vain yhteensä-riville.
 * @param {Game} g @returns {{home: Record<string, StatLine>, away: Record<string, StatLine>, tot: Record<Team, StatLine>}}
 */
export function stats(g) {
  const out = { home: {}, away: {}, tot: { home: blankStat(), away: blankStat() } };
  for (const t of /** @type {Team[]} */ (['home', 'away'])) for (const p of g[t].players) out[t][p.id] = blankStat();
  for (const e of g.events) {
    count(out.tot[e.team], e);
    if (e.pid && out[e.team][e.pid]) count(out[e.team][e.pid], e);
  }
  return out;
}

/** Maalialue (FIBA, puolikentän koordinaatit). @param {number} x @param {number} y */
export const inPaint = (x, y) => x >= 505 && x <= 995 && y <= 580;

/** Kolmen pisteen heitto: kulmissa (y ≤ 299) sivurajan suuntainen viiva 90 cm sivurajasta, muuten kaari 675 cm korista. @param {number} x @param {number} y */
export function isThree(x, y) {
  if (y <= 299) return x < 90 || x > 1410;
  return Math.hypot(x - 750, y - 157.5) > 675;
}

/**
 * Joukkueiden vertailu tapahtumien järjestyksestä: pisteet maalialueelta, toisen mahdollisuuden pisteet (hyökkäyslevypallon jälkeen),
 * pisteet menetyksistä (vastustajan menetyksen tai oman riiston jälkeen), nopean hyökkäyksen pisteet, suurin johto, johdon vaihdot ja tasatilanteet.
 * @param {Game} g
 */
export function advanced(g) {
  const blank = () => ({ paint: 0, sc: 0, pot: 0, fb: 0, lead: 0 });
  const r = { home: blank(), away: blank() };
  const clear = () => ({ sc: false, tov: false });
  const fl = { home: clear(), away: clear() };
  const score = { home: 0, away: 0 };
  let changes = 0, ties = 0, lastLeader = null;
  for (const e of g.events) {
    const t = e.team, o = other(t);
    if (e.type === 'shot' || e.type === 'ft') {
      fl[o] = clear();
      if (e.made) {
        const p = e.type === 'shot' ? e.pts : 1;
        if (fl[t].sc) r[t].sc += p;
        if (fl[t].tov) r[t].pot += p;
        if (e.type === 'shot' && inPaint(e.x, e.y)) r[t].paint += p;
        if (e.type === 'shot' && e.fb) r[t].fb += p;
        score[t] += p;
        const diff = score.home - score.away;
        r.home.lead = Math.max(r.home.lead, diff); r.away.lead = Math.max(r.away.lead, -diff);
        const now = diff > 0 ? 'home' : diff < 0 ? 'away' : null;
        if (now === null) ties++;
        else { if (lastLeader && lastLeader !== now) changes++; lastLeader = now; }
      }
    } else if (e.type === 'reb') {
      if (e.off) fl[t].sc = true; else { fl[o] = clear(); fl[t] = clear(); }
    } else if (e.type === 'tov') { fl[t] = clear(); fl[o] = { sc: false, tov: true }; }
    else if (e.type === 'stl') { fl[o] = clear(); fl[t] = { sc: false, tov: true }; }
  }
  return { r, changes, ties };
}

/** Joukkuevirheet jaksossa: vain pelaajille kirjatut virheet. @param {Game} g @param {Team} t @param {string} period */
/** Hyökkäyslevypallo, jos joukkueen oma heitto tai vapaaheitto meni viimeksi ohi; muuten puolustuslevypallo.
 * @param {Game} g @param {Team} team */
export function rebOff(g, team) {
  for (let i = g.events.length - 1; i >= 0; i--) {
    const e = g.events[i];
    if ((e.type === 'shot' || e.type === 'ft') && !e.made) return e.team === team;
    if (e.type === 'shot' || e.type === 'ft' || e.type === 'reb') return false;
  }
  return false;
}

export const teamFouls = (g, t, period) => g.events.filter(e => e.type === 'foul' && e.team === t && e.pid && e.period === period).length;

/** Prosentti kokonaislukuna, ilman yrityksiä '–'. @param {number} m @param {number} a */
export const pct = (m, a) => a ? Math.round(100 * m / a) + '%' : '–';

/**
 * Kokoonpano tekstistä, yksi pelaaja riville: "4 Matti", "#7 - Juho", "12" tai pelkkä nimi. Tunniste = joukkueen alkukirjain ja rivinumero.
 * @param {string} text @param {Team} t @returns {Player[]}
 */
export function parseRoster(text, t) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
    const m = l.match(/^#?(\d{1,3})\s*[-.,:]?\s*(.*)$/);
    return { id: t[0] + (i + 1), num: m ? m[1] : '', name: m ? (m[2] || '#' + m[1]) : l };
  });
}

/**
 * Vanhan tallenteen muunnos nykyiseen malliin, paikallaan: heittotyyppien englanninkieliset nimet avaimiksi (ennen versiota 1) ja
 * versionumero. Versiossa 1 ei ollut aukkoja eikä vaihtoja, joten tapahtumat kelpaavat sellaisinaan.
 * @param {Game} g @returns {Game}
 */
export function migrate(g) {
  const old = { 'Layup': 'layup', 'Jump shot': 'jump', 'Dunk': 'dunk', 'Hook': 'hook', 'Floater': 'floater', 'Tip-in': 'tip' };
  for (const e of g.events) if (e.type === 'shot' && old[e.kind]) e.kind = old[e.kind];
  g.v = VERSION;
  return g;
}

const TYPES = ['shot', 'ft', 'reb', 'ast', 'stl', 'blk', 'tov', 'foul', 'fd', 'lineup', 'sub'];
const OPEN = ['pid', 'ast', 'reb', 'blk', 'tov', 'fd'];
/** Jatkokysymykset, jotka voi siirtää avustajalaitteelle. @type {OpenItem[]} */
export const DELEGABLE = ['ast', 'reb', 'blk', 'tov', 'fd'];
const delegateList = /** @param {any} a */ a => a === undefined
  || (Array.isArray(a) && a.every(k => DELEGABLE.includes(k)) && new Set(a).size === a.length);
export const FILE_FORMAT = 'bbstats-ottelu';
export const LIMITS = { players: 60, events: 10000, bytes: 5000000 };

const strs = /** @param {any} a */ a => a === undefined || (Array.isArray(a) && a.length <= LIMITS.players && a.every(x => typeof x === 'string'));
const num = /** @param {any} n */ n => typeof n === 'number' && Number.isFinite(n);
const bool = /** @param {any} b */ b => b === undefined || typeof b === 'boolean';

/** Tapahtuman kenttien tyypit (muualta tulevan tiedon tarkistus). @param {any} e */
function validEvent(e) {
  return !!e && typeof e === 'object' && Number.isInteger(e.id) && TYPES.includes(e.type) && (e.team === 'home' || e.team === 'away')
    && PERIODS.includes(e.period) && (e.pid === null || e.pid === undefined || typeof e.pid === 'string')
    && (e.parent === undefined || Number.isInteger(e.parent)) && strs(e.pids) && strs(e.in) && strs(e.out)
    && (e.open === undefined || (Array.isArray(e.open) && e.open.every(k => OPEN.includes(k)))) && bool(e.made) && bool(e.off) && bool(e.fb)
    && (e.type !== 'shot' || (num(e.x) && num(e.y) && (e.pts === 2 || e.pts === 3) && KINDS.includes(e.kind)));
}

/**
 * Tarkistaa muualta (tiedosto, vanha osoite) tulevan ottelun ennen käyttöä: rakenne, rajat ja kenttien tyypit, koska arvoja
 * käytetään sellaisenaan laskennassa ja kenttäkuvan SVG:ssä. Muuntaa nykyiseen malliin. Virheen viesti on koodi: 'invalid'.
 * @param {any} g @returns {Game}
 */
export function checkGame(g) {
  const ok = /** @param {boolean} c */ c => { if (!c) throw new Error('invalid'); };
  ok(!!g && typeof g === 'object' && Array.isArray(g.events) && g.events.length <= LIMITS.events);
  for (const t of ['home', 'away']) {
    const team = g[t];
    ok(!!team && typeof team.name === 'string' && Array.isArray(team.players) && team.players.length <= LIMITS.players);
    for (const p of team.players) ok(!!p && typeof p.id === 'string' && typeof p.num === 'string' && typeof p.name === 'string');
  }
  migrate(g);
  for (const e of g.events) ok(validEvent(e));
  ok(delegateList(g.delegate));
  if (!PERIODS.includes(g.period)) g.period = 'Q1';
  for (const k of ['started', 'ended']) if (g[k] !== undefined && !isoTime(g[k])) delete g[k];
  g.seq = Math.max(Number.isInteger(g.seq) ? g.seq : 1, ...g.events.map(/** @param {GameEvent} e */ e => e.id + 1));
  return g;
}

/** @param {any} v */
const isoTime = v => typeof v === 'string' && v.length <= 40 && !isNaN(Date.parse(v));

/** Ottelu tiedostoksi (koko tapahtumalista, joten tiedostosta saa takaisin saman ottelun). @param {Game} g */
export const gameFile = g => JSON.stringify({ format: FILE_FORMAT, v: VERSION, game: g });

/** Tiedoston luku; virheen viesti on koodi: 'size', 'format', 'newer' tai 'invalid'. @param {string} text @returns {Game} */
export function readGameFile(text) {
  if (text.length > LIMITS.bytes) throw new Error('size');
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('format'); }
  if (!d || d.format !== FILE_FORMAT) throw new Error('format');
  if (!(d.v <= VERSION)) throw new Error('newer');
  return checkGame(d.game);
}

/** Täydennettävät: tapahtumat, joista puuttuu tietoa, vanhin ensin. @param {Game} g @returns {GameEvent[]} */
export const queue = g => g.events.filter(e => e.open?.length);

/**
 * Muutos: ottelun tapahtumat, jakso ja puolet muuttuvat vain näiden kautta, jotta sama muutoslista samassa järjestyksessä antaa
 * jokaisella laitteella saman ottelun (yhteiskirjaus). Soveltaminen ei kaadu, vaikka kohde puuttuu (toinen laite on voinut poistaa
 * sen): puuttuvan tapahtuman muutos ohitetaan ja puuttuva sijoituskohta lisää loppuun. Jo olemassa olevan id:n lisäys ohitetaan.
 * - add: tapahtuma loppuun; child = emotapahtuman ja sen aiempien liitosten perään; before = annetun tapahtuman eteen.
 * - set: kenttien arvot. del: tapahtuma liitoksineen.
 * - open / resolve: yksi aukko lisää tai pois, jolloin eri laitteilla täytetyt aukot eivät kumoa toisiaan.
 * - meta: nykyinen jakso, puolten vaihto, avustajille siirretyt jatkokysymykset tai ottelun päättyminen (ended; null = jatketaan).
 * @typedef {{op: 'add', ev: GameEvent, child?: boolean, before?: number} | {op: 'set', id: number, patch: Partial<GameEvent>}
 *   | {op: 'del', id: number} | {op: 'open' | 'resolve', id: number, item: OpenItem}
 *   | {op: 'meta', patch: {period?: string, homeLeft?: boolean, delegate?: OpenItem[], ended?: string | null}}} Op
 */

/**
 * Yhteiskirjauksessa jokainen laite antaa uusille tapahtumille id:t omasta lohkostaan (laitteen numero × ID_BLOCK), jolloin eri laitteilla
 * samaan aikaan kirjatut tapahtumat eivät saa samaa id:tä. Jakamaton ottelu ja jakamisen aloittanut laite käyttävät lohkoa 0.
 */
export const ID_BLOCK = 1000000;

/**
 * Toiselta laitteelta tulleen muutoksen tarkistus ennen soveltamista: rakenne, kenttien tyypit ja rajat, koska arvoja käytetään sellaisenaan
 * laskennassa ja kenttäkuvan SVG:ssä. Muutos tarkistetaan sitä tilaa vasten, johon se sovelletaan (muokattu tapahtuma kokonaisuutena).
 * @param {Game} g @param {any} op @returns {boolean}
 */
export function checkOp(g, op) {
  if (!op || typeof op !== 'object') return false;
  const id = Number.isInteger(op.id), patch = !!op.patch && typeof op.patch === 'object' && !Array.isArray(op.patch);
  switch (op.op) {
    case 'add': return validEvent(op.ev) && g.events.length < LIMITS.events && op.ev.id > 0 && op.ev.id < Number.MAX_SAFE_INTEGER
      && (op.child === undefined || op.child === true) && (op.before === undefined || Number.isInteger(op.before));
    case 'set': {
      if (!id || !patch || ['id', 'type', 'parent', 'period'].some(k => k in op.patch)) return false;
      const e = g.events.find(x => x.id === op.id);
      return !e || validEvent({ ...e, ...op.patch });
    }
    case 'del': return id;
    case 'open': case 'resolve': return id && OPEN.includes(op.item);
    case 'meta': return patch && Object.keys(op.patch).every(k => ['period', 'homeLeft', 'delegate', 'ended'].includes(k))
      && (op.patch.period === undefined || PERIODS.includes(op.patch.period)) && bool(op.patch.homeLeft) && delegateList(op.patch.delegate)
      && (op.patch.ended === undefined || op.patch.ended === null || isoTime(op.patch.ended));
  }
  return false;
}

/** Soveltaa muutoksen otteluun paikallaan. Lisätty tapahtuma on kopio, joten muutos itse ei muutu myöhemmin. @param {Game} g @param {Op} op */
export function applyOp(g, op) {
  if (op.op === 'meta') { Object.assign(g, op.patch); return; }
  if (op.op === 'add') {
    if (g.events.some(e => e.id === op.ev.id)) return;
    const ev = { ...op.ev };
    let at = op.before !== undefined ? g.events.findIndex(e => e.id === op.before) : -1;
    if (op.child) {
      at = g.events.findIndex(e => e.id === ev.parent);
      if (at >= 0) { at++; while (at < g.events.length && g.events[at].parent === ev.parent) at++; }
    }
    g.events.splice(at < 0 ? g.events.length : at, 0, ev);
    if (Math.floor(ev.id / ID_BLOCK) === Math.floor(g.seq / ID_BLOCK)) g.seq = Math.max(g.seq, ev.id + 1);
    return;
  }
  if (op.op === 'del') { g.events = g.events.filter(e => e.id !== op.id && e.parent !== op.id); return; }
  const e = g.events.find(x => x.id === op.id);
  if (!e) return;
  if (op.op === 'set') Object.assign(e, op.patch);
  else if (op.op === 'open') { if (!e.open?.includes(op.item)) e.open = [...(e.open ?? []), op.item]; }
  else if (e.open) { e.open = e.open.filter(k => k !== op.item); if (!e.open.length) delete e.open; }
}

/**
 * Täydennyksen tapahtuma (esim. myöhemmin kirjattu levypallo) lisätään heti emotapahtumansa ja sen aiempien liitosten perään, jolloin
 * jakso ja järjestys vastaavat ottelun kulkua (toisen mahdollisuuden pisteet ja pisteet menetyksistä lasketaan järjestyksestä).
 * @param {Game} g @param {number} parentId @param {Omit<GameEvent, 'id' | 'period' | 'parent'>} ev @returns {Op}
 */
export function childOp(g, parentId, ev) {
  const parent = g.events.find(e => e.id === parentId);
  if (!parent) throw new Error('emotapahtumaa ei löydy: ' + parentId);
  return { op: 'add', child: true, ev: /** @type {GameEvent} */ ({ ...ev, id: g.seq, period: parent.period, parent: parentId }) };
}

/**
 * Unohtunut vaihto kirjataan sen tapahtuman eteen, jonka takia se huomattiin (penkillä olevalle kirjattu tilasto), samaan jaksoon:
 * +/- lasketaan tapahtumahetken kokoonpanosta.
 * @param {Game} g @param {number} id @param {Omit<GameEvent, 'id' | 'period'>} ev @returns {Op}
 */
export function beforeOp(g, id, ev) {
  const target = g.events.find(e => e.id === id);
  if (!target) throw new Error('tapahtumaa ei löydy: ' + id);
  return { op: 'add', before: id, ev: /** @type {GameEvent} */ ({ ...ev, id: g.seq, period: target.period }) };
}

/**
 * Heiton tai vapaaheiton tuloksen korjaus. Tulokseen sopimattomat liitokset ja aukot poistetaan: sisään menneellä heitolla ei ole
 * levypalloa eikä torjuntaa, ohi menneellä ei syöttöä.
 * @param {Game} g @param {number} id @param {boolean} made @returns {Op[]}
 */
export function resultOps(g, id, made) {
  const e = g.events.find(x => x.id === id);
  if (!e || (e.type !== 'shot' && e.type !== 'ft')) throw new Error('ei heittoa: ' + id);
  const bad = made ? ['reb', 'blk'] : ['ast'];
  return [/** @type {Op} */ ({ op: 'set', id, patch: { made } }),
    ...(e.open ?? []).filter(k => bad.includes(k)).map(item => /** @type {Op} */ ({ op: 'resolve', id, item })),
    ...g.events.filter(c => c.parent === id && bad.includes(c.type)).map(c => /** @type {Op} */ ({ op: 'del', id: c.id }))];
}

/**
 * Kentällä olevat pelaajat jokaisen tapahtuman kohdalla: aloittajat (lineup korvaa joukkueen kokoonpanon) ja vaihdot. Ulos vaihdettu,
 * joka ei ollut kentällä, ohitetaan, eikä samaa pelaajaa lisätä kahdesti: virheellinen kirjaus ei kaada laskentaa. Määrää ei rajata
 * viiteen, koska väärin kirjatun vaihdon korjaus näkyy käyttöliittymässä.
 * @param {Game} g @returns {{after: Map<number, Record<Team, string[]>>, now: Record<Team, string[]>, entries: Record<string, number>}}
 *   after = kentällä tapahtuman jälkeen (id → joukkueittain), now = nyt, entries = vaihtoon tulot ('team:pid' → kerrat; aloitus on yksi)
 */
export function lineups(g) {
  const on = { home: new Set(), away: new Set() };
  const entries = {}, after = new Map();
  const enter = (t, pid) => { if (!on[t].has(pid)) { on[t].add(pid); entries[t + ':' + pid] = (entries[t + ':' + pid] ?? 0) + 1; } };
  for (const e of g.events) {
    if (e.type === 'lineup') { on[e.team] = new Set(); for (const pid of e.pids ?? []) enter(e.team, pid); }
    else if (e.type === 'sub') { for (const pid of e.out ?? []) on[e.team].delete(pid); for (const pid of e.in ?? []) enter(e.team, pid); }
    after.set(e.id, { home: [...on.home], away: [...on.away] });
  }
  return { after, now: { home: [...on.home], away: [...on.away] }, entries };
}

/** Plus-miinus: kentällä olleille onnistuneiden heittojen ja vapaaheittojen pisteet, omat plussana ja vastustajan miinuksena. @param {Game} g @returns {Record<string, number>} 'team:pid' → +/- */
export function plusMinus(g) {
  const { after } = lineups(g), out = {};
  for (const e of g.events) {
    if (!((e.type === 'shot' || e.type === 'ft') && e.made)) continue;
    const pts = e.type === 'shot' ? e.pts : 1, on = after.get(e.id);
    for (const t of /** @type {Team[]} */ (['home', 'away'])) for (const pid of on[t]) out[t + ':' + pid] = (out[t + ':' + pid] ?? 0) + (t === e.team ? pts : -pts);
  }
  return out;
}
