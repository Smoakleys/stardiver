/* Stardiver: Planet Defense — weapons 4 to 7 (Flak Battery, Tesla Coil, Missile Pod, Beam Lance).
   Pure simulation like sim.js (no DOM, no timers). sim.js binds its internals here (bind) and calls step(s, dt)
   once per tick, after its own weapons. Tuning lives in data.js weapons2 / mounts2.
   Every weapon obeys the same rules as the first three: it fires only from an emplacement that is up, at bots that
   emplacement can see (within range, above its horizon: nothing fires across the planet), inside the arena, and it
   follows the player's target preference (closest | furthest | largest).
   State lives in s.w2 = { shots: [] (flak shells + missiles), arcs: [] (tesla), beams: {} (lance, by mount id), cd, rr }.
   Mounts get m.tx/m.ty (where the gun points) and m.fireT (last shot, sim time) for the renderer. */
(function (root) {
const TAU = Math.PI * 2;
const LIST = ['flak', 'tesla', 'missile', 'lance'];
let D = null, H = null;

function bind(d, h) {
  D = d; H = h;
  if (h && h.PREF_DEFAULT && d.weapons2) for (const wp of LIST) if (d.weapons2[wp] && !h.PREF_DEFAULT[wp]) h.PREF_DEFAULT[wp] = d.weapons2[wp].pref;
}
function W(wp) { return D.weapons2[wp]; }
function isW2(wp) { return LIST.indexOf(wp) >= 0; }
function on() { return !!(D && D.weapons2 && !D.weapons2.standIn); }
function unlockAt(wp) { return D.tree.weaponUnlocks[W(wp).unlock]; }
function unlocked(meta, wp) { if (H && H.cmdOn && H.cmdOn()) return on() && !!meta && H.cmdHas(meta, wp);   // Command Core opens weapons 4-7 (data.js command)
  return on() && !!meta && (meta.lifetimeSp || 0) >= unlockAt(wp); }
function available(meta) { return LIST.filter(wp => unlocked(meta, wp)); }
function ensure(s) {
  if (!s.w2) s.w2 = { shots: [], arcs: [], beams: {}, seq: 0, cd: {}, rr: {} };
  for (const wp of LIST) { if (!(s.levels[wp] >= 0)) s.levels[wp] = 0; if (s.w2.cd[wp] === undefined) { s.w2.cd[wp] = 0.4; s.w2.rr[wp] = 0; } }
  return s.w2;
}
function lv(s, wp) { return s.levels[wp] || 0; }
function mountCount(s, wp) { if (!unlocked(s.meta, wp)) return 0; const L = lv(s, wp); let n = 0; for (const t of D.mounts2[wp]) if (L >= t) n++;
  return H && H.cmdMounts ? Math.min(n, H.cmdMounts(s.meta, wp)) : n; }
function mult(s, wp) { return H.lvlMult(lv(s, wp)) * H.prestigePower(s.meta); }
function rateOf(wp, L) {
  const w = W(wp), f = w.rateFullAt ? Math.min(1, L / w.rateFullAt) : 1;
  return (w.rate0 !== undefined ? w.rate0 + (w.rate - w.rate0) * f : w.rate) * (1 + (w.rateGrowth || 0) * Math.max(0, L - (w.rateFullAt || 0)));
}
function everyOf(wp, L) { const w = W(wp), f = w.rateFullAt ? Math.min(1, L / w.rateFullAt) : 1; return w.every0 !== undefined ? w.every0 + (w.every - w.every0) * f : w.every; }
function inArena(b) { const A = D.world.arenaR + 4; return b.x * b.x + b.y * b.y <= A * A; }
function mxy(m) { const P = D.world.planetR; return { x: Math.cos(m.ang) * P, y: Math.sin(m.ang) * P }; }
function aim(s, m, x, y) { m.tx = x; m.ty = y; m.fireT = s.t; }
// a hit that may not shove the bot (rapid-fire weapons would otherwise pin the swarm in place)
function hit(s, b, dmg, src, ignoreArmor, noKnock) {
  const x = b.x, y = b.y, d = H.damage(s, b, dmg, src, ignoreArmor);
  if (noKnock && b.hp > 0) { b.x = x; b.y = y; }
  return d;
}
function splash(s, x, y, r, dmg, src, noKnock, shots, pierce) {
  let n = 0;
  for (const b of s.bots) { if (b.hp <= 0 || b.state === 'stage') continue; const rr = r + b.size * 0.4;
    if ((b.x - x) ** 2 + (b.y - y) ** 2 <= rr * rr) { hit(s, b, dmg, src, !!pierce, noKnock); n++; } }
  if (shots && s.eshots && s.eshots.length) for (const e of s.eshots) if (e.hp > 0 && !e.done && (e.x - x) ** 2 + (e.y - y) ** 2 <= (r + 4) * (r + 4)) {
    e.hp -= dmg; if (e.hp <= 0) H.shootDown(s, e); }
  return n;
}
// the next emplacement (round-robin) that has something to shoot fires; the weapon's total rate is shared by its emplacements
function fireNext(s, wp, fn) {
  const ms = (s.mounts || []).filter(m => m.wp === wp), n = ms.length;
  for (let k = 0; k < n; k++) { const i = (s.w2.rr[wp] + k) % n; if (ms[i].down > 0) continue; if (fn(s, ms[i])) { s.w2.rr[wp] = (i + 1) % n; return true; } }
  return false;
}
function cands(s, m, range, landed) {
  const out = [];
  for (const b of s.bots) if (b.hp > 0 && b.state !== 'stage' && (landed || b.state !== 'landed') && inArena(b) && H.mountSees(m, b, range)) out.push(b);
  return out;
}

/* ---------- Flak Battery: airbursts that shred Mite formations at mid range ---------- */
function fireFlak(s, m) {
  const w = W('flak'), cs = cands(s, m, w.range, false); if (!cs.length) return false;
  const mode = H.pref(s, 'flak'), cr2 = w.clusterR * w.clusterR;
  let best = null, bs = -Infinity;
  for (const c of cs) { let n = 0; for (const o of cs) if (o !== c && o.type === 'mite' && (o.x - c.x) ** 2 + (o.y - c.y) ** 2 < cr2) n++;
    const sc = (mode === 'largest' ? Math.log2(1 + c.maxhp) * 40 - Math.hypot(c.x, c.y) / 10 : H.prefScore(mode, c)) + n * w.clusterBonus;
    if (sc > bs) { bs = sc; best = c; } }
  const o = mxy(m), dmg = w.dmg * mult(s, 'flak');
  for (let i = 0; i < w.burst; i++) {
    const T = Math.max(0.05, Math.hypot(best.x - o.x, best.y - o.y) / w.shellSpeed), lead = T + i * 0.06;
    const vx = best.vx || 0, vy = best.vy || 0, a = H.rnd(s) * TAU, r = w.scatter * Math.sqrt(H.rnd(s));
    const tx = best.x + vx * lead + Math.cos(a) * r, ty = best.y + vy * lead + Math.sin(a) * r;
    s.w2.shots.push({ id: ++s.w2.seq, wp: 'flak', x: o.x, y: o.y, sx: o.x, sy: o.y, tx, ty, t: -i * 0.06, T, dmg, r: w.blast, mount: m.id, L: lv(s, 'flak') });
  }
  aim(s, m, best.x, best.y);
  s.events.push({ k: 'fire', wp: 'flak', mount: m.id });
  return true;
}

/* ---------- Tesla Coil: short arcs that jump through swarms at the rim (and fry landed Droppers) ---------- */
function fireTesla(s, m) {
  const w = W('tesla'), cs = cands(s, m, w.range, true); if (!cs.length) return false;
  const mode = H.pref(s, 'tesla'), L = lv(s, 'tesla');
  let best = null, bs = -Infinity;
  for (const c of cs) { const sc = (c.state === 'landed' ? 1e7 : 0) + H.prefScore(mode, c); if (sc > bs) { bs = sc; best = c; } }
  const jumps = Math.min(w.jumpsMax, w.jumps + Math.floor(L / w.jumpsPer)), cr2 = w.chainR * w.chainR;
  const o = mxy(m), pts = [{ x: o.x, y: o.y }], used = new Set();
  let cur = best, dmg = w.dmg * mult(s, 'tesla');
  for (let j = 0; cur && j <= jumps; j++) {
    used.add(cur.id); pts.push({ x: cur.x, y: cur.y });
    const from = cur; hit(s, cur, dmg, 'tesla', !!w.pierce, true); dmg *= w.falloff;
    let nb = null, nd = cr2;
    for (const b of s.bots) if (b.hp > 0 && !used.has(b.id) && b.state !== 'stage') { const d2 = (b.x - from.x) ** 2 + (b.y - from.y) ** 2; if (d2 < nd && H.clearLine(from, b)) { nd = d2; nb = b; } }
    cur = nb;
  }
  s.w2.arcs.push({ pts, t: 0.22, T: 0.22, mount: m.id, L, seed: (H.rnd(s) * 1e6) | 0 });
  aim(s, m, best.x, best.y);
  s.events.push({ k: 'fire', wp: 'tesla', mount: m.id, n: pts.length - 1 });
  return true;
}

/* ---------- Missile Pod: slow salvos of homing missiles that reach far targets ---------- */
function fireMissiles(s, m) {
  const w = W('missile'), cs = cands(s, m, w.range, true); if (!cs.length) return false;
  const mode = H.pref(s, 'missile'), L = lv(s, 'missile');
  // a missile is wasted on a Mite: anything bigger in sight goes first, then the player's target order (a focused enemy still wins)
  const sc = b => H.prefScore(mode, b) + (b.type === 'mite' ? 0 : 1e12);
  cs.sort((p, q) => sc(q) - sc(p));
  const n = Math.min(w.salvoMax, w.salvo + Math.floor(L / w.salvoPer)), o = mxy(m), dmg = w.dmg * mult(s, 'missile');
  for (let i = 0; i < n; i++) {
    const t = cs[i % cs.length], h = m.ang + (i - (n - 1) / 2) * 0.32;
    s.w2.shots.push({ id: ++s.w2.seq, wp: 'missile', x: o.x + Math.cos(h) * 1.5, y: o.y + Math.sin(h) * 1.5, h, v: w.v0, t: -i * 0.07, life: w.life, tgt: t,
      dmg, r: w.blast, mount: m.id, L });
  }
  aim(s, m, cs[0].x, cs[0].y);
  s.events.push({ k: 'fire', wp: 'missile', mount: m.id, n });
  return true;
}
function stepShots(s, dt) {
  const sh = s.w2.shots; if (!sh.length) return;
  const wm = W('missile'), P = D.world.planetR;
  for (const p of sh) {
    p.t += dt; if (p.t < 0) continue;
    if (p.wp === 'flak') {
      const q = Math.min(1, p.t / p.T); p.x = p.sx + (p.tx - p.sx) * q; p.y = p.sy + (p.ty - p.sy) * q;
      if (q >= 1) { p.done = true; splash(s, p.tx, p.ty, p.r, p.dmg, 'flak', true, W('flak').hitsShots); s.events.push({ k: 'w2boom', wp: 'flak', x: p.tx, y: p.ty, r: p.r }); }
      continue;
    }
    // missile: re-acquire the nearest bot in its line of sight if the target is gone, steer at a capped turn rate, accelerate
    if (!p.tgt || p.tgt.hp <= 0) { let nb = null, nd = 90 * 90;
      for (const b of s.bots) if (b.hp > 0 && b.state !== 'stage' && inArena(b)) { const d2 = (b.x - p.x) ** 2 + (b.y - p.y) ** 2; if (d2 < nd && H.clearLine(p, b)) { nd = d2; nb = b; } }
      p.tgt = nb; }
    if (p.tgt) { let da = Math.atan2(p.tgt.y - p.y, p.tgt.x - p.x) - p.h; da = ((da + Math.PI) % TAU + TAU) % TAU - Math.PI;
      const lim = wm.turn * dt; p.h += Math.max(-lim, Math.min(lim, da)); }
    p.v = Math.min(wm.vmax, p.v + wm.accel * dt);
    p.x += Math.cos(p.h) * p.v * dt; p.y += Math.sin(p.h) * p.v * dt;
    const r2 = p.x * p.x + p.y * p.y, near = p.tgt && (p.tgt.x - p.x) ** 2 + (p.tgt.y - p.y) ** 2 <= (p.tgt.size * 0.5 + 2.5) ** 2;
    if (near || p.t >= p.life || r2 <= P * P || r2 > (D.world.spawnR + 30) ** 2) {
      p.done = true;
      if (r2 > P * P) { splash(s, p.x, p.y, p.r, p.dmg, 'missile', false, true, wm.pierce); s.events.push({ k: 'w2boom', wp: 'missile', x: p.x, y: p.y, r: p.r }); }
    }
  }
  s.w2.shots = sh.filter(p => !p.done);
}

/* ---------- Beam Lance: a continuous beam that sweeps across a lane ---------- */
function stepLance(s, dt) {
  const w = W('lance'), ms = (s.mounts || []).filter(m => m.wp === 'lance'), B = s.w2.beams, mode = H.pref(s, 'lance');
  const live = new Set();
  let active = 0;
  for (const m of ms) {
    live.add(m.id);
    let b = B[m.id]; if (!b) b = B[m.id] = { mount: m.id, a: m.ang, tgt: null, on: false, tick: 0, len: w.range, t: 0 };
    if (m.down > 0) { b.on = false; b.tgt = null; continue; }
    if (b.tgt && (b.tgt.hp <= 0 || !inArena(b.tgt) || !H.mountSees(m, b.tgt, w.range))) b.tgt = null;
    if (!b.tgt) { let best = null, bs = -Infinity; for (const c of cands(s, m, w.range, true)) { const sc = H.prefScore(mode, c); if (sc > bs) { bs = sc; best = c; } }
      if (best && !b.on) { const o = mxy(m); b.a = Math.atan2(best.y - o.y, best.x - o.x); }
      if (best && !b.on) s.events.push({ k: 'fire', wp: 'lance', mount: m.id });
      b.tgt = best; }
    b.on = !!b.tgt;
    if (b.on) active++;
  }
  for (const id in B) if (!live.has(+id)) delete B[id];
  if (!active) return;
  const dpsEach = w.dps * mult(s, 'lance') / active;
  for (const m of ms) {
    const b = B[m.id]; if (!b || !b.on) continue;
    const o = mxy(m), want = Math.atan2(b.tgt.y - o.y, b.tgt.x - o.x);
    let da = ((want - b.a + Math.PI) % TAU + TAU) % TAU - Math.PI; const lim = w.turn * dt; b.a += Math.max(-lim, Math.min(lim, da));
    // never below the emplacement's horizon
    let rel = ((b.a - m.ang + Math.PI) % TAU + TAU) % TAU - Math.PI; rel = Math.max(-1.45, Math.min(1.45, rel)); b.a = m.ang + rel;
    b.t += dt; b.tick -= dt;
    const ux = Math.cos(b.a), uy = Math.sin(b.a);
    aim(s, m, o.x + ux * 40, o.y + uy * 40);
    if (b.tick > 0) continue;
    b.tick += w.tick;
    const dmg = dpsEach * w.tick;
    let far = 0;
    for (const t of s.bots) { if (t.hp <= 0 || t.state === 'stage') continue;
      const dx = t.x - o.x, dy = t.y - o.y, al = dx * ux + dy * uy; if (al <= 0 || al > w.range + t.size * 0.5) continue;
      if (Math.abs(-dx * uy + dy * ux) < w.width / 2 + t.size * 0.45) { hit(s, t, dmg, 'lance', true, true); if (al > far) far = al; } }
    b.len = w.range;
  }
}

/* ---------- per tick ---------- */
function step(s, dt) {
  if (!on()) return;
  const st = ensure(s);
  if (st.shots.length) stepShots(s, dt);
  for (const a of st.arcs) a.t -= dt;
  if (st.arcs.length) st.arcs = st.arcs.filter(a => a.t > 0);
  if (!s.mounts || !s.mounts.length) return;
  for (const wp of ['flak', 'tesla', 'missile']) {
    if (!mountCount(s, wp)) continue;
    st.cd[wp] -= dt;
    if (st.cd[wp] > 0) continue;
    const fn = wp === 'flak' ? fireFlak : wp === 'tesla' ? fireTesla : fireMissiles;
    if (fireNext(s, wp, fn)) st.cd[wp] += (wp === 'missile' ? everyOf(wp, lv(s, wp)) : 1 / rateOf(wp, lv(s, wp))) / (1 + (D.gunBonus || 0) * Math.max(0, mountCount(s, wp) - 1));
    else st.cd[wp] = 0.1;   // nothing in sight: stay ready
  }
  if (mountCount(s, 'lance')) stepLance(s, dt); else st.beams = {};
}

const API = { LIST, bind, isW2, unlocked, unlockAt, available, ensure, mountCount, step, mult, rateOf, everyOf };
if (typeof module !== 'undefined') module.exports = API; else root.SDWeapons2 = API;
})(this);
