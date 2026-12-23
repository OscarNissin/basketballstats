// Ottelun jakaminen usean laitteen kesken (yhteiskirjaus). Jokainen muutos (core/game.js, applyOp) lähetetään palvelimelle, joka
// antaa kaikille laitteille saman järjestyksen. Laite pitää vahvistetun tilan (conf = palvelimen muutokset järjestyksessä) ja
// lähettämättömät omat muutokset (pending); näkyvä ottelu on conf + pending. Ilman verkkoa muutokset jäävät jonoon ja lähtevät,
// kun yhteys palaa. Tila säilyy laitteella ('bbstats-sync'), joten sivun uudelleenlataus jatkaa jakamista.
import { applyOp, checkOp, checkGame, ID_BLOCK } from '../core/game.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

/** @typedef {import('../core/game.js').Game} Game */
/** @typedef {import('../core/game.js').Op} Op */
/**
 * token = jakoavain, slot = laitteen numero (id-lohko), conf = vahvistettu ottelu, since = viimeisin haettu muutosnumero,
 * pending = lähettämättömät tai vahvistamattomat omat muutokset, next = seuraavan oman muutoksen numero (cid = slot.next).
 * role = tämän laitteen rooli: pääkirjaaja ei kysy avustajille siirrettyjä jatkokysymyksiä, avustaja kysyy ne heti;
 * take = avustajan täydentämät siirretyt kohdat (null = kaikki siirretyt).
 * @typedef {{token: string, slot: number, conf: Game, since: number, pending: {cid: string, op: Op}[], next: number,
 *   role?: 'main' | 'helper', take?: import('../core/game.js').OpenItem[] | null}} Shared
 */
/** @typedef {{state: 'ok' | 'offline' | 'error', code?: string}} Status */

const KEY = 'bbstats-sync';
const TIMEOUT = 10000, PUSH_MAX = 200, PULL_PAGES = 20;

/** @type {Shared | null} */
let st = load();
let busy = false;
/** @type {Status} */
let status = { state: 'ok' };

function load() { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch { return null; } }
function save() { try { if (st) localStorage.setItem(KEY, JSON.stringify(st)); else localStorage.removeItem(KEY); } catch { /* tila säilyy muistissa */ } }

/** Palvelimen funktio; virheen viesti on koodi: 'network', 'server' tai palvelimen err_-koodi. @param {string} name @param {object} args */
async function rpc(name, args) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    let r;
    try {
      r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', signal: ctl.signal,
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    } catch { throw new Error('network'); }
    const body = await r.json().catch(() => null);
    if (!r.ok) throw new Error(/^err_[a-z_]+$/.test(body?.message ?? '') ? body.message : 'server');
    return body;
  } finally { clearTimeout(timer); }
}

export const shared = () => !!st;
export const token = () => st?.token ?? null;
export const pendingCount = () => st ? st.pending.length : 0;
export const getStatus = () => status;
/** Laitteen rooli; jakamisen aloittaja on oletuksena pääkirjaaja, liittyneet avustajia. */
export const role = () => st ? st.role ?? (st.slot === 0 ? 'main' : 'helper') : null;
export const take = () => st?.take ?? null;
/** @param {'main' | 'helper'} r */
export function setRole(r) { if (st) { st.role = r; save(); } }
/** @param {import('../core/game.js').OpenItem[] | null} items */
export function setTake(items) { if (st) { st.take = items; save(); } }

/** Näkyvä ottelu: vahvistettu tila ja omat vahvistamattomat muutokset. @returns {Game} */
function view() {
  const g = structuredClone(/** @type {Shared} */ (st).conf);
  for (const p of /** @type {Shared} */ (st).pending) if (checkOp(g, p.op)) applyOp(g, p.op);
  return g;
}

/** Jakamisen aloitus nykyisellä ottelulla; tämä laite on numero 0. @param {Game} game */
export async function share(game) {
  const r = await rpc('share_game', { p_base: game });
  st = { token: r.token, slot: 0, conf: structuredClone(game), since: 0, pending: [], next: 1 };
  status = { state: 'ok' };
  save();
}

/** Liittyminen jaettuun otteluun: ottelu jakamisen alussa ja kaikki sen jälkeiset muutokset. @param {string} tok @returns {Promise<Game>} */
export async function join(tok) {
  const r = await rpc('join_game', { p_token: tok });
  const conf = checkGame(r.base);
  conf.seq = r.slot * ID_BLOCK + 1;
  const s = { token: tok, slot: r.slot, conf, since: 0, pending: [], next: 1 };
  await pull(s);
  st = s; status = { state: 'ok' };
  save();
  return view();
}

/** Tämän laitteen muutos jonoon (ottelu on jo muutettu). @param {Op} op */
export function record(op) {
  if (!st) return;
  st.pending.push({ cid: st.slot + '.' + st.next++, op: structuredClone(op) });
  save();
}

/**
 * Palvelimen muutokset vahvistettuun tilaan. Oma muutos jonon kärjessä vain vahvistuu; muu muutos muuttaa näkyvää ottelua.
 * @param {Shared} s @returns {Promise<boolean>} muuttuiko näkyvä ottelu
 */
async function pull(s) {
  let changed = false;
  for (let page = 0; page < PULL_PAGES; page++) {
    const r = await rpc('pull_ops', { p_token: s.token, p_since: s.since });
    for (const { n, cid, op } of r.ops) {
      if (checkOp(s.conf, op)) applyOp(s.conf, op);
      const k = s.pending.findIndex(p => p.cid === cid);
      if (k === 0) s.pending.shift();
      else { if (k > 0) s.pending.splice(k, 1); changed = true; }
      s.since = n;
    }
    if (!r.more) break;
  }
  return changed;
}

/** Lähetys ja haku. Palauttaa uuden näkyvän ottelun, jos toisen laitteen muutoksia tuli, muuten null. @returns {Promise<Game | null>} */
export async function tick() {
  if (!st || busy) return null;
  const s = st;
  busy = true;
  try {
    if (s.pending.length) await rpc('push_ops', { p_token: s.token, p_ops: s.pending.slice(0, PUSH_MAX) });
    const changed = await pull(s);
    if (st !== s) return null;
    status = { state: 'ok' };
    save();
    return changed ? view() : null;
  } catch (e) {
    status = { state: e.message === 'network' ? 'offline' : 'error', code: e.message };
    return null;
  } finally { busy = false; }
}

/** Jakamisen lopetus tällä laitteella: ottelu jää laitteelle, palvelimelle ei lähetetä enää mitään. */
export function stop() { st = null; status = { state: 'ok' }; save(); }
