// Ottelun laskenta ilman DOMia: box score, joukkueiden vertailu, joukkuevirheet, kentän alueet ja kokoonpanon jäsennys.
// Ottelu (Game) on sama rakenne, joka tallennetaan laitteelle (localStorage 'bbstats-v1').

/** @typedef {'home' | 'away'} Team */
/** @typedef {{id: string, num: string, name: string}} Player */
/**
 * Tapahtuma. `pid` puuttuu (null), kun tilasto kirjataan joukkueelle. `parent` = heitto tai virhe, johon syöttö, levypallo tai
 * virheen kohde liittyy. Heitolla x ja y kentän koordinaatteina senttimetreinä (puolikenttä 1500 × 1400, kori (750, 157.5)).
 * @typedef {{id: number, period: string, type: 'shot' | 'ft' | 'reb' | 'ast' | 'stl' | 'blk' | 'tov' | 'foul' | 'fd', team: Team,
 *   pid: string | null, parent?: number, pts?: 2 | 3, kind?: string, fb?: boolean, made?: boolean, off?: boolean, x?: number, y?: number}} GameEvent
 */
/** @typedef {{home: {name: string, players: Player[]}, away: {name: string, players: Player[]}, period: string, events: GameEvent[], seq: number, homeLeft?: boolean}} Game */
/** @typedef {{pts: number, fgm: number, fga: number, tpm: number, tpa: number, ftm: number, fta: number, oreb: number, dreb: number, ast: number, stl: number, blk: number, tov: number, pf: number, fd: number}} StatLine */

export const PERIODS = ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2', 'OT3'];
export const KINDS = ['layup', 'jump', 'dunk', 'hook', 'floater', 'tip'];

/** @param {Team} t @returns {Team} */
export const other = t => t === 'home' ? 'away' : 'home';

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

/** Vanhojen versioiden heittotyypit (englanninkieliset nimet) avaimiksi. Muuttaa ottelua paikallaan. @param {Game} g @returns {Game} */
export function migrate(g) {
  const old = { 'Layup': 'layup', 'Jump shot': 'jump', 'Dunk': 'dunk', 'Hook': 'hook', 'Floater': 'floater', 'Tip-in': 'tip' };
  for (const e of g.events) if (e.type === 'shot' && old[e.kind]) e.kind = old[e.kind];
  return g;
}
