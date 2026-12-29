/* Stardiver: Planet Defense — camera.
   window.SDCamera = { attach(canvas), update(dt, s), focus(x, y, zoom), follow(botOrNull), recenter(), get(), onChange(fn),
                       setViewport(cx, cy, baseScale, cssW, cssH), screenToWorld(sx, sy), worldToScreen(x, y), isInteracting(),
                       pinTo(wx, wy, sx, sy, zoom, T, key, ease), unpin() }
   pinTo is the offset centre: world point (wx, wy) eases (T s) to screen point (sx, sy) at zoom and is held there (the
   Upgrades panel keeps the planet centred in the part of the screen above the panel). A pinch, drag, wheel or
   double tap takes over: the pin is dropped and get().took counts up, so a caller knows the player moved the camera.
   World point (x, y) sits at the screen center; zoom 1 = the battle framing (the planet, the shield and the band where
   enemies hold, render.js FIT). Pinching out below 1 shows the whole arena out to the spawn edge (zmin). Render owns the
   base fit scale and tells the camera through setViewport (called from SDRender.resize). ease 'out' on pinTo is a fast
   punch-in (the enemy intros); the default eases in and out. */
(function () {
'use strict';
const root = typeof window !== 'undefined' ? window : globalThis;

const ZMAX = 6;
let ZMIN = 1;                  // below 1 only far enough to see the whole arena (set in setViewport)
const RECENTER_BELOW = 1.3;   // zoomed out past this, the view drifts home to the planet
const EXTENT = 222;           // the arena out to the spawn edge + margin (world radius)
const DECAY = 4;              // inertia velocity decay per second
const TAP_MS = 260, DTAP_MS = 320, TAP_PX = 12, DTAP_PX = 40;

let cx = 195, cy = 422, base = 1, vw = 390, vh = 844, extent = EXTENT;
let x = 0, y = 0, z = 1;
let vx = 0, vy = 0;           // inertia, screen px / s
let spx = 0, spy = 0;         // recenter spring velocity, world / s
let anim = null;              // eased move
let followBot = null, homeT = 0;
let pin = null;               // offset centre {wx, wy, sx, sy, z, key}: world point held at a screen point
let took = 0;                 // counts the player's own camera moves (pinch, drag, wheel, double tap, follow)
const ptrs = new Map();       // pointerId -> {x, y, t0, x0, y0}
let pinch = null;             // {d0, z0, wx, wy}
let lastMove = 0, dragMoved = false, downN = 0;
let spent = false;             // the tap now ending was used by a tutorial card (tapSpent)
let lastTap = null;           // {t, x, y}
const listeners = [];
let lastSent = { x: NaN, y: NaN, z: NaN, f: false };
let attached = null;

function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
function K() { return base * z; }
function soft(v, lo, hi) {     // rubber band outside [lo, hi] (multiplicative, for zoom)
  if (v > hi) return hi * Math.pow(v / hi, 0.3);
  if (v < lo) return lo * Math.pow(v / lo, 0.3);
  return v;
}
function panLimit(zz) { return Math.max(0, Math.max(EXTENT, extent) - extent / Math.max(ZMIN, zz)); }   // the view may reach the spawn edge, no further
function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
// the punch-in: a critically damped spring's step, scaled to land exactly at t = 1. It leaves at zero speed (no snap on the first
// frame), gets most of the way fast and settles without overshoot (a quartic ease-out jumps 4x its average speed on frame one)
const SPR = 7.5, SPR_N = 1 - (1 + SPR) * Math.exp(-SPR);
function easeOut(t) { return t >= 1 ? 1 : (1 - (1 + SPR * t) * Math.exp(-SPR * t)) / SPR_N; }
function fin(v, d) { return isFinite(v) ? v : d; }

function screenToWorld(sx, sy) { const k = K(); return { x: x + (sx - cx) / k, y: y + (sy - cy) / k }; }
function worldToScreen(wx, wy) { const k = K(); return { x: cx + (wx - x) * k, y: cy + (wy - y) * k }; }
// keep world point (wx, wy) under screen point (sx, sy) at zoom zz
function anchor(wx, wy, sx, sy, zz) { const k = base * zz; x = wx - (sx - cx) / k; y = wy - (sy - cy) / k; }

function setViewport(ncx, ncy, nbase, w, h) {
  cx = fin(ncx, cx); cy = fin(ncy, cy); base = Math.max(1e-4, fin(nbase, base)); vw = fin(w, vw); vh = fin(h, vh);
  extent = Math.max(50, Math.min(vw, vh) / 2 / base);
  ZMIN = Math.max(0.5, Math.min(1, extent / EXTENT));   // pinch out just far enough to see the spawn edge
}

/* ---------- programmatic moves ---------- */
function zoomAt(sx, sy, toZ, T) {           // eased zoom that keeps the point under (sx, sy)
  const w = screenToWorld(sx, sy);
  anim = { kind: 'anchor', wx: w.x, wy: w.y, sx, sy, z0: z, z1: toZ, t: 0, T: T || 0.45 };
}
function pinCenter() { const k = base * pin.z; return { x: pin.wx - (pin.sx - cx) / k, y: pin.wy - (pin.sy - cy) / k }; }
// ease world (wx, wy) to screen (sx, sy) at zoom zz over T s, then hold it there; the same key with the same screen point and
// zoom only moves the held world point (a mount that glides, the orbiting station): no new ease, no restart
function pinTo(wx, wy, sx, sy, zz, T, key, ease) {
  wx = fin(+wx, 0); wy = fin(+wy, 0); sx = fin(+sx, cx); sy = fin(+sy, cy);
  const z1 = Math.min(ZMAX, Math.max(ZMIN, fin(+zz, z)));
  if (pin && key !== undefined && pin.key === key && Math.abs(pin.sx - sx) < 1 && Math.abs(pin.sy - sy) < 1 && Math.abs(pin.z - z1) < 1e-3) { pin.wx = wx; pin.wy = wy; return false; }
  followBot = null; vx = vy = 0; spx = spy = 0;
  pin = { wx, wy, sx, sy, z: z1, key };
  const s0 = worldToScreen(wx, wy);   // the target glides on a straight line across the screen while the zoom changes
  anim = { kind: 'pin', x0: x, y0: y, z0: z, z1, t: 0, T: Math.max(0.05, fin(+T, 0.5)), ease: ease === 'out' ? 'out' : 'io', s0x: s0.x, s0y: s0.y };
  return true;
}
function unpin() { pin = null; if (anim && anim.kind === 'pin') anim = null; }
function focus(fx, fy, fz) {
  pin = null;
  const z1 = Math.min(ZMAX, Math.max(ZMIN, fin(+fz, z)));
  anim = { kind: 'move', x0: x, y0: y, x1: fin(+fx, x), y1: fin(+fy, y), z0: z, z1, t: 0, T: 0.7 };
  vx = vy = 0;
}
function follow(b) {
  followBot = b || null; homeT = 0; if (followBot) { pin = null; took++; }
  if (followBot) { vx = vy = 0; if (z < 2.2) anim = { kind: 'move', x0: x, y0: y, x1: fin(b.x, x), y1: fin(b.y, y), z0: z, z1: 2.6, t: 0, T: 0.8, track: true }; }
}
function recenter() { homeT = 0; followBot = null; pin = null; vx = vy = 0; anim = { kind: 'move', x0: x, y0: y, x1: 0, y1: 0, z0: z, z1: 1, t: 0, T: 0.8 }; }
function get() { return { x, y, zoom: z, following: !!followBot, pinned: !!pin, took, pin: pin ? { wx: pin.wx, wy: pin.wy, sx: pin.sx, sy: pin.sy, z: pin.z, key: pin.key } : null }; }
function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
function isInteracting() { return ptrs.size > 0; }

/* ---------- gestures ---------- */
function local(e) {
  const r = attached && attached.getBoundingClientRect ? attached.getBoundingClientRect() : { left: 0, top: 0 };
  return { x: e.clientX - (r.left || 0), y: e.clientY - (r.top || 0) };
}
function userTookOver() { homeT = 0; anim = null; followBot = null; spx = spy = 0; pin = null; took++; }
function startPinch() {
  const a = [...ptrs.values()];
  const mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
  const w = screenToWorld(mx, my);
  pinch = { d0: Math.max(10, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y)), z0: z, wx: w.x, wy: w.y };
}
function onDown(e) {
  if (e.preventDefault) e.preventDefault();
  const p = local(e);
  if (attached && attached.setPointerCapture && e.pointerId !== undefined) { try { attached.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
  ptrs.set(e.pointerId, { x: p.x, y: p.y, x0: p.x, y0: p.y, t0: now(), cx: e.clientX, cy: e.clientY, n: ++downN, touch: e.pointerType === 'touch' });
  vx = vy = 0; dragMoved = false;
  if (ptrs.size === 2) { userTookOver(); startPinch(); }
  lastMove = now();
}
function onMove(e) {
  const q = ptrs.get(e.pointerId); if (!q) return;
  if (e.preventDefault) e.preventDefault();
  const p = local(e), t = now();
  const dx = p.x - q.x, dy = p.y - q.y;
  q.x = p.x; q.y = p.y; q.cx = e.clientX; q.cy = e.clientY;
  if (ptrs.size >= 2 && pinch) {
    const a = [...ptrs.values()];
    const mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
    const d = Math.max(10, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y));
    z = soft(pinch.z0 * d / pinch.d0, ZMIN, ZMAX);
    anchor(pinch.wx, pinch.wy, mx, my, z);
    softClampDrag();
    lastMove = t;
    return;
  }
  if (ptrs.size === 1) {
    if (!dragMoved && Math.hypot(p.x - q.x0, p.y - q.y0) > TAP_PX * 0.6) { dragMoved = true; userTookOver(); }
    if (!dragMoved) return;
    const k = K();
    // resist when pulling past the pan limit
    const L = panLimit(z), r = Math.hypot(x, y);
    let f = 1;
    if (r > L) { const out = (x * -dx + y * -dy) > 0; if (out) f = 1 / (1 + (r - L) * k / 60); }
    x -= dx * f / k; y -= dy * f / k;
    const dtm = Math.max(1, t - lastMove) / 1000;
    const ivx = dx / dtm, ivy = dy / dtm, a = Math.min(1, dtm * 20);
    vx += (ivx - vx) * a; vy += (ivy - vy) * a;
    lastMove = t;
  }
}
function softClampDrag() {
  const L = panLimit(z) + 30 / K(), r = Math.hypot(x, y);
  if (r > L && r > 0) { const k = (L + (r - L) * 0.3) / r; x *= k; y *= k; }
}
function onUp(e) {
  const q = ptrs.get(e.pointerId); if (!q) return;
  ptrs.delete(e.pointerId);
  const t = now();
  if (ptrs.size === 1) {           // pinch -> pan handoff
    pinch = null; dragMoved = true; vx = vy = 0;
    return;
  }
  if (ptrs.size === 0) {
    pinch = null;
    if (t - lastMove > 90) { vx = vy = 0; }      // finger rested before lifting: no fling
    const sp = Math.hypot(vx, vy); if (sp > 4000) { vx *= 4000 / sp; vy *= 4000 / sp; }
    const isTap = e.type !== 'pointercancel' && !dragMoved && t - q.t0 < TAP_MS && Math.hypot(q.x - q.x0, q.y - q.y0) < TAP_PX;
    if (isTap) {
      vx = vy = 0;
      if (spent) { spent = false; lastTap = null; }   // tapping through Vega's lines is not a double tap: it threw the planet off the screen
      else if (lastTap && t - lastTap.t < DTAP_MS && Math.hypot(q.x - lastTap.x, q.y - lastTap.y) < DTAP_PX) {
        // decided once every listener has seen this tap: a tap that hit an enemy, a gun or a card calls tapSpent, and then it is
        // no double tap (2026-12-28, Bridger: tapping enemies quickly to focus fire zoomed the camera in and out on its own)
        lastTap = null; const dx = q.x, dy = q.y; setTimeout(() => { if (!spent && !ptrs.size) doubleTap(dx, dy); }, 0);
      } else { const tap = { t, x: q.x, y: q.y }; lastTap = tap; setTimeout(() => { if (spent && lastTap === tap) lastTap = null; }, 0); }
    }
  }
}
// a tap that was used by something (an enemy, a gun, a tutorial card) is never half of a double tap
function tapSpent() { spent = true; lastTap = null; setTimeout(() => { setTimeout(() => { spent = false; }, 0); }, 0); }
/* The fingers really on the glass (touch events) are the truth. A pointerup that never reached the canvas (another layer ate
   it: an intro, a popup settling) left a finger in ptrs for good, and the next single finger became a pinch against a finger
   that was no longer there (Bridger 2026-12-28: "feels like it's pretending I'm holding with one finger already"). */
function syncTouches(e) {
  const list = e.touches; if (!list) return;
  const live = [];
  for (const [id, q] of ptrs) if (q.touch) live.push([id, q]);
  if (live.length <= list.length) return;
  // keep the pointers nearest the fingers still down (the newest first when one just landed), drop the rest
  const keep = new Set();
  live.sort((a, b) => b[1].n - a[1].n);
  for (let i = 0; i < list.length; i++) {
    let best = null, bd = Infinity;
    for (const [id, q] of live) { if (keep.has(id)) continue; const d = Math.hypot(q.cx - list[i].clientX, q.cy - list[i].clientY) - (e.type === 'touchstart' && q === live[0][1] ? 1e6 : 0); if (d < bd) { bd = d; best = id; } }
    if (best !== null) keep.add(best);
  }
  for (const [id] of live) if (!keep.has(id)) ptrs.delete(id);
  if (ptrs.size === 2) startPinch();
  else {
    pinch = null;
    if (ptrs.size === 1) { const q = ptrs.values().next().value; q.x0 = q.x; q.y0 = q.y; }
    vx = vy = 0;
  }
  lastMove = now();
}
function doubleTap(sx, sy) {
  followBot = null; pin = null; took++;
  if (z > 2.5) recenter();
  else zoomAt(sx, sy, Math.min(ZMAX, z * 2), 0.42);
}
function onWheel(e) {
  if (e.preventDefault) e.preventDefault();
  userTookOver();
  const p = local(e);
  let dy = e.deltaY || 0;
  if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
  const f = Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022));
  const w = screenToWorld(p.x, p.y);
  z = soft(z * f, ZMIN * 0.92, ZMAX * 1.06);
  if (z > ZMAX * 1.06) z = ZMAX * 1.06; if (z < ZMIN * 0.85) z = ZMIN * 0.85;
  anchor(w.x, w.y, p.x, p.y, z);
  softClampDrag();
  lastMove = now();
}
function attach(canvas) {
  if (!canvas || attached === canvas) return;
  attached = canvas;
  if (canvas.style) { canvas.style.touchAction = 'none'; canvas.style.webkitUserSelect = 'none'; canvas.style.userSelect = 'none'; canvas.style.webkitTouchCallout = 'none'; }
  const opt = { passive: false };
  canvas.addEventListener('pointerdown', onDown, opt);
  canvas.addEventListener('pointermove', onMove, opt);
  canvas.addEventListener('pointerup', onUp, opt);
  canvas.addEventListener('pointercancel', onUp, opt);
  // a finger that was down when the app went to the background may never report lifting
  document.addEventListener('visibilitychange', () => { if (document.hidden) { ptrs.clear(); pinch = null; } });
  canvas.addEventListener('lostpointercapture', onUp, opt);
  canvas.addEventListener('wheel', onWheel, opt);
  // on the window, in the capture phase, so no layer that stops touch events can hide a lifted finger from us
  ['touchstart', 'touchend', 'touchcancel'].forEach(n => root.addEventListener(n, syncTouches, { capture: true, passive: true }));
  canvas.addEventListener('contextmenu', e => e.preventDefault && e.preventDefault());
  canvas.addEventListener('touchstart', e => { if (e.cancelable && e.preventDefault) e.preventDefault(); }, opt);
  canvas.addEventListener('touchmove', e => { if (e.cancelable && e.preventDefault) e.preventDefault(); }, opt);
  if (root.document && root.document.addEventListener) {
    const stop = e => { if (e.preventDefault) e.preventDefault(); };
    root.document.addEventListener('gesturestart', stop, opt);
    root.document.addEventListener('gesturechange', stop, opt);
    root.document.addEventListener('gestureend', stop, opt);
  }
}

/* ---------- per-frame ---------- */
function update(dt, s) {
  dt = Math.min(0.1, Math.max(0, +dt || 0));
  if (!dt) return emit();
  const touching = ptrs.size > 0;
  // follow target
  if (followBot) {
    const alive = followBot.hp > 0 && (!s || !s.bots || s.bots.indexOf(followBot) >= 0);
    if (!alive) { followBot = null; homeT = 1.0; }   // what we followed is gone: a beat to see it go, then back to the planet
  }
  if (homeT > 0 && !touching && !pin) { homeT -= dt; if (homeT <= 0) recenter(); }   // (frame film 2026-12-25: the camera sat on empty smoke while the planet took hits)
  if (anim) {
    anim.t += dt;
    const p = (anim.ease === 'out' ? easeOut : easeIO)(Math.min(1, anim.t / anim.T));
    z = Math.exp(Math.log(anim.z0) + (Math.log(anim.z1) - Math.log(anim.z0)) * p);
    if (anim.kind === 'anchor') anchor(anim.wx, anim.wy, anim.sx, anim.sy, z);
    else if (anim.kind === 'pin') {
      // the pinned point is anchored: it moves in a straight screen line from where it was to its held spot as the zoom eases.
      // (moving the centre linearly while the zoom grows geometrically swings the target across the screen and back)
      if (pin) anchor(pin.wx, pin.wy, anim.s0x + (pin.sx - anim.s0x) * p, anim.s0y + (pin.sy - anim.s0y) * p, z); else anim.t = anim.T;
    } else if (anim.track && followBot) {
      x = anim.x0 + (followBot.x - anim.x0) * p; y = anim.y0 + (followBot.y - anim.y0) * p;
    } else {
      // zooming in: the destination is the subject, anchored from where it is on screen to the centre; zooming out: the point
      // we were looking at is the subject, sliding from the centre to where it ends up
      if (anim.z1 >= anim.z0) {
        const k0 = base * anim.z0, sx0 = cx + (anim.x1 - anim.x0) * k0, sy0 = cy + (anim.y1 - anim.y0) * k0;
        anchor(anim.x1, anim.y1, sx0 + (cx - sx0) * p, sy0 + (cy - sy0) * p, z);
      } else {
        const k1 = base * anim.z1, sx1 = cx + (anim.x0 - anim.x1) * k1, sy1 = cy + (anim.y0 - anim.y1) * k1;
        anchor(anim.x0, anim.y0, cx + (sx1 - cx) * p, cy + (sy1 - cy) * p, z);
      }
    }
    if (anim.t >= anim.T) anim = null;
  } else if (!touching && pin) {
    // offset centre: hold the pinned world point at its screen point (no home spring, no pan limit while pinned)
    const c = pinCenter(), a = 1 - Math.exp(-8 * dt); vx = vy = 0;
    x += (c.x - x) * a; y += (c.y - y) * a;
  } else if (!touching) {
    // inertia
    if (vx || vy) {
      const k = K(); x -= vx * dt / k; y -= vy * dt / k;
      const d = Math.exp(-DECAY * dt); vx *= d; vy *= d;
      if (Math.hypot(vx, vy) < 6) vx = vy = 0;
    }
    // zoom rubber band back into range
    if (z > ZMAX) z = ZMAX + (z - ZMAX) * Math.exp(-10 * dt);
    if (z < ZMIN) z = ZMIN - (ZMIN - z) * Math.exp(-10 * dt);
    if (Math.abs(z - ZMAX) < 1e-3 && z > ZMAX) z = ZMAX;
    if (ZMIN - z < 1e-3 && z < ZMIN) z = ZMIN;
    if (followBot) {
      const a = 1 - Math.exp(-5 * dt); x += (followBot.x - x) * a; y += (followBot.y - y) * a;
    } else if (z < RECENTER_BELOW) {
      // critically damped spring toward the planet, stiffer the closer we are to zoom 1
      const w = 3.2 + 4 * (1 - (z - ZMIN) / (RECENTER_BELOW - ZMIN));
      const ax = -w * w * x - 2 * w * spx, ay = -w * w * y - 2 * w * spy;
      spx += ax * dt; spy += ay * dt; x += spx * dt; y += spy * dt;
      if (Math.hypot(x, y) < 0.02 && Math.hypot(spx, spy) < 0.05) { x = y = 0; spx = spy = 0; }
    } else { spx = spy = 0; }
    // soft pan limit (a followed bot may sit anywhere in the arena)
    const L = followBot ? Math.max(EXTENT, extent) : panLimit(z), r = Math.hypot(x, y);
    if (r > L) {
      const nr = L + (r - L) * Math.exp(-9 * dt), k = r > 0 ? nr / r : 0; x *= k; y *= k;
      if (r - L > 0) { const ux = x / (r || 1), uy = y / (r || 1); const vr = vx * -ux + vy * -uy; if (vr > 0) { vx += ux * vr; vy += uy * vr; } }
    }
  }
  if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { x = y = 0; z = 1; anim = null; pin = null; vx = vy = spx = spy = 0; }
  emit();
}
function emit() {
  const f = !!followBot;
  if (Math.abs(lastSent.z - z) > 0.01 || Math.abs(lastSent.x - x) > 0.5 || Math.abs(lastSent.y - y) > 0.5 || lastSent.f !== f || lastSent.z !== lastSent.z) {
    lastSent = { x, y, z, f };
    const g = get();
    for (const fn of listeners) { try { fn(g); } catch (e) { /* listener errors never break the frame */ } }
  }
}

root.SDCamera = { attach, update, focus, follow, recenter, get, onChange, setViewport, screenToWorld, worldToScreen, isInteracting, pinTo, unpin, tapSpent,
  _debug: { onDown, onMove, onUp, onWheel } };
if (typeof module !== 'undefined' && module.exports) module.exports = root.SDCamera;
})();
