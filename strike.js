/* Stardiver: Planet Defense — in-run decisions, part 1: EMP pulse and focus fire (#3).
   Pure simulation like sim.js (no DOM, no timers). sim.js binds its internals here (bind) and calls step(s, dt) once
   per tick after the weapons. Tuning lives in data.js strike (the EMP; the key keeps its old name for saves) / focus.
   EMP: fire(s) sends one pulse out from the planet. Its front leaves the shield (shield r) and races out to strike.reach
   in strike.T s, easing out. Every enemy the front passes takes strike.dmg x hpm(wave) (landed Droppers x landedMult, the heavies, size 10+, x heavyMult),
   is pushed out shove pt and is stunned for stun s (bosses stunBoss s): a stunned enemy neither moves, fires, drills nor
   launches. Enemy rounds the front passes are shot down. Damage counts in s.dealt under source 'emp'.
   Charges recharge one at a time every strike.cd s (perks: strikeCd shortens it, charges adds one, strikeDmg / empStun).
   Events: 'emp' when fired { R, T }, 'empzap' per enemy hit { x, y, id }, 'empend' { hit, kills }, 'strikeready' when a charge is back.
   Focus fire: setFocus(s, bot) marks one bot (b.focus = 1, s.focus = id). Every gun that can reach it prefers it
   (sim.js prefScore / railScore / pickClusters read b.focus). The mark ends when the bot dies or leaves the field.
   State: s.stk = { ch, cd, p: { r0, R, t, T, n, hit, kills } | null }. save(s) / restore(s, o) carry ch and cd through a reload. */
(function (root) {
let D = null, H = null;

function bind(d, h) { D = d; H = h; }
function on() { return !!(D && D.strike && D.strike.on); }
function focusOn() { return !!(D && D.focus && D.focus.on); }
// Command Core (command.js via sim.js): the EMP ('strike') / focus open at a Command level
function open(s, k) { return !H || !H.unlocked || H.unlocked(s, k); }
function mods(s) { return (s.pk && s.pk.m) || null; }   // perks.js aggregates (strikeCd, strikeDmg, empStun, charges)
function maxCharges(s) { const m = mods(s); return 1 + (m && m.charges ? m.charges : 0); }
function cdFull(s) { const m = mods(s); return D.strike.cd * Math.max(0.25, 1 - (m && m.strikeCd ? m.strikeCd : 0)); }
function reach(s) { return D.strike.reach; }
function radius(s) { return reach(s); }
function stunFor(s, b) { const m = mods(s); return (b.boss || b.type === 'super' ? D.strike.stunBoss : D.strike.stun) * (1 + (m && m.empStun ? m.empStun : 0)); }
function dmgNow(s) { const m = mods(s); return D.strike.dmg * H.hpm(Math.max(1, s.wave)) * (1 + (m && m.strikeDmg ? m.strikeDmg : 0)); }
function ensure(s) {
  if (!s.stk) s.stk = { ch: 0, cd: D.strike.cd0 !== undefined ? D.strike.cd0 : D.strike.cd, p: null };
  return s.stk;
}
function charges(s) { return on() && open(s, 'strike') ? ensure(s).ch : 0; }
function ready(s) { return on() && open(s, 'strike') && !s.overrun && ensure(s).ch > 0 && !ensure(s).p; }
// 0..1 of the charge being built (1 when every charge is full)
function progress(s) { if (!on()) return 0; const k = ensure(s); if (k.ch >= maxCharges(s)) return 1; return Math.max(0, Math.min(1, 1 - k.cd / cdFull(s))); }
function cdLeft(s) { if (!on()) return 0; const k = ensure(s); return k.ch >= maxCharges(s) ? 0 : Math.max(0, k.cd); }
// the front's radius at time t of a pulse (ease-out: it leaves the planet fast and slows as it spreads)
function front(p, t) { const f = Math.max(0, Math.min(1, t / p.T)); return p.r0 + (p.R - p.r0) * (1 - Math.pow(1 - f, 2.2)); }

// send a pulse; false if no charge is ready (or one is still spreading)
function fire(s) {
  if (!ready(s)) return false;
  const k = ensure(s), full = k.ch >= maxCharges(s);
  k.ch--;
  if (full) k.cd = cdFull(s);   // the recharge starts when the first charge of a full set is spent
  const r0 = (s.shield && s.shield.r) || D.world.planetR + 5, R = reach(s), T = D.strike.T;
  k.p = { r0, R, t: 0, T, n: (s.empSeq = (s.empSeq || 0) + 1), hit: 0, kills: 0 };
  s.events.push({ k: 'emp', R, T, r0 });
  return true;
}

function setFocus(s, b) {
  if (s.focus) for (const o of s.bots) if (o.id === s.focus) o.focus = 0;
  s.focus = 0;
  if (!b || !focusOn() || !open(s, 'focus') || !(b.hp > 0)) return false;
  b.focus = 1; s.focus = b.id;
  s.events.push({ k: 'focus', id: b.id, type: b.type });
  return true;
}
function focused(s) { if (!s.focus) return null; for (const b of s.bots) if (b.id === s.focus) return b.hp > 0 ? b : null; return null; }

function step(s, dt) {
  if (s.focus && !focused(s)) { s.events.push({ k: 'focusend', id: s.focus }); s.focus = 0; }
  if (!on() || !open(s, 'strike')) return;
  const k = ensure(s), mx = maxCharges(s);
  if (k.ch < mx) {
    k.cd -= dt;
    if (k.cd <= 0) { k.ch++; k.cd = k.ch < mx ? k.cd + cdFull(s) : 0; s.events.push({ k: 'strikeready', ch: k.ch }); }
  } else if (k.ch > mx) k.ch = mx;
  const p = k.p; if (!p) return;
  const rPrev = front(p, p.t); p.t += dt; const rNow = front(p, p.t), dmg = dmgNow(s), sh = D.strike.shove || 0;
  for (const b of s.bots) {
    if (b.hp <= 0 || b.spot || b.empN === p.n) continue;
    const d = Math.hypot(b.x, b.y) - b.size * 0.4;
    if (d > rNow) continue;
    b.empN = p.n; p.hit++;
    b.stun = Math.max(b.stun || 0, stunFor(s, b)); b.stunT = b.stun;
    s.events.push({ k: 'empzap', x: b.x, y: b.y, id: b.id, size: b.size });
    H.damage(s, b, dmg * (b.state === 'landed' ? D.strike.landedMult || 1 : b.size >= 10 ? D.strike.heavyMult || 1 : 1), 'emp', true);
    if (b.hp <= 0) p.kills++; else if (sh > 0 && b.state !== 'landed' && b.state !== 'orbit') H.shoveOut(b, sh);
  }
  if (s.eshots) for (const e of s.eshots) if (!e.done) { const d = Math.hypot(e.x, e.y); if (d <= rNow + 3 && d >= rPrev - 6) H.shootDown(s, e); }
  if (p.t >= p.T) { s.events.push({ k: 'empend', hit: p.hit, kills: p.kills }); k.p = null; }
}

// how much a pulse right now would catch (for bots and tests): enemies inside the reach, weighted like the guns see them
function worth(s) { const R = reach(s); let sc = 0;
  for (const b of s.bots) if (b.hp > 0 && Math.hypot(b.x, b.y) - b.size * 0.4 <= R) sc += b.type === 'mite' ? 1 : b.boss ? 12 : b.state === 'landed' ? 6 : 4;
  return sc; }

function save(s) { if (!s.stk) return null; return { ch: s.stk.ch, cd: s.stk.cd }; }
function restore(s, o) {
  if (!on()) return;
  const k = ensure(s), n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
  if (o && typeof o === 'object') { k.ch = Math.max(0, Math.min(maxCharges(s), n(o.ch, 0) | 0)); k.cd = Math.max(0, Math.min(cdFull(s), n(o.cd, k.cd))); }
  k.p = null;
}

const API = { bind, on, focusOn, open, ensure, fire, ready, charges, maxCharges, progress, cdLeft, cdFull, radius, reach, front, stunFor, dmgNow, step, setFocus, focused, worth, save, restore };
if (typeof module !== 'undefined') module.exports = API; else root.SDStrike = API;
})(this);
