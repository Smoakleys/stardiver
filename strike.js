/* Stardiver: Planet Defense — in-run decisions, part 1: Orbital Strike and focus fire (#3).
   Pure simulation like sim.js (no DOM, no timers). sim.js binds its internals here (bind) and calls step(s, dt) once
   per tick after the weapons. Tuning lives in data.js strike / focus.
   Orbital Strike: fire(s, x, y) queues a strike at a world point (the player taps the Strike button, then a spot).
   After strike.delay s it lands: a blast of strike.dmg x hpm(wave) within strike.r pt (landed Droppers included,
   enemy rounds in the blast are shot down). Damage counts in s.dealt under source 'strike'.
   Charges recharge one at a time every strike.cd s (perks can shorten it, add a charge, raise damage and radius).
   Events: 'strikeaim' when queued { x, y, r, T }, 'strike' when it lands { x, y, r, hit }, 'strikeready' when a charge is back.
   Focus fire: setFocus(s, bot) marks one bot (b.focus = 1, s.focus = id). Every gun that can reach it prefers it
   (sim.js prefScore / railScore / pickClusters read b.focus). The mark ends when the bot dies or leaves the field.
   State: s.stk = { ch, cd, q: [{ x, y, r, t, T }] }. save(s) / restore(s, o) carry ch and cd through a reload. */
(function (root) {
let D = null, H = null;

function bind(d, h) { D = d; H = h; }
function on() { return !!(D && D.strike && D.strike.on); }
function focusOn() { return !!(D && D.focus && D.focus.on); }
// Command Core (command.js via sim.js): strike / focus open at a Command level
function open(s, k) { return !H || !H.unlocked || H.unlocked(s, k); }
function mods(s) { return (s.pk && s.pk.m) || null; }   // perks.js aggregates (strikeCd, strikeDmg, strikeR, charges)
function maxCharges(s) { const m = mods(s); return 1 + (m && m.charges ? m.charges : 0); }
function cdFull(s) { const m = mods(s); return D.strike.cd * Math.max(0.25, 1 - (m && m.strikeCd ? m.strikeCd : 0)); }
function radius(s) { const m = mods(s); return D.strike.r * (1 + (m && m.strikeR ? m.strikeR : 0)); }
function dmgNow(s) { const m = mods(s); return D.strike.dmg * H.hpm(Math.max(1, s.wave)) * (1 + (m && m.strikeDmg ? m.strikeDmg : 0)); }
function ensure(s) {
  if (!s.stk) s.stk = { ch: 0, cd: D.strike.cd0 !== undefined ? D.strike.cd0 : D.strike.cd, q: [] };
  return s.stk;
}
function charges(s) { return on() && open(s, 'strike') ? ensure(s).ch : 0; }
function ready(s) { return on() && open(s, 'strike') && !s.overrun && ensure(s).ch > 0; }
// 0..1 of the charge being built (1 when every charge is full)
function progress(s) { if (!on()) return 0; const k = ensure(s); if (k.ch >= maxCharges(s)) return 1; return Math.max(0, Math.min(1, 1 - k.cd / cdFull(s))); }
function cdLeft(s) { if (!on()) return 0; const k = ensure(s); return k.ch >= maxCharges(s) ? 0 : Math.max(0, k.cd); }

// queue a strike at (x, y); false if no charge is ready. The point is pulled in to strike.maxR from the planet center.
function fire(s, x, y) {
  if (!on() || !open(s, 'strike') || s.overrun || !isFinite(x) || !isFinite(y)) return false;
  const k = ensure(s); if (k.ch <= 0) return false;
  const l = Math.hypot(x, y), lim = D.strike.maxR || D.world.spawnR;
  if (l > lim) { x *= lim / l; y *= lim / l; }
  const full = k.ch >= maxCharges(s);
  k.ch--;
  if (full) k.cd = cdFull(s);   // the recharge starts when the first charge of a full set is spent
  const r = radius(s), T = D.strike.delay;
  k.q.push({ x, y, r, t: 0, T });
  s.events.push({ k: 'strikeaim', x, y, r, T });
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
  if (!k.q.length) return;
  for (const q of k.q) {
    q.t += dt;
    if (q.t < q.T || q.done) continue;
    q.done = true;
    const hit = H.blast(s, q.x, q.y, q.r, dmgNow(s), 'strike', { ground: true, big: true });
    s.events.push({ k: 'strike', x: q.x, y: q.y, r: q.r, hit });
  }
  k.q = k.q.filter(q => !q.done);
}

// the point where a strike would hit the most (for bots and tests): the bot with the most enemy HP-weight within r
function bestSpot(s, r) {
  r = r || radius(s); const r2 = r * r; let best = null, bs = 0;
  const lim = (D.strike.maxR || D.world.spawnR) + 4, lim2 = lim * lim;
  for (const c of s.bots) { if (c.hp <= 0 || c.x * c.x + c.y * c.y > lim2) continue; let sc = 0;
    for (const o of s.bots) if (o.hp > 0 && (o.x - c.x) ** 2 + (o.y - c.y) ** 2 <= r2) sc += o.type === 'mite' ? 1 : o.boss ? 12 : 4;
    if (sc > bs) { bs = sc; best = c; } }
  return best ? { x: best.x, y: best.y, score: bs } : null;
}

function save(s) { if (!s.stk) return null; return { ch: s.stk.ch, cd: s.stk.cd }; }
function restore(s, o) {
  if (!on()) return;
  const k = ensure(s), n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
  if (o && typeof o === 'object') { k.ch = Math.max(0, Math.min(maxCharges(s), n(o.ch, 0) | 0)); k.cd = Math.max(0, Math.min(cdFull(s), n(o.cd, k.cd))); }
  k.q = [];
}

const API = { bind, on, focusOn, open, ensure, fire, ready, charges, maxCharges, progress, cdLeft, cdFull, radius, dmgNow, step, setFocus, focused, bestSpot, save, restore };
if (typeof module !== 'undefined') module.exports = API; else root.SDStrike = API;
})(this);
