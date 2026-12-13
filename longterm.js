/* Stardiver: Planet Defense — long-term systems (workstream C): achievements and permanent upgrades.
   Pure logic like sim.js (no DOM, no timers), usable from node scripts. Data lives in data.js (D.achievements, D.perm).
   Saved in meta: meta.ach = { got: { id: 1 }, pend, kills, dn, title }, meta.perm = { key: level }.
   Achievement SP is never paid into a run in progress (it would raise that run's power): it waits in meta.ach.pend and
   sim.doPrestige pays it at the end of the run (sim achPay). Earned between runs (tree screen), it is paid at once.
   The sim applies permanent upgrades itself at run start (sim permRun); this file only buys them. */
(function (root) {
'use strict';
var D = null, Sim = null;
var WEAPONS = ['mortar', 'station', 'railgun', 'flak', 'tesla', 'missile', 'lance'];

function init(d, sim) { D = d; Sim = sim || null; }
function list() { return (D && D.achievements) || []; }
function byId(id) { var L = list(); for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i]; return null; }
function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
// Command Core (command.js through sim.js): Awards and the Depot open at a Command level
function open(meta, k) { return !Sim || !Sim.cmdHas || Sim.cmdHas(meta, k); }

/* ---------- save shape (also used to clean a loaded or old save) ---------- */
function ensure(meta) {
  if (!meta) return null;
  var a = meta.ach && typeof meta.ach === 'object' ? meta.ach : {};
  var got = {};
  if (a.got && typeof a.got === 'object') for (var k in a.got) if (a.got[k] && byId(k)) got[k] = 1;
  meta.ach = { got: got, pend: Math.max(0, num(a.pend, 0) | 0), kills: Math.max(0, num(a.kills, 0)), dn: Math.max(0, num(a.dn, 0) | 0),
    title: typeof a.title === 'string' && titleOk(meta, a.title, got) ? a.title : '' };
  var p = meta.perm && typeof meta.perm === 'object' ? meta.perm : {}, out = {};
  var P = (D && D.perm) || {};
  for (var pk in P) { var lv = Math.max(0, num(p[pk], 0) | 0); if (lv) out[pk] = Math.min(lv, P[pk].cost.length); }
  meta.perm = out;
  return meta.ach;
}
function titleOk(meta, t, got) { var L = list(); for (var i = 0; i < L.length; i++) if (L[i].title === t && got[L[i].id]) return true; return false; }
function has(meta, id) { return !!(meta && meta.ach && meta.ach.got && meta.ach.got[id]); }
function count(meta) { var n = 0, L = list(); for (var i = 0; i < L.length; i++) if (has(meta, L[i].id)) n++; return n; }
function titles(meta) { var out = [], L = list(); for (var i = 0; i < L.length; i++) if (L[i].title && has(meta, L[i].id)) out.push(L[i].title); return out; }
function setTitle(meta, t) { ensure(meta); if (t === '' || titleOk(meta, t, meta.ach.got)) { meta.ach.title = t; return true; } return false; }

// a run is "live" while it can still gain power from SP; achievement SP earned then waits for the run's end
function live(s) { return !!(s && !s.ended && !s.overrun); }
function grant(meta, id, s, out) {
  var a = byId(id); if (!a || has(meta, id)) return;
  ensure(meta); meta.ach.got[id] = 1;
  var sp = a.sp || 0;
  if (sp > 0) { if (live(s) && s.meta === meta) meta.ach.pend += sp; else { meta.sp += sp; meta.lifetimeSp += sp; } }
  if (out) out.push(a);
}

/* ---------- checks ---------- */
// per-run bookkeeping lives on the run (s.achRun); it is lost on a reload, like the wave in progress
function runRec(s) {
  if (!s.achRun) s.achRun = { wk: 0, wdn: 0, perf: 0, shieldRun: 0, shieldBroke: false };
  return s.achRun;
}
function zonesUp(s) { var n = 0; for (var i = 0; i < s.zones.length; i++) if (s.zones[i] > 0) n++; return n; }
function zonesFull(s) { for (var i = 0; i < s.zones.length; i++) if (s.zones[i] < D.world.zoneHP) return false; return true; }
function cond(a) { return a.when || {}; }

// sim events of one step (or one frame) of a run; returns the achievements earned by them
function onEvents(evs, s, meta) {
  var out = [];
  if (!s || !meta || !D || !D.achievements || !open(meta, 'awards')) return out;
  ensure(meta);
  var r = runRec(s), A = meta.ach, L = list();
  for (var i = 0; i < evs.length; i++) {
    var e = evs[i];
    if (e.k === 'wave') { r.wk = 0; r.wdn = 0; }
    else if (e.k === 'kill') { r.wk++; if (e.type === 'super') r.wdn++; }
    else if (e.k === 'shielddown') { r.shieldBroke = true; r.shieldRun = 0; }
    else if (e.k === 'warp') { for (var w = 0; w < L.length; w++) if (cond(L[w]).warp) grant(meta, L[w].id, s, out); }
    else if (e.k === 'clear') {
      // kills count once the wave is won (a reload replays the wave, so mid-wave kills are not banked twice)
      A.kills += r.wk; A.dn += r.wdn; r.wk = 0; r.wdn = 0;
      r.perf = e.perfect ? r.perf + 1 : 0;
      r.shieldRun++;
      for (var j = 0; j < L.length; j++) {
        var c = cond(L[j]); if (has(meta, L[j].id)) continue;
        if ((c.wave && e.w >= c.wave) || (c.kills && A.kills >= c.kills) || (c.dn && A.dn >= c.dn) || (c.perfectRun && r.perf >= c.perfectRun) ||
            (c.fullAt && e.w >= c.fullAt && zonesFull(s)) || (c.lastZone && zonesUp(s) === 1) || (c.shieldRun && r.shieldRun >= c.shieldRun))
          grant(meta, L[j].id, s, out);
      }
    }
    else if (e.k === 'upgrade') {
      for (var u = 0; u < L.length; u++) {
        var cu = cond(L[u]); if (has(meta, L[u].id)) continue;
        if (cu.level && e.L >= cu.level) grant(meta, L[u].id, s, out);
        else if (cu.drones && s.drones && s.drones.length >= cu.drones) grant(meta, L[u].id, s, out);
        else if (cu.allBuilt) { var all = true; for (var q = 0; q < WEAPONS.length; q++) if (!(s.levels[WEAPONS[q]] >= 1)) { all = false; break; } if (all) grant(meta, L[u].id, s, out); }
      }
    }
  }
  return out;
}
// meta-only checks (tree, mastery, permanent upgrades, runs); call after any change between runs and at a run's end
function checkMeta(meta, s, forcedEnd) {
  var out = [];
  if (!meta || !D || !D.achievements || !open(meta, 'awards')) return out;
  ensure(meta);
  var L = list(), T = meta.tree || {}, br = ['mortar', 'station', 'railgun'];
  var any8 = false, all8 = true, mast = 0;
  for (var b = 0; b < br.length; b++) { var t = T[br[b]] || {}; if (t.tiers >= 8) any8 = true; else all8 = false; mast = Math.max(mast, t.mastery || 0); }
  var permN = 0; for (var pk in meta.perm) permN += meta.perm[pk];
  for (var i = 0; i < L.length; i++) {
    var c = cond(L[i]); if (has(meta, L[i].id)) continue;
    if ((c.runs && meta.runs >= c.runs) || (c.tier8 && any8) || (c.tree && all8) || (c.mastery && mast >= c.mastery) || (c.perm && permN >= c.perm) ||
        (c.prestige && forcedEnd === false))
      grant(meta, L[i].id, s, out);
  }
  return out;
}
// the run just ended (prestige or overrun): forced = overrun. Call before sim.doPrestige so its SP is paid with the run's.
function onRunEnd(s, meta, forced) { return checkMeta(meta, s, !!forced); }

/* ---------- permanent upgrades (bought with SP between runs; they never add damage) ---------- */
function permDefs() { var P = (D && D.perm) || {}, out = [];
  for (var k in P) { if (P[k].needs && !needsOk(P[k].needs)) continue; if (k === 'readout' && Sim && Sim.cmdOn && Sim.cmdOn()) continue;   // the Command Core gives the readout
    out.push(k); } return out; }
// briefing needs perks.js to read s.perkChoices (set by sim permRun); D.perks.runChoices says it does
function needsOk(n) { if (n === 'perks') return !!(D.perks && D.perks.on !== false && D.perks.choices > 0 && D.perks.runChoices); return true; }
function permLv(meta, k) { return meta && meta.perm && meta.perm[k] > 0 ? meta.perm[k] | 0 : 0; }
function permCost(meta, k) { var P = D.perm && D.perm[k]; if (!P) return Infinity; var lv = permLv(meta, k); return lv < P.cost.length ? P.cost[lv] : Infinity; }
function buyPerm(meta, k) {
  if (permDefs().indexOf(k) < 0 || !open(meta, 'depot')) return false;
  ensure(meta); var c = permCost(meta, k); if (!(c <= meta.sp)) return false;
  meta.sp -= c; meta.perm[k] = permLv(meta, k) + 1; return true;
}
// what a level gives, as text
function permText(k, lv) {
  var P = D.perm[k]; if (!P || lv <= 0) return '';
  var v = P.levels[Math.min(lv, P.levels.length) - 1];
  return (P.fmt || '{v}').replace('{v}', v);
}
// game speeds the speed button cycles through
function speeds(meta) { var o = permLv(meta, 'overdrive'); return o > 0 && D.perm && D.perm.overdrive ? [1, 2].concat(D.perm.overdrive.levels.slice(0, o)) : [1, 2]; }
function nextSpeed(cur, meta) { var L = speeds(meta), i = L.indexOf(cur); return L[(i + 1) % L.length] || 1; }

// next wave contents, for the Tactical Readout (counts by bot type, the boss, the number of fronts)
function nextWave(s) {
  if (!Sim) return null; var w = s.wave + 1, c = {};
  try { var L = Sim.waveList(w); for (var i = 0; i < L.length; i++) c[L[i].type] = (c[L[i].type] || 0) + 1; } catch (e) { return null; }
  return { w: w, counts: c, boss: Sim.bossType(w), fronts: D.battle && D.battle.fronts ? D.battle.fronts(w) : 1 };
}

var API = { init: init, open: open, list: list, byId: byId, ensure: ensure, has: has, count: count, titles: titles, setTitle: setTitle,
  onEvents: onEvents, checkMeta: checkMeta, onRunEnd: onRunEnd, grant: grant,
  permDefs: permDefs, permLv: permLv, permCost: permCost, buyPerm: buyPerm, permText: permText, speeds: speeds, nextSpeed: nextSpeed, nextWave: nextWave };
if (typeof module !== 'undefined') module.exports = API; else root.SDLong = API;
})(this);
