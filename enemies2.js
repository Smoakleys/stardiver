/* Stardiver: Planet Defense — enemies and defense (workstream E: REVIEW #8 and #12).
   Pure simulation like sim.js (no DOM, no timers). sim.js binds its internals here (bind) and calls the hooks below from a
   few one-line spots; everything else lives here. Tuning lives in data.js `enemies2` (each feature has its own switch).
   - New enemy types, each fitting the squad system (they warp in as squads on the wave's fronts, stage, then assault):
       Gunship (wave 30)  holds at range, strafing, and shoots heavy bolts at the guns; never rams.
       Aegis (wave 50)    armored rammer whose field cuts the damage taken by the bots around it (cover).
       Jammer (wave 75)   holds at range; an EMP knocks the nearest gun it can see offline (through the shield).
       Splitter (wave 100) heavy rammer that bursts into fast Splinters when destroyed.
   - Elites: a rare stronger version of a regular enemy from mid waves (b.elite: more HP/armor, more scrap, faster gun).
   - Wave modifiers: a named modifier for a wave (s.mod), shown at wave start.
   - Boss phases: the Warden and the Dreadnought change behaviour at HP thresholds (b.phase).
   - Defense: an in-run upgrade bought with scrap (s.defense): more shield, and zone repair at every wave clear.
   - Longer mount knockouts from heavy rounds while the shield is down.
   Fire-rate boosts (barrage, elites, phases) are b.rof (and b.bombRate / b.launchRate): the extra share of each gun timer is
   run down here every step, so sim.js's own timers stay as they are. */
(function (root) {
const TAU = Math.PI * 2;
const TYPES = ['gunship', 'aegis', 'jammer', 'splitter', 'splinter'];
let D = null, H = null;

function E() { return D && D.enemies2; }
function on(k) { const e = E(); return !!(e && e.on && (k === undefined || e[k])); }
function bind(d, h) {
  D = d; H = h;
  const e = d.enemies2;
  if (e && e.bots) for (const t in e.bots) if (!d.bots[t]) d.bots[t] = e.bots[t];   // the new types join D.bots (names, guns, leaks, scrap)
}
function isE2(type) { return TYPES.indexOf(type) >= 0; }
function st(s) { return s.e2 || (s.e2 = { aeg: [], seen: {} }); }
function rr(s, a) { return a[0] + (a[1] - a[0]) * H.rnd(s); }

/* ---------- waves: modifiers, counts, squads ---------- */
// called by startWave right after s.wave++ (before the squads are built)
function onWave(s) {
  s.mod = null;
  if (!on('mods')) return;
  const M = E().mod;
  if (s.wave < M.from || s.wave % D.wave.superEvery === 0) return;
  if (H.rnd(s) >= M.chance * Math.min(1, (s.wave - M.from + 1) / (M.ramp || 1))) return;
  const list = M.list.filter(m => (!m.minWave || s.wave >= m.minWave) && (!m.elite || on('elites')));
  if (!list.length) return;
  const m = list[Math.floor(H.rnd(s) * list.length) % list.length];
  s.mod = m;
  s.events.push({ k: 'wavemod', w: s.wave, id: m.id, name: m.name, desc: m.desc });
}
// regular counts (baseCounts) for this wave; s is given only when the wave is really being built
function counts(w, s, c) {
  if (s && s.mod && s.mod.mites && c.mite) c.mite = Math.round(c.mite * s.mod.mites);
  // the new heavies take the place of part of the old roster (swap: per new bot, old bots dropped; never below keep of the old count)
  if (on('types')) { const o = Object.assign({}, c);
    for (const t of TYPES) { const B = D.bots[t], n = nOf(t, w); if (!n || !B.swap) continue;
      for (const k in B.swap) if (c[k] != null) c[k] = Math.max(Math.round(o[k] * (E().swapKeep || 0.35)), c[k] - n * B.swap[k]); } }
}
function nOf(t, w) { const b = D.bots[t]; return b && b.count ? Math.max(0, b.count(w) | 0) : 0; }
// new squads, appended to waveSquads before the leftover Mites form wings; take(n) draws escorts from the wave's Mite pool
function addSquads(w, s, out, take) {
  if (!on('types')) return;
  const BT = D.battle, sp = BT.spacing;
  // gunlines: up to 3 Gunships abreast, two Mites per Gunship on the flanks a row behind
  let n = nOf('gunship', w);
  while (n > 0) { const k = Math.min(n, 3); n -= k; const m = [];
    for (let i = 0; i < k; i++) m.push({ type: 'gunship', f: 0, l: (i - (k - 1) / 2) * sp * 2.6 });
    const nm = take(2 * k);
    for (let i = 0; i < nm; i++) { const side = i % 2 ? 1 : -1, row = 1 + Math.floor(i / 2); m.push({ type: 'mite', f: -row * sp * 0.9, l: side * ((k / 2) * sp * 2.6 + row * sp * 0.6) }); }
    out.push({ kind: 'gunline', members: m }); }
  // phalanx: an Aegis with a ring of Mites under its field
  for (let i = nOf('aegis', w); i > 0; i--) { const m = [{ type: 'aegis', f: 0, l: 0, lead: true }], ne = take(BT.escort.bulwark(w));
    for (let j = 0; j < ne; j++) m.push({ type: 'mite', ring: j / ne }); out.push({ kind: 'phalanx', members: m }); }
  // jam cells: two Jammers and three Mites
  let nj = nOf('jammer', w);
  while (nj > 0) { const k = Math.min(nj, 2); nj -= k; const m = [];
    for (let i = 0; i < k; i++) m.push({ type: 'jammer', f: 0, l: (i - (k - 1) / 2) * sp * 3 });
    const nm = take(3);
    for (let i = 0; i < nm; i++) m.push({ type: 'mite', f: -sp * (1 + Math.floor(i / 2)), l: (i % 2 ? 1 : -1) * sp * (1 + i * 0.4) });
    out.push({ kind: 'jamcell', members: m }); }
  // siege: a Splitter with a ring of Mites
  for (let i = nOf('splitter', w); i > 0; i--) { const m = [{ type: 'splitter', f: 0, l: 0, lead: true }], ne = take(BT.escort.bulwark(w));
    for (let j = 0; j < ne; j++) m.push({ type: 'mite', ring: j / ne }); out.push({ kind: 'siege', members: m }); }
}

/* ---------- spawning: elites and modifiers ---------- */
function eliteChance(s) {
  const L = E().elite; if (s.wave < L.from) return 0;
  return Math.min(L.max, L.chance + L.perWave * (s.wave - L.from)) * (s.mod && s.mod.elite ? s.mod.elite : 1);
}
function canElite(b) { return !b.boss && b.type !== 'mite' && b.type !== 'splinter'; }
function makeElite(s, b) {
  const L = E().elite;
  b.elite = true; b.hp *= L.hp; b.maxhp *= L.hp; b.armor *= L.armor; b.size *= L.size; b.rof = (b.rof || 1) * L.rof;
}
// called by spawnBot for every bot, just before it joins s.bots
function onSpawn(s, b) {
  if (!on()) return;
  const B = D.bots[b.type];
  if (B && Array.isArray(B.holdR)) { b.holdR = rr(s, B.holdR); b.sdir = H.rnd(s) < 0.5 ? -1 : 1; b.flipT = rr(s, B.flip || [4, 6]); }
  if (b.type === 'jammer') b.jamCd = B.jamEvery * (0.5 + 0.5 * H.rnd(s));
  if (b.boss) b.phase = 0;
  const M = s.mod;
  if (M && on('mods')) {
    if (M.hp && b.type !== 'mite') { b.hp *= M.hp; b.maxhp *= M.hp; }   // Mites keep their HP: a mortar still one-shots them
    if (M.armorX) b.armor *= M.armorX;
    if (M.speed) b.speed *= M.speed;
    if (M.rof) b.rof = (b.rof || 1) * M.rof;
  }
  if (on('elites') && canElite(b) && s.wave >= E().elite.from && H.rnd(s) < eliteChance(s)) makeElite(s, b);
  if (on('types') && isE2(b.type)) { const S = st(s); if (!S.seen[b.type]) { S.seen[b.type] = 1; s.events.push({ k: 'newenemy', type: b.type, name: B.name, w: s.wave }); } }
}
function scrapMult(s, b) {
  if (!on()) return 1;
  return (b.elite && on('elites') ? E().elite.scrap : 1) * (s.mod && s.mod.scrap && on('mods') ? s.mod.scrap : 1);
}

/* ---------- damage and death ---------- */
// called by damage() after armor; returns the damage actually taken
function onDamage(s, b, d, src) {
  if (b.inv > 0) return 0;
  const S = s.e2;
  if (S && S.aeg.length && b.type !== 'aegis' && !(b.type === 'mite' && (src === 'mortar' || src === 'chain'))) {
    const A = D.bots.aegis;
    for (const a of S.aeg) if (a.hp > 0) { const R = A.coverR + b.size * 0.5; if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= R * R) { b.covered = 0.25; return d * (1 - A.cover); } }
  }
  return d;
}
// called by kill(); rams (leaks) never come here
function onKill(s, b) {
  if (b.type !== 'splitter' || !on('types')) return;
  const B = D.bots.splitter, n = B.split || 3, r = Math.hypot(b.x, b.y) || 1, a0 = Math.atan2(b.y, b.x);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i - (n - 1) / 2) * 0.09, rr2 = r + 2 + (i % 2) * 2;
    const c = H.spawnBot(s, 'splinter', false, 0, Math.cos(a) * rr2, Math.sin(a) * rr2);
    c.hp = c.maxhp = b.maxhp * B.splitHp; c.armor = 0; c.inv = 0.3; c.fromHive = true; c.state = 'fly';
  }
  s.events.push({ k: 'split', x: b.x, y: b.y, n });
}

/* ---------- movement: units that hold at range (Gunship, Jammer) ---------- */
// called by stepBots for every live bot; returns true when it moved (and fired) the bot itself
function moveBot(s, b, dt) {
  if (b.type !== 'gunship' && b.type !== 'jammer') return false;
  const B = D.bots[b.type];
  if (!B || !B.holdR || (b.state !== 'fly' && b.state !== 'hold')) return false;
  const P = D.world.planetR, r = Math.hypot(b.x, b.y) || 1, ux = b.x / r, uy = b.y / r, v = b.speed;
  const hold = b.holdR || B.holdR[0];
  if (b.state === 'fly') {
    b.x -= ux * v * dt; b.y -= uy * v * dt;
    if (r - v * dt <= hold) b.state = 'hold';
  } else {
    // strafe sideways, flipping now and then, and keep (with a slow breathing wobble) to the hold radius
    b.flipT -= dt; if (b.flipT <= 0) { b.sdir = -(b.sdir || 1); b.flipT = rr(s, B.flip || [4, 6]); }
    b.wob = (b.wob || 0) + dt * 0.9;
    const want = hold + Math.sin(b.wob) * 4, dr = Math.max(-v, Math.min(v, (want - r) * 1.2)), tv = (B.strafe || 6) * (b.sdir || 1);
    b.x += -uy * tv * dt + ux * dr * dt; b.y += ux * tv * dt + uy * dr * dt;
  }
  if (b.type === 'jammer') stepJam(s, b, dt);
  if (B.gun && b.hp > 0) H.enemyGun(s, b, dt);
  return true;
}
function mountById(s, id) { for (const m of s.mounts || []) if (m.id === id) return m; return null; }
function stepJam(s, b, dt) {
  const B = D.bots.jammer, P = D.world.planetR;
  if (b.jam) {
    b.jam.t -= dt; if (b.jam.t > 0) return;
    const m = mountById(s, b.jam.id); b.jam = null;
    b.jamCd = B.jamEvery * (0.85 + 0.3 * H.rnd(s));
    if (!m || !H.mountSees(m, b, B.jamRange)) return;
    const dur = rr(s, B.jamDown);
    m.down = Math.max(m.down || 0, dur); m.jam = dur; m.hit = 0.3;
    const mx = Math.cos(m.ang) * P, my = Math.sin(m.ang) * P, sh = s.shield;
    if (sh && sh.hp > 0) {
      const dmg = B.jamShield * H.eDmg(s), l = Math.hypot(mx, my) || 1;
      sh.hp = Math.max(0, sh.hp - dmg); sh.cd = sh.regenDelay; sh.hitT = 0.4;
      s.events.push({ k: 'shieldhit', x: mx / l * sh.r, y: my / l * sh.r, dmg, hp: sh.hp, type: 'jam' });
      if (sh.hp <= 0) { sh.cd = D.shield.downDelay; s.events.push({ k: 'shielddown' }); }
    }
    s.events.push({ k: 'jam', x: b.x, y: b.y, mx, my, id: m.id, wp: m.wp, t: dur, src: b.id });
    return;
  }
  b.jamCd -= dt; if (b.jamCd > 0) return;
  // lock onto the nearest gun that is up and can see the Jammer
  let best = null, bd = Infinity;
  for (const m of s.mounts || []) if (!(m.down > 0) && H.mountSees(m, b, B.jamRange)) { const d = (b.x - Math.cos(m.ang) * P) ** 2 + (b.y - Math.sin(m.ang) * P) ** 2; if (d < bd) { bd = d; best = m; } }
  if (!best) { b.jamCd = 0.5; return; }
  b.jam = { id: best.id, t: B.jamCharge, T: B.jamCharge };
  s.events.push({ k: 'jamcharge', x: b.x, y: b.y, mx: Math.cos(best.ang) * P, my: Math.sin(best.ang) * P, id: best.id, T: B.jamCharge, src: b.id });
}

/* ---------- boss phases ---------- */
function enterPhase(s, b, n, ph) {
  b.phase = n + 1;
  if (ph.speed) b.speed *= ph.speed;
  if (ph.rof) b.rof = (b.rof || 1) * ph.rof;
  if (ph.bomb) b.bombRate = (b.bombRate || 1) * ph.bomb;
  if (ph.launch) b.launchRate = (b.launchRate || 1) * ph.launch;
  if (ph.mites) for (let i = 0; i < ph.mites; i++) {
    const a = Math.atan2(b.y, b.x) + (i - (ph.mites - 1) / 2) * 0.06, r = Math.hypot(b.x, b.y) + 4 + (i % 2) * 3;
    const m = H.spawnBot(s, 'mite', false, 0, Math.cos(a) * r, Math.sin(a) * r); m.fromHive = true;
    if (D.battle) { const HS = D.battle.hiveSkirm; m.skR = Math.max(D.world.planetR + 30, r - 8 - 8 * H.rnd(s)); m.skT = HS[0] + (HS[1] - HS[0]) * H.rnd(s); m.skDir = H.rnd(s) < 0.5 ? -1 : 1; }
  }
  if (ph.salvo) {
    const B = D.bots[b.type], P = D.world.planetR, a0 = Math.atan2(b.y, b.x), dz = TAU / D.world.zones;
    for (let i = 0; i < ph.salvo; i++) { const a = a0 + (i - (ph.salvo - 1) / 2) * dz, z = H.zoneAt(a, s);
      s.events.push({ k: 'bomb', x: b.x, y: b.y, z });
      H.planetHit(s, 'bomb', Math.cos(a) * P, Math.sin(a) * P, (B.bombDmg || 20) * H.eDmg(s), null, b.id, undefined, undefined, B.bombDmg || 20); }
  }
  s.events.push({ k: 'phase', type: b.type, n: b.phase, name: ph.name, x: b.x, y: b.y, w: s.wave });
}

/* ---------- per step ---------- */
function step(s, dt) {
  if (!on()) return;
  const S = st(s), ph = on('phases') ? E().phase : null, pf = ph && ph.from || {};
  S.aeg.length = 0;
  for (const b of s.bots) {
    if (b.hp <= 0) continue;
    if (b.inv > 0) b.inv -= dt;
    if (b.covered > 0) b.covered -= dt;
    if (b.type === 'aegis') S.aeg.push(b);
    // fire-rate boosts: run the extra share of the timers down (the sim runs the normal share)
    if (b.rof > 1 && b.gcd !== undefined) b.gcd -= dt * (b.rof - 1);
    if (b.bombRate > 1 && b.state === 'orbit') b.bombCd -= dt * (b.bombRate - 1);
    if (b.launchRate > 1 && b.state === 'orbit') b.launchCd -= dt * (b.launchRate - 1);
    if (ph && b.boss && ph[b.type] && s.wave >= (pf[b.type] || 0)) { const L = ph[b.type], n = b.phase || 0;
      if (n < L.length && b.hp <= L[n].at * b.maxhp) enterPhase(s, b, n, L[n]); }
  }
  for (const m of s.mounts || []) if (m.jam > 0) m.jam = Math.max(0, m.jam - dt);
}

/* ---------- defense (#12) ---------- */
function defOpen(s) { return on('defense') && (!H || !H.unlocked || H.unlocked(s, 'defense')) && ((s.defense || 0) > 0 || Math.max(s.wave, (s.highestCleared || 0) + 1) >= E().def.from); }   // Command Core opens it
function defMaxed(s) { return (s.defense || 0) >= (E().def.max || 1e9); }
function defCost(s) { const F = E().def; return Math.ceil(F.costBase * Math.pow(F.costGrowth, s.defense || 0)); }
function buyDefense(s) {
  if (!defOpen(s) || defMaxed(s)) return false;
  const c = defCost(s); if (s.scrap < c) return false;
  s.scrap -= c; s.defense = (s.defense || 0) + 1;
  s.events.push({ k: 'upgrade', wp: 'defense', L: s.defense, tier: false });
  return true;   // the shield's max grows next step (stepEShots adds the growth to its hp)
}
// each level +shield x level^curve of the shield's max: the first level is felt at once (+15%), later ones add less each
function shieldMult(s) { const F = E().def; return on('defense') && s.defense > 0 ? 1 + F.shield * Math.pow(s.defense, F.curve || 1) : 1; }
function repairOf(s) { const F = E().def; return on('defense') && s.defense > 0 ? Math.min(F.repairCap || Infinity, F.repair * s.defense) : 0; }
// called at each wave clear (after the shield is restored): zones still standing are patched up
function onClear(s) {
  const rep = repairOf(s); if (!(rep > 0)) return;
  const ZH = D.world.zoneHP; let tot = 0;
  for (let i = 0; i < s.zones.length; i++) if (s.zones[i] > 0 && s.zones[i] < ZH) { const a = Math.min(rep, ZH - s.zones[i]); s.zones[i] += a; tot += a; }
  if (tot > 0) s.events.push({ k: 'repair', amt: tot, per: rep, L: s.defense });
}
// how long a gun hit by a round of this type (shield down) stays offline; null = the sim's default
function downFor(type) { return on('knock') && E().knockout.heavy.indexOf(type) >= 0 ? E().knockout.down : null; }

const API = { TYPES, bind, isE2, on, onWave, counts, addSquads, onSpawn, scrapMult, onDamage, onKill, moveBot, step,
  defOpen, defMaxed, defCost, buyDefense, shieldMult, repairOf, onClear, downFor, eliteChance };
if (typeof module !== 'undefined') module.exports = API; else root.SDEnemies2 = API;
})(this);
