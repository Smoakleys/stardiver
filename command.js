/* Stardiver: Planet Defense — Command Core: the planet's command level (ease into everything).
   Pure logic like sim.js (no DOM, no timers). The table is data (D.command.levels); sim.js, weapons2.js, strike.js,
   perks.js, enemies2.js, longterm.js and the UI all ask this file what is open, so the sim and the UI gate from one table.
   Saved in meta.cmd = { lv, best, built }. A level is earned by reaching its wave in any run: check(s) runs at every wave start and clear,
   raises the level as far as the best wave (and, for the late levels, lifetime SP) allows and pushes a 'cmdup' event { lv, adds, foes } for each new level.
   With D.command missing or on: false every check says "open" (the old game, for A/B measurement). */
(function (root) {
let D = null;

function init(d) { D = d; }
function C() { return D && D.command; }
function on() { const c = C(); return !!(c && c.on && c.levels && c.levels.length); }
function levels() { return on() ? C().levels : []; }
function maxLv() { const L = levels(); return L.length ? L[L.length - 1].lv : 1; }
function ensure(meta) {
  if (!meta) return null;
  const n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d, c = meta.cmd && typeof meta.cmd === 'object' ? meta.cmd : {};
  const built = {};   // weapons built once stay built in every later run (station, railgun): build once, like a base
  if (c.built && typeof c.built === 'object') for (const k in c.built) if (c.built[k]) built[k] = 1;
  meta.cmd = { lv: Math.max(1, Math.min(maxLv(), n(c.lv, 1) | 0)), best: Math.max(0, n(c.best, 0) | 0), built };
  return meta.cmd;
}
function level(meta) { if (!on()) return maxLv(); return meta && meta.cmd ? meta.cmd.lv | 0 || 1 : 1; }
function entry(lv) { const L = levels(); for (let i = 0; i < L.length; i++) if (L[i].lv === lv) return L[i]; return null; }
// the Command level at which key opens (weapon, system or enemy type); 0 when the table never mentions it
function unlockLv(key) { for (const e of levels()) if ((e.adds && e.adds.indexOf(key) >= 0) || (e.foes && e.foes.indexOf(key) >= 0)) return e.lv; return 0; }
function has(meta, key) {
  if (!on()) return true;
  const at = unlockLv(key);
  return at === 0 ? true : level(meta) >= at;   // keys the table does not list are always open
}
// the latest value of a per-level table field (cap / mounts / fronts) for this Command level
function field(meta, f, k) {
  let v; const lv = level(meta);
  for (const e of levels()) { if (e.lv > lv) break; if (e[f] && k !== undefined ? e[f][k] !== undefined : e[f] !== undefined) v = k !== undefined ? e[f][k] : e[f]; }
  return v;
}
function cap(meta, wp) { if (!on()) return Infinity; if (!has(meta, wp)) return 0; const v = field(meta, 'cap', wp); return v === undefined ? Infinity : v; }
function mounts(meta, wp) { if (!on()) return Infinity; if (!has(meta, wp)) return 0; const v = field(meta, 'mounts', wp); return v === undefined ? Infinity : v; }
function fronts(meta) { if (!on()) return 0; const v = field(meta, 'fronts'); return v > 0 ? v : 0; }
function foe(meta, type) { if (!on()) return true; const at = unlockLv(type); return at === 0 || level(meta) >= at; }
// the next level and what it takes: { lv, wave, adds, have (best wave so far) } or null at the top
function next(meta, s) {
  if (!on()) return null;
  const e = entry(level(meta) + 1); if (!e) return null;
  return { lv: e.lv, wave: e.wave || 0, sp: e.sp || 0, haveSp: meta ? meta.lifetimeSp || 0 : 0, adds: e.adds || [], foes: e.foes || [], have: best(meta, s) };
}
// the furthest wave reached in any run (a level opens on reaching its wave, not on beating it). Clearing wave n reaches n + 1 at
// once: what it unlocks opens in the calm of the break, under a HUD that already says n + 1, not as the next wave hits
function best(meta, s) { return Math.max(meta && meta.bestWave || 0, meta && meta.cmd ? meta.cmd.best || 0 : 0, s && s.meta === meta ? Math.max(s.highestCleared ? s.highestCleared + 1 : 0, s.wave || 0) : 0); }
// what the player is working towards: the next unlock, then (after the last one) the next wave award and what it pays.
// { wave, base (the milestone before it), have, sp } with next = the unlock entry when it is one; null when everything is done
function goal(meta, s) {
  const n = next(meta, s), have = best(meta, s);
  if (n) { const cur = entry(level(meta)); return { next: n, wave: Math.max(1, n.wave), base: cur ? cur.wave || 0 : 0, have, sp: 0 }; }
  if (!on() || !meta) return null;
  const got = meta.ach && meta.ach.got || {}, L = levels();
  let base = L.length ? L[L.length - 1].wave || 0 : 0;
  for (const a of D.achievements || []) { const w = a.when && a.when.wave; if (!w) continue;
    if (w <= L[L.length - 1].wave || got[a.id]) { base = Math.max(base, w); continue; }
    return { next: null, wave: w, base, have, sp: (a.sp || 0) + (w === 50 && !meta.w50 ? D.wave.first50 || 0 : 0) }; }
  return null;
}
// at a wave start (and clear): raise the level as far as the furthest wave reached allows. Returns the new levels.
function check(s) {
  if (!on() || !s || !s.meta) return [];
  const m = s.meta; ensure(m);
  m.cmd.best = best(m, s);
  const out = [];
  for (;;) { const e = entry(m.cmd.lv + 1); if (!e || !earned(m, e)) break;
    m.cmd.lv = e.lv; out.push(e);
    s.events.push({ k: 'cmdup', lv: e.lv, adds: (e.adds || []).slice(), foes: (e.foes || []).slice() }); }
  return out;
}
// a level is earned by reaching its wave (in any run) and, for the late levels, lifetime SP
function earned(meta, e) { return (meta.cmd.best || 0) >= (e.wave || 0) && (meta.lifetimeSp || 0) >= (e.sp || 0); }
// one number for the player (owner, 2026-12-16): the Commander level IS the wave level. lv stays the internal index;
// the player only ever sees waves: wave(lv) is the level number shown for an unlock, commander() the player's level.
function wave(lv) { const e = entry(lv); return Math.max(1, e ? e.wave || 0 : 1); }
function commander(meta, s) { return Math.max(1, best(meta, s)); }
// the level a save should be at from its best wave alone (old saves were on another table: re-derived on load)
function fromBest(meta) { let lv = 1; for (const e of levels()) if (earned(meta, e)) lv = e.lv; return lv; }
function info(key) { const c = C(); return (c && c.info && c.info[key]) || { name: key, what: '', do: '' }; }
// spawn window of an early wave (null: the normal one)
function early(w, meta) { const c = C(); if (!on() || !c.early || !(w >= 1 && w <= c.early.length)) return null;
  return meta && c.earlyBelow && level(meta) >= c.earlyBelow ? null : c.early[w - 1]; }   // only for a new commander

const API = { fromBest, wave, commander, init, on, levels, maxLv, ensure, level, entry, unlockLv, has, cap, mounts, fronts, foe, next, goal, best, check, info, early };
if (typeof module !== 'undefined') module.exports = API; else root.SDCommand = API;
})(this);
