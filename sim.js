/* Stardiver: Planet Defense — game simulation.
   No DOM, no canvas, no timers: state in, step(dt), events out.
   Ports to Swift as a plain struct + update(dt). */
(function (root) {
const TAU = Math.PI * 2;
let D = null;
// weapons 4-7 live in weapons2.js (bound to these internals in init, stepped after the first three)
const W2 = typeof module !== 'undefined' && typeof require === 'function' ? (() => { try { return require('./weapons2.js'); } catch (e) { return null; } })() : (root.SDWeapons2 || null);
// in-run decisions (#3): strike.js (Orbital Strike + focus fire) and perks.js, bound in init, stepped after the weapons
const XMOD = (f, g) => typeof module !== 'undefined' && typeof require === 'function' ? (() => { try { return require(f); } catch (e) { return null; } })() : (root[g] || null);
const STK = XMOD('./strike.js', 'SDStrike'), PRK = XMOD('./perks.js', 'SDPerks');
// enemies and defense (#8, #12): new enemy types, elites, wave modifiers, boss phases, Defense upgrade (enemies2.js)
const E2 = typeof module !== 'undefined' && typeof require === 'function' ? (() => { try { return require('./enemies2.js'); } catch (e) { return null; } })() : (root.SDEnemies2 || null);
// Command Core (command.js): the planet's command level gates weapons, caps, mounts, systems and enemy types
const CMD = XMOD('./command.js', 'SDCommand');
function cmdOn() { return !!(CMD && CMD.on()); }
function cmdHas(meta, k) { return !cmdOn() || CMD.has(meta, k); }
function unlocked(s, k) { return cmdHas(s && s.meta, k); }
// Station and Railgun are built with their first purchase once unlocked (the Mortar is always there); off: all built
// the very first Mortar of a new save is built by the player (free, the tutorial's first act): meta.mortarDue until then
function built(s, wp) { if (wp === 'mortar') return !(s.meta && s.meta.mortarDue); if (wp === 'mortar2') return !!(s.built && s.built.mortar2); if (!cmdOn() || (wp !== 'station' && wp !== 'railgun')) return true; return !!(s.built && s.built[wp]) && unlocked(s, wp); }
function levelCap(s, wp) { return cmdOn() ? CMD.cap(s.meta, wp) : Infinity; }

function rnd(s) { s.seed = (s.seed * 1664525 + 1013904223) >>> 0; return s.seed / 4294967296; }
function dist2(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; }
function angOf(x, y) { let a = Math.atan2(y, x); if (a < 0) a += TAU; return a; }

/* ---------- meta (survives prestige) ---------- */
function newMeta() {
  return { sp: 0, lifetimeSp: 0, bestWave: 0, bestSpm: 0, runs: 0,
           tree: { mortar: blankBranch(), station: blankBranch(), railgun: blankBranch() },
           lastSeen: Date.now(), pref: {}, warpOn: true, cmd: { lv: 1, best: 0 }, mortarDue: 1 };
}
function blankBranch() { return { tiers: 0, pick: [0, 0, 0, 0, 0, 0, 0, 0], mastery: 0 }; }

function has(meta, wp, id) {
  const br = meta.tree[wp], tiers = D.tree.branches[wp];
  for (let t = 0; t < br.tiers; t++) {
    const opts = tiers[t], o = opts[opts.length > 1 ? br.pick[t] : 0];
    if (o.id === id) return true;
  }
  return false;
}
// target preference per weapon, chosen by the player and kept between runs: closest (to the planet), furthest, largest (most max HP)
const PREFS = ['closest', 'furthest', 'largest'];
const PREF_DEFAULT = { mortar: 'closest', railgun: 'largest', station: 'closest' };
function pref(s, wp) { const p = s.meta && s.meta.pref && s.meta.pref[wp]; return PREFS.includes(p) ? p : PREF_DEFAULT[wp]; }
function setPref(meta, wp, p) { if (!PREFS.includes(p) || !cmdHas(meta, 'pref')) return false; meta.pref = meta.pref || {}; meta.pref[wp] = p; return true; }
function cyclePref(meta, wp) { if (!cmdHas(meta, 'pref')) return pref({ meta }, wp); const cur = (meta.pref && meta.pref[wp]) || PREF_DEFAULT[wp]; const n = PREFS[(PREFS.indexOf(cur) + 1) % PREFS.length]; setPref(meta, wp, n); return n; }
// skill-tree node values (D.tree.fx[id][key]); the default is the pre-rebalance value, so dropping D.tree.fx restores the old tree
function fx(id, k, d) { const F = D.tree.fx, v = F && F[id] ? F[id][k] : undefined; return v === undefined ? d : v; }
function prefScore(mode, b) { const r = Math.hypot(b.x, b.y); return (b.focus ? 1e30 : 0) + (mode === 'furthest' ? r : mode === 'largest' ? b.maxhp * 1000 - r : -r); }  // higher is better; a focused bot (strike.js) first
function tierCost(t) { return D.tree.tierCost(t); }
function buyTier(meta, wp) {
  if (!cmdHas(meta, 'tree')) return false;
  const br = meta.tree[wp];
  if (br.tiers < 8) { const c = tierCost(br.tiers + 1); if (meta.sp < c) return false; meta.sp -= c; br.tiers++; return true; }
  const c = D.tree.masteryCost(br.mastery + 1); if (meta.sp < c) return false; meta.sp -= c; br.mastery++; return true;
}
function setPick(meta, wp, t, i) { meta.tree[wp].pick[t] = i; }  // free respec between runs

/* ---------- run ---------- */
function newRun(meta, warp) {
  const s = { seed: (Date.now() & 0xffffff) | 1, t: 0, wave: 0, phase: 'break', phaseT: 1.5,
    scrap: 0, earned: 0, levels: { mortar: 0, station: 0, railgun: 0 },
    zones: new Array(D.world.zones).fill(D.world.zoneHP), queue: [], bots: [], shells: [], bullets: [],
    beams: [], clouds: [], drones: [], stationAng: 0, mounts: [], mountSeq: 0, rail: { cd: 1.5, target: null, charging: 0 },
    mortarCd: 0.5, mortarCount: 0, mortarRR: 0, novaCd: 20, sunCd: 30, sweep: null, orbitalCd: 4, cannonCd: 1,
    leakedThisWave: false, waveScrap: 0, overrun: false, events: [], nextId: 1, highestCleared: 0,
    eshots: [], eshotSeq: 0, built: {} };
  s.meta = meta; if (CMD) { CMD.ensure(meta); for (const k in meta.cmd.built) if (k === 'station' || k === 'railgun' || k === 'mortar2') s.built[k] = 1; }   // built once: built in every run (the second Mortar too)
  s.shield = newShield(s);
  syncDrones(s);
  if (warp > 1) applyWarp(s, warp);   // warp start: begin at wave `warp` with modelled scrap and levels
  permRun(s);   // permanent upgrades bought with SP (longterm.js): starting scrap, shorter breaks
  return s;
}

function lvlMult(L) { return (1 + D.power.perLevel * L) * Math.pow(2, Math.floor(L / D.power.doubleEvery)); }
function prestigePower(meta) { return 1 + 0.1 * meta.lifetimeSp; }   // pacing model: each lifetime SP = +10% power
function weaponsBonus(meta) { if (W2 && D.weapons2 && !D.weapons2.standIn) return 1;   // weapons 4-7 are real now (weapons2.js); standIn: true = the old flat bonus
  return 1 + D.tree.weaponUnlocks.filter(u => meta.lifetimeSp >= u).length / 3; }
function wpMult(s, wp) {
  const br = s.meta.tree[wp];
  return lvlMult(s.levels[wp]) * (1 + D.tree.masteryDmg * br.mastery) * prestigePower(s.meta) * weaponsBonus(s.meta);
}
// start small: the first levels cost less (x costEarly.f0 at level 0, back to full price by costEarly.until), so the opening buys come fast
function costEarly(L) { const E = D.power.costEarly; return E && L < E.until ? E.f0 + (1 - E.f0) * (L / E.until) : 1; }
function upgradeCost(s, wp) { if (wp === 'mortar' && !built(s, wp)) return 0;   // the first Mortar is free
  if (wp === 'mortar2') return D.weapons.mortar.second || 15;   // the second Mortar: one flat price, bought once a run
  const L = s.levels[wp] || 0, W = D.weapons[wp]; if (L === 0 && W && W.cost0) return W.cost0;   // the very first upgrade comes within seconds of the first kills
  return Math.ceil((D.weapons[wp] || D.weapons2[wp]).costBase * Math.pow(D.power.costGrowth, L) * costEarly(L)); }
// the second Mortar (Bridger 2026-12-28: "give them $$ to purchase a second mortar"): bought once, kept for every run, an extra gun on top of
// the level milestones (data.js mounts), so the next one still comes at level 10. Kept in s.built, saved with the run.
function canSecond(s) { return built(s, 'mortar') && !built(s, 'mortar2') && mountCount(s, 'mortar') < 6; }
function buySecond(s) { if (!canSecond(s)) return false; const c = upgradeCost(s, 'mortar2'); if (s.scrap < c) return false;
  s.scrap -= c; (s.built || (s.built = {})).mortar2 = 1; if (s.meta && s.meta.cmd) (s.meta.cmd.built || (s.meta.cmd.built = {})).mortar2 = 1; const had = new Set((s.mounts || []).map(m => m.id)); layoutMounts(s);
  s.events.push({ k: 'build', wp: 'mortar2' });
  for (const m of s.mounts) if (m.wp === 'mortar' && !had.has(m.id) && m.id <= 2) s.events.push({ k: 'mount', wp: 'mortar', id: m.id });   // (layoutGround announces ids past 2 itself)
  return true; }
function buy(s, wp) { if (wp === 'mortar2') return buySecond(s);
  if (W2 && W2.isW2(wp)) { if (!W2.unlocked(s.meta, wp)) return false; W2.ensure(s); }   // weapons 4-7: only once unlocked
  if (!unlocked(s, wp)) return false;   // Command Core: not open yet
  if (!built(s, wp)) { const b = upgradeCost(s, wp); if (s.scrap < b) return false;   // the first purchase builds it (costs what level 1 would)
    s.scrap -= b; (s.built || (s.built = {}))[wp] = 1; if (wp === 'mortar') delete s.meta.mortarDue; if (s.meta.cmd) (s.meta.cmd.built || (s.meta.cmd.built = {}))[wp] = 1; s.events.push({ k: 'build', wp }); if (wp === 'station') syncDrones(s); layoutMounts(s); return true; }
  if ((s.levels[wp] || 0) >= levelCap(s, wp)) return false;   // Command Core level cap
  const c = upgradeCost(s, wp); if (s.scrap < c) return false; s.scrap -= c; s.levels[wp]++;
  s.events.push({ k: 'upgrade', wp, L: s.levels[wp], tier: s.levels[wp] % 25 === 0 }); if (wp === 'station') syncDrones(s); layoutMounts(s); return true; }

function spFor(W) { if (W < D.prestige.minWave) return 0; const L = D.prestige.late, k = L && W > L.from ? 1 + (W - L.from) / L.per : 1;
  return Math.max(1, Math.floor(Math.pow(W - 10, D.prestige.exp) / D.prestige.div * k)); }
function prestigeValue(s, forced) { const v = Math.max(0, spFor(s.highestCleared) - warpCredit(s)); const g = forced ? (v > 0 ? Math.max(1, Math.floor(v * D.prestige.overrunShare)) : 0) : v;
  return g > 0 ? Math.max(g, firstRunFloor(s.meta)) : g; }
// the first run that pays always buys one tier-1 node: a wave-16 overrun alone pays ~1 SP against a 5 SP node
function firstRunFloor(m) { return m && !(m.runs > 0) ? Math.max(0, tierCost(1) - (m.sp || 0)) : 0; }
// permanent upgrades (D.perm, bought in longterm.js, levels in meta.perm): applied once at the start of a run, never damage
function permLv(meta, k) { const p = meta && meta.perm; return p && p[k] > 0 ? p[k] | 0 : 0; }
function permVal(meta, k) { const P = D.perm && D.perm[k], n = permLv(meta, k); return P && n ? P.levels[Math.min(n, P.levels.length) - 1] : 0; }
function permRun(s) { if (!D.perm) return; const m = s.meta, sup = permVal(m, 'supply'), dep = permVal(m, 'deploy');
  if (sup) { s.scrap += sup; s.earned += sup; }
  if (dep) s.breakTime = dep;
  if (permLv(m, 'briefing') && D.perks && D.perks.choices) s.perkChoices = D.perks.choices + permVal(m, 'briefing'); }
// achievement SP (meta.ach.pend) waits for the end of the run so it never raises the power of the run that earned it
function achPay(m) { const a = m.ach; if (!a || !(a.pend > 0)) return 0; const n = a.pend | 0; a.pend = 0; m.sp += n; m.lifetimeSp += n; return n; }
function doPrestige(s, forced) {
  const m = s.meta, gain = prestigeValue(s, forced);
  m.sp += gain; m.lifetimeSp += gain; m.runs++; m.bestWave = Math.max(m.bestWave, s.highestCleared);
  achPay(m);   // achievement SP earned during the run is paid with it (longterm.js)
  if (CMD) { CMD.check(s); layoutMounts(s); }   // Command Core: the late levels count lifetime SP, paid just now
  const mins = s.t / 60; if (mins > 1) m.bestSpm = Math.max(m.bestSpm, s.earned / mins);
  return gain;
}

/* ---------- waves ---------- */
// mid-run Wardens last: x(1 + up) from wave bossMid.from, ramping in over `over` waves (round 3: a wave-16 Warden went 100% to 9%
// in about 3 s, and five of five testers said nothing threatened them between Dreadnoughts)
function bossMid(w) { const M = D.wave.bossMid; return M && w >= M.from ? 1 + M.up * Math.min(1, (w - M.from + 1) / Math.max(1, M.over)) : 1; }
function hpm(w) { const L = D.wave.hpLate; return Math.pow(D.wave.hpGrowth, w - 1) * (L && w > L.from ? Math.pow(L.mult, w - L.from) : 1); }
function rwm(w) { return Math.pow(D.wave.scrapGrowth, w - 1); }
// calm opening: 0 at wave 1, 1 from wave ramp.until on
function rampF(w) { const R = D.wave.ramp; if (!R) return 1; return Math.max(0, Math.min(1, (w - 1) / Math.max(1, R.until - 1))); }
function opening(w, k) { const O = D.wave.opening, a = O && O[k]; return a && w >= 1 && w <= a.length ? a[w - 1] : 1; }
function rampCount(w) { const R = D.wave.ramp; return R ? R.count0 + (1 - R.count0) * rampF(w) : 1; }
function rampLerp(w, k) { const R = D.wave.ramp; return R && R[k] !== undefined ? R[k] + (1 - R[k]) * rampF(w) : 1; }
function rampSpeed(w) { const R = D.wave.ramp; return R ? R.speed0 + (1 - R.speed0) * rampF(w) : 1; }
function baseCounts(w, meta) {
  const c = {}, BT = D.battle;
  for (const k of ['mite', 'dropper', 'bulwark', 'hive']) {
    const b = D.bots[k]; if (w < b.first || (meta && cmdOn() && !CMD.foe(meta, k))) { c[k] = 0; continue; }   // Command Core: enemy types arrive level by level
    let n = b.count(w); if (k === 'mite' || k === 'dropper') n = Math.max(1, Math.round(n * rampCount(w) * (k === 'mite' ? opening(w, 'count') : 1)));
    if (k === 'mite' && BT) n = Math.round(n * BT.miteMult);
    c[k] = n;
  }
  return c;
}
// every bot of the regular wave, as squads (no boss); counts and the clear bonus use this
function waveSquads(w, s, meta) {
  const BT = D.battle, c = baseCounts(w, meta || (s && s.meta)), sp = BT.spacing * opening(w, 'spacing'), out = [], rr = () => s ? rnd(s) : 0.5;
  if (E2) E2.counts(w, s, c);   // wave modifiers (Swarm)
  let mites = c.mite;
  const take = n => { const k = Math.min(mites, n); mites -= k; return k; };
  const ring = (lead, n) => { const m = [{ type: lead, f: 0, l: 0, lead: true }]; for (let i = 0; i < n; i++) m.push({ type: 'mite', ring: i / n }); return m; };
  for (let i = 0; i < c.bulwark; i++) out.push({ kind: 'heavy', members: ring('bulwark', take(BT.escort.bulwark(w))) });
  for (let i = 0; i < c.hive; i++) out.push({ kind: 'carrier', members: ring('hive', take(BT.escort.hive(w))) });
  // strike groups: Droppers line abreast, Mites on the flanks a row behind
  let dr = c.dropper;
  while (dr > 0) { const nd = Math.min(dr, BT.strike.droppers); dr -= nd; const nm = take(BT.strike.mites), m = [];
    for (let i = 0; i < nd; i++) m.push({ type: 'dropper', f: 0, l: (i - (nd - 1) / 2) * sp * 1.8 });
    for (let i = 0; i < nm; i++) { const side = i % 2 ? 1 : -1, row = 1 + Math.floor(i / 2); m.push({ type: 'mite', f: -row * sp * 0.9, l: side * ((nd / 2) * sp * 1.8 + row * sp * 0.7) }); }
    out.push({ kind: 'strike', members: m }); }
  if (E2) E2.addSquads(w, s, out, take);   // new enemy types (enemies2.js), escorts from the Mite pool
  // the rest fly as chevron wings
  const ws = BT.wing(w);
  while (mites > 0) { let n = Math.min(mites, ws); if (mites - n > 0 && mites - n < 3) n = mites; mites -= n; const m = [];
    for (let i = 0; i < n; i++) { const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1; m.push({ type: 'mite', f: -row * sp * 0.85, l: i ? side * row * sp * 0.75 : 0 }); }
    out.push({ kind: 'wing', members: m }); }
  return out;
}
function bossSquad(w, bt) { const n = D.battle.escort[bt](w), m = [{ type: bt, f: 0, l: 0, lead: true }];
  for (let i = 0; i < n; i++) m.push({ type: 'mite', ring: i / n }); return { kind: 'boss', members: m }; }
function waveList(w, meta) {  // flat list of every bot in the wave, escorts included (the boss and its escorts not); meta: Command Core enemy gating
  if (!D.battle) { const list = [], c = baseCounts(w, meta); for (const k in c) for (let i = 0; i < c[k]; i++) list.push({ type: k, elite: false }); return list; }
  const list = []; for (const q of waveSquads(w, null, meta)) for (const m of q.members) list.push({ type: m.type, elite: false }); return list;
}
function bossType(w) { return w < (D.wave.bossFrom || 1) ? null : w % D.wave.superEvery === 0 ? 'super' : 'boss'; }   // null: no boss this wave
// a wave with no boss pays its Warden's kill scrap into the clear bonus instead, so the opening economy stays as it was
function noBossScrap(w) { return bossType(w) ? 0 : killScrap('boss', w); }
function buildMortar(s) { if (!built(s, 'mortar')) buy(s, 'mortar'); }   // never fight without one (tutorial skipped or a stale save)
function windowOf(w) { const T = D.wave.tighten, W = D.wave.spawnWindow; return T ? W + (T.window - W) * Math.max(0, Math.min(1, (w - T.from) / (T.to - T.from))) : W; }
// waves already beaten in an earlier run come faster while the player is on top of them (D.wave.rush): a hit on the planet brings the
// next wave back to normal pace, and new ground always plays at full length
function rushed(s, w) { const R = D.wave.rush, best = s.meta && s.meta.bestWave || 0; return !!R && best > 0 && w <= best - R.margin && !s.leakedThisWave && w % D.wave.superEvery !== 0; }
function startWave(s) {
  buildMortar(s);
  s.snap = runSnapshot(s);   // start-of-wave save point (a reload replays this wave from here, it never keeps mid-wave gains)
  s.wave++; s.win = (CMD && CMD.early(s.wave, s.meta)) || windowOf(s.wave) * (rushed(s, s.wave) ? D.wave.rush.window : 1); s.phase = 'spawning'; s.phaseT = s.win; s.leakedThisWave = false; s.waveScrap = 0; s.bossOut = false; s.boss = null;
  if (CMD) cmdClear(s);   // Command Core: reaching a wave opens what it unlocks (before this wave's enemies are picked)
  if (E2) E2.onWave(s);   // wave modifier (s.mod)
  const BT = D.battle, list = waveSquads(s.wave, s);
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  // fronts: the wave comes from nF directions spread evenly around the planet; squads take turns between them
  let nF = BT.fronts(s.wave), rot = rnd(s) * TAU; const n = list.length;
  // Command Core: early on a wave comes from fewer directions, each one aimed at one of the planet's guns
  const fc = cmdOn() ? CMD.fronts(s.meta) : 0;
  if (fc > 0) { if (!s.mounts || !s.mounts.length) layoutMounts(s); const ms = s.mounts.filter(m => m.wp === 'mortar'); nF = Math.max(1, Math.min(nF, fc, ms.length || 1)); if (ms.length) rot = ms[0].base + (rnd(s) - 0.5) * 0.3; }
  list.forEach((q, i) => { const big = q.kind !== 'wing'; q.at = (big ? 0.7 : 0.85) * (s.win || D.wave.spawnWindow) * (i + rnd(s)) / n;
    q.ang = rot + (i % nF) * TAU / nF + (rnd(s) - 0.5) * 2 * BT.frontJitter * (fc > 0 ? 0.5 : 1); q.type = q.members[0].type; q.gnd = fc > 0; });
  list.sort((a, b) => a.at - b.at);
  s.queue = list; s.queueBots = list.reduce((a, q) => a + q.members.length, 0); s.squads = s.squads || []; s.pulseCd = BT.pulseFirst;
  s.fronts = { n: nF, rot, aim: fc > 0 };
  s.events.push({ k: 'wave', w: s.wave, superBoss: bossType(s.wave) === 'super', fronts: nF, mod: s.mod ? s.mod.name : null });
}
// a squad warps in at the spawn edge in formation, then masses in the staging band
function spawnSquad(s, q) {
  const BT = D.battle, sq = { id: (s.sqSeq = (s.sqSeq || 0) + 1), kind: q.kind, ang: q.ang, r: D.world.spawnR,
    sr: BT.stageR[0] + (BT.stageR[1] - BT.stageR[0]) * rnd(s), dir: rnd(s) < 0.5 ? -1 : 1, state: 'stage', t: 0, lead: 0, members: [], spin: rnd(s) * TAU };
  const R = sq.r, ux = Math.cos(q.ang), uy = Math.sin(q.ang), tx = -uy, ty = ux;
  let lead = null;
  for (const m of q.members) {
    let x, y;
    if (m.ring !== undefined) { const a = sq.spin + m.ring * TAU, rr = D.bots.bulwark.size + 6; x = R * ux + Math.cos(a) * rr; y = R * uy + Math.sin(a) * rr; }
    else { x = (R - m.f) * ux + tx * m.l; y = (R - m.f) * uy + ty * m.l; }
    const b = spawnBot(s, m.type, false, 0, x, y); b.counted = true; b.sq = sq.id; b.slot = m; b.state = 'form';
    if (m.lead) { lead = b; sq.lead = b.id; }
    sq.members.push(b.id);
  }
  if (lead) sq.ringR = lead.size * 0.75 + 7;
  s.squads.push(sq); s.events.push({ k: 'squad', kind: q.kind, ang: q.ang, n: q.members.length });
  return { sq, lead };
}
function breakFormation(s, b) {
  const BT = D.battle; b.sq = 0; b.slot = null; b.state = 'fly';
  if (b.type === 'mite') { b.skR = BT.skirm.r[0] + (BT.skirm.r[1] - BT.skirm.r[0]) * rnd(s); b.skT = (BT.skirm.time[0] + (BT.skirm.time[1] - BT.skirm.time[0]) * rnd(s)) * opening(s.wave, 'skirm'); b.skDir = b.skDir || (rnd(s) < 0.5 ? -1 : 1); }
}
function releaseSquad(s, sq) { if (sq.state !== 'stage') return; sq.state = 'advance'; s.events.push({ k: 'assault', ang: sq.ang, kind: sq.kind }); }
function stepSquads(s, dt) {
  if (!s.squads || !s.squads.length) return;
  const BT = D.battle, byId = new Map(); for (const b of s.bots) if (b.hp > 0) byId.set(b.id, b);
  // assault orders: every pulseEvery s the squads that have massed long enough go in together
  if (s.phase === 'spawning') { s.pulseCd -= dt;
    const late = s.phaseT <= 0, go = s.pulseCd <= 0; if (go) s.pulseCd += BT.pulseEvery;
    for (const sq of s.squads) if (sq.state === 'stage' && (late || sq.t >= BT.maxStage || (go && sq.t >= BT.minStage))) releaseSquad(s, sq); }
  else for (const sq of s.squads) releaseSquad(s, sq);
  for (const sq of s.squads) {
    sq.t += dt; sq.spin += dt * 0.5 * sq.dir;
    const lead = sq.lead ? byId.get(sq.lead) : null;
    const alive = sq.members.map(id => byId.get(id)).filter(Boolean);
    if (!alive.length || (sq.lead && !lead && sq.kind !== 'wing')) { for (const b of alive) breakFormation(s, b); sq.done = true; continue; }
    let speed = Infinity; for (const b of alive) speed = Math.min(speed, b.speed);
    if (sq.state === 'stage') {
      sq.r += Math.max(-speed, Math.min(speed, (sq.sr - sq.r) * 2)) * dt; sq.ang += sq.dir * BT.stageDrift / sq.r * dt;
      if (lead && !(lead.stun > 0)) { lead.state = 'stage'; lead.x = Math.cos(sq.ang) * sq.r; lead.y = Math.sin(sq.ang) * sq.r; }
    } else if (lead) {
      if (lead.state === 'stage') lead.state = 'fly';
      sq.r = Math.hypot(lead.x, lead.y); sq.ang = angOf(lead.x, lead.y);
      const ram = lead.type !== 'hive' && lead.type !== 'super';
      if (ram && sq.r <= BT.heavyBreakR) { for (const b of alive) if (b !== lead) breakFormation(s, b); lead.sq = 0; sq.done = true; continue; }
    } else {
      sq.r -= speed * dt; sq.ang += sq.dir * BT.stageDrift * 0.5 / sq.r * dt;
      if (sq.r <= BT.breakR) { for (const b of alive) breakFormation(s, b); sq.done = true; continue; }
    }
    // members steer to their slots (catching up a little faster than they fly)
    const ux = Math.cos(sq.ang), uy = Math.sin(sq.ang), tx = -uy, ty = ux, cx = lead ? lead.x : ux * sq.r, cy = lead ? lead.y : uy * sq.r;
    for (const b of alive) { if (b === lead || b.stun > 0) continue;
      const m = b.slot; let gx, gy;
      if (m.ring !== undefined) { const a = sq.spin + m.ring * TAU; gx = cx + Math.cos(a) * sq.ringR; gy = cy + Math.sin(a) * sq.ringR; }
      else { gx = cx - ux * m.f + tx * m.l; gy = cy - uy * m.f + ty * m.l; }
      const dx = gx - b.x, dy = gy - b.y, l = Math.hypot(dx, dy), st = b.speed * 1.8 * dt;
      if (l > 0.01) { const k = Math.min(1, st / l); b.x += dx * k; b.y += dy * k; } }
  }
  s.squads = s.squads.filter(q => !q.done);
}
// each Dreadnought after the first gets tougher on top of the normal wave scaling (wave 20 is a wall on run 1)
function superStep(w) { const k = D.bots.super.tierStep || 0, n = Math.max(0, Math.floor(w / D.wave.superEvery) - 1); return 1 + k * Math.pow(n, D.bots.super.tierExp || 1); }   // tierExp < 1 softens the late steps (n = 1 unchanged)
function spawnBot(s, type, elite, ang, x, y) {
  const b = D.bots[type], m = hpm(s.wave) * (type === 'super' ? superStep(s.wave) : type === 'boss' ? rampLerp(s.wave, 'bossHp0') * bossMid(s.wave) : 1);
  const R = D.world.spawnR;
  const bot = { id: s.nextId++, type, elite, x: x !== undefined ? x : Math.cos(ang) * R, y: y !== undefined ? y : Math.sin(ang) * R,
    hp: b.hp * m, maxhp: b.hp * m, armor: (b.armor || 0) * hpm(s.wave), speed: b.speed * rampSpeed(s.wave) * opening(s.wave, 'speed'), size: b.size, boss: type === 'boss' || type === 'super', bombCd: b.bombEvery || 0,
    state: 'fly', flash: 0, shred: 0, marked: 0, launchCd: b.launchEvery || 0, wob: rnd(s) * TAU, zone: -1, counted: x === undefined };
  if (E2) E2.onSpawn(s, bot);   // elites, wave modifiers, hold radius
  s.bots.push(bot); return bot;
}

/* ---------- zones ---------- */
// the planet turns (D.world.spinT s a turn, clockwise on screen); guns and zones are fixed to the ground, so their
// world angle is their ground angle plus spinOf(s). It follows the run clock, so a reload or a replay lands on the same turn.
function spinOf(s) { const T = D.world.spinT; return T > 0 ? ((s.t || 0) % T) * TAU / T : 0; }
function zoneAt(a, s) { const n = D.world.zones; let q = ((a - (s ? spinOf(s) : 0)) % TAU + TAU) % TAU; return Math.floor(q / (TAU / n)) % n; }
function hurtZone(s, z, amt) {
  let left = amt, tries = 0;
  while (left > 0 && tries < D.world.zones) {
    let zi = z;
    if (s.zones[zi] <= 0) { // spill to nearest living zone
      let best = -1, bd = 99;
      for (let i = 0; i < s.zones.length; i++) if (s.zones[i] > 0) { const d = Math.min((i - z + 8) % 8, (z - i + 8) % 8); if (d < bd) { bd = d; best = i; } }
      if (best < 0) break; zi = best;
    }
    const take = Math.min(s.zones[zi], left); s.zones[zi] -= take; left -= take; tries++;
    s.events.push({ k: 'zone', z: zi, amt: take, dead: s.zones[zi] <= 0 });
  }
  s.leakedThisWave = true;
  if (!s.overrun && s.zones.every(h => h <= 0)) { s.overrun = true; s.events.push({ k: 'overrun' }); }
}

/* ---------- damage ---------- */
// knockback pushes a bot straight out, but never past the edge of the arena the guns can reach (no stalemates off-screen)
function shoveOut(b, k) { const l = Math.hypot(b.x, b.y) || 1, lim = D.world.arenaR - 8, to = Math.min(l + k, Math.max(l, lim)); b.x *= to / l; b.y *= to / l; }
function damage(s, bot, raw, src, ignoreArmor) {
  if (bot.hp <= 0 || bot.spot) return 0;   // spot: an intro is showing it (intro.js), it takes no hits until the player taps on
  let d = raw * (bot.marked > 0 ? 1.25 : 1) * (PRK ? PRK.dm(s, bot, src) : 1);   // perks.js damage perks
  if (!ignoreArmor && bot.armor > 0) { const a = bot.armor * (bot.shred > 0 ? fx('shred', 'armor', 0.5) : 1); d = Math.max(d * 0.1, d - a); }
  if (E2) d = E2.onDamage(s, bot, d, src);   // Aegis field, Splinter spawn grace
  const dl = s.dealt || (s.dealt = {}); dl[src] = (dl[src] || 0) + Math.min(d, bot.hp);  // stats only: damage dealt by source, overkill excluded
  bot.hp -= d; bot.flash = 0.05;
  if (src !== 'burn') { const kb = D.bots[bot.type].knock !== undefined ? D.bots[bot.type].knock : 2; // big bots shrug off knockback
    if (kb > 0) shoveOut(bot, kb); }
  if (bot.hp <= 0) kill(s, bot, src);
  return d;
}
function kill(s, bot, src) {
  const b = D.bots[bot.type];
  const val = b.scrap * rwm(s.wave) * (bot.type === 'mite' || bot.type === 'dropper' ? rampLerp(s.wave, 'scrap0') : 1) * (bot.type === 'mite' && D.battle ? D.battle.miteScrapMult : 1) * (PRK ? PRK.scrap(s) : 1) * (E2 ? E2.scrapMult(s, bot) : 1);
  s.scrap += val; s.earned += val; if (E2) E2.onKill(s, bot);   // elites / wave modifier scrap; Splitters burst
  s.events.push({ k: 'kill', type: bot.type, x: bot.x, y: bot.y, boss: bot.boss, src, size: bot.size, v: val });
  if (bot === s.boss) s.boss = null;
  if (src === 'mortar' && has(s.meta, 'mortar', 'chain')) s.pendingChain = (s.pendingChain || []).concat([{ x: bot.x, y: bot.y }]);
  if (src === 'railgun' && has(s.meta, 'railgun', 'killshot') && !s.rail.ks) { s.rail.ks = true; s.rail.cd *= 0.5; }  // once per volley
}
function blast(s, x, y, r, dmg, src, opts) {
  opts = opts || {};
  const r2 = r * r; let hit = 0;
  for (const b of s.bots) {
    if (b.hp <= 0) continue;
    if (b.state === 'landed' && !opts.ground) continue;
    const rr = r + b.size * 0.4;
    if (dist2(b, { x, y }) <= rr * rr) {
      damage(s, b, b.type === 'mite' && (src === 'mortar' || src === 'chain') ? Math.max(dmg, b.hp * 1.0001) : dmg, src, !!opts.pierce); hit++;
      if (opts.shove) shoveOut(b, opts.shove);
    }
  }
  if (s.eshots && s.eshots.length) for (const e of s.eshots) if (e.hp > 0 && !e.done) { const rr = r + 4;
    if ((e.x - x) ** 2 + (e.y - y) ** 2 <= rr * rr) { e.hp -= dmg; if (e.hp <= 0) shootDown(s, e); } }
  s.events.push({ k: 'blast', x, y, r, src, big: !!opts.big });
  return hit;
}

/* ---------- weapons ---------- */
/* ---------- range + line of sight ----------
   A rim mount at angle a sits at M = planetR*(cos a, sin a). It can only target B when |B - M| <= range and
   (B - M).n >= 0 (B is above the mount's horizon), so no gun ever shoots across the planet. */
function mountXY(m) { const P = D.world.planetR; return { x: Math.cos(m.ang) * P, y: Math.sin(m.ang) * P }; }
function mountSees(m, b, range) {
  const c = Math.cos(m.ang), sn = Math.sin(m.ang), P = D.world.planetR, dx = b.x - c * P, dy = b.y - sn * P;
  return dx * c + dy * sn >= 0 && dx * dx + dy * dy <= range * range;
}
// nearest mount of weapon wp that can see b within range (null if none)
function seenBy(s, wp, b, range) {
  let best = null, bd = Infinity; const P = D.world.planetR;
  for (const m of s.mounts || []) if (m.wp === wp && !(m.down > 0) && mountSees(m, b, range)) { const d = (b.x - Math.cos(m.ang) * P) ** 2 + (b.y - Math.sin(m.ang) * P) ** 2; if (d < bd) { bd = d; best = m; } }
  return best;
}
// the segment p->b stays clear of the planet disc
function clearLine(p, b) {
  const dx = b.x - p.x, dy = b.y - p.y, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, -(p.x * dx + p.y * dy) / l2)), cx = p.x + dx * t, cy = p.y + dy * t;
  return cx * cx + cy * cy >= D.world.planetR * D.world.planetR;
}
function stationSees(p, b, range) { return dist2(p, b) <= range * range && clearLine(p, b); }
function railRange(s) { return D.weapons.railgun.range || 999; }
// fire rate climbs from its level-0 value to full by rateFullAt
// rateCurve > 1 front-loads it: the first levels add the most (1 - (1 - f)^rateCurve), so early upgrades are big felt jumps
function rateRamp(wp, L) { const W = D.weapons[wp]; if (!W.rateFullAt) return 1; const f = Math.min(1, L / W.rateFullAt); return W.rateCurve ? 1 - Math.pow(1 - f, W.rateCurve) : f; }
// past rateFullAt the mortar keeps speeding up by rateGrowth per level (the Mite swarm keeps growing)
function mortarRate(s) { const W = D.weapons.mortar, L = s.levels.mortar, f = rateRamp('mortar', L);
  const base = W.rate0 !== undefined ? W.rate0 + (W.rate - W.rate0) * f : W.rate;
  return base * (1 + (W.rateGrowth || 0) * Math.max(0, L - (W.rateFullAt || 0))) * gunBonus(s, 'mortar'); }
function railEvery(s) { const W = D.weapons.railgun, f = rateRamp('railgun', s.levels.railgun); return (W.every0 !== undefined ? W.every0 + (W.every - W.every0) * f : W.every) / gunBonus(s, 'railgun'); }
// each gun past the first adds D.gunBonus to the weapon's total fire rate (owner: the 10th upgrade gets you another one, and it
// should feel like a big deal); without s.mounts/meta (the UI's level math on a bare state) there is no bonus
function gunBonus(s, wp) { if (!D.gunBonus || !s || !s.meta || !s.levels) return 1; return 1 + D.gunBonus * Math.max(0, mountCount(s, wp) - 1); }
function mortarRange(s) { const W = D.weapons.mortar; return (s.levels.mortar >= 15 ? W.rangeAt15 : W.range) + (has(s.meta, 'mortar', 'longbarrel') ? fx('longbarrel', 'reach', 40) : 0); }
// Best blast spots: the bot with the most neighbours within ~1.26 blast radii, nearer the planet first.
// Coarse grid (cell = neighbour radius) so a 250-bot wave costs ~n x local density, not n^2.
// Only bots that mount can see (range measured from the mount, above its horizon) are candidates.
function pickClusters(s, n, rad, range, ground, mount) {
  const mode = pref(s, 'mortar');
  const lim = D.world.arenaR + 4, lim2 = lim * lim;
  const cands = [];
  for (const b of s.bots) if (b.hp > 0 && (b.state !== 'landed' || ground) && b.x * b.x + b.y * b.y <= lim2 && (mount ? mountSees(mount, b, range) : seenBy(s, 'mortar', b, range))) cands.push(b);
  const out = [];
  if (!cands.length || n <= 0) return out;
  const nr2 = rad * rad * 1.6, cell = Math.sqrt(nr2), grid = new Map();
  const key = (cx, cy) => (cx + 512) * 1024 + (cy + 512);
  for (const c of cands) { const k = key(Math.floor(c.x / cell), Math.floor(c.y / cell)); let g = grid.get(k); if (!g) grid.set(k, g = []); g.push(c); }
  const score = new Float64Array(cands.length);
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i], cx = Math.floor(c.x / cell), cy = Math.floor(c.y / cell); let sc = 0;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) { const g = grid.get(key(cx + ox, cy + oy)); if (g) for (const o of g) if (dist2(c, o) < nr2) sc++; }
    // splash weapon: the size of the cluster counts most; the preference breaks ties and leans the pick
    const rc = Math.hypot(c.x, c.y);
    if (c.type === 'dropper') sc += 3;   // a Dropper in the blast is worth three Mites
    score[i] = mode === 'furthest' ? sc + rc / 30 : mode === 'largest' ? sc + Math.log2(1 + c.maxhp) * 1.5 - rc / 1000 : sc - rc / 30;
    if (c.focus) score[i] += 1e9;   // focus fire (strike.js)
  }
  const r2 = rad * rad;
  for (let k = 0; k < n; k++) {
    let best = null, bs = -Infinity;
    for (let i = 0; i < cands.length; i++) { let sc = score[i]; const c = cands[i];
      if (sc <= bs) continue;  // the overlap penalty only lowers a score
      for (const o of out) if (dist2(o, c) < r2) { sc -= 50; break; }
      if (sc > bs) { bs = sc; best = c; } }
    if (best) out.push(best);
  }
  return out;
}
function mountCount(s, wp) { if (!built(s, wp)) return 0; const L = D.mounts && D.mounts[wp]; if (!L) return 1; let n = 0; for (const t of L) if (s.levels[wp] >= t) n++;
  if (wp === 'mortar' && built(s, 'mortar2')) n = Math.min(L.length, n + 1);   // the second Mortar, bought
  return Math.max(1, Math.min(n, cmdOn() ? CMD.mounts(s.meta, wp) : Infinity)); }   // Command Core: most emplacements at this level
// Lay the emplacements out around the planet. Each weapon spaces its own guns exactly evenly (two face each other,
// three make a triangle, four a cross...), so every type covers the whole rim. The types are then turned against each
// other (1-degree steps) to keep every gap between neighbours as even as the counts allow. At the full build (6 of each
// type, data.js mounts / mounts2) the 36 guns interlock exactly 10 degrees apart. The first type's first gun stays on
// top; existing mounts keep their ids and move as little as they can, so the renderer glides them to their new spots.
const LAY_DEG = TAU / 360, LAY_TOP = -Math.PI / 2;
function layRand(k) { k = (k * 1664525 + 1013904223) >>> 0; return k; }   // own RNG: layout must not touch s.seed
function layDist(a, b) { let d = ((a - b) % TAU + TAU) % TAU; return d > Math.PI ? TAU - d : d; }
function laySlots(n, p) { const out = []; for (let j = 0; j < n; j++) out.push(LAY_TOP + p * LAY_DEG + j * TAU / n); return out; }
// how crowded a layout is: the sum of 1/gap^2 over neighbouring guns (least when every gap is equal); prior angles break ties
function layScore(ks, ph, prev) {
  const a = [];
  for (let i = 0; i < ks.length; i++) for (const x of laySlots(ks[i].n, ph[i])) a.push(((x % TAU) + TAU) % TAU);
  a.sort((x, y) => x - y);
  let e = 0;
  for (let i = 0; i < a.length; i++) { const g = (i + 1 < a.length ? a[i + 1] : a[0] + TAU) - a[i]; e += 1 / (g * g + 1e-6); }
  let mv = 0;
  for (let i = 0; i < ks.length; i++) if (prev[i].length) { const sl = laySlots(ks[i].n, ph[i]); for (const x of prev[i]) { let d = 9; for (const y of sl) d = Math.min(d, layDist(x, y)); mv += d; } }
  return e * (1 + 1e-6 * mv);
}
function layPhases(ks, prev) {
  const K = ks.length, span = ks.map(k => Math.max(1, Math.floor(360 / k.n + 1e-9)));
  const starts = [];
  // where the guns are now, an even spread of the types, then a few fixed pseudo-random starts
  starts.push(ks.map((k, i) => i && prev[i].length ? Math.round((((prev[i][0] - LAY_TOP) % (TAU / k.n)) + TAU / k.n) % (TAU / k.n) / LAY_DEG) % span[i] : 0));
  starts.push(ks.map((k, i) => Math.round(i * span[i] / K) % span[i]));
  let r = 12345;
  for (let t = 0; t < 3; t++) starts.push(ks.map((k, i) => { if (!i) return 0; r = layRand(r); return r % span[i]; }));
  let best = null, bs = Infinity;
  for (const st of starts) {
    const ph = st.slice(); let cur = layScore(ks, ph, prev);
    for (let sweep = 0; sweep < 40; sweep++) { let moved = false;
      for (let i = 1; i < K; i++) { const keep = ph[i]; let bp = keep, bv = cur;
        for (let p = keep & 1; p < span[i]; p += 2) { if (p === keep) continue; ph[i] = p; const v = layScore(ks, ph, prev); if (v < bv - 1e-12) { bv = v; bp = p; } }
        ph[i] = bp; if (bp !== keep) { moved = true; cur = bv; } }
      if (!moved) break; }
    // then single-degree steps from there
    for (let sweep = 0; sweep < 20; sweep++) { let moved = false;
      for (let i = 1; i < K; i++) for (const dp of [-1, 1]) { const keep = ph[i]; ph[i] = (keep + dp + span[i]) % span[i]; const v = layScore(ks, ph, prev); if (v < cur - 1e-12) { cur = v; moved = true; } else ph[i] = keep; }
      if (!moved) break; }
    if (cur < bs - 1e-12) { bs = cur; best = ph.slice(); }
  }
  return best;
}
// mid-build counts rarely interlock exactly (5 of one type against 6 of another), so guns closer than a base's width
// are eased apart, each by at most a few degrees from its exact spot: every type still reads as evenly spaced
function layEase(ms, ks) {
  const N = ms.length; if (N < 3) return;
  const ideal = ms.map(m => m.ang), per = {};
  for (const k of ks) per[k.wp] = TAU / k.n;
  const gmin = Math.min(9 * LAY_DEG, 0.92 * TAU / N);
  for (let it = 0; it < 80; it++) {
    const push = new Float64Array(N); let any = false;
    for (let i = 0; i < N; i++) { const j = (i + 1) % N, g = ((ms[j].ang - ms[i].ang) % TAU + TAU) % TAU;
      if (g < gmin) { const d = (gmin - g) * 0.25; push[i] -= d; push[j] += d; any = true; } }
    if (!any) break;
    for (let i = 0; i < N; i++) { const lim = Math.min(5 * LAY_DEG, 0.08 * per[ms[i].wp]);
      ms[i].ang = ideal[i] + Math.max(-lim, Math.min(lim, ms[i].ang + push[i] - ideal[i])); }
  }
}
// lays guns out on the ground (m.base, planet frame); m.ang is where that spot is right now
function layoutMounts(s) {
  if (!s.mounts) s.mounts = [];
  for (const m of s.mounts) if (isFinite(m.base)) m.ang = m.base;
  layoutGround(s);
  const sp = spinOf(s);
  for (const m of s.mounts) { m.base = m.ang; m.ang = m.base + sp; }
}
function spinMounts(s) { const sp = spinOf(s); for (const m of s.mounts || []) if (isFinite(m.base)) m.ang = m.base + sp; }
function layoutGround(s) {
  // weapons 4-7 (weapons2.js) join the same layout once built
  const kinds = W2 ? ['mortar', 'railgun'].concat(W2.LIST) : ['mortar', 'railgun'], want = {}, have = {};
  let changed = false, n = 0;
  for (const wp of kinds) { want[wp] = W2 && W2.isW2(wp) ? W2.mountCount(s, wp) : mountCount(s, wp); n += want[wp]; have[wp] = s.mounts.filter(m => m.wp === wp); }
  for (const wp of kinds) {
    while (have[wp].length < want[wp]) { const m = { id: ++s.mountSeq, wp, ang: NaN, born: s.t, down: 0, hit: 0 }; have[wp].push(m); changed = true; if (s.mountSeq > 2) s.events.push({ k: 'mount', wp, id: m.id }); }
    if (have[wp].length > want[wp]) { have[wp].length = want[wp]; changed = true; }
  }
  if (!changed && s.mounts.length === n) return;
  const ks = kinds.filter(wp => want[wp] > 0).map(wp => ({ wp, n: want[wp] }));
  const prev = ks.map(k => have[k.wp].filter(m => isFinite(m.ang)).map(m => m.ang));
  const ph = ks.length ? layPhases(ks, prev) : [];
  const out = [];
  ks.forEach((k, i) => {
    const sl = laySlots(k.n, ph[i]), free = sl.map(() => true), ms = have[k.wp], olds = ms.filter(m => isFinite(m.ang));
    // guns already standing take the nearest free spot (closest pairs first); new ones fill the rest
    const pairs = [];
    for (const m of olds) sl.forEach((a, j) => pairs.push({ m, j, d: layDist(m.ang, a) }));
    pairs.sort((x, y) => x.d - y.d || x.m.id - y.m.id || x.j - y.j);
    const done = new Set();
    for (const q of pairs) if (!done.has(q.m) && free[q.j]) { done.add(q.m); free[q.j] = false; q.m.ang = sl[q.j]; }
    for (const m of ms) if (!done.has(m)) { const j = free.indexOf(true); free[j] = false; m.ang = sl[j]; }
    for (const m of ms) out.push(m);
  });
  const key = a => ((a - LAY_TOP) % TAU + TAU) % TAU;
  out.sort((x, y) => key(x.ang) - key(y.ang));
  layEase(out, ks);
  s.mounts = out;
}
function nearestMount(s, wp, x, y) {
  const a = angOf(x, y); let best = null, bd = 9;
  for (const m of s.mounts || []) if (m.wp === wp) { let d = Math.abs(((a - m.ang) % TAU + TAU) % TAU); if (d > Math.PI) d = TAU - d; if (d < bd) { bd = d; best = m; } }
  return best;
}
// one volley from one mount at targets that mount can see; returns the number of shells fired
function fireMortar(s, mt) {
  const W = D.weapons.mortar, m = wpMult(s, 'mortar');
  const heavy = has(s.meta, 'mortar', 'heavy');
  const shells = has(s.meta, 'mortar', 'triple') ? 3 : has(s.meta, 'mortar', 'twin') ? 2 : 1;
  const r = heavy ? 30 : W.blast;
  const targets = pickClusters(s, shells, r, mortarRange(s), has(s.meta, 'mortar', 'ground'), mt);
  for (const t of targets) {
    s.mortarCount++;
    const siege = has(s.meta, 'mortar', 'siege') && s.mortarCount % fx('siege', 'every', 6) === 0;
    const vx = t.state === 'landed' ? 0 : t.vx !== undefined ? t.vx : -t.x / (Math.hypot(t.x, t.y) || 1) * t.speed, vy = t.state === 'landed' ? 0 : t.vy !== undefined ? t.vy : -t.y / (Math.hypot(t.x, t.y) || 1) * t.speed;
    const fl = W.flight * (has(s.meta, 'mortar', 'longbarrel') ? fx('longbarrel', 'flight', 1) : 1), tx = t.x + vx * fl, ty = t.y + vy * fl;
    const a = mt.ang;
    const sx = Math.cos(a) * D.world.planetR, sy = Math.sin(a) * D.world.planetR;
    s.shells.push({ x: sx, y: sy, sx, sy, tx, ty, mount: mt ? mt.id : 0, t: 0, T: fl, dmg: W.dmg * m * (siege ? 2 : 1) * (shells === 2 ? fx('twin', 'dmg', 1) : 1) * (has(s.meta, 'mortar', 'longbarrel') ? fx('longbarrel', 'dmg', 1) : 1), r: siege ? r * 3 : r,
      size: (heavy ? 1.5 : 1) * (siege ? 2 : 1), L: s.levels.mortar, nova: false, ground: t.state === 'landed' });
  }
  if (targets.length) s.events.push({ k: 'fire', wp: 'mortar' });
  return targets.length;
}
// the next mortar mount (round-robin from s.mortarRR) that has a target fires; mounts with none are skipped
function fireNextMortar(s) {
  const ms = (s.mounts || []).filter(m => m.wp === 'mortar'), n = ms.length;
  for (let k = 0; k < n; k++) { const i = (s.mortarRR + k) % n; if (ms[i].down > 0) continue; if (fireMortar(s, ms[i])) { s.mortarRR = (i + 1) % n; return true; } }
  return false;
}
function stepMortar(s, dt) {
  const W = D.weapons.mortar;
  s.mortarCd -= dt;
  if (s.mortarCd <= 0) {
    // the weapon's total fire rate is shared round-robin by its mounts
    if (fireNextMortar(s)) { s.mortarCd += 1 / mortarRate(s); if (has(s.meta, 'mortar', 'second')) fireNextMortar(s); }
    else s.mortarCd = 0.1;  // nothing in sight: stay ready
  }
  if (has(s.meta, 'mortar', 'nova')) {
    s.novaCd -= dt;
    if (s.novaCd <= 0) { let t = null, nm = null; const ms = (s.mounts || []).filter(m => m.wp === 'mortar' && !(m.down > 0));
      for (let k = 0; k < ms.length && !t; k++) { nm = ms[(s.mortarRR + k) % ms.length]; t = pickClusters(s, 1, 70, mortarRange(s), false, nm)[0]; }
      if (t) { s.novaCd = fx('nova', 'every', 20); const o = mountXY(nm);
      s.shells.push({ x: o.x, y: o.y, sx: o.x, sy: o.y, tx: t.x, ty: t.y, mount: nm.id, t: 0, T: 0.9, dmg: W.dmg * wpMult(s, 'mortar') * 10, r: 70, size: 3, L: s.levels.mortar, nova: true }); } }
  }
  for (const sh of s.shells) {
    sh.t += dt; const p = Math.min(1, sh.t / sh.T);
    sh.x = sh.sx + (sh.tx - sh.sx) * p; sh.y = sh.sy + (sh.ty - sh.sy) * p;
    if (p >= 1 && !sh.done) {
      sh.done = true;
      const shove = has(s.meta, 'mortar', 'shock') ? fx('shock', 'shove', 12) : 0;
      blast(s, sh.tx, sh.ty, sh.r, sh.dmg, 'mortar', { shove, ground: has(s.meta, 'mortar', 'ground'), pierce: has(s.meta, 'mortar', 'ground') && fx('ground', 'pierce', false), big: sh.nova || sh.r > 40 });
      if (has(s.meta, 'mortar', 'cluster') && !sh.nova) for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + rnd(s);
        s.shells.push({ sx: sh.tx, sy: sh.ty, x: sh.tx, y: sh.ty, tx: sh.tx + Math.cos(a) * 20, ty: sh.ty + Math.sin(a) * 20, t: 0, T: 0.25, dmg: sh.dmg * 0.4, r: 14, size: 0.5, L: sh.L, nova: true }); }
      if (has(s.meta, 'mortar', 'incend') && !sh.nova) s.clouds.push({ x: sh.tx, y: sh.ty, r: sh.r, t: fx('incend', 't', 2), dps: sh.dmg * fx('incend', 'dps', 0.3), ground: fx('incend', 'ground', false) });
    }
  }
  s.shells = s.shells.filter(sh => !sh.done);
  for (const c of s.clouds) { c.t -= dt; for (const b of s.bots) if (b.hp > 0 && (c.ground || b.state !== 'landed') && dist2(b, c) < c.r * c.r) damage(s, b, c.dps * dt, 'burn'); }
  s.clouds = s.clouds.filter(c => c.t > 0);
  if (s.pendingChain) { const pc = s.pendingChain; s.pendingChain = null;
    for (const p of pc.slice(0, 12)) blast(s, p.x, p.y, 18, W.dmg * wpMult(s, 'mortar') * 0.3, 'chain'); }
}

function droneCount(s) {
  if (!built(s, 'station')) return 0;   // Command Core: no station until it is built
  const t = s.meta;
  let n = D.weapons.station.drones;
  if (has(t, 'station', 'fourth')) n = fx('fourth', 'n', 4);
  if (has(t, 'station', 'squadron')) n = fx('squadron', 'n', 6);
  if (has(t, 'station', 'mother')) n = fx('mother', 'n', 10);
  for (const L of D.weapons.station.droneAt || []) if (s.levels.station >= L) n++;  // early build-up drones
  if (D.weapons.station.dronePerLevels) n += Math.floor(s.levels.station / (has(t, 'station', 'hangar') ? fx('hangar', 'per', D.weapons.station.dronePerLevels) : D.weapons.station.dronePerLevels)); // +1 drone per 25 station levels
  if (has(t, 'station', 'twinst')) n *= 2;
  return n;
}
function stationPos(s, which) { const a = which ? -s.stationAng : s.stationAng; return { x: Math.cos(a) * D.world.orbitR, y: Math.sin(a) * D.world.orbitR }; }
function syncDrones(s) {
  const n = droneCount(s);
  while (s.drones.length < n) { const i = s.drones.length; const p = stationPos(s, i % 2 && has(s.meta, 'station', 'twinst') ? 1 : 0);
    s.drones.push({ x: p.x, y: p.y, alive: true, cd: rnd(s) * 0.5, respawn: 0, target: null, ang: 0, gun: i < fx('gunship', 'n', 1) && has(s.meta, 'station', 'gunship'), home: i % 2 && has(s.meta, 'station', 'twinst') ? 1 : 0, beam: null }); }
}
// drones (and the station cannon) only engage bots within range of their station that the station can see
function droneTarget(s, d, home, range) {
  let best = null, bs = 1e18;
  const mode = pref(s, 'station');
  for (const b of s.bots) {
    if (b.hp <= 0 || Math.hypot(b.x, b.y) > D.world.arenaR || !stationSees(home, b, range)) continue;
    // landed Droppers always first (they drill the planet), then the player's preference, then the nearest to the drone
    const sc = (b.state === 'landed' ? -1e9 : b.type === 'dropper' ? -5e8 : 0) - prefScore(mode, b) * 1e3 + Math.sqrt(dist2(b, d));  // the drones' job: Droppers
    if (sc < bs) { bs = sc; best = b; }
  }
  return best;
}
function stepStation(s, dt) {
  if (!built(s, 'station')) return;
  const W = D.weapons.station, m = wpMult(s, 'station');
  s.stationAng = (s.stationAng + TAU / W.lap * dt) % TAU;
  const fast = has(s.meta, 'station', 'intercept') ? 1.6 : 1;
  const respawn = has(s.meta, 'station', 'hangar') ? fx('hangar', 'respawn', 2) : W.respawn;
  const escort = has(s.meta, 'station', 'escort') ? 2 : 0, escMult = escort ? fx('escort', 'dmg', 2) : 1, tough = escort && fx('escort', 'tough', false);
  const gunX = fx('gunship', 'dmg', 4), pdR = Math.max(has(s.meta, 'station', 'fourth') ? fx('fourth', 'pd', 45) : 45, has(s.meta, 'station', 'hangar') ? fx('hangar', 'pd', 0) : 0);
  const lancer = has(s.meta, 'station', 'lancer');
  const mites = []; for (const b of s.bots) if (b.type === 'mite' && b.state !== 'stage' && b.hp > 0) mites.push(b);
  const patrol = W.patrol || 999, homes = [stationPos(s, 0), stationPos(s, 1)];
  for (let di = 0; di < s.drones.length; di++) {
    const d = s.drones[di], home = homes[d.home ? 1 : 0];
    if (!d.alive) { d.respawn -= dt; if (d.respawn <= 0) { d.alive = true; d.x = home.x; d.y = home.y; s.events.push({ k: 'launch', x: d.x, y: d.y }); } continue; }
    if (d.target && (d.target.hp <= 0 || !stationSees(home, d.target, patrol))) d.target = null;
    if (!d.target || rnd(s) < dt * 0.5) d.target = droneTarget(s, d, home, patrol);
    const t = d.target;
    // no target: hold formation in a small ring around the station
    const fa = s.stationAng * (d.home ? -1 : 1) + di * 2.39996, fr = 10 + (di % 3) * 4;
    let gx = home.x + Math.cos(fa) * fr, gy = home.y + Math.sin(fa) * fr;
    if (t) { const a = angOf(d.x - t.x, d.y - t.y) + dt * 2; gx = t.x + Math.cos(a) * 28; gy = t.y + Math.sin(a) * 28; }
    const dx = gx - d.x, dy = gy - d.y, l = Math.hypot(dx, dy) || 1, sp = W.droneSpeed * fast * dt;
    if (l > 1) { d.x += dx / l * Math.min(sp, l); d.y += dy / l * Math.min(sp, l); d.ang = Math.atan2(dy, dx); }
    d.beam = null; d.pd = null;
    if (t && dist2(t, d) < 70 * 70) {
      const dmg = W.dmg * m * (d.gun ? gunX : 1) * escMult;
      if (lancer) { damage(s, t, dmg * W.rate * dt * fx('lancer', 'dmg', 1), 'station', fx('lancer', 'pierce', false)); d.beam = { x: t.x, y: t.y }; }
      else { d.cd -= dt; if (d.cd <= 0) { d.cd += 1 / W.rate; s.bullets.push({ x: d.x, y: d.y, t, v: 420, dmg, L: s.levels.station }); } }
    }
    // point defense: a drone burns down slow enemy rounds (slug/spore/torpedo) that pass within 45 pt
    if (s.eshots.length) { let pe = null, pd = pdR * pdR;
      for (const e of s.eshots) if (e.hp > 0 && !e.done) { const d2 = (e.x - d.x) ** 2 + (e.y - d.y) ** 2; if (d2 < pd) { pd = d2; pe = e; } }
      if (pe) { pe.hp -= W.dmg * m * (d.gun ? gunX : 1) * W.rate * dt; d.pd = { x: pe.x, y: pe.y, id: pe.id }; if (pe.hp <= 0) shootDown(s, pe); } }
    // Mites ram drones
    for (const b of mites) {
      if (b.hp > 0 && dist2(b, d) < (b.size * 0.5 + 3) ** 2) {
        damage(s, b, 1e30, 'station', true);
        if (!has(s.meta, 'station', 'intercept') && !d.gun && !tough) {
          d.alive = false; d.respawn = respawn; s.events.push({ k: 'dronedie', x: d.x, y: d.y });
          if (has(s.meta, 'station', 'lastrun')) blast(s, d.x, d.y, fx('lastrun', 'r', 20), W.dmg * m * fx('lastrun', 'dmg', 5), 'station');
          break;
        }
      }
    }
  }
  for (const bl of s.bullets) {
    if (bl.t.hp <= 0) { bl.done = true; continue; }
    const dx = bl.t.x - bl.x, dy = bl.t.y - bl.y, l = Math.hypot(dx, dy), st = bl.v * dt;
    if (l <= st + bl.t.size * 0.4) { damage(s, bl.t, bl.dmg, 'station'); bl.done = true; } else { bl.x += dx / l * st; bl.y += dy / l * st; }
  }
  s.bullets = s.bullets.filter(b => !b.done);
  if (has(s.meta, 'station', 'cannon')) { s.cannonCd -= dt; if (s.cannonCd <= 0) { s.cannonCd = fx('cannon', 'every', 1); const p = stationPos(s, 0), t = droneTarget(s, p, p, fx('cannon', 'range', W.cannonRange || W.patrol || 999));
    if (t) s.bullets.push({ x: p.x, y: p.y, t, v: 360, dmg: W.dmg * m * fx('cannon', 'dmg', 5), L: s.levels.station, big: true }); } }
}

// strongest bot, weighted toward bots close to the planet (a Bulwark about to hit outranks a far-off boss)
function railScore(b, mode) {
  if (mode && mode !== 'largest') return (b.state === 'landed' ? 1e6 : 0) + prefScore(mode, b) + 1000;
  const P = D.world.planetR, A = D.world.arenaR, r = Math.hypot(b.x, b.y);
  const near = Math.max(0, Math.min(1, (A - r) / (A - P)));
  return (b.focus ? 1e30 : 0) + b.hp * (1 + (D.weapons.railgun.nearBias || 0) * near * near) * (b.state === 'landed' ? (D.weapons.railgun.landedBias || 1) : 1);
}
// strongest bots that some railgun mount can see (within its range, above its horizon); each is tagged with the
// emplacement that will shoot it (b.railMount = mount id, the nearest mount that sees it)
function railTargets(s, n) {
  const R = railRange(s), mR = mortarRange(s), out = [];
  for (const b of s.bots) { if (b.hp <= 0 || Math.hypot(b.x, b.y) > D.world.arenaR + 6) continue;
    const m = seenBy(s, 'railgun', b, R); if (!m) continue;
    // a bot no mortar can see is the rail's job: rank it up
    const ub = D.weapons.railgun.unguardedBias || 1;
    out.push({ b, m, sc: railScore(b, pref(s, 'railgun')) * (ub > 1 && !seenBy(s, 'mortar', b, mR) ? ub : 1) }); }
  return out.sort((p, q) => q.sc - p.sc).slice(0, n).map(p => { p.b.railMount = p.m.id; return p.b; });
}
function stepRail(s, dt) {
  const W = D.weapons.railgun, m = wpMult(s, 'railgun'), R = s.rail;
  const over = has(s.meta, 'railgun', 'overcharge');
  const charge = over ? fx('overcharge', 'charge', 1.5) : W.charge;
  const shots = has(s.meta, 'railgun', 'triplerail') ? 3 : has(s.meta, 'railgun', 'twinrail') ? 2 : 1;
  R.cd -= dt;
  if (R.cd <= charge && !R.targets) { const ts = railTargets(s, shots); if (ts.length) R.targets = ts; else R.cd = charge + 0.05; }
  if (R.targets) R.targets = R.targets.filter(t => t.hp > 0);
  if (R.targets && !R.targets.length) R.targets = null;
  if (R.cd <= 0) {
    R.cd = railEvery(s) * (over ? fx('overcharge', 'cd', 1.2) : 1); R.ks = false;
    // a locked target that died during the charge is swapped for the next best one, so the volley is never wasted
    if (!R.targets || R.targets.length < shots) { const keep = R.targets || [], more = railTargets(s, shots).filter(b => !keep.includes(b)); R.targets = keep.concat(more).slice(0, shots); if (!R.targets.length) R.targets = null; }
    if (R.targets) for (const t of R.targets) { const mt = seenBy(s, 'railgun', t, railRange(s)); if (mt) fireRail(s, t, W.dmg * m * (over ? fx('overcharge', 'dmg', 3) : 1), mt); }
    R.targets = null;
  }
  for (const b of s.beams) b.t -= dt;
  s.beams = s.beams.filter(b => b.t > 0);
  if (has(s.meta, 'railgun', 'sunlance')) { s.sunCd -= dt; if (s.sunCd <= 0) { s.sunCd = fx('sunlance', 'every', 30); s.sweep = { a: 0, t: 1.5, hit: new Set() }; s.events.push({ k: 'sun' }); } }
  if (s.sweep) { const sw = s.sweep; sw.t -= dt; sw.a += TAU / 1.5 * dt;
    for (const b of s.bots) if (b.hp > 0 && !sw.hit.has(b.id) && seenBy(s, 'railgun', b, railRange(s))) { let da = Math.abs(((angOf(b.x, b.y) - sw.a) % TAU + TAU) % TAU); if (da < 0.15 || da > TAU - 0.15) { sw.hit.add(b.id); damage(s, b, W.dmg * m * 3, 'railgun', true); } }
    if (sw.t <= 0) s.sweep = null; }
  if (has(s.meta, 'railgun', 'orbital')) { s.orbitalCd -= dt; if (s.orbitalCd <= 0) { s.orbitalCd = fx('orbital', 'every', 4); const t = railTargets(s, 1)[0];
    if (t) { s.events.push({ k: 'orbital', x: t.x, y: t.y }); blast(s, t.x, t.y, fx('orbital', 'r', 24), W.dmg * m * fx('orbital', 'dmg', 2), 'railgun', { ground: true, big: true }); } } }
  for (const b of s.bots) { if (b.shred > 0) b.shred -= dt; if (b.marked > 0) b.marked -= dt; }
}
function fireRail(s, t, dmg, mt) {
  // the beam leaves an emplacement that can see the target and runs straight through it, out to the gun's range
  if (!mt) mt = seenBy(s, 'railgun', t, railRange(s)) || nearestMount(s, 'railgun', t.x, t.y);
  const ma = mt ? mt.ang : angOf(t.x, t.y), range = railRange(s);
  const ox = Math.cos(ma) * D.world.planetR, oy = Math.sin(ma) * D.world.planetR;
  const dl = Math.hypot(t.x - ox, t.y - oy) || 1, ux = (t.x - ox) / dl, uy = (t.y - oy) / dl;
  const wide = has(s.meta, 'railgun', 'wide') ? fx('wide', 'w', 20) : D.weapons.railgun.width;
  if (wide > D.weapons.railgun.width) dmg *= fx('wide', 'dmg', 1);
  const pierce = has(s.meta, 'railgun', 'pierce') ? 3 : 1;
  const hits = s.bots.filter(b => b.hp > 0).map(b => ({ b, along: (b.x - ox) * ux + (b.y - oy) * uy, off: Math.abs(-(b.x - ox) * uy + (b.y - oy) * ux) }))
    .filter(h => h.along > 0 && h.along <= range + h.b.size * 0.5 && h.off < wide / 2 + h.b.size * 0.45).sort((p, q) => p.along - q.along);
  let list = hits.filter(h => h.b === t);
  if (pierce > 1 || wide > 8) list = hits.slice(0, wide > 8 ? 99 : pierce); if (!list.some(h => h.b === t)) list.push({ b: t, along: dl });
  let end = list.length ? Math.max(...list.map(h => h.along)) : dl;
  if (pierce > 1 || wide > 8) end = range;
  end = Math.min(end, range);
  for (const h of list) {
    if (has(s.meta, 'railgun', 'shred')) h.b.shred = fx('shred', 't', 5);
    if (has(s.meta, 'railgun', 'marked') && h.b === t) t.marked = 5;
    damage(s, h.b, dmg, 'railgun', true);
    s.events.push({ k: 'rhit', x: h.b.x, y: h.b.y, v: dmg });
  }
  if (has(s.meta, 'railgun', 'arc')) { let from = t; const used = new Set([t.id]);
    for (let i = 0; i < 3; i++) { let nb = null, nd = 1600; for (const b of s.bots) if (b.hp > 0 && !used.has(b.id) && seenBy(s, 'railgun', b, railRange(s))) { const d2 = dist2(b, from); if (d2 < nd) { nd = d2; nb = b; } }
      if (!nb) break; used.add(nb.id); s.beams.push({ x1: from.x, y1: from.y, x2: nb.x, y2: nb.y, t: 0.25, arc: true, w: 2, L: s.levels.railgun }); damage(s, nb, dmg * 0.5, 'railgun', true); from = nb; } }
  const ex = ox + ux * end, ey = oy + uy * end;
  if (has(s.meta, 'railgun', 'antimatter')) blast(s, t.x, t.y, fx('antimatter', 'r', 60), dmg * fx('antimatter', 'dmg', 1), 'railgun', { big: true, ground: true });
  s.beams.push({ x1: ox, y1: oy, x2: ex, y2: ey, t: 0.3, w: wide, L: s.levels.railgun, mount: mt ? mt.id : 0 });
  s.events.push({ k: 'fire', wp: 'railgun' });
}

/* ---------- bots ---------- */
function stepBots(s, dt) {
  const P = D.world.planetR, ion = has(s.meta, 'station', 'ion');
  for (const b of s.bots) {
    if (b.hp <= 0) continue;
    if (b.flash > 0) b.flash -= dt;
    if (b.stun > 0) { b.stun -= dt; continue; }   // EMP (strike.js): frozen, no move, fire, drill or launch
    if (E2 && E2.moveBot(s, b, dt)) continue;   // Gunships and Jammers hold at range (enemies2.js)
    const r = Math.hypot(b.x, b.y) || 1, ux = b.x / r, uy = b.y / r;
    let v = b.speed * (ion && r < fx('ion', 'r', D.world.orbitR) ? fx('ion', 'slow', 0.7) : 1);
    if (b.state === 'fly') {
      if (b.type === 'hive' || b.type === 'super') {
        const hold = D.bots[b.type].holdR;
        if (r > hold) { b.x -= ux * v * dt; b.y -= uy * v * dt; } else { b.state = 'orbit'; }
      } else {
        if (b.type === 'dropper' && r < P + 36) v *= Math.max(0.35, (r - P) / 36);
        if (b.type === 'mite' && b.skR && r <= b.skR) { b.state = 'skirm'; continue; }
        b.x -= ux * v * dt; b.y -= uy * v * dt;
        if (b.type === 'mite') { b.wob += dt * 5; const w = Math.cos(b.wob) * 4 * dt * 5; b.x += -uy * w; b.y += ux * w; }
        const contact = P + b.size * 0.35, sh = s.shield, rr = Math.hypot(b.x, b.y);
        // a rammer meets the shield first (Vega calls it the thing that "takes the hits"; rams used to pass through it to the
        // ground): the shield soaks leak x ram (x wave growth), and only what it can't hold reaches the zone. Droppers land
        // through it and bosses smash through it, as their intros say.
        if (sh && sh.hp > 0 && D.shield.ram && b.type !== 'dropper' && !b.boss && b.type !== 'boss' && b.type !== 'super' && rr <= sh.r) {
          const k = D.shield.ram[b.type] || D.shield.ram.any || 1, e = eDmg(s), full = (D.bots[b.type].leak || 0) * k * e, take = Math.min(sh.hp, full);
          const hx = b.x / (rr || 1) * sh.r, hy = b.y / (rr || 1) * sh.r;
          sh.hp = Math.max(0, sh.hp - take); sh.cd = sh.regenDelay; sh.hitT = 0.4; b.hp = 0; if (b === s.boss) s.boss = null;
          s.events.push({ k: 'shieldhit', x: hx, y: hy, dmg: take, hp: sh.hp, type: 'ram', ram: b.type });
          s.events.push({ k: 'impact', x: hx, y: hy, type: b.type, sh: true });
          if (sh.hp <= 0) { sh.cd = D.shield.downDelay; s.events.push({ k: 'shielddown' }); }
          if (full > take) { b.leaked = true; hurtZone(s, zoneAt(angOf(b.x, b.y), s), (full - take) / (k * e)); }
          continue;
        }
        if (rr <= contact) {
          const z = zoneAt(angOf(b.x, b.y), s);
          if (b.type === 'dropper') { b.state = 'landed'; b.zone = z; const a = angOf(b.x, b.y); b.x = Math.cos(a) * (P + 8); b.y = Math.sin(a) * (P + 8); s.events.push({ k: 'land', z }); }
          else { hurtZone(s, z, D.bots[b.type].leak); b.hp = 0; b.leaked = true; if (b === s.boss) s.boss = null; s.events.push({ k: 'impact', x: b.x, y: b.y, type: b.type }); }
        }
      }
    }
    if (b.state === 'skirm') {   // hold at range and strafe, trading fire, then dive
      const K = D.battle.skirm, tv = v * K.speed * (b.skDir || 1);
      b.wob += dt * 2.3; const want = b.skR + Math.sin(b.wob) * 5, dr = Math.max(-v, Math.min(v, (want - r) * 1.5));
      b.x += -uy * tv * dt + ux * dr * dt; b.y += ux * tv * dt + uy * dr * dt;
      b.skT -= dt; if (b.skT <= 0) { b.state = 'fly'; b.skR = 0; }
    }
    if (b.state === 'orbit') {
      const B = D.bots[b.type];
      const a = angOf(b.x, b.y) + B.orbitDeg * Math.PI / 180 * dt * (ion ? fx('ion', 'slow', 0.7) : 1);
      const rr = B.holdR; b.x = Math.cos(a) * rr; b.y = Math.sin(a) * rr;
      b.launchCd -= dt;
      if (b.launchCd <= 0) { b.launchCd = B.launchEvery;
        const nl = B.launchCount || 1;  // a small pack of Mites fanned out around the launcher
        for (let i = 0; i < nl; i++) { const fa = a + (i - (nl - 1) / 2) * 0.05, fr = rr + 2 + (i % 2) * 3;
          const m = spawnBot(s, 'mite', false, 0, Math.cos(fa) * fr, Math.sin(fa) * fr); m.fromHive = true;
          if (D.battle) { const H = D.battle.hiveSkirm; m.skR = rr - 6 - 8 * rnd(s); m.skT = H[0] + (H[1] - H[0]) * rnd(s); m.skDir = rnd(s) < 0.5 ? -1 : 1; } }
        s.events.push({ k: 'hivelaunch', x: b.x, y: b.y, type: b.type }); }
      if (B.bombEvery) { b.bombCd -= dt; if (b.bombCd <= 0) { b.bombCd = B.bombEvery; const z = zoneAt(a, s);
        s.events.push({ k: 'bomb', x: b.x, y: b.y, z }); const P = D.world.planetR;
        planetHit(s, 'bomb', Math.cos(a) * P, Math.sin(a) * P, B.bombDmg * eDmg(s), null, b.id, undefined, undefined, B.bombDmg); } }
    }
    if (b.state === 'landed') { hurtZone(s, b.zone, D.bots.dropper.drill * dt); s.drillFx = true; }
    else if (b.hp > 0 && D.bots[b.type].gun) enemyGun(s, b, dt);
  }
  s.bots = s.bots.filter(b => b.hp > 0);
}

/* ---------- enemy fire + planetary shield ----------
   Each bot type with a gun fires straight projectiles (s.eshots) at the nearest gun mount it can see within range
   (the mount must be above its horizon, so nothing fires through the planet), else at the nearest rim point.
   While the shield has hp the shot is absorbed where its line crosses the shell (radius D.shield.r);
   at 0 hp it hits the zone under the impact and knocks mounts within mountR offline for a moment. */
function newShield(s) { const S = D.shield || {}, mx = shieldMax(s);
  return { hp: mx, max: mx, regenDelay: S.regenDelay || 0, cd: 0, regen: S.regen || 0, r: S.r || 61, hitT: 0 }; }
function shieldMax(s) { const S = D.shield; if (!S) return 0; const L = shieldLevels(s);
  return (S.base + S.perLevel * L + S.perWave * Math.max(0, s.wave - 1)) * (PRK ? PRK.shield(s) : 1) * (E2 ? E2.shieldMult(s) : 1); }
// the shield counts three weapons' worth of levels: the three highest of all seven (weapons 4-7 once unlocked), so levelling
// Flak or Tesla instead of the Station never costs shield; with only the first three this is exactly mortar + station + railgun
function shieldLevels(s) { const lv = s.levels, a = [lv.mortar || 0, lv.station || 0, lv.railgun || 0];
  if (W2) for (const wp of W2.LIST) if (lv[wp] > 0) a.push(lv[wp]);
  if (a.length === 3) return a[0] + a[1] + a[2];
  a.sort((x, y) => y - x); return a[0] + a[1] + a[2]; }
function eDmg(s) { const S = D.shield, w = Math.max(1, s.wave); return !S ? 1 : S.dmgAt ? S.dmgAt(w) : 1 + (S.dmgPerWave || 0) * (w - 1); }
function enemyGun(s, b, dt) {
  const G = D.bots[b.type].gun;
  if (b.gcd === undefined) b.gcd = G.every * (0.4 + 0.8 * rnd(s));
  b.gcd -= dt; if (b.gcd > 0) return;
  const P = D.world.planetR, r = Math.hypot(b.x, b.y) || 1;
  if (r - P > G.range) { b.gcd = 0.2; return; }        // nothing in range yet
  // nearest mount in line of sight (mountSees = within range and above that mount's horizon)
  let tm = null, bd = Infinity;
  for (const m of s.mounts || []) if (mountSees(m, b, G.range)) { const c = Math.cos(m.ang) * P, sn = Math.sin(m.ang) * P, d = (b.x - c) ** 2 + (b.y - sn) ** 2; if (d < bd) { bd = d; tm = m; } }
  const tx = tm ? Math.cos(tm.ang) * P : b.x / r * P, ty = tm ? Math.sin(tm.ang) * P : b.y / r * P;
  const dl = Math.hypot(tx - b.x, ty - b.y) || 1, ux = (tx - b.x) / dl, uy = (ty - b.y) / dl, mz = b.size * 0.5;
  const sx = b.x + ux * mz, sy = b.y + uy * mz, L = Math.max(1, dl - mz);
  const T = G.speed > 0 ? L / G.speed : (G.T || 0.12);
  // fraction of the flight where the line first enters the shield shell
  const R = s.shield.r, fx = sx, fy = sy, ddx = tx - sx, ddy = ty - sy, A = ddx * ddx + ddy * ddy, Bq = 2 * (fx * ddx + fy * ddy), C = fx * fx + fy * fy - R * R;
  const disc = Bq * Bq - 4 * A * C; let shellP = 1;
  if (C <= 0) shellP = 0; else if (disc >= 0) { const q = (-Bq - Math.sqrt(disc)) / (2 * A); if (q >= 0 && q <= 1) shellP = q; }
  const e = { id: ++s.eshotSeq, type: G.type, x: sx, y: sy, sx, sy, tx, ty, t: 0, T, dmg: G.dmg * eDmg(s), zdmg: G.dmg, src: b.id,
    hp: G.hp ? G.hp * Math.sqrt(hpm(s.wave)) : 0, maxhp: G.hp ? G.hp * Math.sqrt(hpm(s.wave)) : 0, mount: tm ? tm.id : 0, shellP, hx: sx + (tx - sx) * shellP, hy: sy + (ty - sy) * shellP, beam: G.speed > 0 ? false : true };
  s.eshots.push(e); s.events.push({ k: 'efire', type: G.type, x: sx, y: sy, src: b.id });
  b.gcd = G.every * (0.85 + 0.3 * rnd(s));
}
function shootDown(s, e) { if (e.done) return; e.done = true; e.hp = 0; s.events.push({ k: 'eshotdown', x: e.x, y: e.y, type: e.type }); }
// a shot (or bomb) reaching the planet: the shield takes it at the shell point (hx,hy) if up, else the ground at (x,y)
// dmg hits the shield (grows with wave like the shield does); zdmg hits a zone when the shield is down (fixed, like a leak)
function planetHit(s, type, x, y, dmg, mountId, src, hx, hy, zdmg) {
  const S = D.shield, sh = s.shield;
  if (sh && sh.hp > 0) {
    if (hx === undefined) { const l = Math.hypot(x, y) || 1; hx = x / l * sh.r; hy = y / l * sh.r; }
    sh.hp = Math.max(0, sh.hp - dmg); sh.cd = sh.regenDelay; sh.hitT = 0.4;
    s.events.push({ k: 'shieldhit', x: hx, y: hy, dmg, hp: sh.hp, type });
    if (sh.hp <= 0) { sh.cd = S.downDelay; s.events.push({ k: 'shielddown' }); }
    return;
  }
  if (sh) sh.cd = S ? (sh.hp <= 0 ? Math.max(sh.cd, S.regenDelay) : S.regenDelay) : 0;
  const z = zoneAt(angOf(x, y), s); let hitMount = 0;
  hurtZone(s, z, (zdmg !== undefined ? zdmg : dmg) * (S ? S.zoneMult : 1));
  if (S) { const P = D.world.planetR;
    for (const m of s.mounts || []) { const mx = Math.cos(m.ang) * P, my = Math.sin(m.ang) * P;
      if (m.id === mountId || (mx - x) ** 2 + (my - y) ** 2 <= S.mountR * S.mountR) {
        if (!(m.down > 0) && !(S.noKnock && S.noKnock.includes(type))) { const dn = (E2 && E2.downFor(type)) || S.down; m.down = dn[0] + (dn[1] - dn[0]) * rnd(s); }
        m.hit = S.hitFlash; if (!hitMount || m.id === mountId) hitMount = m.id; } } }
  s.events.push({ k: 'ehit', x, y, type, zone: z, mount: hitMount });
}
function stepEShots(s, dt) {
  const sh = s.shield, S = D.shield;
  for (const e of s.eshots) {
    if (e.done) continue;
    e.t += dt; const p = Math.min(1, e.t / e.T);
    e.x = e.sx + (e.tx - e.sx) * p; e.y = e.sy + (e.ty - e.sy) * p;
    if (sh && sh.hp > 0 && !e.inside && p >= e.shellP) {   // absorbed by the shell
      const hx = e.sx + (e.tx - e.sx) * e.shellP, hy = e.sy + (e.ty - e.sy) * e.shellP;
      e.x = hx; e.y = hy; e.done = true; planetHit(s, e.type, hx, hy, e.dmg, e.mount, e.src, hx, hy, e.zdmg); continue; }
    if (p >= e.shellP) e.inside = true;                    // already past the shell while it was down
    if (p >= 1) { e.done = true; planetHit(s, e.type, e.tx, e.ty, e.dmg, e.mount, e.src, undefined, undefined, e.zdmg); }
  }
  s.eshots = s.eshots.filter(e => !e.done);
  // mounts reboot
  for (const m of s.mounts || []) { if (m.hit > 0) m.hit = Math.max(0, m.hit - dt);
    if (m.down > 0) { m.down -= dt; if (m.down <= 0) { m.down = 0; s.events.push({ k: 'mountup', id: m.id, wp: m.wp }); } } }
  if (!sh || !S) return;
  // shield max follows weapon levels and wave; growth is added to hp so an upgrade never reads as damage
  const mx = shieldMax(s); if (mx > sh.max) { if (sh.hp > 0) sh.hp += mx - sh.max; sh.max = mx; }
  if (sh.hitT > 0) sh.hitT = Math.max(0, sh.hitT - dt);
  if (sh.cd > 0) sh.cd -= dt;
  else if (sh.hp < sh.max) { const was = sh.hp; sh.hp = Math.min(sh.max, sh.hp + sh.regen * sh.max * dt); if (was <= 0 && sh.hp > 0) s.events.push({ k: 'shieldup' }); }
}
function restoreShield(s) { const sh = s.shield; if (!sh || !D.shield) return; sh.max = shieldMax(s); const was = sh.hp; sh.hp = sh.max; sh.cd = 0;
  if (was <= 0) s.events.push({ k: 'shieldup' }); }

/* ---------- main step ---------- */
// a front aimed at a gun is kept on the ground (it turns with the planet) and led by spinLead s, so the squad arrives
// where that gun will be rather than where it was when the wave began
function qAng(s, q) { return q.gnd ? q.ang + spinOf(s) + (D.world.spinT > 0 ? (D.world.spinLead || 0) * TAU / D.world.spinT : 0) : q.ang; }
function step(s, dt) {
  if (s.overrun) return;
  s.t += dt; spinMounts(s);
  // hold: only before wave 1 (nothing is attacking yet), so the tutorial can wait for the player's tap. Once a wave has
  // started the clock never waits for anything (the owner's rule: no pause, ever).
  if (s.phase === 'break') { if (!(s.hold && s.wave === 0)) s.phaseT -= dt; if (s.phaseT <= 0) startWave(s); }
  else {
    s.phaseT -= dt;
    const W = s.win || D.wave.spawnWindow, el = W - s.phaseT;
    while (s.queue.length && s.queue[0].at <= el) { const q = s.queue.shift(); q.ang = qAng(s, q); q.gnd = false; if (q.members) { spawnSquad(s, q); s.queueBots -= q.members.length; } else spawnBot(s, q.type, q.elite, q.ang); }
    // the boss warps in at bossAt of the spawn window, or early once the last regular bot has spawned and the rest are dead
    if (!s.bossOut && (el >= (D.wave.bossAt || 1) * W || (!s.queue.length && !s.bots.length))) {
      s.bossOut = true; const bt = bossType(s.wave);
      if (bt) {
      const F = s.fronts, ba = F && F.aim ? qAng(s, { gnd: true, ang: F.rot + Math.floor(rnd(s) * F.n) * TAU / F.n + (rnd(s) - 0.5) * 0.3 }) : rnd(s) * TAU;   // Command Core: aimed at a gun early on
      if (D.battle) { const r = spawnSquad(s, Object.assign(bossSquad(s.wave, bt), { ang: ba })); s.boss = r.lead; } else s.boss = spawnBot(s, bt, false, rnd(s) * TAU);
      s.events.push({ k: 'boss', type: bt, name: D.bots[bt].name, w: s.wave });
      }
    }
    if (s.bossOut && !s.queue.length && !s.bots.length) {
      // wave cleared: the bonus pays after the boss is gone
      const list = waveList(s.wave, s.meta), bt0 = bossType(s.wave); if (bt0) list.push({ type: bt0 });
      const full = list.reduce((a, e) => a + D.bots[e.type].scrap * (e.type === 'mite' && D.battle ? D.battle.miteScrapMult : 1), 0) * rwm(s.wave);
      const perfect = !s.leakedThisWave;
      const bonus = Math.ceil(D.wave.clearBonus * full * (perfect ? D.wave.perfectMult : 1) + noBossScrap(s.wave));
      s.scrap += bonus; s.earned += bonus; s.highestCleared = s.wave;
      s.events.push({ k: 'clear', w: s.wave, bonus, perfect });
      s.phase = 'break'; s.phaseT = rushed(s, s.wave + 1) ? D.wave.rush.break : s.breakTime && s.wave <= ((D.perm && D.perm.deploy && D.perm.deploy.until) || 1e9) ? s.breakTime : D.wave.breakTime; restoreShield(s); if (E2) E2.onClear(s);   // Defense repair
      if (CMD) cmdClear(s);   // Command Core level-ups (and what they open) on this clear
    }
  }
  if (!s.eshots) { s.eshots = []; s.eshotSeq = 0; }
  if (!s.shield) s.shield = newShield(s);
  for (const b of s.bots) { b.ox = b.x; b.oy = b.y; }
  stepBots(s, dt);
  if (D.battle) stepSquads(s, dt);
  if (dt > 0) for (const b of s.bots) { b.vx = b.ox === undefined ? 0 : (b.x - b.ox) / dt; b.vy = b.oy === undefined ? 0 : (b.y - b.oy) / dt; }   // launched this step: no old position yet
  if (!s.mounts || !s.mounts.length) layoutMounts(s);
  stepEShots(s, dt);
  stepMortar(s, dt);
  stepStation(s, dt);
  stepRail(s, dt);
  if (W2) W2.step(s, dt);   // weapons 4-7
  if (E2) E2.step(s, dt);   // enemies2.js: boss phases, Aegis fields, fire-rate boosts
  if (STK) STK.step(s, dt); if (PRK && unlocked(s, 'perks')) PRK.step(s, dt);   // in-run decisions (#3): strike + focus, perks
  if (s.drones.length < droneCount(s)) syncDrones(s);
}
// Command Core: level-ups at a wave start or clear; what they open takes effect at once (mount caps, the first perk offer)
function cmdClear(s) {
  const ups = CMD.check(s); if (!ups.length) return;
  for (const e of ups) if (e.adds && e.adds.indexOf('perks') >= 0 && PRK && PRK.on()) { PRK.ensure(s); if (s.pk.done >= s.highestCleared) s.pk.done = s.highestCleared - 1; }   // first pick right away when its wave is a 5th
  layoutMounts(s);
}
function upcoming(s) { // warp-in warnings
  if (s.phase !== 'spawning') return [];
  const el = (s.win || D.wave.spawnWindow) - s.phaseT;
  return s.queue.filter(q => q.at - el < D.world.warnTime).map(q => ({ ang: qAng(s, q), type: q.type, p: 1 - (q.at - el) / D.world.warnTime }));
}

/* ---------- warp start: skip the waves you already crush ----------
   A run can begin at warp.share of the best wave. The scrap you would have by then is modelled, not simulated:
   every bot of waves 1..W-1 killed (same scrap rule as kill(), boss and escorts included) plus the perfect clear bonus,
   times warp.scrapShare; it is then spent cheapest-first. SP is paid only for waves actually fought (warpCredit). */
function warpWave(meta) { const W = D.warp; if (!W || !meta || !cmdHas(meta, 'warp')) return 0; const w = Math.floor((meta.bestWave || 0) * W.share);
  return w >= W.minStart ? w : 0; }
function killScrap(type, w) { return D.bots[type].scrap * rwm(w) * (type === 'mite' || type === 'dropper' ? rampLerp(w, 'scrap0') : 1) * (type === 'mite' && D.battle ? D.battle.miteScrapMult : 1); }
function waveScrapFull(w) {
  const list = waveList(w); let kills = 0; for (const e of list) kills += killScrap(e.type, w);
  const bt = bossType(w); if (bt) { kills += killScrap(bt, w); if (D.battle) kills += D.battle.escort[bt](w) * killScrap('mite', w); } else kills += noBossScrap(w);
  let full = 0; for (const e of list.concat(bt ? [{ type: bt }] : [])) full += D.bots[e.type].scrap * (e.type === 'mite' && D.battle ? D.battle.miteScrapMult : 1);
  return kills + Math.ceil(D.wave.clearBonus * full * rwm(w) * D.wave.perfectMult);
}
// scrap for `secs` away from a run at wave w (D.idle: a cap, and what the cap is worth)
// time away pays a share of what this run earns per second of play (D.idle.awayRate; the coordinator's pick on 2026-12-25 after
// nine of eleven live-play testers found "one wave for 8 hours" not worth coming back for), at least the old one-wave floor
function liveRate(s) { const t = +s.t || 0, e = (+s.earned || 0) - (+s.earned0 || 0); if (t >= 60 && e > 0) return e / t;
  return waveScrapFull(Math.max(1, s.wave)) / 60; }   // under a minute in: about a wave's scrap a minute
function awayScrap(s, secs) { const I = D.idle; if (!I || !I.payCap || !(secs >= I.welcomeAfter)) return 0;
  const t = Math.min(secs, I.payCap), w = Math.max(1, s.wave), floor = waveScrapFull(w) * I.payWaves * t / I.payCap;
  const n = Math.max(1, Math.round((I.awayWavesPerHour || 0) * t / 3600)); let cap = 0;
  for (let k = 0; k < n; k++) cap += waveScrapFull(w + k);   // no more than the next n waves would pay (n grows with the time away)
  return Math.floor(Math.max(floor, Math.min(cap, liveRate(s) * (I.awayRate || 0) * t))); }
function warpScrap(W) { let t = 0; for (let w = 1; w < W; w++) t += waveScrapFull(w); return Math.floor(t * D.warp.scrapShare); }
function applyWarp(s, W) {
  s.scrap = warpScrap(W); s.earned = s.scrap; s.earned0 = s.earned; s.warp = W;
  // spend it cheapest-first on every weapon this player can buy (weapons 4-7 only once unlocked: buy() refuses the rest)
  let pool = ['mortar', 'station', 'railgun'].concat(W2 && D.weapons2 ? Object.keys(D.weapons2).filter(k => W2.isW2(k) && W2.unlocked(s.meta, k)) : []);
  while (pool.length) { let k = pool[0]; for (const wp of pool) if (upgradeCost(s, wp) < upgradeCost(s, k)) k = wp;
    if (s.scrap < upgradeCost(s, k)) break; if (!buy(s, k)) pool = pool.filter(x => x !== k); }
  s.events.length = 0;
  s.wave = W - 1; s.highestCleared = W - 1;
  s.drones = []; syncDrones(s); s.mounts = []; layoutMounts(s); s.shield = newShield(s);
  s.events.push({ k: 'warp', w: W, scrap: s.earned, levels: Object.assign({}, s.levels) });
}
// SP the skipped waves would have paid; prestige pays only what was earned on top (so warp-and-quit pays nothing extra)
function warpCredit(s) { return s.warp > 1 ? spFor(s.warp - 1) : 0; }
// first wave whose clear makes the prestige pay more than 0 (for the HUD hint)
function nextPayWave(s) { const c = warpCredit(s); let w = Math.max(D.prestige.minWave, s.highestCleared + 1); while (spFor(w) - c <= 0 && w < 100000) w++; return w; }

/* ---------- save points and the away rule ----------
   runSnapshot: the state at the start of a wave (or live, during a break). Never holds mid-wave scrap, shield or field.
   saveState: mid-wave, the snapshot plus `live` (scrap, levels, planet, shield as they are now).
   restoreRun: rebuild a run from one. A snapshot taken mid-wave restarts that wave from its first second, same seed, with
   what `live` holds; s.replay then keeps that untouched while resolveWave replays up to the moment of the save.
   resolveWave: the owner's idle rule. The wave in progress plays out on its own (no buying), until it is won or lost
   or maxT sim seconds pass, then stops. Never starts another wave. */
function runSnapshot(s) {
  return { wave: s.wave, hc: s.highestCleared, scrap: s.scrap, earned: s.earned, levels: Object.assign({}, s.levels),
    zones: s.zones.slice(), seed: s.seed, t: s.t, warp: s.warp || 0, phaseT: s.phase === 'break' ? s.phaseT : 0, def: s.defense || 0, built: Object.assign({}, s.built || {}) };
}
function saveState(s) {   // what a save should hold right now
  // perks and the strike charge are kept live (a reload never re-rolls an offer or refills the strike)
  const xs = { perks: PRK ? PRK.save(s) : null, strike: STK ? STK.save(s) : null };
  if (s.phase === 'break' || !s.snap) return Object.assign(runSnapshot(s), { mid: false }, xs);
  // live: what the player holds right now. A phone closes a backgrounded game at any moment, and upgrades bought mid-wave
  // must survive it (they used to roll back to the start of the wave)
  const r = s.replay, live = { scrap: r ? r.scrap : s.scrap, earned: r ? r.earned : s.earned, levels: Object.assign({}, s.levels), built: Object.assign({}, s.built || {}),
    def: s.defense || 0, zones: (r ? r.zones : s.zones).slice(), shield: r ? r.shield : s.shield ? s.shield.hp : null, leaked: !!(r ? r.leaked : s.leakedThisWave) };
  return Object.assign({}, s.snap, { mid: true, into: Math.max(r ? r.to - s.snap.t : 0, s.t - s.snap.t), live }, xs);
}
function restoreRun(meta, p0) {
  const lv = p0.mid && p0.live && typeof p0.live === 'object' ? p0.live : null;
  const p = lv ? Object.assign({}, p0, { scrap: lv.scrap, earned: lv.earned, levels: lv.levels, built: lv.built, def: lv.def, zones: lv.zones }) : p0;
  const s = newRun(meta), n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
  s.wave = Math.max(0, n(p.wave, 0) | 0); s.highestCleared = Math.max(0, Math.min(s.wave, n(p.hc, s.wave) | 0));
  s.scrap = Math.max(0, n(p.scrap, 0)); s.earned = Math.max(s.scrap, n(p.earned, 0)); s.t = Math.max(0, n(p.t, 0));
  s.warp = Math.max(0, n(p.warp, 0) | 0); if (s.warp > 1) s.earned0 = warpScrap(s.warp);   // (the warp's head start isn't earned by play: away pay leaves it out)
  if (p.built && typeof p.built === 'object') for (const k of ['station', 'railgun', 'mortar2']) if (p.built[k]) s.built[k] = 1;   // Command Core builds, the second Mortar
  if (n(p.def, 0) > 0) s.defense = Math.max(0, n(p.def, 0) | 0);   // Defense level (enemies2.js)
  if (p.levels) for (const wp in p.levels) if (D.weapons[wp] || (D.weapons2 && D.weapons2[wp])) s.levels[wp] = Math.max(0, n(p.levels[wp], 0) | 0);
  if (W2 && typeof W2.ensure === 'function' && Object.keys(s.levels).some(wp => W2.isW2 && W2.isW2(wp))) W2.ensure(s);
  if (p.zones && p.zones.length === s.zones.length) { const z = p.zones.map(v => Math.max(0, Math.min(D.world.zoneHP, n(v, D.world.zoneHP))));
    if (z.some(v => v > 0)) s.zones = z; }
  if (n(p.seed, 0) > 0) s.seed = p.seed >>> 0 || 1;
  s.drones = []; syncDrones(s); s.mounts = []; layoutMounts(s); s.shield = newShield(s);
  if (PRK && p.perks) PRK.restore(s, p.perks); if (STK && p.strike) STK.restore(s, p.strike);   // in-run decisions (#3)
  if (p.mid) { startWave(s);
    // the part of the wave already played is fought again only to put the enemies back: it pays nothing and costs nothing
    if (lv && n(p.into, 0) > 0) s.replay = { to: s.t + p.into, scrap: s.scrap, earned: s.earned, zones: s.zones.slice(), leaked: !!lv.leaked,
      shield: s.shield ? Math.max(0, Math.min(s.shield.max, n(lv.shield, s.shield.max))) : 0, strike: p.strike || null };
  } else s.phaseT = Math.max(0.5, Math.min(D.wave.breakTime, n(p.phaseT, 1.5)));
  s.events.length = 0;
  return s;
}
// during a replay (restoreRun) the player's scrap, planet, shield and EMP charge stay as they were when the game closed; only a clear pays
function holdReplay(s) {
  const r = s.replay, c = s.events.find(e => e.k === 'clear'), bonus = c ? c.bonus : 0;
  s.scrap = r.scrap + bonus; s.earned = r.earned + bonus; s.overrun = false;
  if (!c) { s.zones = r.zones.slice(); s.leakedThisWave = r.leaked; if (s.shield) s.shield.hp = r.shield; }
  if (STK && r.strike) STK.restore(s, r.strike);
  if (c || s.t >= r.to - 1e-6) s.replay = null;
}
function resolveWave(s, maxT, dt, onEvents, stopIf) {
  const out = { ran: 0, cleared: false, overrun: false, held: false, w: s.wave, bonus: 0, perfect: false };
  if (s.overrun || s.phase === 'break') return out;
  dt = dt || 1 / 30;
  while (out.ran < maxT) {
    step(s, dt); out.ran += dt;
    if (s.replay) holdReplay(s);
    for (const e of s.events) if (e.k === 'clear') { out.cleared = true; out.bonus = e.bonus; out.perfect = e.perfect; }
    if (onEvents) onEvents(s.events, s);
    s.events.length = 0;
    if (s.overrun) { out.overrun = true; break; }
    if (out.cleared) break;
    if (stopIf && stopIf(s)) { out.held = true; break; }   // the caller stops it here (away play: the planet nearly lost)
  }
  s.replay = null;
  return out;
}

const API = { init(d) { D = d; if (CMD) CMD.init(d);
    const cm = { unlocked, cmdOn, cmdHas, cmdMounts: (meta, wp) => cmdOn() ? CMD.mounts(meta, wp) : Infinity };
    if (W2) W2.bind(d, Object.assign({ rnd, damage, shootDown, mountSees, clearLine, pref, prefScore, lvlMult, prestigePower, PREF_DEFAULT }, cm));
    if (STK) STK.bind(d, Object.assign({ blast, hpm, damage, shoveOut, shootDown }, cm)); if (PRK) PRK.bind(d, Object.assign({ droneCount, stationPos, w2Available: m => !!(W2 && W2.available && W2.available(m).length) }, cm));
    if (E2) E2.bind(d, Object.assign({ rnd, hpm, eDmg, spawnBot, enemyGun, mountSees, planetHit, zoneAt }, cm)); }, bossType, buildMortar, newMeta, newRun, step, buy, upgradeCost, doPrestige, prestigeValue, spFor, buyTier, tierCost, setPick, has,
  waveList, upcoming, mortarRange, warpWave, warpScrap, awayScrap, warpCredit, nextPayWave, runSnapshot, saveState, restoreRun, resolveWave, wpMult, prestigePower, hpm, rwm, droneCount, syncDrones, stationPos, layoutMounts, mountCount, nearestMount,
  mountXY, mountSees, seenBy, spinOf, zoneAt, clearLine, stationSees, railRange, mortarRate, railEvery, rampCount, rampSpeed, shieldMax, eDmg,
  pref, setPref, cyclePref, PREFS, waveSquads, unlocked, cmdHas, cmdOn, built, levelCap, canSecond, get CMD() { return CMD; } };
if (typeof module !== 'undefined') module.exports = API; else root.SDSim = API;
})(this);
