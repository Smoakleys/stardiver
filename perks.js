/* Stardiver: Planet Defense — in-run decisions, part 2: perks (#3).
   Pure simulation like sim.js (no DOM, no timers). sim.js binds its internals here (bind), calls step(s, dt) once per
   tick after the weapons, and reads three multipliers: dm (damage, in damage()), shield (shieldMax) and scrap (kill()).
   Every perks.every waves cleared the run is offered perks.choices different perks; the player picks one, which lasts
   for the rest of the run. The battle never pauses for it: an offer waits in s.pk.offers until it is picked (no
   auto-pick), and offers that come due while another is open queue behind it. Because the offer lives in the state,
   one that comes due while the wave plays out on its own (away resolve) is still there when the player returns.
   A perk may be taken again in a later offer up to its max stacks; stacks add.
   Effects that need no hook in sim.js are applied here each tick: faster mortar / railgun reload, drone relaunch and
   fire rate, extra drones, shield regen, quicker reboot of knocked-out guns, slower enemies, repairs on a clear.
   State: s.pk = { picks: { id: stacks }, order: [ids], offers: [{ w, ids }], done: wave last handled, seed, m: aggregate }.
   save(s) / restore(s, o) carry it through a reload (m is rebuilt). Perks reset with the run (a new run has no s.pk). */
(function (root) {
let D = null, H = null;
const BIG = { bulwark: 1, hive: 1, boss: 1, super: 1 };

function bind(d, h) { D = d; H = h; }
function on() { return !!(D && D.perks && D.perks.on); }
function list() { return (D && D.perks && D.perks.list) || []; }
function byId(id) { for (const p of list()) if (p.id === id) return p; return null; }
function rng(pk) { pk.seed = (pk.seed * 1664525 + 1013904223) >>> 0; return pk.seed / 4294967296; }

function ensure(s) {
  if (!s.pk) s.pk = { picks: {}, order: [], offers: [], done: s.highestCleared || 0, seed: ((s.seed || 1) ^ 0x9e3779b9) >>> 0 || 7, m: blankM() };
  if (!s.pk.m) rebuild(s);
  return s.pk;
}
function blankM() { return { dmg: {}, rate: {}, drones: 0, respawn: 0, droneRate: 0, shieldMax: 0, shieldRegen: 0, repair: 0, scrap: 0,
  strikeCd: 0, strikeDmg: 0, strikeR: 0, empStun: 0, charges: 0, reboot: 0, slow: 0, big: 0, paint: 0 }; }
// sum every picked stack into one table the hooks read
function rebuild(s) {
  const pk = s.pk, m = blankM();
  for (const id in pk.picks) { const p = byId(id), n = pk.picks[id] | 0; if (!p || n <= 0) continue;
    for (const k in m) { if (p[k] === undefined) continue;
      if (typeof m[k] === 'object') for (const src in p[k]) m[k][src] = (m[k][src] || 0) + p[k][src] * n;
      else m[k] += p[k] * n; } }
  pk.m = m; return m;
}
function stacks(s, id) { return s.pk && s.pk.picks[id] || 0; }
function eligible(s, p) {
  if (stacks(s, p.id) >= (p.max || 1)) return false;
  if (p.need === 'strike') return !!(D.strike && D.strike.on) && (!H || !H.unlocked || H.unlocked(s, 'strike'));
  if (p.need === 'focus') return !!(D.focus && D.focus.on) && (!H || !H.unlocked || H.unlocked(s, 'focus'));
  if (p.need === 'w2') return !!(H && H.w2Available && H.w2Available(s.meta));
  return true;
}
function makeOffer(s, w) {
  const pk = s.pk, pool = list().filter(p => eligible(s, p)), ids = [], n = Math.min(s.perkChoices || D.perks.choices || 3, pool.length);
  // perks already promised in a waiting offer are kept out, so two open offers never repeat a choice
  const waiting = new Set(); for (const o of pk.offers) for (const id of o.ids) waiting.add(id);
  let cand = pool.filter(p => !waiting.has(p.id)); if (cand.length < n) cand = pool;
  while (ids.length < n && cand.length) { const i = Math.floor(rng(pk) * cand.length); ids.push(cand[i].id); cand = cand.filter((_, j) => j !== i); }
  if (!ids.length) return null;
  const o = { w, ids }; pk.offers.push(o);
  s.events.push({ k: 'perkoffer', w, ids: ids.slice() });
  return o;
}
function offer(s) { return on() && (!H || !H.unlocked || H.unlocked(s, 'perks')) && s.pk && s.pk.offers.length ? s.pk.offers[0] : null; }
// take choice i (0-based) of the first waiting offer
function pick(s, i) {
  if (!on() || !s.pk || !s.pk.offers.length || s.overrun || (H && H.unlocked && !H.unlocked(s, 'perks'))) return null;
  const o = s.pk.offers[0], id = o.ids[i | 0]; if (!id) return null;
  const p = byId(id); if (!p) return null;
  s.pk.offers.shift();
  s.pk.picks[id] = (s.pk.picks[id] || 0) + 1; s.pk.order.push(id);
  rebuild(s);
  s.events.push({ k: 'perk', id, name: p.name, n: s.pk.picks[id], w: o.w });
  return p;
}

/* ---------- hooks read by sim.js ---------- */
function dm(s, bot, src) {
  const pk = s.pk; if (!pk) return 1; const m = pk.m;
  let f = 1 + (m.dmg[src] || 0);
  if (m.big && BIG[bot.type]) f *= 1 + m.big;
  if (m.paint && bot.focus) f *= 1 + m.paint;
  return f;
}
function shield(s) { return s.pk ? 1 + s.pk.m.shieldMax : 1; }
function scrap(s) { return s.pk ? 1 + s.pk.m.scrap : 1; }

/* ---------- per tick ---------- */
function step(s, dt) {
  if (!on()) return;
  const pk = ensure(s), m = pk.m;
  // waves cleared since the last tick: repairs, and an offer on every perks.every-th wave
  if (s.highestCleared > pk.done) {
    const every = D.perks.every || 5;
    for (let w = pk.done + 1; w <= s.highestCleared; w++) {
      if (m.repair > 0) { let rep = 0; for (let z = 0; z < s.zones.length; z++) if (s.zones[z] > 0) { const a = Math.min(D.world.zoneHP - s.zones[z], m.repair); s.zones[z] += a; rep += a; }
        if (rep > 0) s.events.push({ k: 'repair', amt: rep, w }); }
      if (w % every === 0) makeOffer(s, w);
    }
    pk.done = s.highestCleared;
  }
  if (s.overrun) return;
  // reload: the mortar and railgun timers run faster (same as a higher fire rate)
  if (m.rate.mortar && s.mortarCd > 0) s.mortarCd -= dt * m.rate.mortar;
  if (m.rate.railgun && s.rail && s.rail.cd > 0) s.rail.cd -= dt * m.rate.railgun;
  // drones: extra drones, quicker relaunch, faster fire
  if (m.drones && H && H.droneCount) { const want = H.droneCount(s) + m.drones;
    while (s.drones.length < want) { const n = s.drones.length, p = H.stationPos(s, 0);
      s.drones.push({ x: p.x, y: p.y, alive: true, cd: 0.25 * (n % 4) / 4, respawn: 0, target: null, ang: 0, gun: false, home: 0, beam: null, perk: true }); } }
  if (m.respawn || m.droneRate) for (const d of s.drones) {
    if (!d.alive && m.respawn) d.respawn -= dt * m.respawn / Math.max(0.05, 1 - m.respawn) ;
    else if (d.alive && m.droneRate && d.cd > 0) d.cd -= dt * m.droneRate;
  }
  // shield regenerates faster
  if (s.shield && D.shield) s.shield.regen = (D.shield.regen || 0) * (1 + m.shieldRegen);
  // knocked-out guns come back sooner
  if (m.reboot) for (const mt of s.mounts || []) if (mt.down > 0) mt.down = Math.max(0.001, mt.down - dt * m.reboot);
  // enemies fly slower (each bot once, the first tick it is seen)
  if (m.slow) for (const b of s.bots) if (!b.pkSlow) { b.pkSlow = 1; b.speed *= Math.max(0.5, 1 - m.slow); }
}

function save(s) { const pk = s.pk; if (!pk) return null; return { picks: Object.assign({}, pk.picks), order: pk.order.slice(), offers: pk.offers.map(o => ({ w: o.w, ids: o.ids.slice() })), done: pk.done, seed: pk.seed }; }
function restore(s, o) {
  if (!on()) return;
  delete s.pk; const pk = ensure(s);
  if (o && typeof o === 'object') {
    const n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
    if (o.picks && typeof o.picks === 'object') for (const id in o.picks) { const p = byId(id); if (p) pk.picks[id] = Math.max(0, Math.min(p.max || 1, n(o.picks[id], 0) | 0)); }
    if (Array.isArray(o.order)) pk.order = o.order.filter(id => byId(id));
    if (Array.isArray(o.offers)) pk.offers = o.offers.filter(x => x && Array.isArray(x.ids)).map(x => ({ w: n(x.w, 0) | 0, ids: x.ids.filter(id => byId(id)).slice(0, 6) })).filter(x => x.ids.length);
    pk.done = Math.max(0, n(o.done, s.highestCleared) | 0);
    if (n(o.seed, 0) > 0) pk.seed = o.seed >>> 0;
  }
  rebuild(s);
}

const API = { bind, on, list, byId, ensure, offer, pick, stacks, dm, shield, scrap, step, save, restore, rebuild };
if (typeof module !== 'undefined') module.exports = API; else root.SDPerks = API;
})(this);
