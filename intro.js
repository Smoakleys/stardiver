/* Stardiver: Planet Defense — first-sighting intro for each enemy kind and each new defense.
   window.SDIntro = { handle(evs, s, meta, dtReal), view(), active(), timeScale(), seen(meta, key), reset(), KINDS, DEFS }
   The first time ever (per save: meta.seen = { mite: 1, ... }) an enemy kind spawns in live play, or a defense is first built,
   a cinematic plays (owner: "we should almost pause or zoom in on them hard", then "tap to move off of the visual intro"):
     0.00-0.55  punch-in: the camera drives in hard on the unit (3.2x-3.6x) on a spring curve (leaves at rest, most of the way
                in 0.35 s, no overshoot), the unit gliding in a straight line to its spot, while the game eases into heavy slow
                motion (time scale 1 -> 0.1 over 0.25 s; ui.js steps the sim every frame, so slow motion is smooth). Never a full
                stop, never a pause control.
     0.30-1.70  the warp-in plays out in slow motion, letterbox bars in, the name tag slams in at 1.0 s, the rest of the
                battle dims around the unit and the unit is drawn on top of everything (render.js), the HUD fades away.
     1.70-      it holds there, in near-pause slow motion (0.05), until the player taps anywhere (taps count from 1.15 s, once
                the name is up). The shown enemy takes no damage while it is shown (sim.js skips bot.spot).
     tap        release: game speed eases back to 1x over 0.4 s, the camera eases back out (0.8 s), the bars and dim leave.
   The intro itself runs on real time. Not in away play (window.SDAway hook moves the watermark past bots born there), not
   while the player drags or pinches (it waits). Every tap during an intro is the intro's: it never reaches the battle.
   An intro waits while a menu or the stats sheet is open (never played unseen behind it), and closes a details bubble or
   enemy card that would sit over the unit. Queued kinds play one at a time; after two in a row normal speed runs 1.5 s before the next. Reduced motion (body class
   sdh-calm): a softer zoom (x0.75) and a milder slow motion (0.3). Splinters share their Splitter's intro. Elites (any type)
   get one intro of their own. */
(function (root) {
'use strict';

// TAP_SEEN: a tap moves on only once "tap to continue" is half in (a tap 0.15 s after the name landed skipped it unread)
var TAP_SEEN = 0.15, T = 2.9, HOLD = 1.7, TAP_MIN = 1.15, OUT = 0.8, SLOW_HOLD = 0.05, GAP = 0.6, CHAIN_GAP = 1.5, BAR_IN = 0.3, BAR_OUT = 0.4, RETURN_AT = 2.1, END_FAST = 0.25;
var PUNCH = 0.55, SLOW = 0.1, SLOW_CALM = 0.3, SLOW_IN = 0.25, SLOW_OUT = 0.4, TAG_AT = 1.0, BACK_T = 0.8;
// name, role (2-3 words): what the tag shows
var KINDS = {
  mite:     { name: 'MITE', role: 'swarms in' },
  dropper:  { name: 'DROPPER', role: 'lands, drills' },
  bulwark:  { name: 'BULWARK', role: 'armored rammer' },
  hive:     { name: 'HIVE', role: 'launches Mites' },
  boss:     { name: 'WARDEN', role: 'rams the planet' },   // not called a boss: one comes almost every wave (blind review 2026-12-23)
  super:    { name: 'DREADNOUGHT', role: 'boss' },
  gunship:  { name: 'GUNSHIP', role: 'shoots back' },
  aegis:    { name: 'AEGIS', role: 'shields allies' },
  jammer:   { name: 'JAMMER', role: 'knocks out guns' },
  splitter: { name: 'SPLITTER', role: 'bursts apart' },
  elite:    { name: 'ELITE', role: 'tougher, richer' }
};
// defenses: the first time each one is built, it gets the same kind of intro, in the defenses' gold (key 'def:<wp>')
var DEFS = {
  mortar:  { name: 'MORTAR', role: 'explosive artillery' },   // the first defense: shown by the tutorial (or at wave 1 if skipped)
  station: { name: 'DRONE STATION', role: 'hunter drones' },
  railgun: { name: 'RAILGUN', role: 'piercing beam' },
  flak:    { name: 'FLAK BATTERY', role: 'airburst shells' },
  tesla:   { name: 'TESLA COIL', role: 'chain lightning' },
  missile: { name: 'MISSILE POD', role: 'homing missiles' },
  lance:   { name: 'BEAM LANCE', role: 'sweeping beam' }
};
var SILENT = { splinter: 1 };   // seen without an intro of their own
// the first time a defense gets its second gun (level 10; data.js mounts / mounts2), the same intro on the new gun (key 'gun2:<wp>')
var GUN_NAMES = { mortar: 'MORTAR', railgun: 'RAILGUN', flak: 'FLAK BATTERY', tesla: 'TESLA COIL', missile: 'MISSILE POD', lance: 'BEAM LANCE' };
var gunN = {};         // guns per defense as of the last frame (only increases start an intro)

var cur = null;        // { key, bot, t, tag, prev, end, ended, endT, took }
var queue = [];        // [{ key, bot }]
var gapT = 0, lastS = null, mark = 0, played = 0, chain = 0, sinceEnd = 99;

function Cam() { var c = root.SDCamera; return c && c.pinTo && c.get ? c : null; }
function seenMap(meta) { if (!meta) return {}; if (!meta.seen || typeof meta.seen !== 'object') meta.seen = {}; return meta.seen; }
function seen(meta, key) { return !!seenMap(meta)[key]; }
function queued(key) { if (cur && cur.key === key) return true; for (var i = 0; i < queue.length; i++) if (queue[i].key === key) return true; return false; }
// the one to show: the newest of its kind that is still well out from the planet (owner, 2026-12-17: the Mite intro framed
// empty space; the one it held on had reached the planet and gone). Newest = furthest out = on screen longest.
function nearPlanet(b) { var D = root.SD_DATA, P = D && D.world ? D.world.planetR : 40; return Math.hypot(b.x, b.y) < P + 40; }
function freshest(s, key, not) { var best = null;
  for (var i = s.bots.length - 1; i >= 0; i--) { var o = s.bots[i]; if (o === not || !(o.hp > 0) || !matches(o, key)) continue; if (!nearPlanet(o)) return o; if (!best) best = o; }
  return best; }
function alive(s, b) { return !!(b && b.hp > 0 && s.bots.indexOf(b) >= 0); }
function keyOf(b, which) { return which === 'elite' ? 'elite' : b.type; }
function matches(b, key) { return key === 'elite' ? !!b.elite : b.type === key; }
function calm() { var d = root.document; return !!(d && d.body && d.body.classList && d.body.classList.contains('sdh-calm')); }
// hard zoom: 3.6x on small units down to 3.2x on the biggest, never so far that the unit is wider than 40% of the short screen side
function drawK(size) { return 1.05 * (1 + 0.35 * Math.max(0, Math.min(1, (30 - (+size || 6)) / 25))); }   // render.js draws units this much bigger
function zoomFor(b) {
  var sz = +b.size || 6, z = sz >= 24 ? 3.2 : sz >= 16 ? 3.3 : sz >= 11 ? 3.4 : 3.6;
  var R = root.SDRender, v = R && R.getView ? R.getView() : null;
  if (v && v.K > 0 && v.zoom > 0) { var base = v.K / v.zoom, short = Math.min(v.w || 390, v.h || 844), fit = 0.4 * short / (sz * drawK(sz) * 1.6 * base); if (fit > 1) z = Math.min(z, fit); }
  return calm() ? 1 + (z - 1) * 0.75 : z;
}
function defZoom(wp) { var z = wp === 'station' ? 2.3 : 2.6; return calm() ? 1 + (z - 1) * 0.75 : z; }
function label(b, key) {
  var k = KINDS[key] || { name: String(key).toUpperCase(), role: '' }, name = k.name;
  if (key === 'elite' && KINDS[b.type]) name = 'ELITE ' + KINDS[b.type].name;
  return { name: name, role: k.role, text: name + (k.role ? ' · ' + k.role : '') };
}

// away play: bots born there were never seen spawning, so they never start an intro
(function hookAway() {
  var A = root.SDAway = root.SDAway || {}, prev = typeof A.events === 'function' ? A.events : null;
  A.events = function (evs, st) {
    if (prev) { try { prev(evs, st); } catch (e) { /* other hooks never break this one */ } }
    if (st && st.nextId !== undefined) { lastS = st; mark = st.nextId; queue.length = 0; }   // and nothing queued before leaving plays late
  };
})();

function defPoint(s, wp) {
  var Sm = root.SDSim, Dd = root.SD_DATA, P = Dd && Dd.world ? Dd.world.planetR : 60;
  if (wp === 'station' && Sm && Sm.stationPos) return Sm.stationPos(s, 0);
  var ms = (s.mounts || []).filter(function (m) { return m.wp === wp; });
  if (!ms.length) return null;
  var m = ms[ms.length - 1]; for (var i = 0; i < ms.length; i++) if ((+ms[i].id || 0) > (+m.id || 0)) m = ms[i];   // the newest gun
  return { x: Math.cos(m.ang) * P, y: Math.sin(m.ang) * P };
}
function startDef(s, meta, q) {
  var p = defPoint(s, q.wp); if (!p) return false;
  seenMap(meta)[q.key] = 1;
  var C = Cam(), g = C ? C.get() : null, prev = null, sx, sy, z = defZoom(q.wp);
  if (g) {
    prev = { x: g.x, y: g.y, zoom: g.zoom, pin: g.pin && g.pin.key !== 'intro' ? g.pin : null };
    var R = root.SDRender, v = R && R.getView ? R.getView() : null;
    sx = v ? v.cx : undefined; sy = v ? v.cy : undefined;
    C.pinTo(p.x, p.y, sx, sy, z, PUNCH, 'intro', 'out');
    var np = C.get().pin; if (np) { sx = np.sx; sy = np.sy; }
  }
  var k = q.tag || DEFS[q.wp];
  cur = { key: q.key, def: q.wp, bot: null, type: 'def', t: 0, tag: { name: k.name, role: k.role, text: k.name + ' \u00b7 ' + k.role }, prev: prev, sx: sx, sy: sy,
    ended: false, endT: 0, took: g ? g.took : 0, returned: false, rel: Infinity, wait: 0, tapA0: 0, meta: meta, q: q, x: p.x, y: p.y, size: 16, elite: false, zoom: z, slow: calm() ? SLOW_CALM : SLOW };
  played++; noteStart();
  var A = root.SDAudio; if (A && typeof A.cue === 'function') { try { A.cue('intro', p.x, p.y); } catch (e) { /* sound never breaks this */ } }
  return true;
}
function start(s, meta, q) {
  var U = root.SDUI; if (U && U.stopHold) U.stopHold();   // a held buy button's release is the intro's tap now: let go of it first
  if (q.def) return startDef(s, meta, q);
  var C = Cam(), g = C ? C.get() : null;
  var b = alive(s, q.bot) && !nearPlanet(q.bot) ? q.bot : freshest(s, q.key, null);
  if (!b) return false;   // none left alive: stays unseen, the next one starts it
  seenMap(meta)[q.key] = 1;
  if (q.key === 'splitter') seenMap(meta).splinter = 1;
  var prev = null, sx, sy, bz = zoomFor(b);
  if (g) {
    prev = { x: g.x, y: g.y, zoom: g.zoom, pin: g.pin && g.pin.key !== 'intro' ? g.pin : null };
    var R = root.SDRender, v = R && R.getView ? R.getView() : null;
    sx = v ? v.cx : undefined; sy = v ? v.cy : undefined;
    C.pinTo(b.x, b.y, sx, sy, bz, PUNCH, 'intro', 'out');
    var np = C.get().pin; if (np) { sx = np.sx; sy = np.sy; }   // the resolved screen point, so per-frame re-pins keep the same key
  }
  cur = { key: q.key, bot: b, type: b.type, t: 0, tag: label(b, q.key), prev: prev, sx: sx, sy: sy, ended: false, endT: 0, took: g ? g.took : 0, returned: false, rel: Infinity, wait: 0, tapA0: 0, meta: meta, q: q,
    x: b.x, y: b.y, size: b.size || 6, elite: q.key === 'elite', zoom: bz, slow: calm() ? SLOW_CALM : SLOW };
  b.spot = true;   // shown: it takes no damage until the player taps on (sim.js damage)
  played++; noteStart();
  var A = root.SDAudio; if (A && typeof A.cue === 'function') { try { A.cue('intro', b.x, b.y); } catch (e) { /* sound never breaks this */ } }
  return true;
}
function noteStart() {
  if (sinceEnd > CHAIN_GAP) chain = 0;
  // the stage is the intro's: a details bubble or an enemy card left open would sit over the unit (owner's report), so they close
  var A = root.SDRail; if (A && A.bubble && A.closeBubble) { try { A.closeBubble(); } catch (e) { /* never breaks the intro */ } }
  var IR = root.SDInRunUI; if (IR && IR.closeCard) { try { IR.closeCard(); } catch (e) { /* same */ } }
}
// something the player has open over the battle (a menu, the stats sheet): a queued intro waits for it to close, so it is
// never played (and marked seen) behind it, and the menu stays usable (every tap during an intro is the intro's)
// A tutorial card on screen (Vega waiting on the player) goes first too: the intro waits for it to be done, up to TUT_WAIT
// seconds, then the card steps aside. And never in the middle of the player's own tapping: an intro that started right under
// a finger took the tap meant for a button (playtester's report), so it waits until the taps pause for TAP_CALM.
// pacing (owner, 2026-12-16: "don't get rid of cinematics, restructure so things just go more naturally"): never two back to
// back. What the player just bought (a build, a second gun) plays right away, DEF_GAP s after anything before it (owner,
// 2026-12-16: the "Second ..." came late when buying several); a new enemy waits for BREATHE s of play after the last one.
// A boss is the exception (blind review 2026-12-23: the first Warden came and died unannounced, its intro played on the next
// wave's): it goes ahead of other enemies and waits only BOSS_GAP s after the last intro. A held intro moves on by itself
// after HOLD_MAX s without a tap, so an unattended phone never sits in slow motion while the planet is hit.
var BREATHE = 6, DEF_GAP = 1, BOSS_GAP = 2, HOLD_MAX = 6, STALE = 40, GUN2_LATE = 2.5, zFor = null, zMax = 0;
function isBoss(q) { return !q.def && !!q.bot && (q.bot.boss || q.bot.type === 'super' || q.key === 'boss' || q.key === 'super'); }
function rank(q) { return q.key === 'def:mortar' ? -1 : q.def ? 0 : isBoss(q) ? 0.5 : 1; }
// mode: 'def' = only the player's own buys, 'pri' = buys and bosses, falsy = anything
function pickNext(s, mode) {
  var bi = -1;
  for (var i = 0; i < queue.length; i++) { var q = queue[i]; if (mode && !q.def && !(mode === 'pri' && isBoss(q))) continue;
    if (bi < 0 || rank(q) < rank(queue[bi])) bi = i; }
  return bi < 0 ? null : queue.splice(bi, 1)[0];
}
function bossLive(s) { if (!s || !s.bots) return false; for (var i = 0; i < s.bots.length; i++) { var b = s.bots[i]; if (b.hp > 0 && (b.boss || b.type === 'super' || b.type === 'boss')) return true; } return false; }
function defWaiting() { for (var i = 0; i < queue.length; i++) if (queue[i].def) return true; return false; }
function bossWaiting() { for (var i = 0; i < queue.length; i++) if (isBoss(queue[i]) && queue[i].bot.hp > 0) return true; return false; }
function gapOK() { return gapT <= 0 || (BREATHE - gapT >= DEF_GAP && defWaiting()) || (BREATHE - gapT >= BOSS_GAP && bossWaiting()); }
// the tutorial asks these: is an intro due right now (so an optional card should step aside), and is it a boss
function due() { return !cur && queue.length > 0 && gapOK() && !(shopping() && !defWaiting()); }
function bossDue() { return due() && bossWaiting(); }
// owner (2026-12-20): "Intro scenes need to not interrupt tutorial stuff (mortar upgrade example)". A tutorial step the player
// is on (its card up, or them carrying it out in the Upgrades panel) always goes first; every step ends by itself within ~30 s,
// so TUT_WAIT is only a safety net. And a new enemy never cuts into the player's shopping: while the Upgrades panel is open
// and they tapped in the last SHOP_CALM s, only what they just bought may play (a 1.2 s gap between upgrades was enough
// for an enemy intro to yank the camera away mid-upgrade).
// What the player just built is the answer to their tap, so it plays on that tap (frame film 2026-12-25: a showcase that came
// a second after the buy, once the taps paused, landed on the next buy tap, which it ate or was skipped by).
var CALM_MAX = 3, calmWait = 0, TUT_WAIT = 60, TAP_CALM = 1.4, SHOP_CALM = 4, BUY_NOW = 0.35, heldT = 0, lastDown = -1e9, boughtAt = -1e9;
function nowS() { return root.performance ? root.performance.now() / 1000 : Date.now() / 1000; }
function cardUp() { var c = root.document && root.document.getElementById('sdTut'); return !!c && !c.classList.contains('hidden'); }   // a Vega line on screen: the masher's taps are for it
function tutUp() { var Tu = root.SDTutorial; return !!(Tu && Tu.busy && Tu.busy()); }
function blocked() {
  var d = root.document; if (!d) return false;
  var m = d.getElementById('modal'); if (m && !m.classList.contains('hidden')) return true;
  var S = root.SDStats; if (S && S.isOpen) return true;
  var pk = d.getElementById('sdPerk'); if (pk && !pk.classList.contains('hidden') && pk.style.display !== 'none' && pk.getBoundingClientRect().height > 0) return true;   // a perk choice is an ask on screen too (playtester: a second-gun intro landed on it)
  if (nowS() - lastDown < TAP_CALM && !(nowS() - boughtAt < BUY_NOW && defWaiting()) && !(calmWait >= CALM_MAX && !cardUp())) return true;   // (a player tapping on and on would hold it off for ever: after CALM_MAX s it goes anyway)
  if (tutUp() && heldT < TUT_WAIT) return true;
  return false;
}
// the tutorial asks this: true once the intro has waited long enough and the card must step aside
function shopping() {
  var d = root.document, sh = d && d.getElementById('sheet');
  return !!(sh && !sh.classList.contains('hidden') && nowS() - lastDown < SHOP_CALM);
}
function yielding() { return queue.length > 0 && heldT >= TUT_WAIT; }
function unspot() { if (cur && cur.bot) cur.bot.spot = false; }
function finish() { unspot(); cur = null; chain++; sinceEnd = 0; gapT = BREATHE; chain = 0; }
function giveBack() {
  if (!cur || cur.returned) return; cur.returned = true;
  var C = Cam(); if (!C) return;
  var g = C.get(); if (!g.pin || g.pin.key !== 'intro' || g.took !== cur.took) return;   // someone else has the camera now
  var p = cur.prev;
  if (p && p.pin) C.pinTo(p.pin.wx, p.pin.wy, p.pin.sx, p.pin.sy, p.pin.z, BACK_T, p.pin.key);   // back to the Upgrades sheet's pin
  else if (p && p.zoom >= 1.3 && C.focus) C.focus(p.x, p.y, p.zoom);
  else if (C.recenter) C.recenter();
}
// the player took over (drag, pinch, wheel, double tap) or another pin replaced ours: end now, leave the camera alone
function cut() { if (!cur || cur.ended) return; unspot(); cur.cutScale = scaleNow(); cur.ended = true; cur.returned = true; cur.endT = 0; }

// the game left the battle under an intro (the app went to the background, the run ended): drop it at once, so nothing keeps
// its no-damage mark and the next screen gets its taps. An enemy whose name was never up is introduced again next time.
function abort(meta) {
  queue.length = 0; if (!cur) return;
  unspot(); giveBack();
  if (meta && !cur.ended && cur.t < TAP_MIN && (cur.bot || cur.key === 'def:mortar')) delete seenMap(meta)[cur.key];
  cur = null; gapT = BREATHE; sinceEnd = 0; hudSync();
}

function handle(evs, s, meta, dtReal) {
  if (!s || !s.bots) return;
  beat = nowS();
  var dt = Math.min(0.1, Math.max(0, +dtReal || 0));
  sinceEnd += dt;
  if (s !== lastS) { lastS = s; mark = s.nextId || 0; queue.length = 0; gunN = {}; if (cur) { cut(); unspot(); cur = null; } }
  var C = Cam();
  // new bots since the last frame (live play only)
  if (!s.overrun && !s.ended) {
    var i0 = s.bots.length; while (i0 > 0 && s.bots[i0 - 1].id >= mark) i0--;   // bots are pushed in id order: the new ones are at the end
    for (var i = i0; i < s.bots.length; i++) {
      var b = s.bots[i];   // oldest first, so a kind's first spawned unit is the one shown
      if (SILENT[b.type]) { seenMap(meta)[b.type] = 1; continue; }
      if (KINDS[b.type] && !seen(meta, b.type) && !queued(b.type)) queue.push({ key: b.type, bot: b, age: 0 });
      if (b.elite && !seen(meta, 'elite') && !queued('elite')) queue.push({ key: 'elite', bot: b, age: 0 });
    }
  }
  for (var j = 0; j < (evs ? evs.length : 0); j++) {
    var e = evs[j]; if (!e || !DEFS[e.wp] || !(e.k === 'build' || (e.k === 'upgrade' && e.L === 1 && e.wp !== 'station' && e.wp !== 'railgun'))) continue;   // weapons 4-7 are built by their first level
    var dk = 'def:' + e.wp; if (!seen(meta, dk) && !queued(dk)) { queue.unshift({ key: dk, def: true, wp: e.wp }); boughtAt = nowS(); }   // the player just built it: shown DEF_GAP s after anything before it (defGo)
  }
  // the first Mortar: the tutorial asks for it (play('def:mortar')); a skipped tutorial gets it as wave 1 starts
  if (s.wave >= 1 && !s.overrun && !s.ended && !seen(meta, 'def:mortar') && !queued('def:mortar') && defPoint(s, 'mortar')) queue.unshift({ key: 'def:mortar', def: true, wp: 'mortar' });
  // a defense's second gun: its own intro, once per save
  var cnt = {}; for (var mi = 0; mi < (s.mounts || []).length; mi++) { var mw = s.mounts[mi].wp; cnt[mw] = (cnt[mw] || 0) + 1; }
  for (var gw in GUN_NAMES) {
    var was = gunN[gw], n = cnt[gw] || 0, gk = 'gun2:' + gw;
    if (was !== undefined && n >= 2 && was < 2 && !s.overrun && !s.ended && !seen(meta, gk) && !queued(gk)) {
      var bonus = Math.round(100 * (((root.SD_DATA || {}).gunBonus) || 0));
      queue.unshift({ key: gk, def: true, wp: gw, age: 0, gun2: 1, tag: { name: 'SECOND ' + GUN_NAMES[gw], role: 'two guns now' } }); boughtAt = nowS();   // it answers the buy: plays on it, like a build
    }
    gunN[gw] = n;
  }
  mark = s.nextId || mark;
  if (cur) {
    cur.t += dt;
    if (cur.def) { var dp = defPoint(s, cur.def); if (dp) { cur.x = dp.x; cur.y = dp.y; } }
    else if (alive(s, cur.bot)) { cur.x = cur.bot.x; cur.y = cur.bot.y; }
    else if (!cur.ended && cur.bot) {   // the shown one is gone (it reached the planet): show another of its kind, or move on, never hold on empty space
      var nb = freshest(s, cur.key, cur.bot);
      if (nb) { cur.bot = nb; nb.spot = true; cur.x = nb.x; cur.y = nb.y; }
      else if (!isFinite(cur.rel)) { cur.rel = Math.max(cur.t, TAP_MIN); }
    }
    if (!cur.ended) {
      var g = C ? C.get() : null;
      if (g && (g.took !== cur.took || !g.pin || g.pin.key !== 'intro') && !cur.returned) cut();
      else if (C && !cur.returned && (cur.def || alive(s, cur.bot))) C.pinTo(cur.x, cur.y, cur.sx, cur.sy, cur.zoom, PUNCH, 'intro', 'out');   // same key: only the held point moves
      if (!cur.ended && cur.rel === Infinity && cur.t > HOLD) { cur.wait += cur.t - HOLD; cur.t = HOLD; if (cur.wait >= HOLD_MAX) cur.rel = cur.t; }   // held until a tap (or HOLD_MAX s)
      if (!cur.ended && cur.t >= cur.rel) { unspot(); giveBack(); }
      if (!cur.ended && cur.t >= cur.rel + OUT) finish();
    } else { cur.endT += dt; if (cur.endT >= END_FAST) finish(); }
  } else if (gapT > 0) gapT -= dt;
  if (!cur && queue.length && tutUp()) heldT += dt; else if (!queue.length) heldT = 0;
  // an enemy that has waited STALE s for its turn (the player lives in the Upgrades panel) is old news: it is marked seen without
  // a scene, instead of taking the screen waves later (blind review: the Splitter's intro played 20 waves after it arrived).
  // And no new-enemy scene starts while the planet is nearly lost (the Jammer's played as the planet fell).
  var zs = 0; for (var zi = 0; zi < (s.zones || []).length; zi++) zs += Math.max(0, +s.zones[zi] || 0);
  if (s !== zFor) { zFor = s; zMax = 0; } if (zs > zMax) zMax = zs;
  var dire = zMax > 0 && zs < zMax * 0.2;
  // a second gun that could not play on its buy (round 3: "Second Railgun" landed 5-7 s later, over whatever came next, once
  // over a boss's arrival) is said in a line instead of taking the screen late
  for (var gi = queue.length - 1; gi >= 0; gi--) { var gq = queue[gi]; if (!gq.gun2) continue; gq.age = (gq.age || 0) + dt;
    // (and never over a live boss: round 4, "Second Tesla Coil" hid a Dreadnought's death)
    if (gq.age > GUN2_LATE || bossLive(lastS)) { seenMap(meta)[gq.key] = 1; queue.splice(gi, 1); var Ut = root.SDUI; if (Ut && Ut.toast) { try { Ut.toast(gq.tag.name.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + ' \u00b7 two guns now'); } catch (e) { /* never breaks the intro */ } } } }
  for (var qi = queue.length - 1; qi >= 0; qi--) { var qq = queue[qi]; if (qq.def) continue; qq.age = (qq.age || 0) + dt; if (qq.age > STALE) { seenMap(meta)[qq.key] = 1; queue.splice(qi, 1); } }
  if (dire && !defWaiting()) { hudSync(); return; }
  if (!cur && gapOK() && queue.length && nowS() - lastDown < TAP_CALM) calmWait += dt; else if (cur || !queue.length) calmWait = 0;
  if (!cur && gapOK() && queue.length && !s.overrun && !s.ended) {
    var busy = (C && ((C.isInteracting && C.isInteracting()) || C.get().following)) || blocked();
    if (!busy) { var q = pickNext(s, shopping() ? 'def' : gapT > 0 ? 'pri' : null); if (q) { heldT = 0; if (!start(s, meta, q)) { /* nothing alive to show */ } } }
  }
  hudSync();
}

function smooth(e0, e1, v) { var t = (v - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
// what render.js draws: bars 0..1, the unit's spot, charge 0..1, resolve flash 0..1, tag alpha and text
function view() {
  if (!cur) return null;
  var t = cur.t, rel = cur.rel, end = isFinite(rel) ? rel + OUT : HOLD + 10, bars, tagA, tagS, tapA;
  if (cur.ended) { var k = 1 - Math.min(1, cur.endT / END_FAST); bars = smooth(0, BAR_IN, t) * k; tagA = smooth(TAG_AT, TAG_AT + 0.1, t) * (isFinite(rel) ? 1 - smooth(rel, rel + 0.3, t) : 1) * k; tagS = 1; tapA = cur.tapA0 * k; }
  else { bars = Math.min(smooth(0, BAR_IN, t), 1 - smooth(end - BAR_OUT, end, t)); tagA = smooth(TAG_AT, TAG_AT + 0.1, t) * (isFinite(rel) ? 1 - smooth(rel, rel + 0.3, t) : 1);
    tagS = 1 + 0.4 * (1 - smooth(TAG_AT, TAG_AT + 0.16, t));   // the tag slams in: 1.4x down to 1x in 0.16 s
    tapA = isFinite(rel) ? cur.tapA0 * (1 - smooth(rel, rel + 0.2, t)) : (cur.tapA0 = smooth(TAP_MIN, TAP_MIN + 0.3, t)); }
  return { key: cur.key, type: cur.type, def: cur.def || null, elite: cur.elite, x: cur.x, y: cur.y, size: cur.size, t: t, T: end, bars: bars,
    tapA: tapA, wait: cur.wait, held: !isFinite(rel),
    charge: smooth(0, 0.95, t), burst: t >= 0.95 && t < 1.6 ? 1 - (t - 0.95) / 0.65 : 0, fx: cur.ended ? 0 : 1, bot: cur.bot || null,
    sy: cur.sy, tagA: tagA, tagS: tagS, name: cur.tag.name, role: cur.tag.role, text: cur.tag.text, scale: scaleNow() };
}
// the game clock multiplier the intro asks for (render.js folds it into SDRender.timeScaleHint, which ui.js multiplies the sim
// step by): eases down to 0.1 (0.3 with reduced motion), holds, eases back to 1. A cut eases back from wherever it was in 0.25 s.
function scaleNow() {
  if (!cur) return 1;
  if (cur.ended) { var c = cur.cutScale === undefined ? 1 : cur.cutScale; return c + (1 - c) * smooth(0, END_FAST, cur.endT); }
  var lo0 = cur.slow || SLOW, lo = lo0 > SLOW ? lo0 : lo0 + (SLOW_HOLD - lo0) * smooth(PUNCH, HOLD, cur.t);   // deeper as it holds
  var d = smooth(0, SLOW_IN, cur.t), u = isFinite(cur.rel) ? smooth(cur.rel, cur.rel + SLOW_OUT, cur.t) : 0;
  return 1 - (1 - lo) * d * (1 - u);
}
function timeScale() { var v = scaleNow(); return isFinite(v) ? Math.max(0.05, Math.min(1, v)) : 1; }
// beat: when handle() last ran. ui.js only calls it on the run screen, so an intro caught by the planet's fall (or any screen
// change) stopped ticking but kept eating every tap: "Spend skill points" on the loss card did nothing until a reload
// (blind review 2026-12-23). An intro nobody is ticking is not active, and is put away.
var beat = -1e9;
function ticking() { return nowS() - beat < 0.7; }
function active() { if (cur && !ticking()) { unspot(); cur = null; queue.length = 0; hudSync(); } return !!cur && !cur.ended; }
function reset() { unspot(); cur = null; queue.length = 0; gapT = 0; lastS = null; mark = 0; chain = 0; sinceEnd = 99; hudSync(); }

// the player's tap: moves off the intro once the name is up (earlier taps are swallowed and do nothing)
function next() {
  if (!cur || cur.ended || isFinite(cur.rel) || cur.t < TAP_MIN + TAP_SEEN) return false;
  cur.rel = cur.t; return true;
}
// the tutorial asks for an intro by key (only def:<wp> for now); it plays first
function play(key) {
  var m = /^def:(\w+)$/.exec(key || ''); if (!m || !DEFS[m[1]] || queued(key)) return false;
  queue.unshift({ key: key, def: true, wp: m[1] }); boughtAt = nowS(); return true;
}
var tapEat = 0;
function hudSync() {
  var d = root.document; if (!d || !d.body) return;
  var on = !!cur && !cur.ended && cur.t < (isFinite(cur.rel) ? cur.rel + 0.15 : 1e9), lock = on && cur.t >= YIELD;
  if (d.body._sdIntroOn !== on) { d.body._sdIntroOn = on; d.body.classList.toggle('sdIntroOn', on); }
  if (d.body._sdIntroLock !== lock) { d.body._sdIntroLock = lock; d.body.classList.toggle('sdIntroLock', lock); }
}
/* A tap in an intro's first YIELD s was aimed at the screen the player saw before it began (a thumb takes about half a second
   from seeing to landing): live-play review 2026-12-25, five of six testers had an Upgrades or buy tap eaten by an enemy or
   gun intro that started just as they tapped. Such a tap goes where it was aimed, and the intro steps back to wait its turn
   (unseen, so it plays in full later). The HUD only stops taking taps once YIELD has passed (sdIntroLock). */
var YIELD = 0.45;
function yieldTo() {
  var c = cur; if (!c || c.ended || isFinite(c.rel) || !(c.t < YIELD) || (c.q && c.q.yields >= 2)) return false;   // (twice at most: a player who never stops tapping still meets it)
  if (c.q) c.q.yields = (c.q.yields || 0) + 1;
  unspot(); giveBack();
  if (c.meta) { delete seenMap(c.meta)[c.key]; if (c.key === 'splitter') delete seenMap(c.meta).splinter; }
  cur = null; if (c.q && !queued(c.key)) queue.unshift(c.q);
  lastDown = nowS(); hudSync(); return true;
}
if (root.document && root.addEventListener) {
  var st = root.document.createElement('style');
  st.textContent = '#top,#dock,#sheet,#stack,#fx,#sdTut,#sdPerk,#sdPerkPill{transition:opacity .28s cubic-bezier(.4,0,.2,1)}' +
    // (the hint, the details bubble and the gun card are closed as an intro starts, and leave by themselves: ui_motion.js)
    // these two have transitions of their own, which used to win and blink them off. The tutorial's light and arrow fade themselves
    // (ui_tutorial.js, frame by frame): a transition on top held them lit until the frame they were taken away
    'body #sheet{transition:opacity .28s cubic-bezier(.4,0,.2,1),transform .22s var(--ease)}body #sheet.drag{transition:none}' +
    'body #sdStrike{transition:opacity .28s cubic-bezier(.4,0,.2,1),color .2s,border-color .2s,box-shadow .2s}' +
    'body.sdIntroOn #top,body.sdIntroOn #dock,body.sdIntroOn #sheet,body.sdIntroOn #stack,body.sdIntroOn #fx,body.sdIntroOn #sdTut,' +
    'body.sdIntroOn #sdStrike,body.sdIntroOn #sdPerk,body.sdIntroOn #sdPerkPill{opacity:0 !important}' +
    'body.sdIntroLock #top,body.sdIntroLock #dock,body.sdIntroLock #sheet,body.sdIntroLock #stack,body.sdIntroLock #fx,body.sdIntroLock #sdTut,' +
    'body.sdIntroLock #sdStrike,body.sdIntroLock #sdPerk,body.sdIntroLock #sdPerkPill{pointer-events:none !important}';
  (root.document.head || root.document.documentElement).appendChild(st);
  // every tap during an intro is the intro's (never a focus-fire tap, a pan or a button under the faded HUD)
  // once moved on, the HUD is back within ~0.3 s: taps go to it from then (they were eaten for the whole 0.8 s fade-out)
  var holding = function () { return active() && !(isFinite(cur.rel) && cur.t > cur.rel + 0.3); };
  var eat = function (ev) { if (holding() || root.performance && root.performance.now() < tapEat) { ev.stopPropagation(); if (ev.cancelable) ev.preventDefault(); return true; } return false; };
  root.addEventListener('pointerdown', function (ev) {
    if (yieldTo()) return;   // aimed at what was there a moment ago: let it through
    lastDown = nowS();
    // next() takes it only once TAP TO CONTINUE shows; from then any tap goes on (round 2: a player who had been tapping needed three)
    if (holding()) { next(); tapEat = (root.performance ? root.performance.now() : 0) + 300; }
    eat(ev);
  }, true);
  ['pointerup', 'pointermove', 'click', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'wheel'].forEach(function (n) { root.addEventListener(n, eat, { capture: true, passive: false }); });
  root.addEventListener('keydown', function (ev) { if (active() && (ev.key === ' ' || ev.key === 'Enter')) { next(); ev.preventDefault(); ev.stopPropagation(); } }, true);
}

root.SDIntro = { handle: handle, next: next, abort: abort, play: play, yielding: yielding, due: due, bossDue: bossDue, view: view, active: active, timeScale: timeScale, seen: seen, reset: reset, KINDS: KINDS, DEFS: DEFS, T: T,
  get queue() { return queue.map(function (q) { return q.key; }); }, get played() { return played; } };
if (typeof module !== 'undefined' && module.exports) module.exports = root.SDIntro;
})(typeof window !== 'undefined' ? window : this);
