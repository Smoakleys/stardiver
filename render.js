/* Stardiver: Planet Defense — canvas renderer.
   window.SDRender = { init(canvas, D, Sim), resize(cssW, cssH, dpr, insets), frame(s, events, dtReal),
                       addTrauma, worldToScreen, screenToWorld, fmt, timeScaleHint }
   Reads sim state, never mutates it. Camera (camera.js / window.SDCamera) supplies center + zoom on top of the
   base fit scale. Style: cinematic, restrained. Dark hulls, thin crisp edges, small emissive accents, additive bloom.
   All text except railgun damage numbers lives in the DOM HUD. */
(function () {
'use strict';
const root = typeof window !== 'undefined' ? window : globalThis;
const TAU = Math.PI * 2;

/* ---------- palette ---------- */
const SPACE = '#03050b';
const EDGE = '#05070b', HULL_HI = '#59636f', HULL_MID = '#2b323c', HULL_LO = '#151a21', TRIM = '#8a95a3';
const GOLD = '#f2c46a';
const ACC = { mite: '#ff3a2a', dropper: '#ff8c2a', bulwark: '#ffd23a', hive: '#e040c8', boss: '#e8b04a', super: '#e0283f',
  gunship: '#8cff3a', aegis: '#4f8dff', jammer: '#b25cff', splitter: '#36ffb0', splinter: '#36ffb0' };   // + enemies2.js types
// Dec 11 palette (owner: shield, defenses, their glow and the planet must each be their own colour):
// planet blue, defenses warm graphite with gold lights (FR), shield emerald (SHC). Rail power tiers stay in the gold family.
const FR = '#ffc65a', FR_HI = '#fff0c8';
const POW = ['#fff3dc', '#ffd36a', '#ffe98a', '#ffffff'];
function powCol(L) { L = L || 0; return POW[L >= 75 ? 3 : L >= 50 ? 2 : L >= 25 ? 1 : 0]; }
const SUN_X = -0.62, SUN_Y = -0.78;      // light comes from the upper left
// framing (owner: "hard to see enemies and our defenses"): zoom 1 fits this world radius across the short screen side, the
// shield and the band where enemies hold (146-166) instead of the whole arena out to the spawn edge (210 + 12): everything
// draws 1.32x bigger on a phone. Pinching out still shows the spawn edge (camera.js).
const FIT = 180;
// enemies draw bigger than their hitbox so they read on a phone: 1.35x on a Mite (size 5) easing to 1.03x on a Dreadnought (28)
const ENEMY_SCALE = 1.05 * FIT / 168;    // all enemies draw 5% bigger (Bridger 2026-12-20) at the first framing (168), kept the same size on screen since; looks only, hitboxes unchanged
function drawK(size) { return ENEMY_SCALE * (1 + 0.35 * Math.max(0, Math.min(1, (30 - (+size || 6)) / 25))); }
const GLYPH_BELOW = 7; const GLYPH_BLEND = 12;                   // on-screen diameter (css px) under which bots draw as glyphs
const GLYPH_MIN = Object.fromEntries(Object.entries({ mite: 2.3, dropper: 3, bulwark: 3.8, hive: 3.8, boss: 5.5, super: 7, gunship: 3.4, aegis: 3.8, jammer: 3, splitter: 4.4, splinter: 2.3 }).map(([k, v]) => [k, v * ENEMY_SCALE]));   // min glyph radius, css px
const PAD = 1.45;                        // sprite half-extent / bot radius

/* ---------- module state ---------- */
let canvas = null, ctx = null, D = null, Sim = null;
let cssW = 390, cssH = 844, dpr = 1, cx = 195, cy = 422, scale = 1, sized = false;
let insetTop = 0, insetBot = 0;
/* canvas resolution: the battle paints at up to RES[resI] pixels per css px. A 3x phone gets 2.5x (the HUD is DOM and stays
   at full 3x), a third fewer pixels to fill on every layer, every frame. If a phone still can't hold its frame rate it steps
   down one notch at a time (govern) and stays there until the next launch, so sharpness never pumps back and forth. */
const RES = [2.5, 2, 1.5];
let resI = 0, reqDpr = 1, lastInsets = null;
const gov = { warm: 3, t: 0, n: 0, slow: 0, cap30: 0, held: !!(root.navigator && root.navigator.webdriver) };   // automated browsers paint in software: keep their screenshots sharp
function govern(dt) {
  if (gov.held || resI >= RES.length - 1 || !(dt > 0) || !canvas) return;
  if (assetTotal && assetDone < assetTotal) { gov.warm = 3; return; }   // pictures still arriving and decoding: those slow frames would cost sharpness for the whole session
  if (dt >= 0.1) { gov.warm = 1; gov.t = gov.n = gov.slow = gov.cap30 = 0; return; }   // back from the background or a one-off stall: start over
  if (gov.warm > 0) { gov.warm -= dt; return; }          // loading and first paints don't count
  gov.t += dt; gov.n++;
  if (dt > 0.021) gov.slow++;                            // missed a 60 Hz frame
  if (dt > 0.031 && dt < 0.036) gov.cap30++;
  if (gov.t < 3) return;
  const slow = gov.slow / gov.n > 0.35, locked = gov.cap30 / gov.n > 0.9;
  gov.t = gov.n = gov.slow = gov.cap30 = 0;
  if (!slow) return;
  const before = dpr;
  while (resI < RES.length - 1 && dpr === before) { resI++; resize(cssW, cssH, reqDpr, lastInsets); }
  if (locked) gov.held = true;                           // Low Power Mode holds Safari at an even 30: one notch saves battery, more only costs looks
  gov.warm = 1;
}
let P = 56, ORB = 90, SPAWN = 210, ZHP = 100, NZ = 8;
let introBot = null, dtRealNow = 0;   // the unit an intro is showing; this frame's real dt (intro warp-in timing)
function calmFx() { return !!API.calm; }
let time = 0, trauma = 0, shX = 0, shY = 0, shR = 0;
let camX = 0, camY = 0, zoom = 1, K = 1, px1 = 1;     // K: css px per world unit, px1: one css px in world units
let vL = -1e9, vR = 1e9, vT = -1e9, vB = 1e9;         // visible world bounds (with margin)
let railAng = -Math.PI / 2, railRecoil = 0, dangerT = 0, screenFlash = 0, screenFlashCol = '#ffffff';
let slowT = 0, slowLen = 0.8, slowTo = 0.3, shakeT = 0, numEma = 0, waveT = 0;
let gBody = null, gTerm = null, gAtmo = null, gRim = null, gVignette = null, gDanger = null, gHalo = null;
let bgCan = null, bgW = 0, bgH = 0, surfCan = null;
let city = [];
let planetDirty = true, planetCan = null, lightsCan = null, planetKey = '', planetLv = null;
// the spin (planet_spin.js): the land turns with the sim (D.world.spinT s a turn), the clouds a little quicker; sun and night side stay put
// The turn itself is the sim's (Sim.spinOf: guns and zones ride the ground), so land, craters, lights, fires and guns
// move as one. ZR = how far the ground has turned this frame. The land picture starts at a random spot each launch.
const SPIN_G0 = Math.random() * TAU, SPIN_CX = 0.2;   // clouds drift a fifth faster than the ground
const SPIN_HZ = 15;
let ZR = 0, zrDrawn = NaN, spinAt = -1, spinG = 0, spinC = 0, spinDrawnG = NaN, spinCan = null, cloudLv = null;
const zoneFlash = new Float32Array(16);
const fx = new WeakMap();
const seenShells = new WeakSet();
const API = {};

function rnd() { return Math.random(); }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function nn(v) { return v > 0 && isFinite(v) ? v : 0; }    // non-negative finite radius
function makeCanvas(w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  try {
    if (root.document && root.document.createElement) { const c = root.document.createElement('canvas'); c.width = w; c.height = h; return c.getContext ? c : null; }
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  } catch (e) { /* no offscreen support */ }
  return null;
}

/* ---------- pools ---------- */
const MAXP = 400, parts = [];
for (let i = 0; i < MAXP; i++) parts.push({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, sz: 1, col: '#fff', kind: 0, drag: 0, rot: 0, vr: 0, fr: 0 });
let pCur = 0;
// kind: 0 glow dot, 1 spark streak, 2 debris shard, 3 smoke
function spawnP(x, y, vx, vy, life, sz, col, kind, drag) {
  const p = parts[pCur]; pCur = (pCur + 1) % MAXP;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.sz = sz; p.col = col; p.kind = kind;
  p.drag = drag === undefined ? 2 : drag; p.rot = rnd() * TAU; p.vr = (rnd() - 0.5) * 14; p.fr = (rnd() * 8) | 0;
  return p;
}
function burst(x, y, n, speed, life, sz, col, kind, drag) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, v = speed * (0.25 + 0.75 * rnd());
    spawnP(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + 0.4 * rnd()), sz * (0.6 + 0.6 * rnd()), col, kind, drag);
  }
}
const MAXR = 72, rings = [];
for (let i = 0; i < MAXR; i++) rings.push({ t: 0, T: 0, x: 0, y: 0, r0: 0, r1: 0, col: '#fff', w: 1, fill: false, delay: 0, minPx: 0, img: false });
let rCur = 0;
// w is css px; minPx is the smallest end radius in css px (so zoomed out still reads)
function ring(x, y, r0, r1, T, col, w, fill, delay, minPx, img) {
  const r = rings[rCur]; rCur = (rCur + 1) % MAXR;
  r.x = x; r.y = y; r.r0 = r0; r.r1 = r1; r.T = T; r.t = 0; r.col = col; r.w = w || 1.5; r.fill = !!fill; r.delay = delay || 0; r.minPx = minPx || 0; r.img = !!img;
}
const MAXF = 120, flashes = [];
for (let i = 0; i < MAXF; i++) flashes.push({ t: 1, T: 1, x: 0, y: 0, r: 1, col: '#fff', minPx: 0, a: 1, img: false });
let fCur = 0;
// additive bloom pop: world radius r, never smaller than minPx css px
function flash(x, y, r, T, col, minPx, a, img) {
  const f = flashes[fCur]; fCur = (fCur + 1) % MAXF;
  f.x = x; f.y = y; f.r = r; f.T = T; f.t = 0; f.col = col; f.minPx = minPx || 0; f.a = a === undefined ? 1 : a; f.img = !!img;
}
const MAXN = 40, nums = [];
for (let i = 0; i < MAXN; i++) nums.push({ t: 1, x: 0, y: 0, txt: '', sz: 12, col: '#fff' });
let nCur = 0;
const MAXB = 16, bolts = [];
for (let i = 0; i < MAXB; i++) bolts.push({ t: 1, T: 1, x1: 0, y1: 0, x2: 0, y2: 0, hit: true, shell: false });
let bCur = 0;
const MAXS = 8, strikes = [];
for (let i = 0; i < MAXS; i++) strikes.push({ t: 0, x: 0, y: 0 });
let sCur = 0;
const trails = [];
const TRAIL = 10;

/* ---------- sprite-sheet VFX (pooled) ---------- */
const MAXE = 64, expls = [];
for (let i = 0; i < MAXE; i++) expls.push({ t: 1, T: 1, x: 0, y: 0, w: 1, minPx: 0, rot: 0, delay: 0, a: 1 });
let eCur = 0;
const FB_K = 1.75;
const MAXSM = 64, smokes = [];
for (let i = 0; i < MAXSM; i++) smokes.push({ t: 1, T: 1, x: 0, y: 0, vx: 0, vy: 0, w: 1, minPx: 0, rot: 0, vr: 0, delay: 0, a: 1 });
let smCur = 0;
let wmA = 1, wmB = 0, wmC = 0, wmD = 1, wmE = 0, wmF = 0;      // current world matrix (device px)
function place(x, y, ang) {        // world transform at (x, y) rotated by ang, without save/restore
  const c = Math.cos(ang), s = Math.sin(ang);
  ctx.setTransform(wmA * c + wmC * s, wmB * c + wmD * s, wmC * c - wmA * s, wmD * c - wmB * s, wmA * x + wmC * y + wmE, wmB * x + wmD * y + wmF);
}
function fireball(x, y, w, T, minPx, delay, a) {
  const e = expls[eCur]; eCur = (eCur + 1) % MAXE;
  // the fireball fills ~40% of its 128 px frame, so frames are drawn 1.75x larger than the visible ball
  e.x = x; e.y = y; e.w = w * FB_K; e.T = T; e.t = 0; e.minPx = (minPx || 0) * FB_K; e.rot = rnd() * TAU; e.delay = delay || 0; e.a = a === undefined ? 1 : a;
}
function smokePuff(x, y, w, T, minPx, delay, vx, vy, a) {
  const e = smokes[smCur]; smCur = (smCur + 1) % MAXSM;
  e.x = x; e.y = y; e.w = w; e.T = T; e.t = 0; e.minPx = minPx || 0; e.rot = rnd() * TAU; e.vr = (rnd() - 0.5) * 0.6;
  e.delay = delay || 0; e.vx = vx || 0; e.vy = vy || 0; e.a = a === undefined ? 1 : a;
}
// layered explosion sized by blast radius R (world), never smaller than minPx css px across
function explode(x, y, R, minPx, opts) {
  opts = opts || {};
  const dd = det(), big = !!opts.big, col = opts.col || '#ffd2a0';
  const n = opts.n || 1;
  for (let i = 0; i < n; i++) {
    const o = i ? R * 0.55 : 0, a = rnd() * TAU;
    fireball(x + Math.cos(a) * o, y + Math.sin(a) * o, R * (i ? 1.7 : 2.4), (big ? 1.0 : 0.62) + R * 0.004 + i * 0.12, minPx * (i ? 0.7 : 1), i * 0.09, 1);
  }
  flash(x, y, R * 1.6, big ? 0.32 : 0.2, col, minPx * 0.9, 1, true);
  ring(x, y, R * 0.3, R * (big ? 2.6 : 1.8), big ? 0.7 : 0.42, '#ffe7c8', 1, false, 0, minPx * 0.9, true);
  if (opts.smoke !== false && (dd >= 0.7 || big || R >= 3)) {
    const ns = big ? 6 : dd >= 0.7 ? 1 + (R > 8 ? 1 : 0) : 1;      // zoomed out: one soft puff keeps the blast from reading as a bare flash
    for (let i = 0; i < ns; i++) {
      const a = rnd() * TAU, v = R * (0.3 + rnd() * 0.5);
      smokePuff(x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3, R * (big ? 2.6 : 2.0) * (0.8 + 0.4 * rnd()), (big ? 3.2 : 1.8) + rnd() * 0.6, minPx * 0.8, 0.18 + i * 0.05, Math.cos(a) * v, Math.sin(a) * v, big ? 0.75 : 0.55);
    }
  }
  const ns = Math.round((opts.sparks || (big ? 26 : 5 + R * 0.4)) * dd);
  burst(x, y, Math.min(ns, 40), 40 + R * 7, 0.55, 0.7 + R * 0.04, opts.spk || '#ffc070', 1, 2.6);
  const nd = Math.round((opts.debris || (big ? 18 : R > 6 ? 3 : 1)) * (dd >= 0.7 ? 1 : 0.5));
  burst(x, y, nd, 30 + R * 5, 1.0, 0.8 + R * 0.08, TRIM, 2, 1.6);
}
function updateVfx(dt) {
  for (let i = 0; i < MAXE; i++) { const e = expls[i]; if (e.t < e.T) { if (e.delay > 0) e.delay -= dt; else e.t += dt; } }
  for (let i = 0; i < MAXSM; i++) {
    const e = smokes[i]; if (e.t >= e.T) continue;
    if (e.delay > 0) { e.delay -= dt; continue; }
    e.t += dt; const k = Math.max(0, 1 - 1.2 * dt); e.vx *= k; e.vy *= k; e.x += e.vx * dt; e.y += e.vy * dt; e.rot += e.vr * dt;
  }
}
function drawSmoke() {
  const A = IMG.smoke; if (!A) return;
  const nf = A.cols * A.rows;
  ctx.globalCompositeOperation = 'source-over';
  let any = false; const fade = 1 - 0.6 * glance();   // zoomed out, a grey puff is the size of an enemy
  for (let i = 0; i < MAXSM; i++) {
    const e = smokes[i]; if (e.t >= e.T || e.delay > 0) continue;
    const p = e.t / e.T, w = Math.max(e.w * (0.7 + 0.6 * p), e.minPx * px1);
    if (!visible(e.x, e.y, w)) continue;
    any = true;
    place(e.x, e.y, e.rot);
    ctx.globalAlpha = e.a * Math.min(1, p * 6) * (1 - p * 0.3) * fade;
    drawFrame(A, Math.min(nf - 1, Math.floor(p * nf)), -w / 2, -w / 2, w, w);
  }
  if (any) setWorld();
  ctx.globalAlpha = 1;
}
function drawExpl() {
  const A = IMG.fireball; if (!A) return;
  const nf = A.cols * A.rows;
  ctx.globalCompositeOperation = 'lighter';
  let any = false;
  for (let i = 0; i < MAXE; i++) {
    const e = expls[i]; if (e.t >= e.T || e.delay > 0) continue;
    const p = e.t / e.T, w = Math.max(e.w, e.minPx * px1) * (0.85 + 0.3 * p);
    if (!visible(e.x, e.y, w)) continue;
    any = true;
    place(e.x, e.y, e.rot);
    ctx.globalAlpha = e.a * (p > 0.8 ? (1 - p) / 0.2 : 1);
    drawFrame(A, Math.min(nf - 1, Math.floor(p * nf)), -w / 2, -w / 2, w, w);
  }
  if (any) setWorld();
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
/* ---------- film grade (cached overlays) ---------- */
let gradeCan = null, warmCan = null;
function makeGrade() {
  const q = 0.25, W = Math.max(8, Math.round(cssW * q)), H = Math.max(8, Math.round(cssH * q));
  gradeCan = makeCanvas(W, H); warmCan = makeCanvas(W, H);
  const yc = cy * q;
  if (gradeCan) {
    const g = gradeCan.getContext('2d');
    if (g) {
      const R = Math.hypot(W, H) * 0.62;
      let gr = g.createRadialGradient(W / 2, yc, Math.min(W, H) * 0.36, W / 2, yc, R);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(2,6,10,0.28)'); gr.addColorStop(1, 'rgba(0,2,6,0.62)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      // teal shadows toward the night side (lower right)
      gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, 'rgba(10,40,48,0)'); gr.addColorStop(0.55, 'rgba(10,40,48,0.04)'); gr.addColorStop(1, 'rgba(12,52,62,0.16)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    } else gradeCan = null;
  }
  if (warmCan) {
    const g = warmCan.getContext('2d');
    if (g) {
      // warm highlights from the sun side (upper left)
      const gr = g.createRadialGradient(-W * 0.1, -H * 0.08, 0, -W * 0.1, -H * 0.08, Math.hypot(W, H) * 0.75);
      gr.addColorStop(0, 'rgba(255,207,150,0.10)'); gr.addColorStop(0.45, 'rgba(255,190,130,0.035)'); gr.addColorStop(1, 'rgba(255,180,120,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    } else warmCan = null;
  }
}

/* ---------- stars ---------- */
const NNEAR = 70;
const starNear = new Float32Array(NNEAR * 4);
for (let i = 0; i < NNEAR; i++) { starNear[i * 4] = rnd(); starNear[i * 4 + 1] = rnd(); starNear[i * 4 + 2] = rnd() * TAU; starNear[i * 4 + 3] = 0.4 + rnd() * 0.6; }

/* ---------- formatting ---------- */
const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
function fmt(v) {
  if (!isFinite(v)) return '∞';
  if (v < 1000) return String(Math.max(1, Math.round(v)));
  let e = Math.floor(Math.log10(v) / 3);
  if (e >= UNITS.length) return v.toExponential(1).replace('+', '');
  let n = v / Math.pow(1000, e);
  let s = n < 100 ? n.toFixed(1) : n.toFixed(0);
  if (s === '1000' || s === '1000.0') { e++; if (e >= UNITS.length) return v.toExponential(1).replace('+', ''); s = '1.0'; }
  if (s.endsWith('.0')) s = s.slice(0, -2);
  return s + UNITS[e];
}

/* ---------- glow textures (cheap bloom without shadowBlur) ---------- */
const glowCache = new Map();
function glowTex(col) {
  let g = glowCache.get(col);
  if (g !== undefined) return g;
  g = makeCanvas(64, 64);
  if (g) {
    const c = g.getContext('2d');
    const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.12, col); gr.addColorStop(0.4, hexA(col, 0.35)); gr.addColorStop(1, hexA(col, 0));
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  }
  glowCache.set(col, g);
  return g;
}
// a soft dark disc drawn under each defense: lifts the warm graphite gun off the blue planet (readability, Dec 12)
let shadeC;
function shadeTex() {
  if (shadeC !== undefined) return shadeC;
  shadeC = makeCanvas(64, 64);
  if (shadeC) { const c = shadeC.getContext('2d'), gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(8,6,4,0.9)'); gr.addColorStop(0.55, 'rgba(8,6,4,0.55)'); gr.addColorStop(1, 'rgba(8,6,4,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); }
  return shadeC;
}
function hexA(col, a) {
  if (col[0] !== '#' || col.length < 7) return col;
  return 'rgba(' + parseInt(col.slice(1, 3), 16) + ',' + parseInt(col.slice(3, 5), 16) + ',' + parseInt(col.slice(5, 7), 16) + ',' + a + ')';
}
// draw a glow in world space (expects lighter compositing already set)
function glow(x, y, r, col, a) {
  r = nn(r); if (r <= 0 || a <= 0.003) return;
  if (x + r < vL || x - r > vR || y + r < vT || y - r > vB) return;
  const g = glowTex(col);
  ctx.globalAlpha = Math.min(1, a);
  if (g) ctx.drawImage(g, x - r, y - r, r * 2, r * 2);
  else { ctx.fillStyle = col; ctx.globalAlpha = Math.min(1, a) * 0.4; circle(x, y, r * 0.5); ctx.fill(); }
}

/* ---------- image assets (assets/<name>, see ASSETS.md) ---------- */
// meta: native size (px), frame grid, body = fraction of the image width covered by the unit's body diameter
// (manifest: unit half-size = r * 1.45 -> body 0.69; rings half-size = r * 1.5)
const ASSET_DEFS = {
  bg: { f: 'bg_space.jpg', w: 2048, h: 2048 },
  starsFar: { f: 'stars_far.png', w: 1024, h: 1024 }, starsNear: { f: 'stars_near.png', w: 1024, h: 1024 },
  planet: { f: 'planet_base.png', w: 1024, h: 1024, disc: 501 }, clouds: { f: 'planet_clouds.png', w: 1024, h: 1024, disc: 501 },
  albedo: { f: 'planet_albedo.jpg', w: 1024, h: 1024 }, pmaps: { f: 'planet_maps.png', w: 768, h: 256 },
  lights: { f: 'planet_lights.png', w: 1024, h: 1024, disc: 501 }, crater: { f: 'planet_crater.png', w: 256, h: 256 },
  mite: { f: 'unit_mite.png', w: 96, h: 96, body: 0.69 }, mite_g: { f: 'unit_mite_glow.png', w: 96, h: 96 },
  dropper: { f: 'unit_dropper.png', w: 96, h: 96, body: 0.69 }, dropper_g: { f: 'unit_dropper_glow.png', w: 96, h: 96 },
  bulwark: { f: 'unit_bulwark.png', w: 128, h: 128, body: 0.69 }, bulwark_g: { f: 'unit_bulwark_glow.png', w: 128, h: 128 },
  hive: { f: 'unit_hive.png', w: 128, h: 128, body: 0.69 }, hive_g: { f: 'unit_hive_glow.png', w: 128, h: 128 },
  boss: { f: 'unit_warden.png', w: 192, h: 192, body: 0.69 }, boss_g: { f: 'unit_warden_glow.png', w: 192, h: 192 },
  bossRing: { f: 'warden_ring.png', w: 256, h: 256, her: 1.5 }, bossRing_g: { f: 'warden_ring_glow.png', w: 256, h: 256, opt: 1 },
  super: { f: 'unit_dreadnought.png', w: 256, h: 256, body: 0.69 }, super_g: { f: 'unit_dreadnought_glow.png', w: 256, h: 256 },
  superRing: { f: 'dread_ring.png', w: 320, h: 320, her: 1.5 }, superRing_g: { f: 'dread_ring_glow.png', w: 320, h: 320, opt: 1 },
  drone: { f: 'unit_drone.png', w: 64, h: 64, body: 0.69 }, drone_g: { f: 'unit_drone_glow.png', w: 64, h: 64 },
  station: { f: 'unit_station.png', w: 160, h: 160, body: 0.69 }, station_g: { f: 'unit_station_glow.png', w: 160, h: 160 },
  rail: { f: 'turret_rail.png', w: 96, h: 96, body: 0.69 }, rail_g: { f: 'turret_rail_glow.png', w: 96, h: 96 },
  mortar: { f: 'turret_mortar.png', w: 96, h: 96, body: 0.69 }, mortar_g: { f: 'turret_mortar_glow.png', w: 96, h: 96 },
  fireball: { f: 'fx_fireball.png', w: 1024, h: 1024, cols: 8, rows: 8 }, smoke: { f: 'fx_smoke.png', w: 1024, h: 512, cols: 8, rows: 4 },
  shock: { f: 'fx_shock.png', w: 256, h: 256, ring: 0.39 }, flash: { f: 'fx_flash.png', w: 256, h: 256 },
  spark: { f: 'fx_spark.png', w: 64, h: 16 }, fxglow: { f: 'fx_glow.png', w: 128, h: 128 },
  beam: { f: 'fx_beam.png', w: 256, h: 64 }, debris: { f: 'fx_debris.png', w: 256, h: 32, cols: 8, rows: 1 },
  bolt: { f: 'fx_bolt.png', w: 256, h: 48 }, fire: { f: 'fx_fire.png', w: 256, h: 256, cols: 4, rows: 4 }
};
// pass-2 sheets (ASSETS2.md, manifest key "v2"): grids of facing frames, frame i faces i*360/N deg (0 = +x, clockwise),
// lighting baked per frame. Enemies scale by body_frac; base/head/station/drone at 8 px per world unit.
const V2_LIST = [
  ['v_mite', 'en_mite', 80, 8, 4], ['v_dropper', 'en_dropper', 80, 8, 4], ['v_bulwark', 'en_bulwark', 112, 8, 4], ['v_hive', 'en_hive', 112, 8, 4],
  ['v_warden', 'en_warden', 176, 4, 4], ['v_dread', 'en_dread', 240, 4, 4],
  ['v_base_mortar', 'base_mortar', 96, 8, 4], ['v_base_rail', 'base_rail', 96, 8, 4], ['v_head_mortar', 'head_mortar', 64, 8, 4], ['v_head_rail', 'head_rail', 80, 8, 4],
  ['v_station', 'station', 144, 8, 4], ['v_drone', 'drone', 48, 8, 4],
  // weapons 4-7 (weapons2.js)
  ['v_base_flak', 'base_flak', 96, 8, 4], ['v_head_flak', 'head_flak', 64, 8, 4], ['v_base_tesla', 'base_tesla', 96, 8, 4], ['v_head_tesla', 'head_tesla', 64, 8, 4],
  ['v_base_missile', 'base_missile', 96, 8, 4], ['v_head_missile', 'head_missile', 64, 8, 4], ['v_base_lance', 'base_lance', 96, 8, 4], ['v_head_lance', 'head_lance', 80, 8, 4],
  // enemies2.js (waves 30/50/75/100)
  ['v_gunship', 'en_gunship', 112, 8, 4], ['v_aegis', 'en_aegis', 112, 8, 4], ['v_jammer', 'en_jammer', 96, 8, 4], ['v_splitter', 'en_splitter', 144, 8, 4]
];
for (const [key, name, frame, cols, rows] of V2_LIST) {
  ASSET_DEFS[key] = { f: name + '.png', name, frame, cols, rows, body: 0.62, v2: 1 };
  ASSET_DEFS[key + '_g'] = { f: name + '_glow.png', name: name + '_glow', frame, cols, rows, v2: 1 };
}
const V2E = { mite: 'v_mite', dropper: 'v_dropper', bulwark: 'v_bulwark', hive: 'v_hive', boss: 'v_warden', super: 'v_dread',
  gunship: 'v_gunship', aegis: 'v_aegis', jammer: 'v_jammer', splitter: 'v_splitter', splinter: 'v_splitter' };
const V2PX = 8;          // px per world unit in base/head/station/drone frames
const IMG = {};          // key -> { img, w, h, cols, rows, fw, fh, lv: [ {c, s} ...] }   (only once loaded)
let assetTotal = 0, assetDone = 0;
function assetUp() { API.assetsReady = assetTotal ? assetDone / assetTotal : 1; }
function finishAsset(key, img) {
  const d = ASSET_DEFS[key];
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!(w > 0 && h > 0)) return;
  let cols = d.cols || 1, rows = d.rows || 1;
  // v2 sheets: trust the real image size over the brief when the manifest gave no grid
  // (keep the brief's grid if it gives square frames; else derive it from the frame size)
  if (d.v2 && d.frame > 0 && !d.mgrid && Math.abs(w / cols - h / rows) > 0.5) { cols = Math.max(1, Math.round(w / d.frame)); rows = Math.max(1, Math.round(h / d.frame)); }
  IMG[key] = { img, w, h, cols, rows, fw: w / cols, fh: h / rows, lv: [{ c: img, s: 1 }], white: null, d };
  if (key === 'planet' || key === 'lights') planetDirty = true;
  if (key === 'bg' && bgCan) { bgCan.width = bgCan.height = 0; bgCan = null; }   // ~9 MB back
  bgKey = '';
}
function loadAssets() {
  const keys = Object.keys(ASSET_DEFS);
  assetTotal = keys.length; assetDone = 0; assetUp();
  const Img = root.Image;
  if (typeof Img !== 'function') { assetDone = assetTotal; assetUp(); return; }
  // manifest.json (if any) can override sizes / frame grids / body fractions
  try {
    if (typeof root.fetch === 'function') root.fetch('assets/manifest.json').then(r => r.ok ? r.json() : null).then(m => { if (m) applyManifest(m); }).catch(() => {});
  } catch (e) { /* no fetch */ }
  // the planet and the sky first: on a phone connection all ~90 pictures at once kept the planet waiting for seconds behind
  // sprites nobody sees yet (Bridger 2026-12-28: "visuals buggy on launch for the planet"). The rest start once they're in.
  const first = keys.filter(k => FIRST.indexOf(k) >= 0), rest = keys.filter(k => FIRST.indexOf(k) < 0);
  let firstLeft = first.length, restGo = false;
  const goRest = () => { if (restGo) return; restGo = true; for (const key of rest) one(key, null); };
  setTimeout(goRest, 2500);   // a slow first batch never holds the rest back for long
  for (const key of first) one(key, () => { if (--firstLeft <= 0) goRest(); });
  function one(key, then) {
    const d = ASSET_DEFS[key];
    let done = false;
    const fin = (ok, img) => {
      if (done) return; done = true;
      if (ok) { try { finishAsset(key, img); } catch (e) { /* keep fallback */ } }
      tried[key] = 1; assetDone++; assetUp();
      if (then) then();
    };
    try {
      const img = new Img();
      img.onload = () => { if (img.decode) img.decode().then(() => fin(true, img), () => fin(true, img)); else fin(true, img); };
      img.onerror = () => fin(false, img);
      img.src = 'assets/' + d.f;
      if (img.complete && (img.naturalWidth || img.width)) img.onload();
    } catch (e) { fin(false, null); }
  }
}
const FIRST = ['planet', 'albedo', 'pmaps', 'clouds', 'lights', 'crater', 'bg', 'starsFar', 'starsNear'];
const tried = {};          // asset keys that finished loading, or failed
const PLANET_SET = ['planet', 'albedo', 'pmaps', 'clouds', 'lights'];
let planetShownAt = -1, loadT0 = -1;
// the planet shows once, whole: never the flat stand-in, then the still picture, then the land jumping as the spin starts
function planetReady() {
  const t = nowS();
  if (loadT0 < 0) loadT0 = t;
  if (planetShownAt >= 0) return true;
  if ((PLANET_SET.every(k => tried[k]) && IMG.planet) || t - loadT0 > 10) { planetShownAt = t; return true; }
  return false;
}
function nowS() { return (root.performance && root.performance.now ? root.performance.now() : Date.now()) / 1000; }
function applyV2(v2) {
  const list = Array.isArray(v2) ? v2.map(e => [e && (e.file || e.name), e]) : Object.keys(v2).map(k => [k, v2[k]]);
  const find = (name) => { for (const [k, e] of list) { if (!e || typeof e !== 'object') continue;
    const f = String(e.file || k).replace(/^.*\//, '').replace(/\.png$/, ''); if (f === name || String(k).replace(/\.png$/, '') === name) return e; } return null; };
  for (const key in ASSET_DEFS) {
    const d = ASSET_DEFS[key]; if (!d.v2) continue;
    const glowOf = /_glow$/.test(d.name), baseName = d.name.replace(/_glow$/, '');
    let e = find(d.name);
    if (!e && glowOf) { const b = find(baseName); if (b) e = Object.assign({}, b, b.glow && typeof b.glow === 'object' ? b.glow : {}); }
    if (!e) continue;
    const fr = +(e.frame || e.frame_px || e.size) || 0;
    if (fr > 0) d.frame = fr;
    if (e.cols > 0 && e.rows > 0) { d.cols = +e.cols; d.rows = +e.rows; d.mgrid = 1; }
    if (e.frames > 0) d.frames = +e.frames;
    if (!glowOf && e.body_frac > 0 && e.body_frac <= 1.5) d.body = +e.body_frac;
    if (glowOf && typeof e.tint === 'string') d.tint = e.tint;
    if (!glowOf) for (const k of ['pivot', 'head_r', 'head_offset', 'px_per_unit', 'ppu']) if (e[k] !== undefined) d[k] = e[k];
    const A = IMG[key];
    if (A) { let c = d.cols, r = d.rows;
      if (!d.mgrid && d.frame > 0 && Math.abs(A.w / c - A.h / r) > 0.5) { c = Math.max(1, Math.round(A.w / d.frame)); r = Math.max(1, Math.round(A.h / d.frame)); }
      A.cols = c; A.rows = r; A.fw = A.w / c; A.fh = A.h / r; A.lv = [{ c: A.img, s: 1 }]; A.white = null; A.tint = null; A.dark = undefined; }
  }
}
function applyManifest(m) {
  if (m && m.v2 && typeof m.v2 === 'object') { try { applyV2(m.v2); } catch (e) { /* keep brief defaults */ } }
  const files = m.files || m.assets || m;
  if (!files || typeof files !== 'object') return;
  for (const key in ASSET_DEFS) {
    const d = ASSET_DEFS[key], e = files[d.f] || files[d.f.replace(/\.(png|jpg)$/, '')];
    if (!e || typeof e !== 'object') continue;
    const fr = e.frames || e.grid || e.layout;
    let cols = e.cols || (fr && (fr.cols || fr.columns)), rows = e.rows || (fr && fr.rows);
    if (Array.isArray(fr) && fr.length === 2) { cols = fr[0]; rows = fr[1]; }
    if (cols > 0 && rows > 0) { d.cols = cols; d.rows = rows; }
    if (e.body > 0 && e.body <= 1) d.body = e.body;
    if (e.half_extent_r > 0) { if (d.her) d.her = e.half_extent_r; else if (d.body) d.body = 1 / e.half_extent_r; }
    if (e.ring > 0 && e.ring <= 1) d.ring = e.ring;
    const A = IMG[key];
    if (A && cols > 0 && rows > 0) { A.cols = cols; A.rows = rows; A.fw = A.w / cols; A.fh = A.h / rows; A.lv.length = 1; }
  }
}
// a canvas that is repainted in place, with its downscaled copies kept from one repaint to the next. New ones each time (it
// repaints ~3 times a second) left megabytes a second of dead canvases, which Safari is slow to free and caps hard.
function liveAsset(A, c) {
  if (!A || A.lv[0].c !== c || A.w !== c.width) return { w: c.width, h: c.height, fw: c.width, fh: c.height, cols: 1, rows: 1, lv: [{ c, s: 1 }] };
  for (let i = 1; i < A.lv.length; i++) A.lv[i].old = true;
  return A;
}
// pick a pre-downscaled copy whose frame is at least `devPx` device pixels wide (halving chain, built lazily)
function level(A, devPx) {
  const lv = A.lv;
  let i = 0;
  while (A.fw * lv[i].s * 0.5 >= devPx && A.fw * lv[i].s * 0.5 >= 8) {
    if (i + 1 < lv.length && lv[i + 1].old) {      // the source was repainted (the spinning planet): refill this copy, don't make a new one
      const src = lv[i], L = lv[i + 1], g = L.c.getContext('2d');
      g.globalCompositeOperation = 'copy'; g.imageSmoothingQuality = 'high'; g.drawImage(src.c, 0, 0, L.c.width, L.c.height); L.old = false;
    }
    if (i + 1 >= lv.length) {
      const src = lv[i], W = Math.max(1, Math.round(A.w * src.s * 0.5)), H = Math.max(1, Math.round(A.h * src.s * 0.5));
      const c = makeCanvas(W, H); if (!c) break;
      const g = c.getContext('2d'); if (!g) break;
      try { g.imageSmoothingQuality = 'high'; g.drawImage(src.c, 0, 0, W, H); } catch (e) { break; }
      lv.push({ c, s: W / A.w });
      if (lv.length > 6) break;
    }
    i++;
  }
  return lv[i];
}
// draw frame `fi` of asset A centered at (0,0) of the current transform, w x h world units
function drawFrame(A, fi, x, y, w, h) {
  const L = level(A, w * K * dpr);
  const fw = A.fw * L.s, fh = A.fh * L.s, cx0 = (fi % A.cols) * fw, cy0 = Math.floor(fi / A.cols) % A.rows * fh;
  ctx.drawImage(L.c, cx0, cy0, fw, fh, x, y, w, h);
}
function drawImg(A, x, y, w, h) {
  const L = level(A, w * K * dpr);
  ctx.drawImage(L.c, x, y, w, h);
}
// white silhouette of a unit sprite for hit flash (built once, at a modest size)
function whiteOf(A) {
  if (A.white !== null) return A.white;
  A.white = false;
  const L = level(A, Math.min(A.fw, 128)), W = Math.round(A.w * L.s), H = Math.round(A.h * L.s);
  const c = makeCanvas(W, H);
  if (c) { const g = c.getContext('2d'); if (g) { try { g.drawImage(L.c, 0, 0, W, H); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); A.white = c; } catch (e) { A.white = false; } } }
  return A.white;
}
// unit sprite: rotated, sized so the body diameter = 2r world units; optional additive glow layer
function unitImg(key, x, y, r, ang, alpha, glowA) {
  const A = IMG[key]; if (!A) return false;
  const body = A.d.body || 0.7, W = 2 * r / body, H = W * A.h / A.w;
  const c = Math.cos(ang), s = Math.sin(ang);
  ctx.save();
  ctx.transform(c, s, -s, c, x, y);
  ctx.globalAlpha = alpha === undefined ? 1 : alpha;
  drawImg(A, -W / 2, -H / 2, W, H);
  const G = IMG[key + '_g'];
  if (G && glowA > 0) {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, glowA) * (alpha === undefined ? 1 : alpha);
    drawImg(G, -W / 2, -H / 2, W, H);
    if (glowA > 1) { ctx.globalAlpha = Math.min(1, glowA - 1); drawImg(G, -W / 2, -H / 2, W, H); }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
  return true;
}
// ring layer drawn at the same pixel scale as its core sprite
function ringImg(key, coreKey, x, y, r, ang, glowA) {
  const A = IMG[key], C = IMG[coreKey]; if (!A || !C) return false;
  const W = 2 * r * (A.d.her || 1.5);
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  drawImg(A, -W / 2, -W / 2, W, W);
  const G = IMG[key + '_g'];
  if (G && glowA > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, glowA); drawImg(G, -W / 2, -W / 2, W, W); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
  ctx.restore();
  return true;
}
function whiteFlash(key, x, y, r, ang, a) {
  const A = IMG[key]; if (!A) return false;
  const wc = whiteOf(A); if (!wc) return false;
  const body = A.d.body || 0.7, W = 2 * r / body, H = W * A.h / A.w, c = Math.cos(ang), s = Math.sin(ang);
  ctx.save(); ctx.transform(c, s, -s, c, x, y);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a; ctx.drawImage(wc, -W / 2, -H / 2, W, H);
  ctx.restore(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  return true;
}

/* ---------- facing-frame sheets (v2) ---------- */
function sheetN(A) { const n = A.cols * A.rows; return A.d.frames > 0 ? Math.min(n, A.d.frames) : n; }
// grayscale glow sheets with a manifest tint are colored once (multiply, then the sheet's own alpha)
function prepSheet(A) {
  const t = A.d.tint; if (!t || A.tint === t) return;
  A.tint = t;
  const c = makeCanvas(A.w, A.h), g = c && c.getContext('2d'); if (!g) return;
  try { g.drawImage(A.img, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = t; g.fillRect(0, 0, A.w, A.h);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(A.img, 0, 0); A.lv = [{ c, s: 1 }]; } catch (e) { /* untinted */ }
}
// darkened copy of a sheet (night-side heads: overlaid with alpha by the base's day factor)
function darkOf(A) {
  if (A.dark !== undefined) return A.dark;
  A.dark = null;
  const c = makeCanvas(A.w, A.h), g = c && c.getContext('2d');
  if (g) { try { g.drawImage(A.lv[0].c, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#1e232b'; g.fillRect(0, 0, A.w, A.h);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(A.lv[0].c, 0, 0);
    A.dark = { img: c, w: A.w, h: A.h, cols: A.cols, rows: A.rows, fw: A.fw, fh: A.fh, lv: [{ c, s: 1 }], white: null, d: A.d }; } catch (e) { A.dark = null; } }
  return A.dark;
}
let sheetSq = 1;                 // lateral squash of the next sheetImg (drone banking)
let shI = 0, shRes = 0;          // frame index / residual angle of the last sheetImg call (for the hit flash)
function sheetPick(A, ang) {
  const N = sheetN(A), st = TAU / N;
  let a = ang % TAU; if (a < 0) a += TAU;
  let i = Math.round(a / st); shRes = a - i * st; shI = i % N;
  return shI;
}
// draw the facing frame nearest `ang` rotated only by the small residual, so baked lighting stays put; W = frame width in world units
function sheetImg(A, G, x, y, ang, W, alpha, glowA) {
  prepSheet(A);
  const i = sheetPick(A, ang), res = shRes, H = W * A.fh / A.fw;
  if (!visible(x, y, Math.max(W, H))) return true;
  place(x, y, res);
  if (sheetSq !== 1) { const fa = i * TAU / sheetN(A), c = Math.cos(fa), sn = Math.sin(fa), q = sheetSq, k = c * sn * (1 - q);
    ctx.transform(c * c + q * sn * sn, k, k, sn * sn + q * c * c, 0, 0); }
  ctx.globalAlpha = alpha === undefined ? 1 : alpha;
  drawFrame(A, i, -W / 2, -H / 2, W, H);
  if (G && glowA > 0) {
    prepSheet(G);
    const gi = i % sheetN(G);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, glowA) * (alpha === undefined ? 1 : alpha);
    drawFrame(G, gi, -W / 2, -H / 2, W, H);
    if (glowA > 1) { ctx.globalAlpha = Math.min(1, glowA - 1) * (alpha === undefined ? 1 : alpha); drawFrame(G, gi, -W / 2, -H / 2, W, H); }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = 1;
  setWorld();
  shI = i; shRes = res;
  return true;
}
function sheetGlow(G, x, y, ang, W, a) {
  prepSheet(G);
  const i = sheetPick(G, ang), H = W * G.fh / G.fw;
  place(x, y, shRes); ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, a); drawFrame(G, i, -W / 2, -H / 2, W, H);
  if (a > 1) { ctx.globalAlpha = Math.min(1, a - 1); drawFrame(G, i, -W / 2, -H / 2, W, H); }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  setWorld();
}
function sheetWhite(A, x, y, ang, W, a) {
  const wc = whiteOf(A); if (!wc) return false;
  const i = sheetPick(A, ang), sw = wc.width / A.cols, sh = wc.height / A.rows, H = W * A.fh / A.fw;
  place(x, y, shRes);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
  ctx.drawImage(wc, (i % A.cols) * sw, Math.floor(i / A.cols) * sh, sw, sh, -W / 2, -H / 2, W, H);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  setWorld();
  return true;
}
// enemy body: v2 sheet (returns 2), old single sprite (1), or nothing (0)
function enemyImg(type, x, y, r, ang, alpha, glowA) {
  const k = V2E[type], A = k && IMG[k];
  if (A) { sheetImg(A, IMG[k + '_g'], x, y, ang, 2 * r / (A.d.body || 0.62), alpha, glowA); return 2; }
  return unitImg(type, x, y, r, ang, alpha, glowA) ? 1 : 0;
}
// a thin outline in the enemy's colour hugging its hull, so the dark heavies read against space at the battle framing. The sheet's
// silhouettes are baked once in the colour, nudged RIM_PX out all round; the hull is drawn over it. Gone by close-up zoom.
const RIM_PX = 0.95;
function rimOf(A, col, W) {
  const kd = scale * dpr;
  if (A.rim && A.rim.col === col && A.rim.kd === kd) return A.rim;   // one bake per type and screen, whatever size asks first
  const px = Math.max(16, W * kd);
  A.rim = { col, kd, c: null };
  const k = px / A.fw, w = Math.round(A.w * k), h = Math.round(A.h * k), t = makeCanvas(w, h), c = makeCanvas(w, h), g = t && t.getContext('2d'), o = c && c.getContext('2d');
  if (!g || !o) return A.rim;
  g.imageSmoothingQuality = 'high'; g.drawImage(level(A, px).c, 0, 0, w, h);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 12; i++) { const a = i * TAU / 12; o.drawImage(t, Math.cos(a) * RIM_PX * dpr, Math.sin(a) * RIM_PX * dpr); }
  A.rim.c = c;
  return A.rim;
}
function enemyRim(type, x, y, r, ang, a) {
  const A = IMG[V2E[type]]; if (!A || !(a > 0.01)) return;
  const W = 2 * r / (A.d.body || 0.62), c = rimOf(A, INTRO_COL[type] || ACC[type], W).c; if (!c) return;
  const i = sheetPick(A, ang), sw = c.width / A.cols, sh = c.height / A.rows, H = W * A.fh / A.fw;
  place(x, y, shRes); ctx.globalAlpha = a;
  ctx.drawImage(c, (i % A.cols) * sw, Math.floor(i / A.cols) * sh, sw, sh, -W / 2, -H / 2, W, H);
  ctx.globalAlpha = 1; setWorld();
}
function enemyFlash(type, x, y, r, ang, a, how) {
  if (how === 2) { const A = IMG[V2E[type]]; return !!A && sheetWhite(A, x, y, ang, 2 * r / (A.d.body || 0.62), a); }
  return how === 1 && whiteFlash(type, x, y, r, ang, a);
}

/* ---------- bot sprites (procedural fallback) ---------- */
const SPR_SIZES = [24, 48, 96, 192, 384];
const sprites = {};       // key -> [{S, c}]
function shapePath(g, type, r) {
  g.beginPath();
  switch (type) {
    case 'mite': g.ellipse(0, 0, r * 0.82, r * 0.66, 0, 0, TAU); break;
    case 'dropper': g.moveTo(r * 1.1, 0); g.lineTo(-r * 0.78, r * 0.64); g.lineTo(-r * 0.46, 0); g.lineTo(-r * 0.78, -r * 0.64); g.closePath(); break;
    case 'bulwark': {
      const a = r * 0.78, b = r * 0.72, c = r * 0.2;
      g.moveTo(-a + c, -b); g.lineTo(a * 0.75, -b); g.lineTo(a, -b * 0.55); g.lineTo(a, b * 0.55); g.lineTo(a * 0.75, b); g.lineTo(-a + c, b); g.lineTo(-a, b - c); g.lineTo(-a, -b + c); g.closePath(); break;
    }
    case 'hive': g.moveTo(r * 1.05, 0); g.lineTo(0, r * 0.82); g.lineTo(-r * 1.05, 0); g.lineTo(0, -r * 0.82); g.closePath(); break;
    case 'boss': for (let i = 0; i < 6; i++) { const a = i * TAU / 6; i ? g.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95) : g.moveTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); } g.closePath(); break;
    case 'super': for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * TAU / 8; i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); break;
    default: g.arc(0, 0, r, 0, TAU);
  }
}
function hullFill(g, r) {
  const gr = g.createLinearGradient(-r * 0.7, -r * 0.9, r * 0.5, r * 0.9);
  gr.addColorStop(0, HULL_HI); gr.addColorStop(0.45, HULL_MID); gr.addColorStop(1, HULL_LO);
  return gr;
}
function poly(g, n, r, rot) { g.beginPath(); for (let i = 0; i < n; i++) { const a = rot + i * TAU / n; i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
function edgeW(r) { return Math.max(0.8, r * 0.045); }
function paintSprite(g, key, r) {
  const lw = edgeW(r), acc = ACC[key] || ACC[key.replace('Ring', '')] || '#fff';
  g.lineJoin = 'round'; g.lineCap = 'round';
  const body = (type) => { shapePath(g, type, r); g.fillStyle = hullFill(g, r); g.fill(); g.strokeStyle = EDGE; g.lineWidth = lw * 1.4; g.stroke(); };
  const trim = (alpha) => { g.globalAlpha = alpha; g.strokeStyle = TRIM; g.lineWidth = lw * 0.7; g.stroke(); g.globalAlpha = 1; };
  const lamp = (x, y, rr, col) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rr * 2.4);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, col); gr.addColorStop(1, hexA(col, 0));
    g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr * 2.4, 0, TAU); g.fill(); g.globalCompositeOperation = 'source-over';
  };
  switch (key) {
    case 'mite': {
      g.strokeStyle = '#20262e'; g.lineWidth = Math.max(0.8, r * 0.09);
      g.beginPath();
      for (const sd of [-1, 1]) for (let j = 0; j < 3; j++) {
        const a = sd * (Math.PI * (0.32 + 0.2 * j)), b = sd * (Math.PI * (0.4 + 0.22 * j));
        g.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.5); g.lineTo(Math.cos(b) * r * 1.05, Math.sin(b) * r * 0.95); g.lineTo(Math.cos(b) * r * 1.3 - r * 0.15, Math.sin(b) * r * 1.2);
      }
      g.stroke();
      body('mite');
      g.beginPath(); g.moveTo(-r * 0.15, -r * 0.6); g.quadraticCurveTo(r * 0.05, 0, -r * 0.15, r * 0.6); trim(0.45);
      g.beginPath(); g.moveTo(-r * 0.5, -r * 0.45); g.quadraticCurveTo(-r * 0.35, 0, -r * 0.5, r * 0.45); trim(0.3);
      lamp(r * 0.55, 0, r * 0.12, acc);
      break;
    }
    case 'dropper': {
      body('dropper');
      g.beginPath(); g.moveTo(r * 0.95, 0); g.lineTo(-r * 0.4, 0); trim(0.55);
      g.beginPath(); g.moveTo(r * 0.3, -r * 0.2); g.lineTo(-r * 0.55, -r * 0.48); g.moveTo(r * 0.3, r * 0.2); g.lineTo(-r * 0.55, r * 0.48); trim(0.3);
      lamp(-r * 0.42, 0, r * 0.11, acc);
      lamp(r * 0.55, 0, r * 0.05, '#ffffff');
      break;
    }
    case 'bulwark': {
      g.fillStyle = '#12161c'; g.fillRect(-r * 0.7, -r * 0.88, r * 1.25, r * 0.18); g.fillRect(-r * 0.7, r * 0.7, r * 1.25, r * 0.18);
      body('bulwark');
      // front shield plate
      g.beginPath(); g.moveTo(r * 0.5, -r * 0.92); g.quadraticCurveTo(r * 1.05, 0, r * 0.5, r * 0.92); g.lineTo(r * 0.34, r * 0.78); g.quadraticCurveTo(r * 0.82, 0, r * 0.34, -r * 0.78); g.closePath();
      g.fillStyle = '#3d4652'; g.fill(); g.strokeStyle = EDGE; g.lineWidth = lw; g.stroke(); trim(0.6);
      g.beginPath(); g.moveTo(-r * 0.55, -r * 0.35); g.lineTo(r * 0.2, -r * 0.35); g.moveTo(-r * 0.55, r * 0.35); g.lineTo(r * 0.2, r * 0.35); g.moveTo(-r * 0.15, -r * 0.6); g.lineTo(-r * 0.15, r * 0.6); trim(0.28);
      g.globalCompositeOperation = 'lighter'; g.strokeStyle = acc; g.lineWidth = Math.max(0.8, r * 0.05); g.globalAlpha = 0.9;
      g.beginPath(); g.moveTo(r * 0.66, -r * 0.4); g.quadraticCurveTo(r * 0.82, 0, r * 0.66, r * 0.4); g.stroke();
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'hive': {
      body('hive');
      g.beginPath(); g.moveTo(r * 0.55, 0); g.lineTo(0, r * 0.42); g.lineTo(-r * 0.55, 0); g.lineTo(0, -r * 0.42); g.closePath();
      g.fillStyle = '#10141a'; g.fill(); trim(0.5);
      for (const [bx, by] of [[r * 0.66, 0], [0, r * 0.5], [-r * 0.66, 0], [0, -r * 0.5]]) lamp(bx, by, r * 0.08, acc);
      break;
    }
    case 'boss': {
      body('boss');
      poly(g, 6, r * 0.8, 0); g.strokeStyle = GOLD; g.globalAlpha = 0.55; g.lineWidth = lw * 0.8; g.stroke(); g.globalAlpha = 1;
      poly(g, 6, r * 0.5, Math.PI / 6); g.fillStyle = '#0d1015'; g.fill(); trim(0.5);
      g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); g.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); } trim(0.35);
      break;
    }
    case 'bossRing': {
      for (let j = 0; j < 6; j++) {
        const a = j * TAU / 6 + TAU / 12, h = 0.3;
        g.beginPath();
        g.arc(0, 0, r * 1.36, a - h, a + h); g.arc(0, 0, r * 1.16, a + h * 0.9, a - h * 0.9, true); g.closePath();
        g.fillStyle = hullFill(g, r); g.fill(); g.strokeStyle = EDGE; g.lineWidth = lw; g.stroke();
        g.beginPath(); g.arc(0, 0, r * 1.36, a - h * 0.8, a + h * 0.8); g.strokeStyle = GOLD; g.globalAlpha = 0.6; g.lineWidth = lw * 0.7; g.stroke(); g.globalAlpha = 1;
      }
      break;
    }
    case 'super': {
      g.fillStyle = '#1b2028'; g.strokeStyle = EDGE; g.lineWidth = lw;
      for (let j = 0; j < 4; j++) { g.save(); g.rotate(Math.PI / 4 + j * Math.PI / 2); g.fillRect(r * 0.8, -r * 0.07, r * 0.34, r * 0.14); g.strokeRect(r * 0.8, -r * 0.07, r * 0.34, r * 0.14); g.restore(); }
      body('super');
      poly(g, 8, r * 0.86, Math.PI / 8); trim(0.5);
      poly(g, 8, r * 0.56, Math.PI / 8); g.fillStyle = '#0b0d12'; g.fill();
      g.beginPath(); for (let j = 0; j < 8; j++) { const a = Math.PI / 8 + j * TAU / 8; g.moveTo(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56); g.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); }
      g.strokeStyle = '#6e1a28'; g.lineWidth = lw * 0.8; g.stroke();
      for (let j = 0; j < 8; j++) { const a = j * TAU / 8; lamp(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93, r * 0.025, acc); }
      break;
    }
    case 'superRing': {
      g.lineCap = 'butt';
      g.beginPath();
      for (let j = 0; j < 12; j++) { const a = j * TAU / 12; g.moveTo(Math.cos(a) * r * 1.24, Math.sin(a) * r * 1.24); g.arc(0, 0, r * 1.24, a, a + TAU / 12 * 0.7); }
      g.strokeStyle = EDGE; g.lineWidth = r * 0.13; g.stroke();
      g.strokeStyle = '#2a313b'; g.lineWidth = r * 0.1; g.stroke();
      g.beginPath();
      for (let j = 0; j < 12; j += 2) { const a = j * TAU / 12; g.moveTo(Math.cos(a) * r * 1.31, Math.sin(a) * r * 1.31); g.arc(0, 0, r * 1.31, a, a + TAU / 12 * 0.7); }
      g.strokeStyle = GOLD; g.globalAlpha = 0.5; g.lineWidth = lw * 0.7; g.stroke(); g.globalAlpha = 1;
      break;
    }
  }
}
function buildSprite(key, S) {
  const c = makeCanvas(S, S); if (!c) return null;
  const g = c.getContext('2d'); if (!g) return null;
  g.translate(S / 2, S / 2);
  paintSprite(g, key, S / 2 / PAD);
  // white silhouette for hit flash
  let w = null;
  if (key !== 'bossRing' && key !== 'superRing') {
    w = makeCanvas(S, S);
    if (w) { const h = w.getContext('2d'); h.translate(S / 2, S / 2); shapePath(h, key, S / 2 / PAD); h.fillStyle = '#ffffff'; h.fill(); }
  }
  return { S, c, w };
}
// pick the sprite resolution for a given on-screen device-pixel diameter of the sprite box
function sprite(key, devPx) {
  let list = sprites[key];
  if (!list) list = sprites[key] = [];
  const maxS = (key === 'boss' || key === 'super' || key === 'bossRing' || key === 'superRing') ? 384 : 192;
  let want = SPR_SIZES[SPR_SIZES.length - 1];
  for (const S of SPR_SIZES) if (S >= devPx) { want = S; break; }
  if (want > maxS) want = maxS;
  let sp = null;
  for (const e of list) if (e && e.S === want) { sp = e; break; }
  if (!sp) { sp = buildSprite(key, want); if (!sp) return null; list.push(sp); }
  return sp;
}

/* ---------- init / resize ---------- */
function init(cv, data, sim) {
  canvas = cv; D = data; Sim = sim;
  ctx = canvas.getContext('2d');
  P = D.world.planetR; ORB = D.world.orbitR; SPAWN = D.world.spawnR; ZHP = D.world.zoneHP; NZ = D.world.zones;
  let seed = 12345;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  city = [];
  for (let z = 0; z < NZ; z++) {
    const a0 = z * TAU / NZ, span = TAU / NZ;
    const lights = [], spires = [];
    for (let j = 0; j < 26; j++) {
      const a = a0 + span * (0.08 + 0.84 * r()), d = P * (0.62 + 0.36 * Math.sqrt(r()));
      lights.push(Math.cos(a) * d, Math.sin(a) * d, r(), 0.35 + r() * 0.75);
    }
    for (let j = 0; j < 5; j++) {
      const a = a0 + span * (0.12 + 0.76 * (j + r() * 0.6) / 5), h = 0.8 + r() * 2.2;
      spires.push(a, h);
    }
    city.push({ lights, spires });
  }
  makeGradients();
  makeSurface(r);
  if (!assetTotal) loadAssets();
  const Cam = root.SDCamera;
  if (Cam && Cam.attach) Cam.attach(canvas);
  else if (root.document && root.document.createElement && root.document.head) {
    // index.html should load camera.js before render.js; load it ourselves if it did not
    const sc = root.document.createElement('script'); sc.src = 'camera.js';
    sc.onload = () => { if (root.SDCamera) { root.SDCamera.attach(canvas); root.SDCamera.setViewport(cx, cy, scale, cssW, cssH); } };
    root.document.head.appendChild(sc);
  }
  if (canvas.clientWidth) resize(canvas.clientWidth, canvas.clientHeight, root.devicePixelRatio || 1, { top: 0, bottom: 0 });
}
function makeGradients() {
  const lx = SUN_X * P, ly = SUN_Y * P;
  gBody = ctx.createRadialGradient(lx * 0.55, ly * 0.55, P * 0.05, 0, 0, P * 1.02);
  gBody.addColorStop(0, '#3f8ea0'); gBody.addColorStop(0.35, '#1d5a6e'); gBody.addColorStop(0.75, '#0c2a3c'); gBody.addColorStop(1, '#06141f');
  // terminator: soft night across the far side
  gTerm = ctx.createLinearGradient(lx, ly, -lx, -ly);
  gTerm.addColorStop(0, 'rgba(1,3,8,0)'); gTerm.addColorStop(0.42, 'rgba(1,3,8,0.05)'); gTerm.addColorStop(0.62, 'rgba(1,3,8,0.7)'); gTerm.addColorStop(1, 'rgba(1,3,8,0.93)');
  gAtmo = ctx.createRadialGradient(0, 0, P * 0.96, 0, 0, P * 1.24);
  gAtmo.addColorStop(0, 'rgba(110,200,255,0.30)'); gAtmo.addColorStop(0.35, 'rgba(80,160,255,0.10)'); gAtmo.addColorStop(1, 'rgba(60,120,255,0)');
  gRim = ctx.createLinearGradient(lx, ly, -lx * 0.3, -ly * 0.3);
  gRim.addColorStop(0, 'rgba(170,230,255,0.85)'); gRim.addColorStop(0.5, 'rgba(120,200,255,0.25)'); gRim.addColorStop(1, 'rgba(120,200,255,0)');
  gHalo = ctx.createRadialGradient(0, 0, P, 0, 0, SPAWN * 1.15);
  gHalo.addColorStop(0, 'rgba(40,90,150,0.10)'); gHalo.addColorStop(0.5, 'rgba(30,50,110,0.04)'); gHalo.addColorStop(1, 'rgba(20,30,80,0)');
}
function makeSurface(r) {
  const S = 512; surfCan = makeCanvas(S, S); if (!surfCan) return;
  const g = surfCan.getContext('2d'); if (!g) { surfCan = null; return; }
  g.translate(S / 2, S / 2);
  g.beginPath(); g.arc(0, 0, S / 2, 0, TAU); g.clip();
  const k = S / 2;
  // land masses: muted slate-green, layered soft shapes
  for (let i = 0; i < 26; i++) {
    const x = (r() - 0.5) * 1.7 * k, y = (r() - 0.5) * 1.7 * k, rr = k * (0.06 + r() * 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, 'rgba(92,120,96,0.55)'); gr.addColorStop(0.7, 'rgba(70,98,82,0.35)'); gr.addColorStop(1, 'rgba(60,90,80,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
  }
  // cloud bands
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 14; i++) {
    const y = (r() - 0.5) * 1.8 * k, x = (r() - 0.5) * 1.2 * k, w = k * (0.3 + r() * 0.6), h = k * (0.015 + r() * 0.03);
    g.fillStyle = 'rgba(200,225,240,0.07)'; g.beginPath(); g.ellipse(x, y, w, h, (r() - 0.5) * 0.3, 0, TAU); g.fill();
  }
}
function makeBackground() {
  bgW = Math.ceil(cssW * 1.3); bgH = Math.ceil(cssH * 1.3);
  const q = Math.min(dpr, 2);
  bgCan = makeCanvas(bgW * q, bgH * q); if (!bgCan) return;
  const g = bgCan.getContext('2d'); if (!g) { bgCan = null; return; }
  g.scale(q, q);
  g.fillStyle = SPACE; g.fillRect(0, 0, bgW, bgH);
  let seed = 777;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const neb = [['rgba(40,70,140,', 0.16], ['rgba(70,40,120,', 0.11], ['rgba(20,90,110,', 0.09], ['rgba(110,50,70,', 0.05]];
  for (let i = 0; i < 9; i++) {
    const n = neb[i % neb.length], x = r() * bgW, y = r() * bgH, rr = Math.max(bgW, bgH) * (0.18 + r() * 0.32);
    const gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, n[0] + n[1] + ')'); gr.addColorStop(0.5, n[0] + (n[1] * 0.4) + ')'); gr.addColorStop(1, n[0] + '0)');
    g.fillStyle = gr; g.fillRect(0, 0, bgW, bgH);
  }
  // dust lane
  const lg = g.createLinearGradient(0, bgH * 0.2, bgW, bgH * 0.8);
  lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(0.5, 'rgba(120,140,200,0.035)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lg; g.fillRect(0, 0, bgW, bgH);
  // far stars
  const n = Math.round(bgW * bgH / 900);
  for (let i = 0; i < n; i++) {
    const x = r() * bgW, y = r() * bgH, b = r();
    g.globalAlpha = 0.15 + 0.5 * b * b;
    g.fillStyle = b > 0.93 ? '#cfe0ff' : b > 0.86 ? '#ffe6c8' : '#ffffff';
    const s = b > 0.97 ? 1.4 : 0.8; g.fillRect(x, y, s, s);
  }
  g.globalAlpha = 1;
}
function resize(w, h, ratio, insets) {
  cssW = Math.max(1, +w || 1); cssH = Math.max(1, +h || 1); reqDpr = Math.max(0.5, +ratio || 1); dpr = Math.min(reqDpr, RES[resI]);
  lastInsets = insets || null; bgKey = '';
  insetTop = (insets && insets.top) || 0; insetBot = (insets && insets.bottom) || 0;
  if (canvas) { const w2 = Math.round(cssW * dpr), h2 = Math.round(cssH * dpr);   // setting a size wipes the canvas and reallocates it, even to the same size
    if (canvas.width !== w2) canvas.width = w2; if (canvas.height !== h2) canvas.height = h2; }
  const availH = Math.max(50, cssH - insetTop - insetBot);
  cx = cssW / 2; cy = insetTop + availH / 2;
  scale = Math.min(cssW, availH) / 2 / FIT;
  if (ctx) {
    const R = Math.hypot(cssW, cssH) * 0.62;
    gVignette = ctx.createRadialGradient(cssW / 2, cy, Math.min(cssW, cssH) * 0.42, cssW / 2, cy, R);
    gVignette.addColorStop(0, 'rgba(0,0,0,0)'); gVignette.addColorStop(1, 'rgba(0,0,0,0.55)');
    gDanger = ctx.createRadialGradient(cssW / 2, cy, Math.min(cssW, cssH) * 0.38, cssW / 2, cy, R);
    gDanger.addColorStop(0, 'rgba(255,30,60,0)'); gDanger.addColorStop(1, 'rgba(255,30,60,0.45)');
    if (!IMG.bg) makeBackground();   // only the stand-in until bg_space.jpg is in
    makeGrade();
  }
  if (root.SDCamera && root.SDCamera.setViewport) root.SDCamera.setViewport(cx, cy, scale, cssW, cssH);
  sized = true;
}

/* ---------- helpers ---------- */
// shake: adds up to 1; cap keeps small repeated hits (a barrage, heavy kills) from piling up into a constant rattle
function addTrauma(v, cap) { trauma = Math.max(trauma, Math.min(cap || 1, trauma + v)); }
// a beat of slow motion: the game drops to `to` speed and eases back over T real seconds (a deeper one under way wins)
function slowBeat(T, to) { if (slowT > 0 && slowTo < to) return; slowT = slowLen = T; slowTo = to; }
function zoneCenter(z) { const a = (z + 0.5) * TAU / NZ + ZR; return { x: Math.cos(a) * P, y: Math.sin(a) * P, a }; }
function getFx(b) { let f = fx.get(b); if (!f) { f = { pulse: 0, landed: false, age: 0, warp: -1 }; fx.set(b, f); } return f; }
function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, nn(r), 0, TAU); }
function visible(x, y, r) { return x + r >= vL && x - r <= vR && y + r >= vT && y - r <= vB; }
// 1 at the battle framing, easing to 0 up close: how much the at-a-glance treatment (outlines, bolder shots, quieter effects) applies
function glance() { return 1 - smooth(1.4, 2.4, zoom); }
function det() { return zoom >= 2 ? 1 : zoom >= 1.4 ? 0.7 : 0.45; }     // particle detail by zoom
function addNum(x, y, v, col) {
  numEma = numEma ? numEma + (v - numEma) * 0.08 : v;
  const big = v >= numEma * 3 && v > 0;
  if (zoom < 1.5 && !big) return;
  const n = nums[nCur]; nCur = (nCur + 1) % MAXN;
  n.t = 0; n.life = 0.9; n.x = x + (rnd() - 0.5) * 6 * px1; n.y = y; n.txt = fmt(v); n.col = col;
  n.sz = (big ? 13 : 11) + Math.min(5, Math.max(0, Math.log10(Math.max(1, v)) - 1));
}
function worldToScreen(x, y) {
  const c = Math.cos(shR), sn = Math.sin(shR), dx = (x - camX) * K, dy = (y - camY) * K;
  return { x: cx + shX + dx * c - dy * sn, y: cy + shY + dx * sn + dy * c };
}
function screenToWorld(sx, sy) { return { x: camX + (sx - cx) / K, y: camY + (sy - cy) / K }; }

/* ---------- events ---------- */
function onEvent(e, s) {
  const dd = det();
  if (e.k === 'efire' || e.k === 'shieldhit' || e.k === 'ehit' || e.k === 'eshotdown') { onBattleEvent(e, s); return; }
  if (e.k === 'jam' || e.k === 'jamcharge' || e.k === 'phase' || e.k === 'split' || e.k === 'repair') { onE2Event(e, s); return; }
  switch (e.k) {
    case 'squad': {   // warp-in at the spawn edge
      if (typeof e.ang !== 'number') break;
      const R = 210, x = Math.cos(e.ang) * R, y = Math.sin(e.ang) * R, big = e.kind === 'heavy' || e.kind === 'carrier' || e.kind === 'boss';
      flash(x, y, big ? 16 : 10, 0.45, '#ff9a8a', 6, 0.7);
      break;
    }
    case 'assault': {   // a staged squad goes in: a red pulse on the band, toward the planet
      if (typeof e.ang !== 'number') break;
      assaults.push({ a: e.ang, t: 0 });   // drawn by drawStaging: an arc, never a circle (circles read as the player's own targeting)
      break;
    }
    case 'kill': {
      const col = ACC[e.type] || '#fff', sz = e.size || 6;
      ghostFrom(e);
      if (IMG.fireball && (e.type === 'super' || e.type === 'boss')) {
        const big = e.type === 'super', R = big ? 34 : 20;
        explode(e.x, e.y, R, big ? 110 : 70, { big: true, n: big ? 4 : 3, sparks: big ? 40 : 28, debris: big ? 26 : 16, spk: big ? '#ff9a8a' : '#ffd890' });
        for (let i = 0; i < (big ? 5 : 3); i++) {
          const a = rnd() * TAU, d = R * (0.6 + rnd() * 0.8);
          fireball(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, R * (1.1 + rnd() * 0.6), 0.8 + rnd() * 0.4, big ? 50 : 32, 0.15 + i * 0.12 + rnd() * 0.1, 0.9);
        }
        flash(e.x, e.y, R * 4, big ? 1.2 : 0.9, big ? '#ffd9c8' : '#fff1cf', big ? 150 : 80, 0.8);
        flash(e.x, e.y, R * 2, 0.6, big ? ACC.super : GOLD, big ? 70 : 40, 0.9);
        ring(e.x, e.y, 6, big ? 190 : 110, big ? 1.3 : 0.9, '#ffe6d8', 3, false, 0, big ? 120 : 75, true);
        ring(e.x, e.y, 6, big ? 120 : 70, 1.0, big ? ACC.super : GOLD, 1.5, false, 0.1, big ? 80 : 48);
        if (big) { addTrauma(1.0); screenFlash = 0.45; screenFlashCol = '#ffe8dc'; slowBeat(0.8, 0.3); }
        else { addTrauma(0.62); screenFlash = 0.22; screenFlashCol = '#fff3d6'; slowBeat(0.4, 0.3); }
      } else if (IMG.fireball) {
        explode(e.x, e.y, sz * 0.75, 6 + sz * 0.6, { spk: col });
        flash(e.x, e.y, sz * 1.2, 0.22, col, 3 + sz * 0.2, 0.5);
        if (sz >= 11) addTrauma(0.2, 0.35);
      } else if (e.type === 'super') {
        flash(e.x, e.y, 150, 1.4, '#ffd9c8', 150, 1);
        flash(e.x, e.y, 70, 0.9, ACC.super, 70, 1);
        ring(e.x, e.y, 6, 190, 1.3, '#ffe6d8', 3, false, 0, 120);
        ring(e.x, e.y, 6, 130, 1.0, ACC.super, 2, false, 0.1, 80);
        ring(e.x, e.y, 6, 90, 0.8, GOLD, 1.5, false, 0.25, 55);
        ring(e.x, e.y, 4, 70, 0.7, '#ffffff', 1, true, 0, 40);
        burst(e.x, e.y, 60, 240, 1.5, 1.6, ACC.super, 1, 1.4);
        burst(e.x, e.y, 30, 180, 1.3, 1.4, GOLD, 0, 1.4);
        burst(e.x, e.y, 30, 120, 1.8, 2.4, TRIM, 2, 1.1);
        addTrauma(1.0); screenFlash = 0.45; screenFlashCol = '#ffe8dc';
        slowBeat(0.8, 0.3);
      } else if (e.type === 'boss') {
        flash(e.x, e.y, 80, 1.0, '#fff1cf', 80, 1);
        flash(e.x, e.y, 36, 0.6, GOLD, 40, 1);
        ring(e.x, e.y, 4, 110, 0.9, '#fff3d6', 2.5, false, 0, 75);
        ring(e.x, e.y, 4, 70, 0.7, GOLD, 1.5, false, 0.1, 48);
        ring(e.x, e.y, 3, 40, 0.5, '#ffffff', 1, true, 0, 26);
        burst(e.x, e.y, 36, 190, 1.1, 1.4, GOLD, 1, 1.6);
        burst(e.x, e.y, 16, 130, 1.0, 1.2, '#ffffff', 0, 1.6);
        burst(e.x, e.y, 16, 100, 1.4, 1.8, TRIM, 2, 1.3);
        addTrauma(0.62); screenFlash = 0.22; screenFlashCol = '#fff3d6'; slowBeat(0.4, 0.3);
      } else {
        flash(e.x, e.y, sz * 1.8, 0.34 + sz * 0.012, col, 5 + sz * 0.35, 0.95);
        flash(e.x, e.y, sz * 0.7, 0.16, '#ffffff', 2.2 + sz * 0.1, 0.9);
        ring(e.x, e.y, sz * 0.2, sz * 1.5, 0.32, col, 1, false, 0, 6 + sz * 0.3);
        const n = Math.round(Math.min(14, 3 + sz * 0.7) * dd);
        burst(e.x, e.y, n, 40 + sz * 6, 0.5, 0.7 + sz * 0.05, col, 1, 3);
        if (dd >= 0.7) burst(e.x, e.y, Math.max(1, Math.round(n / 3)), 30 + sz * 4, 0.9, 0.6 + sz * 0.08, TRIM, 2, 2);
        if (sz >= 10 && dd >= 0.7) burst(e.x, e.y, 3, 10, 1.2, sz * 0.25, '#262a31', 3, 1);
        if (sz >= 11) addTrauma(0.2, 0.35);
      }
      break;
    }
    case 'w2boom': w2Boom(e); break;
    // EMP (strike.js): the pulse itself is drawn by ui_inrun.js; here a jolt as it leaves and a cyan spark on each enemy it fries
    case 'emp': addTrauma(0.62); slowBeat(0.22, 0.25); flash(0, 0, P * 1.9, 0.4, '#9fe8ff', 0, 0.6); break;
    case 'overrun': {   // the planet falls: one blow, then every zone goes up in turn while the clock crawls (ui.js holds the card back)
      addTrauma(1); slowBeat(1.2, 0.35); screenFlash = 0.4; screenFlashCol = '#ffd9b8';
      const a0 = rnd() * TAU, big = !!IMG.fireball;
      if (big) explode(0, 0, 26, 90, { big: true, n: 3, sparks: 40, debris: 26 });
      for (let i = 0; i < NZ; i++) { const a = a0 + i * TAU / NZ, r = P * (0.45 + 0.5 * rnd());
        if (big) fireball(Math.cos(a) * r, Math.sin(a) * r, 26 + rnd() * 16, 0.9, 40, 0.05 + i * 0.06, 1); }
      flash(0, 0, P * 2.6, 1, '#ffb27a', 0, 0.45);
      ring(0, 0, P * 0.6, P * 3.4, 1, '#ffd9b8', 3, false, 0.05, 0, true);
      burst(0, 0, 40, 150, 1.2, 1.4, '#ff9a5a', 1, 1.2);
      break;
    }
    case 'empzap': { const sz = e.size || 6; flash(e.x, e.y, sz * 1.4, 0.22, '#9fe8ff', 3 + sz * 0.25, 0.75);
      if (dd >= 0.7) burst(e.x, e.y, 3, 30 + sz * 3, 0.3, 0.5, '#bff2ff', 1, 3); break; }
    case 'blast': {
      const col = e.src === 'chain' ? '#ffb45a' : e.src === 'railgun' ? '#cfe6ff' : e.src === 'station' ? powCol(s.levels.station) : powCol(s.levels.mortar);
      if (IMG.fireball && (e.src === 'mortar' || e.src === 'chain' || e.big || !e.src)) {
        explode(e.x, e.y, nn(e.r) * 0.55, e.big ? 18 : 8, { big: !!e.big && e.r > 30, sparks: e.big ? 14 : 3, debris: 0 });
        if (col !== '#ffb45a') flash(e.x, e.y, e.r * 0.6, 0.2, col, 4, 0.35);
        if (e.big) addTrauma(0.12, 0.3);
        break;
      }
      flash(e.x, e.y, e.r * 0.9, e.big ? 0.4 : 0.26, col, e.big ? 10 : 4, e.big ? 0.9 : 0.55);
      ring(e.x, e.y, e.r * 0.25, e.r, e.big ? 0.45 : 0.3, col, e.big ? 1.6 : 1, false, 0, e.big ? 12 : 5);
      burst(e.x, e.y, Math.round((e.big ? 14 : 4) * dd), e.r * 4, 0.35, 0.8, col, 1, 4);
      if (e.big) addTrauma(0.12, 0.3);
      break;
    }
    case 'zone': {
      if (e.z >= 0 && e.amt > 0) hitAdd(e.z, e.amt);
      if (e.z >= 0 && e.z < 16) zoneFlash[e.z] = Math.min(1, zoneFlash[e.z] + Math.max(0.05, Math.min(1, e.amt / 15)));
      if (e.amt >= 4) addTrauma(0.3 * Math.min(1, 0.25 + e.amt / 25), 0.5);
      if (e.dead) {
        const c = zoneCenter(e.z);
        if (IMG.fireball) { explode(c.x, c.y, 16, 50, { big: true, n: 3 }); planetDirty = true; }
        flash(c.x, c.y, 40, 0.8, '#ff7a2a', 30, 1);
        burst(c.x, c.y, 24, 110, 0.9, 1.2, '#ff8a3a', 1, 2);
        burst(c.x, c.y, 10, 30, 1.8, 3, '#22252b', 3, 1);
        ring(c.x, c.y, 4, 46, 0.7, '#ff6a3a', 2, false, 0, 30);
        addTrauma(0.6);
      }
      break;
    }
    case 'impact': {
      const col = ACC[e.type] || '#ff6a3a', big = e.type !== 'mite';
      const bd = D.bots[e.type] || (D.enemies2 && D.enemies2.bots && D.enemies2.bots[e.type]), bn = bd ? String(bd.name || e.type).toUpperCase() : '';
      if (!e.sh && bd && bd.leak >= 40) {   // Warden / Bulwark / Splitter hits on the ground: shown here with their name, not again as zone damage
        const lb = '\u2212' + bd.leak + ' ' + bn;
        ramNum(e.x, e.y, bd.leak, lb); API.alert = { k: 'hit', text: lb, at: nowMs() };
        hitTake(bd.leak); }
      else if (!e.sh && bn) { hit.src[bn] = (hit.src[bn] || 0) + (bd.leak || 1); hit.cnt[bn] = (hit.cnt[bn] || 0) + 1; }   // small rams (Mites, Splinters) name the summed number too
      if (IMG.fireball) explode(e.x, e.y, big ? 7 : 3, big ? 22 : 10, { smoke: big, spk: col });
      flash(e.x, e.y, big ? 30 : 10, 0.4, col, big ? 18 : 8, 1);
      burst(e.x, e.y, Math.round(10 * dd), 90, 0.55, 1, col, 1, 3);
      burst(e.x, e.y, Math.round(5 * dd), 50, 0.6, 1, '#ffd27a', 0, 3);
      ring(e.x, e.y, 2, big ? 34 : 12, 0.35, col, 1.2, false, 0, big ? 22 : 8);
      break;
    }
    case 'fire':
      if (W2ART[e.wp]) { w2Fire(e, s); break; }
      if (e.wp === 'railgun') railRecoil = 1;
      break;
    case 'mount': if (e.id !== undefined) riseIds.add(e.id); break;
    case 'rhit':
      addNum(e.x, e.y, e.v, powCol(s.levels.railgun));
      flash(e.x, e.y, 6, 0.18, powCol(s.levels.railgun), 4, 0.9);
      burst(e.x, e.y, Math.round(5 * dd), 110, 0.3, 0.7, powCol(s.levels.railgun), 1, 4);
      break;
    case 'upgrade': {
      let x = 0, y = 0, r0 = P, r1 = P + 12;
      if (e.wp === 'station' && Sim) { const p = Sim.stationPos(s, 0); x = p.x; y = p.y; r0 = 3; r1 = e.tier ? 34 : 14; }
      else if (e.wp === 'railgun') { x = Math.cos(railAng) * P; y = Math.sin(railAng) * P; r0 = 2; r1 = e.tier ? 34 : 12; }
      else {
        // a purchase lands on the gun itself: a gold pulse and sparks at each of its mounts (the camera is already on it)
        const ms = (s.mounts || []).filter(m => m.wp === e.wp), ML = (D.mounts && D.mounts[e.wp]) || (D.mounts2 && D.mounts2[e.wp]) || [];
        // a level that builds another gun gets the deploy intro instead: its pulse would hang, frozen thick, in the intro's slow motion
        if (ms.length && ML.indexOf(e.L) < 0) {
          const cu = powCol(e.L);
          for (const m of ms) { const mx = Math.cos(m.ang) * P, my = Math.sin(m.ang) * P;
            ring(mx, my, 2, e.tier ? 34 : 15, e.tier ? 0.8 : 0.45, GOLD, e.tier ? 2.2 : 1.6, false, 0, e.tier ? 24 : 12);
            flash(mx, my, e.tier ? 18 : 9, e.tier ? 0.5 : 0.28, '#fff0c8', e.tier ? 16 : 8, 0.85);
            burst(mx, my, e.tier ? 18 : 6, 70, 0.45, 0.8, cu, 1, 3); }
          if (e.tier) { flash(0, 0, P * 1.3, 0.5, cu, 0, 0.35); addTrauma(0.12); }
          break;
        }
        r1 = e.tier ? P + 34 : P + 10;
      }
      const col = powCol(e.L);
      ring(x, y, r0, r1, e.tier ? 0.8 : 0.4, col, e.tier ? 2 : 1, false, 0, e.tier ? 24 : 10);
      if (e.tier) { flash(x, y, 24, 0.6, col, 20, 0.8); burst(x, y, 26, 120, 0.9, 1.2, col, 1, 2); addTrauma(0.1); }
      break;
    }
    case 'wave': if (e.superBoss) dangerT = 2.0; waveT = 1; ring(0, 0, SPAWN + 6, SPAWN - 26, 1.1, e.superBoss ? ACC.super : '#ff9a8a', 1.2, false, 0, 0); break;
    case 'clear': {
      // reach past the farthest visible corner so the ring sweeps the whole screen at any zoom
      let far = P * 3.6;
      for (const [sx, sy] of [[0, 0], [cssW, 0], [0, cssH], [cssW, cssH]]) { const w = screenToWorld(sx, sy); far = Math.max(far, Math.hypot(w.x, w.y) + 20 * px1); }
      ring(0, 0, P, far, 1.25, '#fff0cc', 2, false, 0, 0);
      ring(0, 0, P, far * 0.85, 1.4, '#fff0cc', 6, false, 0.06, 0);
      flash(0, 0, P * 1.6, 0.9, '#fff0cc', 0, 0.45);
      if (e.perfect) { ring(0, 0, P, far * 0.9, 1.3, GOLD, 2.5, false, 0.15, 0); ring(0, 0, P, far * 0.7, 1.1, '#fff3d6', 1, false, 0.3, 0); }
      break;
    }
    case 'boss': {
      let bx = 0, by = 0, found = false;
      for (const b of s.bots) if (b.type === e.type) { bx = b.x; by = b.y; found = true; }
      if (found) {
        const big = e.type === 'super', col = big ? ACC.super : GOLD;
        ring(bx, by, big ? 110 : 70, 3, 0.7, col, 1.5, false, 0, 0);
        flash(bx, by, big ? 60 : 36, 0.7, col, big ? 50 : 30, 0.9);
        ring(bx, by, 3, big ? 80 : 50, 0.5, '#ffffff', 1, true, 0.55, 20);
        burst(bx, by, big ? 28 : 14, 110, 0.8, 1.2, col, 1, 2);
      }
      addTrauma(e.type === 'super' ? 0.35 : 0.12);
      if (e.type === 'super') dangerT = Math.max(dangerT, 1.5);
      break;
    }
    case 'bomb': {
      const l = Math.hypot(e.x, e.y) || 1;
      const b = bolts[bCur]; bCur = (bCur + 1) % MAXB;
      const onShell = !!(s.shield && s.shield.hp > 0 && s.shield.max > 0), br = onShell ? shieldR(s) : P;    // the shield takes bombs first
      b.x1 = e.x; b.y1 = e.y; b.x2 = e.x / l * br; b.y2 = e.y / l * br; b.t = 0; b.T = 0.28 * (l - br) / Math.max(1, l - P); b.hit = false; b.shell = onShell;
      flash(e.x, e.y, 20, 0.3, ACC.super, 12, 0.9);
      break;
    }
    case 'hivelaunch': {
      let best = null, bd = 1e18;
      for (const b of s.bots) if (b.type === e.type) { const d = (b.x - e.x) ** 2 + (b.y - e.y) ** 2; if (d < bd) { bd = d; best = b; } }
      if (best) getFx(best).pulse = 1;
      flash(e.x, e.y, 8, 0.3, ACC.hive, 5, 0.8);
      break;
    }
    case 'launch': ring(e.x, e.y, 1, 8, 0.3, powCol(s.levels.station), 1, false, 0, 6); break;
    case 'dronedie':
      flash(e.x, e.y, 8, 0.3, powCol(s.levels.station), 6, 1);
      burst(e.x, e.y, Math.round(10 * dd), 80, 0.45, 0.8, powCol(s.levels.station), 1, 3);
      break;
    case 'orbital': {
      const st = strikes[sCur]; sCur = (sCur + 1) % MAXS; st.t = 0.35; st.x = e.x; st.y = e.y;
      flash(e.x, e.y, 26, 0.5, '#bfe2ff', 14, 1);
      break;
    }
    case 'sun': ring(0, 0, P, P + 30, 0.5, '#ffe9a0', 2, false, 0, 0); addTrauma(0.12); break;
    case 'reserve': ring(0, 0, P, P * 2.4, 1.0, GOLD, 1.5, false, 0, 0); break;
  }
}

/* ---------- update effects ---------- */
function updateFx(dt) {
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i]; if (p.life <= 0) continue;
    p.life -= dt; const k = Math.max(0, 1 - p.drag * dt);
    p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.kind === 3) p.sz += dt * 4;
  }
  for (let i = 0; i < MAXR; i++) { const r = rings[i]; if (r.t < r.T) { if (r.delay > 0) r.delay -= dt; else r.t += dt; } }
  for (let i = 0; i < MAXF; i++) if (flashes[i].t < flashes[i].T) flashes[i].t += dt;
  for (let i = 0; i < MAXN; i++) if (nums[i].t < 1) nums[i].t += dt / (nums[i].life || 0.9);
  for (let i = 0; i < MAXS; i++) if (strikes[i].t > 0) strikes[i].t -= dt;
  for (let i = 0; i < MAXB; i++) {
    const b = bolts[i]; if (b.t >= b.T) continue;
    b.t += dt;
    if (b.t >= b.T && !b.hit) {
      b.hit = true;
      if (b.shell) { flash(b.x2, b.y2, 10, 0.3, SHC, 12, 0.9, true); ring(b.x2, b.y2, 2, 16, 0.35, SHC_HI, 1.2, false, 0, 10); addTrauma(0.15); continue; }
      if (IMG.fireball) explode(b.x2, b.y2, 9, 26, { spk: '#ff8a90' });
      flash(b.x2, b.y2, 22, 0.5, ACC.super, 16, 1);
      burst(b.x2, b.y2, 16, 120, 0.6, 1, ACC.super, 1, 3);
      ring(b.x2, b.y2, 3, 26, 0.4, ACC.super, 1.5, false, 0, 16);
      addTrauma(0.22);
    }
  }
  for (let i = 0; i < NZ; i++) zoneFlash[i] = Math.max(0, zoneFlash[i] - dt * 3);
  railRecoil = Math.max(0, railRecoil - dt * 6);
  dangerT = Math.max(0, dangerT - dt);
  waveT = Math.max(0, waveT - dt / 1.6);
  screenFlash = Math.max(0, screenFlash - dt * 2.2);
}

/* ---------- background ---------- */
function tileLayer(A, par, tileCss, alpha) {
  // tiled star layer; parallax `par` of the world motion
  const ox = -camX * K * par + shX * 0.5, oy = -camY * K * par + shY * 0.5;
  let x0 = ox % tileCss; if (x0 > 0) x0 -= tileCss;
  let y0 = oy % tileCss; if (y0 > 0) y0 -= tileCss;
  ctx.globalAlpha = alpha;
  const L = level(A, tileCss * dpr);
  for (let y = y0; y < cssH; y += tileCss) for (let x = x0; x < cssW; x += tileCss) ctx.drawImage(L.c, x, y, tileCss + 0.5, tileCss + 0.5);
  ctx.globalAlpha = 1;
}
// the sky (space, two star layers, the arena's halo) only changes when the camera moves. Once it has held still for a frame the
// finished sky is kept and copied in one go, instead of blending four full screens again 60 times a second.
let bgKey = '', bgHold = null, bgHeld = false;
function drawSky() {
  const key = camX + '|' + camY + '|' + zoom + '|' + shX + '|' + shY + '|' + shR;
  const still = key === bgKey && !!IMG.bg && !!IMG.starsFar && !!IMG.starsNear;
  if (!still) { bgKey = key; bgHeld = false; }
  if (still && bgHeld) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'copy'; ctx.drawImage(bgHold, 0, 0); ctx.globalCompositeOperation = 'source-over'; setWorld(); return; }
  drawBackground(); setWorld(); drawHalo();
  if (!still) return;
  if (!bgHold) bgHold = makeCanvas(canvas.width, canvas.height);
  const g = bgHold && bgHold.getContext('2d'); if (!g) return;
  if (bgHold.width !== canvas.width) bgHold.width = canvas.width;
  if (bgHold.height !== canvas.height) bgHold.height = canvas.height;
  g.globalCompositeOperation = 'copy'; g.drawImage(canvas, 0, 0); bgHeld = true;
}
function drawBackground() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  const B = IMG.bg;
  ctx.fillStyle = SPACE; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (B) {
    // cover the screen with ~16% margin, drift 3% of world motion
    const S = Math.max(cssW, cssH) * 1.16 * (1 + 0.03 * (zoom - 1)), m = (S - Math.max(cssW, cssH)) / 2;
    let ox = -camX * scale * 0.05 * Math.sqrt(zoom) + shX * 0.15, oy = -camY * scale * 0.05 * Math.sqrt(zoom) + shY * 0.15;
    ox = Math.max(-m, Math.min(m, ox)); oy = Math.max(-m, Math.min(m, oy));
    drawImg(B, cssW / 2 - S / 2 + ox, cy - S / 2 + oy, S, S);
  } else if (bgCan) {
    const mx = (bgW - cssW) / 2, my = (bgH - cssH) / 2;
    const sc = 1 + 0.035 * (zoom - 1);
    let ox = -camX * scale * 0.06 * Math.sqrt(zoom) + shX * 0.15, oy = -camY * scale * 0.06 * Math.sqrt(zoom) + shY * 0.15;
    ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy));
    const w = bgW * sc, h = bgH * sc;
    ctx.drawImage(bgCan, cssW / 2 - w / 2 + ox, cssH / 2 - h / 2 + oy, w, h);
  }
  const tile = 1024 / Math.min(2, Math.max(1, reqDpr)) * (1 + 0.04 * (zoom - 1));
  if (IMG.starsFar) tileLayer(IMG.starsFar, 0.06 / Math.sqrt(zoom), tile, 0.9);
  if (IMG.starsNear) { tileLayer(IMG.starsNear, 0.16 / Math.sqrt(zoom), tile * 1.3, 0.95 - 0.5 * glance()); return; }   // quieter in battle: a bright star is the size of a shot
  // procedural near layer: brighter stars, parallax 18%, wraps
  const S = Math.max(cssW, cssH) * 1.2;
  const ox2 = -camX * scale * zoom * 0.18 + shX * 0.4, oy2 = -camY * scale * zoom * 0.18 + shY * 0.4;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < NNEAR; i++) {
    let x = (starNear[i * 4] * S + ox2) % S; if (x < 0) x += S;
    let y = (starNear[i * 4 + 1] * S + oy2) % S; if (y < 0) y += S;
    if (x > cssW || y > cssH) continue;
    const b = starNear[i * 4 + 3];
    ctx.globalAlpha = b * (0.55 + 0.3 * Math.sin(time * 1.3 + starNear[i * 4 + 2]));
    const z = b > 0.85 ? 1.5 : 1;
    ctx.fillRect(x - z / 2, y - z / 2, z, z);
  }
  ctx.globalAlpha = 1;
}
function setWorld() {
  const k = dpr * K, c = Math.cos(shR), sn = Math.sin(shR);
  const tx = cx + shX - (c * camX - sn * camY) * K, ty = cy + shY - (sn * camX + c * camY) * K;
  wmA = k * c; wmB = k * sn; wmC = -k * sn; wmD = k * c; wmE = tx * dpr; wmF = ty * dpr;
  ctx.setTransform(wmA, wmB, wmC, wmD, wmE, wmF);
}

/* ---------- planet ---------- */
function drawHalo() {
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = gHalo; ctx.globalAlpha = 1; circle(0, 0, SPAWN * 1.15); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}
function drawArena() {
  ctx.lineWidth = px1;
  ctx.strokeStyle = 'rgba(150,180,230,' + (0.07 + 0.22 * waveT * waveT).toFixed(3) + ')'; circle(0, 0, SPAWN); ctx.stroke();
  // spawn-edge ticks, very faint
  ctx.beginPath();
  for (let i = 0; i < 72; i++) { const a = i * TAU / 72, l = i % 6 ? 2 : 5; ctx.moveTo(Math.cos(a) * SPAWN, Math.sin(a) * SPAWN); ctx.lineTo(Math.cos(a) * (SPAWN - l), Math.sin(a) * (SPAWN - l)); }
  ctx.strokeStyle = 'rgba(150,180,230,0.08)'; ctx.stroke();
  ctx.strokeStyle = 'rgba(120,190,255,0.10)';
  ctx.setLineDash([2 * px1 + 1, 5 * px1 + 3]); ctx.lineDashOffset = -time * 4;
  circle(0, 0, ORB); ctx.stroke();
  ctx.setLineDash([]);
}
function rebuildPlanet(s) {
  const zones = s.zones;
  let key = '';
  for (let z = 0; z < NZ; z++) { const f = (zones[z] || 0) / ZHP; key += f <= 0 ? 'x' : String(Math.min(9, Math.floor(clamp01(f) * 10))); }
  // spin: repaint the turned land at most SPIN_HZ times a second (the GPU pass and copies are the costly part on a phone);
  // between repaints drawPlanetImg turns the last picture the rest of the way, a fraction of a degree, so it moves every frame
  const SP = root.SDSpin, CLs = IMG.clouds, step = Math.max(0.0008, 0.5 / Math.max(1, P * K * dpr));
  const due = !(time - spinAt < 1 / SPIN_HZ) || planetDirty || !planetCan;
  let spun = null;
  if (SP && SP.ok() && IMG.albedo && IMG.pmaps && CLs && IMG.planet) {
    spinG = (SPIN_G0 + ZR) % TAU; spinC = (SPIN_G0 + ZR * (1 + SPIN_CX)) % TAU;   // clockwise on screen (Bridger 2026-12-15)
    if (due && !(Math.abs(angD(spinDrawnG, spinG)) < step)) {
      spun = SP.render({ base: IMG.planet.img, alb: IMG.albedo.img, maps: IMG.pmaps.img, cloud: CLs.img }, spinG, spinC, Math.min(1024, IMG.planet.w));
      if (spun) { spinDrawnG = spinG; spinCan = spun.clouds; cloudLv = liveAsset(cloudLv, spinCan); } else spinCan = null;
    }
  } else spinCan = null;
  const zrMoved = due && !(Math.abs(angD(zrDrawn, ZR)) < step);   // no WebGL: the land holds still, but craters and lights still ride the turn
  if (key === planetKey && !planetDirty && !spun && !zrMoved) return;
  zrDrawn = ZR; spinAt = time;
  const deadOld = planetKey.replace(/[^x]/g, '').length, deadNew = key.replace(/[^x]/g, '').length;
  const baseChanged = planetDirty || deadOld !== deadNew || !planetCan || !!spun || (zrMoved && deadNew > 0);
  planetKey = key; planetDirty = false;
  const PB = IMG.planet, LI = IMG.lights, CR = IMG.crater;
  if (PB && baseChanged) {
    const S = Math.min(1024, PB.w);
    if (!planetCan || planetCan.width !== S) planetCan = makeCanvas(S, S);
    const g = planetCan && planetCan.getContext('2d');
    if (g) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.clearRect(0, 0, S, S); g.drawImage(spun ? spun.surf : PB.img, 0, 0, S, S); planetLv = liveAsset(planetLv, planetCan);
      if (CR) {
        const k = S / PB.w, disc = (PB.d.disc || PB.w * 0.49) * k;
        g.save(); g.beginPath(); g.arc(S / 2, S / 2, disc, 0, TAU); g.clip();
        g.globalCompositeOperation = 'source-atop';
        for (let z = 0; z < NZ; z++) {
          if (key[z] !== 'x') continue;
          const a = (z + 0.5) * TAU / NZ + ZR;
          for (const [da, rr, sz] of [[0, 0.8, 0.62], [-0.22, 0.9, 0.36], [0.24, 0.88, 0.3]]) {
            const aa = a + da * TAU / NZ, d = disc * rr, w = disc * sz;
            g.save(); g.translate(S / 2 + Math.cos(aa) * d, S / 2 + Math.sin(aa) * d); g.rotate(aa + Math.PI / 2);
            g.globalAlpha = 0.95; g.drawImage(CR.img, -w / 2, -w / 2, w, w); g.restore();
          }
        }
        g.restore();
      }
    }
  }
  if (LI) {
    const S = 512;
    if (!lightsCan) lightsCan = makeCanvas(S, S);
    const g = lightsCan && lightsCan.getContext('2d');
    if (g) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.clearRect(0, 0, S, S);
      for (let z = 0; z < NZ; z++) {
        if (key[z] === 'x') continue;
        const f = (+key[z] + 1) / 10, a0 = z * TAU / NZ + ZR, a1 = (z + 1) * TAU / NZ + ZR;
        g.save(); g.beginPath(); g.moveTo(S / 2, S / 2); g.arc(S / 2, S / 2, S, a0 - 0.004, a1 + 0.004); g.closePath(); g.clip();
        g.globalAlpha = 0.12 + 0.88 * f * f;
        if (spinCan) { g.translate(S / 2, S / 2); g.rotate(spinDrawnG); g.drawImage(LI.img, -S / 2, -S / 2, S, S); } else g.drawImage(LI.img, 0, 0, S, S);
        g.restore();
      }
    }
  }
}
function drawPlanetImg(s) {
  rebuildPlanet(s);
  const PB = IMG.planet, ext = P * (PB.w / 2) / (PB.d.disc || PB.w * 0.49);
  // atmosphere in-scatter halo behind the disc
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = gAtmo; circle(0, 0, P * 1.24); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  const dr = spinCan ? angD(zrDrawn, ZR) : 0;   // the turn since the last repaint (land, craters, lights and clouds together)
  if (dr) { ctx.save(); ctx.rotate(dr); }
  if (planetCan) drawImg(planetLv, -ext, -ext, ext * 2, ext * 2);
  else drawImg(PB, -ext, -ext, ext * 2, ext * 2);
  if (lightsCan && IMG.lights) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.88 + 0.08 * Math.sin(time * 1.7) + 0.04 * Math.sin(time * 5.3);
    ctx.drawImage(lightsCan, -ext, -ext, ext * 2, ext * 2);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  const CL = IMG.clouds;
  if (CL && spinCan) {     // turned with the land, under the same fixed sunlight
    drawImg(cloudLv, -ext, -ext, ext * 2, ext * 2);
  } else if (CL) {
    ctx.save(); ctx.rotate(0.22 * Math.sin(time * 0.0045));      // slow drift; small swing keeps the baked sun lighting aligned
    drawImg(CL, -ext, -ext, ext * 2, ext * 2);
    ctx.restore();
  }
  if (dr) ctx.restore();
  // burning cities
  const FI = IMG.fire;
  ctx.globalCompositeOperation = 'lighter';
  for (let z = 0; z < NZ; z++) {
    if ((s.zones[z] || 0) > 0) continue;
    const a0 = z * TAU / NZ + ZR, a1 = (z + 1) * TAU / NZ + ZR;
    for (let j = 0; j < 4; j++) {
      const a = a0 + (a1 - a0) * (0.16 + 0.22 * j), d = P * (0.9 + 0.06 * ((j * 7) % 3) / 2);
      const x = Math.cos(a) * d, y = Math.sin(a) * d, fl = 0.75 + 0.25 * Math.sin(time * 9 + j * 5 + z);
      if (FI) {
        const w = Math.max(6, 9 * px1) * (0.8 + 0.25 * ((j + z) % 3));
        ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2);
        ctx.globalAlpha = 0.9; drawFrame(FI, (Math.floor(time * 14) + j * 5 + z * 3) % (FI.cols * FI.rows), -w / 2, -w * 0.85, w, w);
        ctx.restore();
      }
      glow(x, y, Math.max(4 * fl, 5 * px1), '#ff6a1a', 0.45 * fl);
    }
    ctx.globalAlpha = 1;
    if (rnd() < 0.05) { const a = a0 + (a1 - a0) * (0.2 + 0.6 * rnd()); spawnP(Math.cos(a) * (P + 2), Math.sin(a) * (P + 2), Math.cos(a) * 6, Math.sin(a) * 6, 1.8, 2, '#1d1f24', 3, 0.4); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  drawZoneUI(s);
}
function drawZoneUI(s) {
  const zones = s.zones;
  for (let z = 0; z < NZ; z++) {
    const f = clamp01((zones[z] || 0) / ZHP), a0 = z * TAU / NZ + ZR, a1 = (z + 1) * TAU / NZ + ZR;
    // zone integrity: thin segmented ring
    const R = P + 3 + 1.5 * px1, gap = 0.05;    // inside the shield shell (radius ~61), so the two read apart
    ctx.lineWidth = Math.max(px1 * 1.5, 0.7);
    ctx.strokeStyle = 'rgba(160,190,220,0.10)';
    ctx.beginPath(); ctx.arc(0, 0, R, a0 + gap, a1 - gap); ctx.stroke();
    if (f > 0) {
      ctx.strokeStyle = f > 0.6 ? '#62d9c4' : f > 0.3 ? '#e9b65c' : '#ff5d4a';
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(0, 0, R, a0 + gap, a0 + gap + (a1 - a0 - gap * 2) * f); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (zoneFlash[z] > 0) {
      const q = zoneFlash[z];
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = q * 0.5; ctx.strokeStyle = '#ff4a3a'; ctx.lineWidth = Math.max(6, 5 * px1);
      ctx.beginPath(); ctx.arc(0, 0, P + 1, a0 + 0.03, a1 - 0.03); ctx.stroke();
      ctx.globalAlpha = q * 0.8; ctx.strokeStyle = '#ffd2c4'; ctx.lineWidth = Math.max(1, 1.2 * px1);
      ctx.beginPath(); ctx.arc(0, 0, P + 1, a0 + 0.03, a1 - 0.03); ctx.stroke();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }
}
// the planet before its pictures are in: its night side, a dark disc under the atmosphere's rim, which then lights up
function drawPlanetDark(a) {
  if (a <= 0.003) return;
  ctx.globalAlpha = a;
  if (!IMG.planet) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gAtmo; circle(0, 0, P * 1.24); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
  ctx.fillStyle = '#04070d'; circle(0, 0, P + 0.4); ctx.fill();
  ctx.strokeStyle = gRim; ctx.lineWidth = Math.max(px1 * 1.2, 0.9); circle(0, 0, P - 0.3); ctx.stroke();
  ctx.globalAlpha = 1;
}
const PLANET_FADE = 0.7;
function drawPlanet(s) {
  if (!planetReady()) { drawPlanetDark(1); drawZoneUI(s); return; }
  if (IMG.planet) {
    drawPlanetImg(s);
    const f = (nowS() - planetShownAt) / PLANET_FADE;
    if (f < 1) drawPlanetDark(1 - f * f * (3 - 2 * f));
    return;
  }
  // atmosphere
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = gAtmo; circle(0, 0, P * 1.24); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  // body + slowly turning surface
  ctx.fillStyle = gBody; circle(0, 0, P); ctx.fill();
  if (surfCan) {
    ctx.save(); circle(0, 0, P); ctx.clip(); ctx.rotate(time * 0.012);
    ctx.globalAlpha = 0.9; ctx.drawImage(surfCan, -P, -P, P * 2, P * 2); ctx.globalAlpha = 1;
    ctx.restore();
  }
  // night side
  ctx.fillStyle = gTerm; circle(0, 0, P + 0.2); ctx.fill();
  // city lights: warm, strongest on the night side
  const zones = s.zones;
  ctx.globalCompositeOperation = 'lighter';
  for (let z = 0; z < NZ; z++) {
    const f = clamp01((zones[z] || 0) / ZHP); if (f <= 0) continue;
    const L = city[z].lights;
    ctx.fillStyle = f > 0.35 ? '#ffc879' : '#ff9a5a';
    for (let i = 0; i < L.length; i += 4) {
      if (L[i + 2] > f * 1.1) continue;
      const night = clamp01(0.25 - (L[i] * SUN_X + L[i + 1] * SUN_Y) / P * 1.4);
      const a = (0.18 + 0.8 * night) * (0.85 + 0.15 * Math.sin(time * 2.3 + i)) * (0.5 + 0.5 * f);
      const sz = Math.max(0.55 * px1, L[i + 3] * 0.9);
      ctx.globalAlpha = a; ctx.fillRect(L[i] - sz / 2, L[i + 1] - sz / 2, sz, sz);
    }
  }
  ctx.globalAlpha = 1;
  // rim light on the lit limb
  ctx.strokeStyle = gRim; ctx.lineWidth = Math.max(px1 * 1.2, 0.9); circle(0, 0, P - 0.3); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  // skyline spires along the limb and zone state
  for (let z = 0; z < NZ; z++) {
    const hp = zones[z] || 0, f = clamp01(hp / ZHP), a0 = z * TAU / NZ + ZR, a1 = (z + 1) * TAU / NZ + ZR;
    if (f > 0) {
      ctx.strokeStyle = '#0a0f16'; ctx.lineWidth = Math.max(px1, 1.1);
      const sp = city[z].spires; ctx.beginPath();
      for (let i = 0; i < sp.length; i += 2) { const a = sp[i], h = sp[i + 1] * (0.4 + 0.6 * f); ctx.moveTo(Math.cos(a) * (P - 0.5), Math.sin(a) * (P - 0.5)); ctx.lineTo(Math.cos(a) * (P + h), Math.sin(a) * (P + h)); }
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ff6b5a';
      for (let i = 0; i < sp.length; i += 2) {
        const a = sp[i], h = sp[i + 1] * (0.4 + 0.6 * f);
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 3 + i * 1.7 + z);
        const q = Math.max(0.5 * px1, 0.5); ctx.fillRect(Math.cos(a) * (P + h) - q / 2, Math.sin(a) * (P + h) - q / 2, q, q);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } else {
      // scorched scar with embers
      ctx.strokeStyle = 'rgba(8,5,4,0.85)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, P - 2.5, a0 + 0.05, a1 - 0.05); ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      for (let j = 0; j < 4; j++) {
        const a = a0 + (a1 - a0) * (0.18 + 0.21 * j), fl = 0.65 + 0.35 * Math.sin(time * 11 + j * 5 + z) * Math.sin(time * 4.3 + j);
        glow(Math.cos(a) * (P - 1), Math.sin(a) * (P - 1), Math.max(3.5 * fl, 4 * px1), '#ff6a1a', 0.55 * fl);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (rnd() < 0.05) { const a = a0 + (a1 - a0) * (0.2 + 0.6 * rnd()); spawnP(Math.cos(a) * (P + 2), Math.sin(a) * (P + 2), Math.cos(a) * 6, Math.sin(a) * 6, 1.8, 2, '#1d1f24', 3, 0.4); }
      if (rnd() < 0.06) { const a = a0 + (a1 - a0) * (0.2 + 0.6 * rnd()); spawnP(Math.cos(a) * (P + 1), Math.sin(a) * (P + 1), Math.cos(a) * 14 + (rnd() - 0.5) * 8, Math.sin(a) * 14 + (rnd() - 0.5) * 8, 0.8, 0.6, '#ffa040', 0, 1); }
    }
  }
  drawZoneUI(s);
}

/* ---------- emplacements (s.mounts, built into the planet rim) ---------- */
function railCharge(s) { return Sim && Sim.has && Sim.has(s.meta, 'railgun', 'overcharge') ? 1.5 : D.weapons.railgun.charge; }
const MST = new Map();            // mount id -> drawn state
const riseIds = new Set();        // ids announced by {k:'mount'} events, waiting to rise
const tgtMount = new Map();       // rail target bot -> drawn mount state (aim lines)
const shellBest = new Map();      // mount id -> its newest shell this frame
const kickedShells = new WeakSet(), kickedBeams = new WeakSet();
let mstRun = null, shadowCan;
const GLIDE_T = 0.8, RISE_T = 1.2, SINK = 4, BASE_SPAN = 11;
const FALLBACK_MOUNTS = [{ id: -1, wp: 'railgun', ang: -Math.PI / 2, born: 0 }, { id: -2, wp: 'mortar', ang: Math.PI * 0.75, born: 0 }];
const SUN2X = -0.55 / Math.hypot(0.55, 0.65), SUN2Y = -0.65 / Math.hypot(0.55, 0.65);
function easeIO(u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
function angD(a, b) { return ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; }
function smooth(e0, e1, v) { const t = clamp01((v - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
function shadowTex() {
  if (shadowCan !== undefined) return shadowCan;
  shadowCan = makeCanvas(64, 64);
  const g = shadowCan && shadowCan.getContext('2d');
  if (g) { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } else shadowCan = null;
  return shadowCan;
}
function mountList(s) { return s.mounts ? s.mounts : FALLBACK_MOUNTS; }   // an empty list is real: nothing built yet (the first Mortar)
function mountSt(id) { return MST.get(id) || null; }
function headLift(B) { const d = B && B.d; const v = d && (+d.head_r || +d.pivot || +d.head_offset); return v > 0 ? (v > 6 ? v / V2PX : v) : 1.2; }
// recoil: damped spring, semi-implicit Euler in fixed small steps (frame-rate independent); an impulse kicks the barrel back
const REC_W = 17, REC_Z = 0.58, REC_IMP = 33;      // peak ~1 at ~70 ms, ~8% forward overshoot, settled by ~0.35 s
function springKick(st, dt) {
  let left = Math.min(dt, 0.1);
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 120); left -= h;
    st.kv += (-REC_W * REC_W * st.kick - 2 * REC_Z * REC_W * st.kv) * h; st.kick += st.kv * h;
  }
  if (Math.abs(st.kick) < 1e-4 && Math.abs(st.kv) < 1e-3) st.kick = st.kv = 0;
}
// eased turn toward `want` with a hard max turn rate (rad/s), so aiming never snaps
function turnTo(st, want, ease, maxRate, dt) {
  let d = angD(st.aim, want) * (1 - Math.exp(-ease * dt));
  const lim = maxRate * dt; if (d > lim) d = lim; else if (d < -lim) d = -lim;
  st.aim += d;
}
function updateMounts(s, dt) {
  const first = s !== mstRun;
  if (first) { MST.clear(); mstRun = s; }
  const ms = mountList(s);
  const seen = new Set();
  for (const m of ms) {
    seen.add(m.id);
    let st = MST.get(m.id);
    if (!st) {
      const rise = riseIds.has(m.id) && !first;
      st = { id: m.id, wp: m.wp, ang: m.ang, from: m.ang, to: m.ang, g: 1, rise: rise ? 0 : 1, dust: !rise, aim: m.ang, kick: 0, kv: 0, prog: 0, mx: 0, my: 0, px: 0, py: 0, mzl: 3, tg: null,
        m, hit: 0, down: 0, wasDown: false, reboot: 0, spk: 0, pop: 0, idleT: rnd() * 0.3, idleA: m.ang };
      MST.set(m.id, st);
    }
    st.m = m;
    riseIds.delete(m.id);
    // from/to/gnd are ground angles (a re-layout glides along the ground); ang is on screen, riding the planet's turn
    const gA = isFinite(m.base) ? m.base : m.ang - ZR;
    if (st.gnd === undefined) { st.gnd = st.from = st.to = gA; st.zr = ZR; }
    const dz = angD(st.zr, ZR); st.zr = ZR; st.aim += dz; st.idleA += dz;   // the barrel turns with its base
    if (Math.abs(angD(st.to, gA)) > 1e-4) { st.from = st.gnd; st.to = gA; st.g = 0; }
    if (st.g < 1) { st.g = Math.min(1, st.g + dt / GLIDE_T); st.gnd = st.from + angD(st.from, st.to) * easeIO(st.g); } else st.gnd = st.to;
    st.ang = st.gnd + ZR;
    if (st.rise < 1) {
      const x = Math.cos(st.ang) * P, y = Math.sin(st.ang) * P, ux = Math.cos(st.ang), uy = Math.sin(st.ang);
      if (!st.dust) {
        st.dust = true;
        for (let j = 0; j < 4; j++) { const t = (j - 1.5) * 2.2, tx = -uy * t, ty = ux * t;
          smokePuff(x + tx, y + ty, 7 + 3 * rnd(), 1.6 + 0.5 * rnd(), 10, j * 0.08, ux * 5 + tx * 1.5, uy * 5 + ty * 1.5, 0.6); }
        burst(x, y, 10, 30, 0.8, 1.4, '#6a5d50', 3, 2);
      }
      st.rise = Math.min(1, st.rise + dt / RISE_T);
      if (rnd() < 1 - Math.exp(-30 * det() * dt)) spawnP(x + (rnd() - 0.5) * 6 * -uy, y + (rnd() - 0.5) * 6 * ux, ux * 20 + (rnd() - 0.5) * 20, uy * 20 + (rnd() - 0.5) * 20, 0.35, 0.6, rnd() < 0.5 ? '#ffd27a' : FR, 1, 4);
      if (st.rise >= 1) { flash(x + ux * 2, y + uy * 2, 6, 0.3, FR, 6, 0.8); ring(x, y, 1, 9, 0.35, FR, 1, false, 0, 8); }
    }
    springKick(st, dt);
    st.pop = Math.max(0, st.pop - dt / 0.22);
    // hit / offline state from the sim (guarded: older sims have neither field)
    const hitN = +m.hit > 0 ? 1 : 0, dn = +m.down > 0;
    st.hit = Math.max(hitN ? Math.min(1, +m.hit / 0.18 + 0.4) : 0, st.hit - dt / 0.25);
    st.down = dn ? Math.min(1, st.down + dt / 0.25) : Math.max(0, st.down - dt / 0.2);
    if (st.wasDown && !dn) { st.reboot = 1; const c = Math.cos(st.ang), sn = Math.sin(st.ang); ring(c * (P + 2), sn * (P + 2), 1, 7, 0.4, FR, 1, false, 0, 7); }
    st.wasDown = dn;
    st.reboot = Math.max(0, st.reboot - dt / 0.75);
  }
  for (const id of MST.keys()) if (!seen.has(id)) MST.delete(id);
  // mortar: the newest shell from each mount
  shellBest.clear();
  for (const sh of s.shells || []) if (sh.mount && !sh.nova && sh.sx !== undefined) { const o = shellBest.get(sh.mount); if (!o || sh.t < o.t) shellBest.set(sh.mount, sh); }
  // railgun: each target goes to the nearest railgun mount (drawn angle)
  tgtMount.clear();
  const R = s.rail || {};
  const prog = R.targets && R.targets.length ? clamp01(1 - R.cd / railCharge(s)) : 0;
  if (R.targets) for (const t of R.targets) {
    if (!t) continue;
    let best = t.railMount ? MST.get(t.railMount) : null;
    if (!best) { const a = Math.atan2(t.y, t.x); let bd = 9;
      for (const st of MST.values()) if (st.wp === 'railgun') { const d = Math.abs(angD(st.ang, a)); if (d < bd) { bd = d; best = st; } } }
    if (best) tgtMount.set(t, best);
  }
  for (const b of s.beams || []) if (b.mount && !b.arc && !kickedBeams.has(b)) {
    kickedBeams.add(b); const st = MST.get(b.mount);
    if (st) { st.kv += REC_IMP * 1.15; st.pop = 1; st.aim += angD(st.aim, Math.atan2(b.y2 - st.py, b.x2 - st.px)) * 0.5; muzzleFlash(st, powCol(s.levels.railgun), 1.25); }
    afterglow(b, powCol(b.L));
  }
  for (const st of MST.values()) {
    const out = st.ang;
    let want = out, ease = 3, maxR = 2.2;
    if (st.down > 0) {
      // offline: barrel sags toward its rest pose, no tracking
      want = out + 0.5 * Math.sin(st.id * 1.7); ease = 2; maxR = 1.2;
      if (st.wp === 'railgun') st.prog = 0;
    } else if (W2ART[st.wp]) {
      // weapons 4-7: the sim leaves where each gun points (m.tx, m.ty) and when it last fired (m.fireT)
      const m = st.m, fresh = m && m.tx !== undefined && s.t - (m.fireT || -9) < (st.wp === 'lance' ? 0.3 : 1.6);
      if (fresh) { want = Math.atan2(m.ty - st.py, m.tx - st.px); ease = st.wp === 'lance' ? 30 : 16; maxR = st.wp === 'lance' ? 20 : 9; } else { ease = 3; maxR = 2; }
      st.prog = 0;
    } else if (st.wp === 'mortar') {
      const sh = shellBest.get(st.id);
      if (sh) { want = Math.atan2(sh.ty - st.py, sh.tx - st.px); ease = 18; maxR = 11; }
      else {
        // idle: drift onto the nearest threat in front of the gun (re-picked a few times a second)
        st.idleT -= dt;
        if (st.idleT <= 0) {
          st.idleT = 0.25 + rnd() * 0.1;
          const ox = Math.cos(out) * P, oy = Math.sin(out) * P; let bd = 140 * 140, ba = null;
          for (const b of s.bots) { const dx = b.x - ox, dy = b.y - oy, d2 = dx * dx + dy * dy; if (d2 < bd && dx * Math.cos(out) + dy * Math.sin(out) > 0) { bd = d2; ba = Math.atan2(dy, dx); } }
          st.idleA = ba === null ? out : ba;
        }
        want = st.idleA; ease = 4; maxR = 3;
      }
      st.prog = 0;
    } else {
      st.tg = null;
      for (const [t, m] of tgtMount) if (m === st) { st.tg = t; break; }
      if (st.tg) { want = Math.atan2(st.tg.y - st.py, st.tg.x - st.px); ease = 14; maxR = 7; st.prog = prog; }
      else { st.prog = 0; if (st.kick > 0.05) { want = st.aim; } }
    }
    // never aim into the ground
    let rel = angD(out, isFinite(want) ? want : out); rel = Math.max(-1.35, Math.min(1.35, rel)); want = out + rel;
    turnTo(st, want, ease, maxR, dt);
    if (!isFinite(st.aim)) st.aim = out;
  }
  // legacy hooks (upgrade ring position)
  for (const st of MST.values()) if (st.wp === 'railgun') { railAng = st.ang; break; }
}
const MOUNT_BOOST = 1.35;   // Dec 11: a little larger so the guns read against the planet
function drawMounts(s, dt) {
  updateMounts(s, dt);
  if (!MST.size) return;
  const km = MOUNT_BOOST * Math.max(1, 6 / (BASE_SPAN * K));   // a touch larger than true size so the guns read; never below ~7 css px
  const sh = shadowTex();
  // 1) ground contact: soft dark shadow + faint warm light pool on the planet under each base
  for (const st of MST.values()) {
    const c = Math.cos(st.ang), sn = Math.sin(st.ang), u = easeIO(st.rise);
    if (!visible(c * P, sn * P, 14 * km)) continue;
    const day = smooth(-0.35, 0.6, c * SUN2X + sn * SUN2Y);
    if (sh) { place(c * (P - 1.4 * km), sn * (P - 1.4 * km), st.ang); ctx.globalAlpha = (0.45 + 0.25 * day) * (0.4 + 0.6 * u); ctx.drawImage(sh, -3 * km, -7.5 * km, 6 * km, 15 * km); }
    ctx.globalCompositeOperation = 'lighter';
    place(c * (P - 2.2 * km), sn * (P - 2.2 * km), st.ang); ctx.globalAlpha = (0.1 + 0.22 * (1 - day)) * u;
    const g = glowTex('#ffb860'); if (g) ctx.drawImage(g, -2.6 * km, -6 * km, 5.2 * km, 12 * km);
    ctx.globalCompositeOperation = 'source-over';
  }
  setWorld(); ctx.globalAlpha = 1;
  // 2) bases + heads
  for (const st of MST.values()) {
    const rail = st.wp === 'railgun';
    const AK = W2ART[st.wp], bk = AK ? 'v_base_' + st.wp : rail ? 'v_base_rail' : 'v_base_mortar', hk = AK ? 'v_head_' + st.wp : rail ? 'v_head_rail' : 'v_head_mortar';
    const B = IMG[bk], BG = IMG[bk + '_g'], Hd = IMG[hk], HG = IMG[hk + '_g'];
    const c = Math.cos(st.ang), sn = Math.sin(st.ang), u = easeIO(st.rise);
    const sink = (1 - u) * SINK * km, rr = P - sink;
    const mx = c * rr, my = sn * rr;
    const lift = headLift(B) * km, ac = Math.cos(st.aim), as = Math.sin(st.aim);
    const hw = (Hd ? Hd.fw / V2PX : rail ? 10 : 8) * km;
    const kb = st.kick * (rail ? 1.1 : 0.9) * km;
    st.px = mx + c * lift - ac * kb; st.py = my + sn * lift - as * kb;
    const mz = hw * (AK ? AK.mz : rail ? 0.46 : 0.41); st.mzl = mz; st.mx = st.px + ac * mz; st.my = st.py + as * mz;
    st.bx = mx; st.by = my; st.hw = hw;
    if (!visible(mx, my, 16 * km)) continue;
    const clip = u < 1;
    if (clip) { ctx.save(); ctx.beginPath(); ctx.arc(0, 0, P + 80, 0, TAU); ctx.arc(0, 0, P - 1.5 * km, 0, TAU, true); ctx.clip(); }
    // offline: lights dim to a faint ember; reboot: stepped flicker back to full
    const onl = mountOnline(st);
    const gl = (1.25 + 0.2 * Math.sin(time * 2.1 + st.id) + (1 - u) * 0.8) * onl + st.pop * 0.6;
    const SH = shadeTex(); if (SH && u > 0.3) { const sr = 15 * km; ctx.globalAlpha = 0.5 * u; ctx.drawImage(SH, mx - sr, my - sr, sr * 2, sr * 2); ctx.globalAlpha = 1; }
    if (B) sheetImg(B, BG, mx, my, st.ang, (B.fw / V2PX) * km, 1, gl);
    if (B && st.hit > 0.02) sheetWhite(B, mx, my, st.ang, (B.fw / V2PX) * km, 0.45 * st.hit);
    const ha = clamp01((u - 0.25) / 0.5);
    if (ha > 0) {
      const hg = (0.95 + 0.8 * st.prog + Math.max(0, st.kick)) * onl + st.pop * 0.5;
      if (Hd) {
        // sun-lit head, dimmed on the planet's night side like its base, emissives on top
        const night = 1 - smooth(-0.35, 0.6, c * SUN2X + sn * SUN2Y);
        const DK = night > 0.08 ? darkOf(Hd) : null;
        sheetImg(Hd, DK ? null : HG, st.px, st.py, st.aim, hw, ha, hg);
        const dk = Math.min(0.85, 0.42 * night + 0.45 * st.down);
        if (DK && dk > 0.02) { sheetImg(DK, null, st.px, st.py, st.aim, hw, ha * dk, 0); if (HG) sheetGlow(HG, st.px, st.py, st.aim, hw, ha * hg); }
        if (st.hit > 0.02) sheetWhite(Hd, st.px, st.py, st.aim, hw, 0.6 * st.hit * ha);
      }
      else if (IMG[rail ? 'rail' : 'mortar']) { ctx.globalAlpha = ha; unitImg(rail ? 'rail' : 'mortar', st.px, st.py, 3.4 * km, st.aim, ha, hg); ctx.globalAlpha = 1; }
      else drawHeadProc(st, rail, km, ha);
      if (!B) drawBaseProc(st, mx, my, km);
    }
    if (clip) ctx.restore();
  }
  // 3) shared air: thin atmosphere haze over the bases' outer edge, and emissive accents
  ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = FR; ctx.lineCap = 'round';
  const span = (BASE_SPAN * 0.5 / P) * km;
  for (const [w, rad, a] of [[0.6, 1.2, 0.05]]) {   // was a blue haze (0.16 + 0.11 alpha); now a faint gold edge
    ctx.beginPath();
    for (const st of MST.values()) { const rr = P + rad * km - (1 - easeIO(st.rise)) * SINK * km; ctx.moveTo(Math.cos(st.ang - span) * rr, Math.sin(st.ang - span) * rr); ctx.arc(0, 0, rr, st.ang - span, st.ang + span); }
    ctx.globalAlpha = a; ctx.lineWidth = Math.max(w * km, 1.1 * px1); ctx.stroke();
  }
  const rcol = powCol(s.levels.railgun);
  for (const st of MST.values()) {
    if (!visible(st.px, st.py, 20 * km)) continue;
    if (st.prog > 0) railCharge2(st, rcol, km);
    if (st.pop > 0) { const q = st.pop * st.pop; glow(st.bx, st.by, Math.max(5 * km, 7 * px1), st.wp === 'railgun' ? rcol : '#ffb860', 0.45 * q); }
    if (st.down > 0 || st.reboot > 0) mountFault(st, dt, km);
    if (st.rise < 1) { const x = Math.cos(st.ang) * (P + 1), y = Math.sin(st.ang) * (P + 1), q = 1 - st.rise;
      glow(x, y, Math.max(7 * km, 8 * px1), FR, 0.35 * q * (0.7 + 0.3 * Math.sin(time * 18)));
      glow(x, y, Math.max(3.5 * km, 4 * px1), '#ffd27a', 0.5 * q); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
// 0.15..1: lights while offline (dim ember), stepped flicker while rebooting
function mountOnline(st) {
  let v = 1;
  if (st.down > 0) v = 1 - st.down * (0.82 - 0.08 * Math.sin(time * 9 + st.id));
  if (st.reboot > 0) { const r = st.reboot; v = Math.min(v, r > 0.45 ? (((time * 22 + st.id) | 0) % 3 ? 0.25 : 1) : 1 - r * 1.2); }
  return Math.max(0.15, v);
}
// railgun charge: energy streams up the twin rails toward the muzzle and gathers there
function railCharge2(st, col, km) {
  const q = st.prog, q2 = q * q, ac = Math.cos(st.aim), as = Math.sin(st.aim), nx = -as, ny = ac;
  const back = -0.28 * st.hw, off = 0.42 * km, x0 = st.px + ac * back, y0 = st.py + as * back;
  const L = st.mzl - back;
  ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.28 * km, 0.7 * px1); ctx.globalAlpha = 0.15 + 0.55 * q2;
  ctx.beginPath();
  ctx.moveTo(x0 + nx * off, y0 + ny * off); ctx.lineTo(st.mx + nx * off, st.my + ny * off);
  ctx.moveTo(x0 - nx * off, y0 - ny * off); ctx.lineTo(st.mx - nx * off, st.my - ny * off);
  ctx.stroke();
  // three pulses per rail, accelerating as the charge fills
  const ph = time * (1.6 + 3.2 * q) + st.id * 0.37;
  for (let j = 0; j < 3; j++) {
    const u = (ph + j / 3) % 1, d = back + L * u * u, side = j % 2 ? off : -off;
    glow(st.px + ac * d + nx * side, st.py + as * d + ny * side, Math.max(0.7 * km, 2.2 * px1), col, (0.25 + 0.6 * q2) * Math.sin(u * Math.PI));
  }
  glow(st.mx, st.my, Math.max((0.9 + 2.2 * q) * km, (2.5 + 3 * q) * px1), col, 0.2 + 0.5 * q2);
  if (q > 0.85) { glow(st.mx, st.my, Math.max(0.6 * km, 1.8 * px1), '#ffffff', 0.5 + 0.5 * Math.sin(time * 47)); }
}
function mountFault(st, dt, km) {
  const c = Math.cos(st.ang), sn = Math.sin(st.ang);
  if (st.down > 0) {
    // sparks off the head, a blinking red fault light on the base, a thin smoke wisp up close
    if (rnd() < 1 - Math.exp(-dt * 9 * Math.max(0.5, det()))) {
      const a = st.ang + (rnd() - 0.5) * 2.2, v = 18 + rnd() * 30;
      spawnP(st.px + (rnd() - 0.5) * km, st.py + (rnd() - 0.5) * km, Math.cos(a) * v, Math.sin(a) * v, 0.3 + rnd() * 0.25, 0.5, rnd() < 0.6 ? '#ffd27a' : FR_HI, 1, 3);
    }
    if (zoom > 1.8 && IMG.smoke && rnd() < 1 - Math.exp(-dt * 2.5)) smokePuff(st.px, st.py, 2.5 * km, 1.4, 0, 0, c * 4, sn * 4, 0.35);
    const blink = ((time * 3 + st.id * 0.3) % 1) < 0.5 ? 1 : 0.25;
    glow(st.bx + c * 1.2 * km, st.by + sn * 1.2 * km, Math.max(1.2 * km, 3 * px1), '#ff4a3a', 0.55 * st.down * blink);
  }
  if (st.reboot > 0) glow(st.bx + c * 1.2 * km, st.by + sn * 1.2 * km, Math.max(2 * km, 4 * px1), FR, 0.5 * st.reboot);
}
// muzzle flash: small flash sprite at the barrel tip + a hot forward bloom; k scales it (1 = mortar)
function muzzleFlash(st, col, k) {
  const km = MOUNT_BOOST * Math.max(1, 6 / (BASE_SPAN * K)), ac = Math.cos(st.aim), as = Math.sin(st.aim);
  flash(st.mx, st.my, 1.2 * k * km, 0.11, col, 3.5 * k, 0.95, true);
  flash(st.mx + ac * 1.4 * k * km, st.my + as * 1.4 * k * km, 1.6 * k * km, 0.09, '#fff1d6', 3 * k, 0.7);
  if (det() >= 0.7) burst(st.mx, st.my, 3, 50, 0.18, 0.5, col, 1, 6);
}
/* thin afterglow left on the air by a rail beam */
const MAXA = 12, aglows = [];
for (let i = 0; i < MAXA; i++) aglows.push({ t: 1, T: 1, x1: 0, y1: 0, x2: 0, y2: 0, col: '#fff' });
let aCur = 0;
function afterglow(b, col) {
  const g = aglows[aCur]; aCur = (aCur + 1) % MAXA; const st = b.mount ? MST.get(b.mount) : null;
  g.x1 = st ? st.mx : b.x1; g.y1 = st ? st.my : b.y1; g.x2 = b.x2; g.y2 = b.y2; g.t = 0; g.T = 0.85; g.col = col;
}
function drawAfterglows(dt) {
  let any = false;
  for (let i = 0; i < MAXA; i++) {
    const g = aglows[i]; if (g.t >= g.T) continue;
    g.t += dt; const p = clamp01(g.t / g.T);
    if (p < 0.25) continue;                       // the beam itself is still bright
    if (!any) { any = true; ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; }
    const q = (1 - p) / 0.75;
    ctx.strokeStyle = g.col; ctx.globalAlpha = 0.28 * q * q; ctx.lineWidth = Math.max(0.5, 1.6 * px1) * (1 + 0.8 * (1 - q));
    ctx.beginPath(); ctx.moveTo(g.x1, g.y1); ctx.lineTo(g.x2, g.y2); ctx.stroke();
  }
  if (any) { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt'; }
}
// procedural fallbacks (no v2 sheets and no old turret sprites)
function drawBaseProc(st, mx, my, km) {
  place(mx, my, st.ang);
  ctx.fillStyle = '#3a424d'; ctx.beginPath(); ctx.ellipse(0, 0, 2.6 * km, 4.2 * km, 0, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
  ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = FR; ctx.globalAlpha = 0.8; ctx.fillRect(0.6 * km, -0.4 * km, 0.8 * km, 0.8 * km);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  setWorld();
}
function drawHeadProc(st, rail, km, ha) {
  place(st.px, st.py, st.aim);
  ctx.globalAlpha = ha; ctx.fillStyle = '#8a95a3';
  if (rail) { ctx.fillRect(0, -1.3 * km, 6 * km, 0.8 * km); ctx.fillRect(0, 0.5 * km, 6 * km, 0.8 * km); }
  else { ctx.fillRect(0, -1.1 * km, 3.6 * km, 2.2 * km); }
  ctx.fillStyle = '#4a535f'; ctx.beginPath(); ctx.arc(0, 0, 1.9 * km, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  setWorld();
}

/* ---------- weapons 4-7 (weapons2.js): Flak Battery, Tesla Coil, Missile Pod, Beam Lance ---------- */
// art key suffix = wp; mz: muzzle distance as a share of the head's frame width; col: the weapon's emissive accent
const W2ART = { flak: { mz: 0.33, col: '#ffc46a', kick: 0.7 }, tesla: { mz: 0.25, col: '#b48cff', kick: 0.25 },
  missile: { mz: 0.2, col: '#ff9a4a', kick: 0.5 }, lance: { mz: 0.43, col: '#fff0b0', kick: 0 } };
const w2Trail = new Map();         // missile id -> recent points (smoke/exhaust trail)
function w2Fire(e, s) {
  const st = e.mount ? MST.get(e.mount) : null, A = W2ART[e.wp];
  if (!st || !A) return;
  if (A.kick) { st.kv += REC_IMP * A.kick; st.pop = Math.max(st.pop, 0.6); }
  if (!visible(st.mx, st.my, 20)) return;
  if (e.wp === 'flak') muzzleFlash(st, A.col, 0.7);
  else if (e.wp === 'tesla') { flash(st.mx, st.my, 3, 0.16, A.col, 5, 0.9); ring(st.mx, st.my, 0.5, 6, 0.22, A.col, 1, false, 0, 6); }
  else if (e.wp === 'missile') { const c = Math.cos(st.ang), sn = Math.sin(st.ang);
    flash(st.mx, st.my, 2.4, 0.2, A.col, 4, 0.8);
    if (IMG.smoke && det() >= 0.7) smokePuff(st.bx + c * 2, st.by + sn * 2, 5, 1.2, 4, 0, c * 6, sn * 6, 0.45); }
  else if (e.wp === 'lance') { flash(st.mx, st.my, 3.5, 0.25, A.col, 6, 1); }
}
function w2Boom(e) {
  if (!visible(e.x, e.y, 20)) return;
  const dd = det();
  if (e.wp === 'flak') {
    // a small dark-cored airburst: amber pop, a puff of black smoke, a few hot fragments
    flash(e.x, e.y, e.r * 0.8, 0.14, '#ffc46a', 3, 0.75);
    flash(e.x, e.y, e.r * 0.3, 0.08, '#ffffff', 1.5, 0.8);
    if (IMG.smoke && dd >= 0.7 && rnd() < 0.5) smokePuff(e.x, e.y, e.r * 0.9, 0.8, 3, 0.03, 0, 0, 0.5);
    burst(e.x, e.y, Math.round(3 * dd + 1), e.r * 7, 0.25, 0.5, '#ffd27a', 1, 5);
  } else {
    if (IMG.fireball) explode(e.x, e.y, nn(e.r) * 0.6, 6, { sparks: 4, debris: 0 });
    else flash(e.x, e.y, e.r, 0.3, '#ff9a4a', 5, 0.9);
    flash(e.x, e.y, e.r * 0.8, 0.2, '#ff9a4a', 4, 0.5);
    ring(e.x, e.y, e.r * 0.2, e.r * 1.2, 0.28, '#ffb070', 1, false, 0, 5);
  }
}
// seeded jitter so an arc keeps its shape for its short life instead of boiling every frame
function w2Hash(n) { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; }
function drawW2(s, dt) {
  const W = s.w2; if (!W) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // flak shells: short amber tracers
  const seen = new Set();
  for (const p of W.shots) {
    if (p.t < 0) continue;
    if (p.wp === 'flak') {
      if (!visible(p.x, p.y, 8)) continue;
      const dx = p.tx - p.sx, dy = p.ty - p.sy, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, len = Math.max(2.2, 5 * px1);
      ctx.strokeStyle = '#ffc46a'; ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(0.5, 1.4 * px1);
      ctx.beginPath(); ctx.moveTo(p.x - ux * len, p.y - uy * len); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.strokeStyle = '#fff3d6'; ctx.globalAlpha = 0.9; ctx.lineWidth = Math.max(0.3, 0.7 * px1);
      ctx.beginPath(); ctx.moveTo(p.x - ux * len * 0.35, p.y - uy * len * 0.35); ctx.lineTo(p.x, p.y); ctx.stroke();
      continue;
    }
    // missiles: a thin smoke-and-flame trail, a hot exhaust dot and a small dark body
    seen.add(p.id);
    let tr = w2Trail.get(p.id); if (!tr) { tr = []; w2Trail.set(p.id, tr); }
    tr.push(p.x, p.y); if (tr.length > 24) tr.splice(0, 2);
    if (!visible(p.x, p.y, 30)) continue;
    if (tr.length >= 4) {
      ctx.strokeStyle = '#ffb070'; ctx.lineWidth = Math.max(0.5, 1.2 * px1);
      for (let i = 2; i < tr.length; i += 2) { ctx.globalAlpha = 0.35 * i / tr.length;
        ctx.beginPath(); ctx.moveTo(tr[i - 2], tr[i - 1]); ctx.lineTo(tr[i], tr[i + 1]); ctx.stroke(); }
    }
    const hx = Math.cos(p.h), hy = Math.sin(p.h);
    glow(p.x - hx * 1.2, p.y - hy * 1.2, Math.max(1.8, 4 * px1), '#ff9a4a', 0.75 + 0.25 * rnd());
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.strokeStyle = '#c9d2db'; ctx.lineWidth = Math.max(0.6, 1.3 * px1);
    ctx.beginPath(); ctx.moveTo(p.x - hx * 1.4, p.y - hy * 1.4); ctx.lineTo(p.x + hx * 1.2, p.y + hy * 1.2); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    if (det() >= 0.7 && rnd() < 0.5) spawnP(p.x - hx * 2, p.y - hy * 2, -hx * 10 + (rnd() - 0.5) * 8, -hy * 10 + (rnd() - 0.5) * 8, 0.3, 0.6, '#ffb070', 0, 3);
  }
  for (const id of w2Trail.keys()) if (!seen.has(id)) w2Trail.delete(id);
  // tesla arcs: jagged violet-white lightning along the chain, a pop at every bot it jumped through
  for (const a of W.arcs) {
    const q = clamp01(a.t / a.T), st = a.mount ? MST.get(a.mount) : null, pts = a.pts;
    if (!pts || pts.length < 2) continue;
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? '#ffffff' : '#b48cff'; ctx.globalAlpha = (pass ? 0.9 : 0.45) * q;
      ctx.lineWidth = pass ? Math.max(0.35, 0.8 * px1) : Math.max(1.2, 3 * px1);
      ctx.beginPath();
      for (let i = 1; i < pts.length; i++) {
        const x1 = i === 1 && st ? st.mx : pts[i - 1].x, y1 = i === 1 && st ? st.my : pts[i - 1].y, x2 = pts[i].x, y2 = pts[i].y;
        const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, k = Math.max(3, Math.round(l / 6));
        ctx.moveTo(x1, y1);
        for (let j = 1; j < k; j++) { const u = j / k, o = (w2Hash(a.seed + i * 97 + j * 13 + ((time * 30) | 0)) - 0.5) * Math.min(7, l * 0.25);
          ctx.lineTo(x1 + dx * u + nx * o, y1 + dy * u + ny * o); }
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
    for (let i = 1; i < pts.length; i++) glow(pts[i].x, pts[i].y, Math.max(3, 6 * px1), '#b48cff', 0.5 * q);
    if (st) glow(st.mx, st.my, Math.max(3, 7 * px1), '#d8c8ff', 0.6 * q);
  }
  // beam lance: a steady teal beam from the lens out to range, with a hot core, shimmer and sparks where it burns
  for (const id in W.beams) {
    const b = W.beams[id]; if (!b.on) continue;
    const st = MST.get(+id); if (!st) continue;
    const len = (D.weapons2 && D.weapons2.lance.range) || 175, ux = Math.cos(b.a), uy = Math.sin(b.a);
    const x1 = st.mx, y1 = st.my, x2 = x1 + ux * len, y2 = y1 + uy * len, fl = 0.85 + 0.15 * Math.sin(time * 37 + +id);
    const gb = glance();   // battle framing: a slimmer, golder line, so three of them don't drown the enemies
    if (IMG.beam && gb < 1) { const bw = Math.max(4.5, 9 * px1) * fl; place(x1, y1, b.a); ctx.globalAlpha = 0.55 * (1 - gb); drawImg(IMG.beam, 0, -bw / 2, len, bw); setWorld(); }
    ctx.strokeStyle = gb > 0.5 ? FR : '#fff0b0'; ctx.globalAlpha = 0.28 * fl; ctx.lineWidth = Math.max(2.2, 5 * px1) * (1 - 0.3 * gb);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = gb > 0.5 ? FR_HI : '#ffffff'; ctx.globalAlpha = 0.85 - 0.15 * gb; ctx.lineWidth = Math.max(0.4, 1 * px1);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    glow(x1, y1, Math.max(4, 8 * px1), '#fff0b0', 0.7 * fl);
    if (b.tgt && b.tgt.hp > 0) {
      const t = b.tgt, al = (t.x - x1) * ux + (t.y - y1) * uy, off = Math.abs(-(t.x - x1) * uy + (t.y - y1) * ux);
      if (al > 0 && off < 6 + (t.size || 4)) { const hx = x1 + ux * al, hy = y1 + uy * al;
        glow(hx, hy, Math.max(3, 6 * px1), '#dffcff', 0.6 * fl);
        if (det() >= 0.7 && rnd() < 1 - Math.exp(-dt * 25)) { const aa = b.a + Math.PI + (rnd() - 0.5) * 2.2, v = 20 + rnd() * 40;
          spawnP(hx, hy, Math.cos(aa) * v, Math.sin(aa) * v, 0.25, 0.5, rnd() < 0.5 ? '#fff0b0' : '#ffffff', 1, 4); } }
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
}

/* ---------- station + drones ---------- */
function drawStation(p, dir) {
  const ang = Math.atan2(p.y, p.x) + Math.PI / 2;
  const k = Math.max(1, 5 / (16 * K));     // true world size; only a gentle minimum on screen
  const ST = IMG.v_station;
  if (ST) {
    const W = ST.fw / V2PX * k;
    if (visible(p.x, p.y, W)) {
      sheetImg(ST, IMG.v_station_g, p.x, p.y, ang + Math.sin(time * 0.3) * 0.15 * dir, W, 1, 1.0 + 0.2 * Math.sin(time * 2.2));
      ctx.globalCompositeOperation = 'lighter';
      glow(p.x, p.y, Math.max(2.5 * k, 3.5 * px1), FR, 0.2 + 0.15 * Math.sin(time * 5));
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    return;
  }
  if (IMG.station && visible(p.x, p.y, 20 * k)) {
    unitImg('station', p.x, p.y, 8 * k, ang - Math.PI / 2 + Math.sin(time * 0.3) * 0.15 * dir, 1, 0.75 + 0.25 * Math.sin(time * 2.2));
    ctx.globalCompositeOperation = 'lighter';
    glow(p.x, p.y, Math.max(3, 3.5 * px1), FR, 0.25 + 0.2 * Math.sin(time * 5));
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    return;
  }
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang); ctx.scale(k, k);
  const lw = px1 / k;
  ctx.lineWidth = lw;
  ctx.strokeStyle = '#6c7a8c'; ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.stroke();
  ctx.fillStyle = '#16233f'; ctx.strokeStyle = '#5d7bb0';
  ctx.fillRect(-13, -2.2, 6.5, 4.4); ctx.strokeRect(-13, -2.2, 6.5, 4.4);
  ctx.fillRect(6.5, -2.2, 6.5, 4.4); ctx.strokeRect(6.5, -2.2, 6.5, 4.4);
  ctx.beginPath(); ctx.moveTo(-9.75, -2.2); ctx.lineTo(-9.75, 2.2); ctx.moveTo(9.75, -2.2); ctx.lineTo(9.75, 2.2); ctx.stroke();
  ctx.rotate(time * 0.8 * dir);
  ctx.fillStyle = '#39414c'; ctx.strokeStyle = EDGE;
  circle(0, 0, 4.2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#8a95a3'; ctx.globalAlpha = 0.6;
  ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = i * TAU / 4; ctx.moveTo(Math.cos(a) * 1.5, Math.sin(a) * 1.5); ctx.lineTo(Math.cos(a) * 4, Math.sin(a) * 4); } ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  glow(p.x, p.y, Math.max(2.5, 3 * px1), '#ff5a5a', 0.4 + 0.4 * Math.sin(time * 5));
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
const dfx = [];
function drawDrones(s, dt) {
  const col = powCol(s.levels.station);
  const ds = s.drones || [];
  ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = col; ctx.lineCap = 'round';
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i];
    let tr = trails[i]; if (!tr) { tr = trails[i] = { xs: new Float32Array(TRAIL), ys: new Float32Array(TRAIL), n: 0, h: 0 }; }
    if (!d.alive) { tr.n = 0; continue; }
    tr.h = (tr.h + 1) % TRAIL; tr.xs[tr.h] = d.x; tr.ys[tr.h] = d.y; if (tr.n < TRAIL) tr.n++;
  }
  // one stroke per age step for the whole flock (was one per drone per step: ~240 a frame)
  for (let gun = 0; gun < 2; gun++) for (let j = 1; j < TRAIL; j++) {
    let any = false;
    for (let i = 0; i < ds.length; i++) {
      const tr = trails[i]; if (!ds[i].alive || j >= tr.n || (ds[i].gun ? 1 : 0) !== gun) continue;
      if (!any) { any = true; ctx.beginPath(); }
      const a = (tr.h - j + 1 + TRAIL) % TRAIL, b = (tr.h - j + TRAIL) % TRAIL;
      ctx.moveTo(tr.xs[a], tr.ys[a]); ctx.lineTo(tr.xs[b], tr.ys[b]);
    }
    if (!any) continue;
    ctx.globalAlpha = 0.35 * (1 - j / TRAIL); ctx.lineWidth = px1 * (gun ? 1.6 : 1.1) * (1 - j / TRAIL * 0.5); ctx.stroke();
  }
  for (const d of ds) {
    const pd = d.alive && d.pd;
    if (!pd || !isFinite(pd.x) || !isFinite(pd.y)) continue;
    const fl = 0.6 + 0.4 * rnd();
    ctx.strokeStyle = col; ctx.globalAlpha = 0.35 * fl; ctx.lineWidth = Math.max(0.8, 1.6 * px1);
    ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(pd.x, pd.y); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.8 * fl; ctx.lineWidth = Math.max(0.25, 0.6 * px1); ctx.stroke();
    glow(pd.x, pd.y, Math.max(1.6, 3 * px1), col, 0.6 * fl);
  }
  for (const d of ds) {
    if (!d.alive || !d.beam) continue;
    const fl = 0.7 + 0.3 * rnd();
    ctx.strokeStyle = col; ctx.globalAlpha = 0.3 * fl; ctx.lineWidth = Math.max(2.4, 3 * px1);
    ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.beam.x, d.beam.y); ctx.stroke();
    ctx.globalAlpha = fl; ctx.lineWidth = Math.max(px1, 0.5); ctx.strokeStyle = '#ffffff'; ctx.stroke();
    glow(d.beam.x, d.beam.y, Math.max(2.5, 4 * px1), col, 0.6 * fl);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i];
    let f = dfx[i]; if (!f) f = dfx[i] = { ang: d.ang || 0, av: 0, bank: 0 };
    if (!d.alive) { f.ang = d.ang || 0; f.av = 0; f.bank = 0; continue; }
    const want = isFinite(d.ang) ? d.ang : f.ang, a0 = f.ang;
    turnTo(f.aimProxy || (f.aimProxy = { aim: f.ang }), want, 10, 9, dt); f.ang = f.aimProxy.aim;
    const av = dt > 0 ? angD(a0, f.ang) / dt : 0;
    f.av += (av - f.av) * (1 - Math.exp(-dt * 10));
    f.bank += (Math.max(-1, Math.min(1, f.av / 6)) - f.bank) * (1 - Math.exp(-dt * 8));
    if (!visible(d.x, d.y, 10)) continue;
    if (IMG.v_drone) { const W = IMG.v_drone.fw / V2PX * (d.gun ? 1.3 : 1) * Math.max(1, 5 / (4 * K));
      sheetSq = 1 - 0.42 * Math.abs(f.bank); sheetImg(IMG.v_drone, IMG.v_drone_g, d.x, d.y, f.ang, W, 1, 0.85 + (d.beam ? 0.4 : 0) + 0.25 * Math.abs(f.bank)); sheetSq = 1; continue; }
    const k = Math.max(d.gun ? 1.3 : 1, 5 / (8 * K)) * 0.75;
    if (unitImg('drone', d.x, d.y, 4.3 * k, d.ang || 0, 1, 0.85 + (d.beam ? 0.4 : 0))) continue;
    ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.ang || 0); ctx.scale(k, k);
    ctx.fillStyle = '#c9d3df'; ctx.strokeStyle = EDGE; ctx.lineWidth = px1 / k;
    ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(-3.5, 3.2); ctx.lineTo(-2, 0); ctx.lineTo(-3.5, -3.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = col; ctx.fillRect(-2.8, -0.5, 1.6, 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }
}

/* ---------- bots ---------- */
// glyph silhouettes for tiny on-screen sizes, batched by type
const GLYPH_TYPES = ['mite', 'dropper', 'bulwark', 'hive', 'boss', 'super', 'gunship', 'aegis', 'jammer', 'splitter', 'splinter'];
const glyphQ = {}; for (const t of GLYPH_TYPES) glyphQ[t] = [];
// soft rounded silhouettes matching the v2 designs (nose along +u), so a zoomed-out battle reads as glowing swarms
function glyphPath(type, x, y, r, a) {
  const c = Math.cos(a), s = Math.sin(a);
  const X = (u, v) => x + u * c - v * s, Y = (u, v) => y + u * s + v * c;
  const M = (u, v) => ctx.moveTo(X(u, v), Y(u, v)), Q = (cu, cv, u, v) => ctx.quadraticCurveTo(X(cu, cv), Y(cu, cv), X(u, v), Y(u, v));
  switch (type) {
    case 'mite':        // teardrop: round head forward, tapered tail
      M(r, 0); Q(r, r * 0.95, -r * 0.1, r * 0.8); Q(-r * 0.9, r * 0.45, -r * 1.35, 0); Q(-r * 0.9, -r * 0.45, -r * 0.1, -r * 0.8); Q(r, -r * 0.95, r, 0); break;
    case 'dropper':     // needle: long tapered lance with swept fins
      M(r * 1.45, 0); Q(r * 0.3, r * 0.42, -r * 0.7, r * 0.75); Q(-r * 0.55, r * 0.2, -r * 1.05, 0); Q(-r * 0.55, -r * 0.2, -r * 0.7, -r * 0.75); Q(r * 0.3, -r * 0.42, r * 1.45, 0); break;
    case 'bulwark':     // dome: broad rounded shield front, flatter back
      M(r * 0.95, 0); Q(r * 0.95, r * 1.05, -r * 0.35, r * 0.95); Q(-r * 0.95, r * 0.75, -r * 0.85, 0); Q(-r * 0.95, -r * 0.75, -r * 0.35, -r * 0.95); Q(r * 0.95, -r * 1.05, r * 0.95, 0); break;
    case 'hive':        // egg: bulbous pod, slightly fuller at the back
      M(r * 1.1, 0); Q(r * 0.95, r * 0.8, -r * 0.1, r * 0.88); Q(-r * 1.15, r * 0.85, -r * 1.05, 0); Q(-r * 1.15, -r * 0.85, -r * 0.1, -r * 0.88); Q(r * 0.95, -r * 0.8, r * 1.1, 0); break;
    case 'boss':        // manta: rounded nose, wide wings sweeping back, notched tail
      M(r * 0.95, 0); Q(r * 0.55, r * 0.55, -r * 0.55, r * 1.25); Q(-r * 0.45, r * 0.45, -r * 0.85, r * 0.12); Q(-r * 0.6, 0, -r * 0.85, -r * 0.12); Q(-r * 0.45, -r * 0.45, -r * 0.55, -r * 1.25); Q(r * 0.55, -r * 0.55, r * 0.95, 0); break;
    case 'super':       // crescent: thick front arc with horns curling back
      M(r, 0); Q(r, r * 1.2, -r * 0.75, r * 1.0); Q(-r * 0.1, r * 0.55, -r * 0.05, 0); Q(-r * 0.1, -r * 0.55, -r * 0.75, -r * 1.0); Q(r, -r * 1.2, r, 0); break;
    case 'gunship':     // dart with two forward pods
      M(r * 1.2, 0); Q(r * 0.2, r * 0.3, r * 0.5, r * 0.95); Q(-r * 0.5, r * 0.9, -r * 0.95, r * 0.2); Q(-r * 1.1, 0, -r * 0.95, -r * 0.2); Q(-r * 0.5, -r * 0.9, r * 0.5, -r * 0.95); Q(r * 0.2, -r * 0.3, r * 1.2, 0); break;
    case 'aegis':       // round disc
      M(r * 1.05, 0); Q(r * 1.05, r * 1.05, 0, r * 1.05); Q(-r * 1.05, r * 1.05, -r * 1.05, 0); Q(-r * 1.05, -r * 1.05, 0, -r * 1.05); Q(r * 1.05, -r * 1.05, r * 1.05, 0); break;
    case 'jammer':      // fork: body with two prongs forward
      M(r * 1.3, r * 0.45); Q(r * 0.4, r * 0.15, -r * 0.1, r * 0.7); Q(-r * 1.1, r * 0.6, -r * 1.1, 0); Q(-r * 1.1, -r * 0.6, -r * 0.1, -r * 0.7); Q(r * 0.4, -r * 0.15, r * 1.3, -r * 0.45); Q(r * 0.5, 0, r * 1.3, r * 0.45); break;
    case 'splitter': case 'splinter':   // three-lobed cluster
      M(r * 1.1, 0); Q(r * 0.9, r * 0.7, 0, r * 0.45); Q(-r * 0.3, r * 1.2, -r * 0.95, r * 0.6); Q(-r * 0.6, 0, -r * 0.95, -r * 0.6); Q(-r * 0.3, -r * 1.2, 0, -r * 0.45); Q(r * 0.9, -r * 0.7, r * 1.1, 0); break;
    default: ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
  }
  ctx.closePath();
}
function mixHex(a, b, t) {
  const p = (h, i) => parseInt(h.slice(i, i + 2), 16), q = (i) => Math.round(p(a, i) * (1 - t) + p(b, i) * t).toString(16).padStart(2, '0');
  return '#' + q(1) + q(3) + q(5);
}
const GLYPH_BODY = {}; for (const t of GLYPH_TYPES) GLYPH_BODY[t] = mixHex(ACC[t], '#141820', 0.5);
function flushGlyphs() {
  ctx.lineJoin = 'round';
  for (const type of GLYPH_TYPES) {
    const q = glyphQ[type]; if (!q.length) continue;
    ctx.beginPath();
    for (let i = 0; i < q.length; i += 4) glyphPath(type, q[i], q[i + 1], q[i + 2], q[i + 3]);
    // soft halo: two wide additive strokes of the same batched path
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = ACC[type];
    ctx.globalAlpha = 0.13; ctx.lineWidth = px1 * 3.6; ctx.stroke();
    ctx.globalAlpha = 0.22; ctx.lineWidth = px1 * 1.8; ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = GLYPH_BODY[type]; ctx.globalAlpha = 0.95; ctx.fill();
    ctx.strokeStyle = ACC[type]; ctx.globalAlpha = 0.9; ctx.lineWidth = px1 * 0.8; ctx.stroke();
    q.length = 0;
  }
  ctx.globalAlpha = 1; ctx.lineJoin = 'miter';
}
function drawSprite(key, x, y, r, ang, alpha, white) {
  const half = r * PAD, devPx = half * 2 * K * dpr;
  const sp = sprite(key, devPx), img = sp ? (white ? sp.w : sp.c) : null;
  if (!img) { if (!white && glyphQ[key]) glyphQ[key].push(x, y, Math.max(r, 2 * px1), ang); return false; }
  const c = Math.cos(ang), s = Math.sin(ang);
  ctx.save();
  ctx.transform(c, s, -s, c, x, y);
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.drawImage(img, -half, -half, half * 2, half * 2);
  ctx.restore();
  return true;
}
const hpQ = [];
const glyphQB = {}; for (const t of GLYPH_TYPES) glyphQB[t] = [];   // outline-only glyphs (sprite/glyph blend band)
function heading(b, f, dt) {
  const face = Math.atan2(-b.y, -b.x);
  if (f.px === undefined) { f.px = b.x; f.py = b.y; f.ang = face; return face; }
  const vx = b.x - f.px, vy = b.y - f.py; f.px = b.x; f.py = b.y;
  const v2 = vx * vx + vy * vy;
  let want = f.ang;
  if (b.state === 'landed' || b.state === 'hold') want = face;      // hold: enemies2 Gunship/Jammer strafe while facing the planet
  else if (dt > 0 && v2 > (1.5 * dt) * (1.5 * dt) && v2 < 400) {
    const l = Math.hypot(b.x, b.y) || 1, out = (vx * b.x + vy * b.y) / l / Math.sqrt(v2);
    if (out < 0.6) want = Math.atan2(vy, vx);            // ignore knockback (moving outward)
  }
  let d = want - f.ang; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
  f.ang += d * Math.min(1, dt * 7);
  return f.ang;
}
function drawBot(b, s, dt, again) {   // again: the intro's second draw on top of the dim (no timers move)
  const f = getFx(b);
  if (f.pulse > 0) f.pulse = Math.max(0, f.pulse - dt * 2.5);
  if (b.flash > 0) f.hit = 1; else if (f.hit > 0) f.hit = Math.max(0, f.hit - dt / 0.16);
  const ang = heading(b, f, dt);
  const r0 = (nn(b.size) * 0.5 || 2) * drawK(b.size), dpx = r0 * 2 * K;
  const reach = r0 * 2.6 + 8 * px1;
  // warp-in at the spawn edge: a bright inward streak collapses into the unit while it fades in
  const iv = introBot === b;   // the unit an intro is showing: its warp-in runs at half real speed, so it resolves with the intro's burst, not 10x slower
  if (!again) f.age += iv ? dtRealNow * 0.5 : dt;
  if (f.warp < 0) f.warp = time > 0.3 && Math.hypot(b.x, b.y) > SPAWN * 0.8 ? 1 : 0;
  const WT = b.boss ? 1.1 : 0.45, wa = f.warp ? smooth(0, WT, f.age) : 1;
  if (!visible(b.x, b.y, reach + (b.type === 'super' ? 80 : 0))) return;
  const face = Math.atan2(-b.y, -b.x);
  const acc = ACC[b.type] || '#fff';
  if (wa < 1) warpIn(b, f, r0, acc, wa);
  if (b.boss || b.elite || b.type === 'bulwark' || b.type === 'hive' || (D.bots[b.type] && D.bots[b.type].hp >= 100)) hpQ.push(b);
  // tiny on screen: crisp glyph
  if (dpx < GLYPH_BELOW && !b.boss) {
    const gr = Math.max(dpx / 2, GLYPH_MIN[b.type] || 2.5) * px1;
    const q = glyphQ[b.type] || glyphQ.mite;
    if (wa > 0.25) q.push(b.x, b.y, gr, ang);
    e2Tiny(b, gr);
    if (b.flash > 0) { ctx.globalCompositeOperation = 'lighter'; glow(b.x, b.y, gr * 3, '#ffffff', 0.7); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
    return;
  }
  // bosses keep a readable minimum size
  const r = (b.boss ? Math.max(r0, (GLYPH_MIN[b.type] || 5) * 1.6 * px1) : r0) * (1 + (b.boss ? 0.3 : 0.15) * (1 - wa));
  // a soft dark backing so every unit pops against the stars, nebula and glows
  { const SH = shadeTex(); if (SH && wa > 0.2) { const sr = r * 1.9; ctx.globalAlpha = 0.5 * wa; ctx.drawImage(SH, b.x - sr, b.y - sr, sr * 2, sr * 2); ctx.globalAlpha = 1; } }
  sprNow.push(b.x, b.y, r, ang, b.type);
  const lit = b.flash > 0 || f.hit > 0;
  const gA = (0.78 + 0.22 * Math.sin(time * 3.1 + b.id * 1.3)) + (f.hit || 0) * 1.1 + f.pulse * 0.8;
  const blend = !b.boss && dpx < GLYPH_BLEND ? 1 - (dpx - GLYPH_BELOW) / (GLYPH_BLEND - GLYPH_BELOW) : 0;
  let drawn = false, bodyAng = ang;
  if (blend < 0.35) enemyRim(b.type, b.x, b.y, r, b.type === 'hive' ? ang + Math.sin(time * 0.6 + b.id) * 0.08 : ang, 0.9 * wa * glance());   // the small ones get the glyph outline instead
  switch (b.type) {
    case 'mite': {
      bodyAng = ang + Math.sin(time * 7 + b.id) * (IMG.v_mite ? 0.08 : 0.18);
      drawn = enemyImg('mite', b.x, b.y, r, bodyAng, wa, gA);
      if (!drawn && !drawSprite('mite', b.x, b.y, r, bodyAng)) { glyphQ.mite.push(b.x, b.y, r, 0); return; }
      break;
    }
    case 'dropper': {
      const landed = b.state === 'landed';
      if (landed) {
        bodyAng = face;
        if (!f.landed) { f.landed = true; burst(b.x, b.y, 8, 40, 0.7, 1.6, '#5c544c', 3, 2); ring(b.x, b.y, 1, 10, 0.3, acc, 1, false, 0, 8); }
        if (zoom > 1.6 && rnd() < 0.4) {
          const l = Math.hypot(b.x, b.y) || 1, ux = b.x / l, uy = b.y / l, tx = b.x - ux * r * 1.2, ty = b.y - uy * r * 1.2;
          const a = Math.atan2(uy, ux) + (rnd() - 0.5) * 2.4, v = 40 + rnd() * 50;
          spawnP(tx, ty, Math.cos(a) * v, Math.sin(a) * v, 0.3, 0.6, rnd() < 0.5 ? '#ffd060' : acc, 1, 5);
        }
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x + Math.cos(face) * r, b.y + Math.sin(face) * r, Math.max(r * 0.8, 3 * px1), '#ffb050', 0.5 + 0.3 * Math.sin(time * 20 + b.id));
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      } else {
        const fl = 0.75 + 0.25 * Math.sin(time * 40 + b.id) + 0.1 * rnd();
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x - Math.cos(ang) * r * (0.75 + 0.25 * fl), b.y - Math.sin(ang) * r * (0.75 + 0.25 * fl), Math.max(r * 0.7 * fl, 2.5 * px1), acc, 0.8);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      drawn = enemyImg('dropper', b.x, b.y, r, bodyAng, wa, gA);
      if (!drawn) drawSprite('dropper', b.x, b.y, r, bodyAng);
      break;
    }
    case 'bulwark': drawn = enemyImg('bulwark', b.x, b.y, r, ang, wa, gA); if (!drawn) drawSprite('bulwark', b.x, b.y, r, ang); break;
    case 'hive': {
      bodyAng = ang + Math.sin(time * 0.6 + b.id) * 0.08;
      const rr = r * (1 + f.pulse * 0.06);
      drawn = enemyImg('hive', b.x, b.y, rr, bodyAng, wa, gA);
      if (!drawn) drawSprite('hive', b.x, b.y, rr, bodyAng);
      if (f.pulse > 0) { ctx.globalCompositeOperation = 'lighter'; glow(b.x, b.y, r * 1.6, acc, 0.5 * f.pulse); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      break;
    }
    case 'boss': {
      const pz = 0.85 + 0.15 * Math.sin(time * 3);
      if (IMG.v_warden) {
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * 1.4 * pz, 8 * px1), ACC.boss, 0.24);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        drawn = enemyImg('boss', b.x, b.y, r, ang, wa, gA);
        ctx.globalCompositeOperation = 'lighter'; glow(b.x, b.y, Math.max(r * 0.35 * pz, 2.5 * px1), '#fff2cc', 0.35 + 0.2 * pz);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      } else if (IMG.boss) {
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * 1.5 * pz, 8 * px1), ACC.boss, 0.28);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        if (!ringImg('bossRing', 'boss', b.x, b.y, r, time * 0.45 + b.id, 0.7 + 0.3 * pz)) drawSprite('bossRing', b.x, b.y, r, time * 0.45 + b.id);
        drawn = unitImg('boss', b.x, b.y, r, ang, wa, gA) ? 1 : 0;
      } else {
        bodyAng = time * -0.12;
        drawSprite('bossRing', b.x, b.y, r, time * 0.45 + b.id);
        drawSprite('boss', b.x, b.y, r, bodyAng);
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * 0.9 * pz, 6 * px1), GOLD, 0.75);
        glow(b.x, b.y, Math.max(r * 0.3, 2 * px1), '#ffffff', 0.8);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      break;
    }
    case 'super': {
      const SB = D.bots.super;
      const q = b.bombCd !== undefined && SB.bombEvery ? clamp01(1 - b.bombCd / SB.bombEvery) : 0.5;
      const hot = q > 0.8 ? (q - 0.8) / 0.2 : 0;
      if (hot > 0) {
        const d = Math.hypot(b.x, b.y), ux = -b.x / (d || 1), uy = -b.y / (d || 1);
        ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = ACC.super;
        ctx.globalAlpha = hot * (0.35 + 0.35 * rnd()); ctx.lineWidth = px1 * (1 + 1.5 * hot);
        ctx.setLineDash([4 * px1 + 2, 4 * px1 + 2]); ctx.beginPath(); ctx.moveTo(b.x + ux * r, b.y + uy * r); ctx.lineTo(-ux * P, -uy * P); ctx.stroke(); ctx.setLineDash([]);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      const pz = 0.8 + 0.2 * Math.sin(time * 5);
      if (IMG.v_dread) {
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * 1.6 * pz, 10 * px1), ACC.super, 0.2 + 0.3 * hot);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        drawn = enemyImg('super', b.x, b.y, r, ang, wa, gA + hot);
        if (hot > 0) { ctx.globalCompositeOperation = 'lighter'; glow(b.x + Math.cos(ang) * r * 0.55, b.y + Math.sin(ang) * r * 0.55, Math.max(r * (0.2 + 0.15 * hot), 3 * px1), '#ffe0e6', 0.9 * hot); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
      } else if (IMG.super) {
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * 1.7 * pz, 10 * px1), ACC.super, 0.22 + 0.3 * hot);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        if (!ringImg('superRing', 'super', b.x, b.y, r, time * 0.7, 0.6 + 0.4 * pz + hot)) drawSprite('superRing', b.x, b.y, r, time * 0.7);
        drawn = unitImg('super', b.x, b.y, r, ang, wa, gA + hot) ? 1 : 0;
        if (hot > 0) { ctx.globalCompositeOperation = 'lighter'; glow(b.x, b.y, Math.max(r * (0.2 + 0.15 * hot), 3 * px1), '#ffe0e6', 0.9 * hot); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
      } else {
        bodyAng = face;
        drawSprite('superRing', b.x, b.y, r, time * 0.7);
        drawSprite('super', b.x, b.y, r, face);
        ctx.globalCompositeOperation = 'lighter';
        glow(b.x, b.y, Math.max(r * (0.6 + 0.4 * q) * pz, 8 * px1), ACC.super, 0.7 + 0.3 * hot);
        glow(b.x + Math.cos(face) * r * 0.05, b.y + Math.sin(face) * r * 0.05, Math.max(r * (0.18 + 0.12 * hot), 2.5 * px1), '#ffe0e6', 0.9);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      break;
    }
    case 'gunship': case 'aegis': case 'jammer': case 'splitter': case 'splinter': drawn = drawE2Bot(b, s, f, r, ang, wa, gA); break;
    default: glyphQ.mite.push(b.x, b.y, r, 0); return;
  }
  e2Marks(b, r);
  if (blend > 0 && glyphQB[b.type]) glyphQB[b.type].push(b.x, b.y, Math.max(r, (GLYPH_MIN[b.type] || 2.5) * px1), ang, blend);
  if (lit) {
    const a = (0.55 - 0.3 * glance()) * Math.max(b.flash > 0 ? 1 : 0, f.hit || 0);   // under steady fire a full white flash wipes out what the unit is
    if (!(drawn && enemyFlash(b.type, b.x, b.y, r, bodyAng, a, drawn))) {
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(b.type, b.x, b.y, r, bodyAng, 0.7, true);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
  }
  if (b.shred > 0 && dpx > 14) {
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#7ff9ff'; ctx.lineWidth = Math.max(px1 * 0.8, r * 0.04);
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(time * 10 + b.id);
    const c = Math.cos(ang), sn = Math.sin(ang), X = (u, v) => b.x + u * c - v * sn, Y = (u, v) => b.y + u * sn + v * c;
    ctx.beginPath();
    ctx.moveTo(X(-r * 0.6, -r * 0.2), Y(-r * 0.6, -r * 0.2)); ctx.lineTo(X(-r * 0.15, r * 0.05), Y(-r * 0.15, r * 0.05)); ctx.lineTo(X(r * 0.1, -r * 0.3), Y(r * 0.1, -r * 0.3)); ctx.lineTo(X(r * 0.45, -r * 0.1), Y(r * 0.45, -r * 0.1));
    ctx.moveTo(X(-r * 0.15, r * 0.05), Y(-r * 0.15, r * 0.05)); ctx.lineTo(X(0, r * 0.45), Y(0, r * 0.45));
    ctx.stroke(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  if (b.marked > 0) {
    const rr = r * 1.5 + 4 * px1;
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(time * 1.2);
    ctx.strokeStyle = '#ff5a5a'; ctx.lineWidth = px1; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2; ctx.moveTo(Math.cos(a - 0.35) * rr, Math.sin(a - 0.35) * rr); ctx.arc(0, 0, rr, a - 0.35, a + 0.35); }
    ctx.stroke(); ctx.globalAlpha = 1; ctx.restore();
  }
}
/* ---------- enemies2 (helper E): new enemy types, elites, boss phases, jam strikes ---------- */
const e2Arcs = [];        // jam strikes: { x1, y1, x2, y2, t, T, seed }
function e2Mount(s, id) { for (const m of (s.mounts || [])) if (m.id === id) return m; return null; }
function drawE2Bot(b, s, f, r, ang, wa, gA) {
  const acc = ACC[b.type] || '#fff';
  let hot = 0;
  if (b.type === 'aegis') {          // cover field: a soft bubble the escorts fly under
    const R = (D.bots.aegis && D.bots.aegis.coverR) || 30, pz = 0.75 + 0.25 * Math.sin(time * 2.2 + b.id);
    ctx.globalCompositeOperation = 'lighter';
    glow(b.x, b.y, R * 1.05, acc, 0.07 * pz * wa);
    ctx.strokeStyle = acc; ctx.globalAlpha = 0.22 * pz * wa; ctx.lineWidth = Math.max(px1 * 0.8, 0.5);
    ctx.setLineDash([3 * px1 + 1, 5 * px1 + 2]); ctx.beginPath(); ctx.arc(b.x, b.y, R, time * 0.3, time * 0.3 + TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  } else if (b.type === 'jammer' && b.jam && b.jam.T > 0) {   // charging: a flickering lock line to the target gun
    const m = e2Mount(s, b.jam.id); hot = clamp01(1 - b.jam.t / b.jam.T);
    if (m) {
      const mx = Math.cos(m.ang) * P, my = Math.sin(m.ang) * P;
      ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = acc;
      ctx.globalAlpha = (0.2 + 0.5 * hot) * (0.6 + 0.4 * rnd()); ctx.lineWidth = px1 * (0.7 + 1.2 * hot);
      ctx.setLineDash([2 * px1 + 1, 4 * px1 + 2]); ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(mx, my); ctx.stroke(); ctx.setLineDash([]);
      glow(mx, my, Math.max(3 * px1, 4 * hot), acc, 0.35 * hot);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }
  const drawn = enemyImg(b.type, b.x, b.y, r, ang, wa, gA + hot);
  if (!drawn) drawSprite(b.type, b.x, b.y, r, ang);
  if (hot > 0) { ctx.globalCompositeOperation = 'lighter'; glow(b.x + Math.cos(ang) * r * 0.4, b.y + Math.sin(ang) * r * 0.4, Math.max(r * (0.3 + 0.5 * hot), 2.5 * px1), '#f0dcff', 0.6 * hot); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
  return drawn;
}
// marks drawn over any bot: elite spiked ring, Aegis cover shimmer, boss phase aura
function e2Marks(b, r) {
  if (!(b.elite || b.covered > 0 || b.phase > 0)) return;
  ctx.globalCompositeOperation = 'lighter';
  if (b.elite) {
    const rr = r * 1.35 + 2 * px1;
    // a spiked ring in the unit's own colour: gold belongs to the defenses, broken arcs to focus fire
    const col = INTRO_COL[b.type] || ACC.mite, sp = rr + Math.max(2.5 * px1, r * 0.3);
    glow(b.x, b.y, rr * 1.2, col, 0.16 + 0.06 * Math.sin(time * 4 + b.id));
    ctx.strokeStyle = col; ctx.globalAlpha = 0.95; ctx.lineWidth = Math.max(1.2 * px1, r * 0.06);
    ctx.beginPath(); ctx.arc(b.x, b.y, rr, 0, TAU);
    for (let j = 0; j < 6; j++) { const a = time * 0.5 + b.id + j * TAU / 6; ctx.moveTo(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr); ctx.lineTo(b.x + Math.cos(a) * sp, b.y + Math.sin(a) * sp); }
    ctx.stroke();
  }
  if (b.covered > 0) { glow(b.x, b.y, r * 1.25 + px1, ACC.aegis, 0.18); }
  if (b.phase > 0) {
    const pz = 0.6 + 0.4 * Math.sin(time * (4 + 2 * b.phase)), col = b.type === 'super' ? ACC.super : '#ff6a3a';
    glow(b.x, b.y, r * (1.5 + 0.25 * b.phase), col, (0.12 + 0.08 * b.phase) * pz);
    ctx.strokeStyle = col; ctx.globalAlpha = 0.35 * pz; ctx.lineWidth = px1 * (1 + b.phase * 0.5);
    ctx.beginPath(); ctx.arc(b.x, b.y, r * (1.25 + 0.1 * b.phase), 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function e2Tiny(b, gr) {
  if (!(b.elite || b.covered > 0)) return;
  ctx.globalCompositeOperation = 'lighter';
  glow(b.x, b.y, gr * 2.6, b.elite ? INTRO_COL[b.type] || ACC.mite : ACC.aegis, b.elite ? 0.45 : 0.25);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawE2Arcs(dt) {
  if (!e2Arcs.length) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round';
  for (let i = e2Arcs.length - 1; i >= 0; i--) {
    const a = e2Arcs[i]; a.t += dt; if (a.t >= a.T) { e2Arcs.splice(i, 1); continue; }
    const q = 1 - a.t / a.T, dx = a.x2 - a.x1, dy = a.y2 - a.y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath(); ctx.moveTo(a.x1, a.y1);
      for (let k = 1; k < 9; k++) { const u = k / 9, o = (rnd() - 0.5) * Math.min(10, l * 0.12) * (1 - Math.abs(u - 0.5) * 1.2); ctx.lineTo(a.x1 + dx * u + nx * o, a.y1 + dy * u + ny * o); }
      ctx.lineTo(a.x2, a.y2);
      ctx.strokeStyle = pass ? '#f0dcff' : ACC.jammer; ctx.globalAlpha = (pass ? 0.9 : 0.5) * q; ctx.lineWidth = px1 * (pass ? 0.9 : 2.6);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = 'miter';
}
function onE2Event(e, s) {
  const dd = det();
  switch (e.k) {
    case 'jamcharge': if (visible(e.x, e.y, 10)) flash(e.x, e.y, 4, 0.25, ACC.jammer, 4, 0.7); break;
    case 'jam': {
      e2Arcs.push({ x1: e.x, y1: e.y, x2: e.mx, y2: e.my, t: 0, T: 0.35 });
      flash(e.mx, e.my, 8, 0.35, ACC.jammer, 8, 0.9, true);
      ring(e.mx, e.my, 1, 16, 0.45, ACC.jammer, 1.2, false, 0, 10);
      burst(e.mx, e.my, Math.round(10 * Math.max(0.5, dd)), 70, 0.5, 0.7, rnd() < 0.5 ? '#f0dcff' : ACC.jammer, 1, 4);
      addTrauma(0.05);
      break;
    }
    case 'phase': {
      const col = e.type === 'super' ? ACC.super : '#ff6a3a';
      ring(e.x, e.y, 6, e.type === 'super' ? 70 : 46, 0.9, col, 2, false, 0, 24);
      flash(e.x, e.y, 22, 0.5, col, 20, 0.85, true);
      burst(e.x, e.y, Math.round(24 * Math.max(0.5, dd)), 120, 0.8, 1.1, col, 1, 2);
      addTrauma(0.15);
      break;
    }
    case 'split': {
      flash(e.x, e.y, 12, 0.35, ACC.splitter, 10, 0.9, true);
      ring(e.x, e.y, 2, 22, 0.5, ACC.splitter, 1.4, false, 0, 12);
      burst(e.x, e.y, Math.round(16 * Math.max(0.5, dd)), 90, 0.6, 0.9, rnd() < 0.5 ? '#e0fff2' : ACC.splitter, 1, 3);
      break;
    }
    case 'repair': ring(0, 0, P - 2, P + 14, 0.8, FR, 1.4, false, 0, 10); break;
  }
}
/* ---------- spawn-in / death polish ---------- */
let sprNow = [], sprLast = [];          // sprite-drawn bots this / last frame: x, y, r, ang, type (for death husks)
// streaks are queued per type and stroked in one path each (flushWarps); sprite-sized units also get a bloom
const warpQ = {}; for (const t of GLYPH_TYPES) warpQ[t] = [];
function warpIn(b, f, r, acc, wa) {
  const q = 1 - wa, l = Math.hypot(b.x, b.y) || 1, ux = b.x / l, uy = b.y / l;
  const L = Math.max(r * 5, 14 * px1) * q * q;
  (warpQ[b.type] || warpQ.mite).push(b.x + ux * L, b.y + uy * L, b.x, b.y, q);
  if (r * 2 * K >= GLYPH_BELOW || b.boss) {
    ctx.globalCompositeOperation = 'lighter';
    glow(b.x, b.y, Math.max(r * 2.2, 5 * px1) * (0.6 + 0.6 * q), acc, 0.55 * q);
    if (q > 0.6) glow(b.x, b.y, Math.max(r * 0.9, 2.2 * px1), '#ffffff', (q - 0.6) * 1.6);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
}
function flushWarps() {
  let any = false;
  for (const type of GLYPH_TYPES) {
    const q = warpQ[type]; if (!q.length) continue;
    if (!any) { any = true; ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; }
    const r = (D.bots[type] ? D.bots[type].size : 5) * 0.5;
    for (const hi of [0, 1]) {
      ctx.beginPath(); let n = 0;
      for (let i = 0; i < q.length; i += 5) if ((q[i + 4] > 0.5) === !!hi) { ctx.moveTo(q[i], q[i + 1]); ctx.lineTo(q[i + 2], q[i + 3]); n++; }
      if (!n) continue;
      ctx.strokeStyle = ACC[type]; ctx.globalAlpha = hi ? 0.6 : 0.25; ctx.lineWidth = Math.max(r * 0.45, 1.1 * px1); ctx.stroke();
    }
    q.length = 0;
  }
  if (any) { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt'; }
}
const MAXG = 28, ghosts = [];
for (let i = 0; i < MAXG; i++) ghosts.push({ t: 1, T: 1, x: 0, y: 0, r: 1, ang: 0, va: 0, vx: 0, vy: 0, type: 'mite' });
let gCur = 0;
// a killed unit that was drawn as a sprite leaves a husk for a moment: it tumbles, swells a touch and fades under the fireball
function ghostFrom(e) {
  let bi = -1, bd = 9;
  for (let i = 0; i < sprLast.length; i += 5) if (sprLast[i + 4] === e.type) { const d = (sprLast[i] - e.x) ** 2 + (sprLast[i + 1] - e.y) ** 2; if (d < bd) { bd = d; bi = i; } }
  if (bi < 0) return;
  const g = ghosts[gCur], big = e.type === 'boss' || e.type === 'super'; gCur = (gCur + 1) % MAXG;
  g.x = e.x; g.y = e.y; g.r = sprLast[bi + 2]; g.ang = sprLast[bi + 3]; g.type = e.type; g.t = 0; g.T = big ? 0.7 : 0.42;
  g.va = (rnd() - 0.5) * (big ? 0.8 : 5); const a = rnd() * TAU, v = big ? 2 : 6 + rnd() * 6; g.vx = Math.cos(a) * v; g.vy = Math.sin(a) * v;
  sprLast[bi + 4] = '';
}
function drawGhosts(dt) {
  for (let i = 0; i < MAXG; i++) {
    const g = ghosts[i]; if (g.t >= g.T) continue;
    g.t += dt; const p = clamp01(g.t / g.T), k = 1 - p;
    g.x += g.vx * dt; g.y += g.vy * dt; g.ang += g.va * dt;
    if (!visible(g.x, g.y, g.r * 3)) continue;
    enemyImg(g.type, g.x, g.y, g.r * (1 + 0.18 * p), g.ang, 0.85 * k * k, 1.6 * k);
  }
  ctx.globalAlpha = 1;
}
function flushBlendGlyphs() {
  ctx.lineJoin = 'round';
  for (const type of GLYPH_TYPES) {
    const q = glyphQB[type]; if (!q.length) continue;
    // two alpha buckets keep it to <= 2 strokes per type
    for (const hi of [0, 1]) {
      ctx.beginPath(); let n = 0;
      for (let i = 0; i < q.length; i += 5) if ((q[i + 4] > 0.5) === !!hi) { glyphPath(type, q[i], q[i + 1], q[i + 2], q[i + 3]); n++; }
      if (!n) continue;
      ctx.fillStyle = ACC[type]; ctx.globalAlpha = hi ? 0.34 : 0.16; ctx.fill();   // tint the hull too: an outline alone reads as a hollow marker
      ctx.strokeStyle = ACC[type]; ctx.globalAlpha = hi ? 0.9 : 0.45; ctx.lineWidth = px1 * 1.1; ctx.stroke();
    }
    q.length = 0;
  }
  ctx.globalAlpha = 1; ctx.lineJoin = 'miter';
}
function drawHpBars() {
  for (const b of hpQ) {
    if (b.maxhp <= 0 || !(b.hp > 0)) continue;
    if (!b.boss && zoom < 2 && nn(b.size) < 10) continue;   // zoomed out: the heavies only, so you can see your fire is working
    const r0 = nn(b.size) * 0.5 * drawK(b.size), r = b.boss ? Math.max(r0, (GLYPH_MIN[b.type] || 5) * 1.6 * px1) : r0;
    const fr = clamp01(b.hp / b.maxhp);
    if (!b.boss && fr >= 0.999) continue;
    const w = b.boss ? Math.max(r * 2.2, 26 * px1) : Math.max(r * 1.6, 12 * px1), h = (b.boss ? 2 : 1.5) * px1;
    const x = b.x - w / 2, y = b.y - r * (b.type === 'super' ? 1.55 : b.boss ? 1.5 : 1.2) - h - 3 * px1;
    ctx.globalAlpha = 0.85; ctx.fillStyle = 'rgba(4,6,10,0.85)'; ctx.fillRect(x - px1, y - px1, w + 2 * px1, h + 2 * px1);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = b.boss ? (b.type === 'super' ? ACC.super : INTRO_COL.boss) : '#ff5d4a';   // enemy health is always red, never the shield's green
    ctx.fillRect(x, y, w * fr, h);
  }
  hpQ.length = 0;
}

/* ---------- warp-in warnings ---------- */
function drawWarnings(s) {
  const up = Sim && Sim.upcoming ? Sim.upcoming(s) : [];
  if (!up.length) return;
  ctx.globalCompositeOperation = 'lighter';
  for (const u of up) {
    const p = clamp01(u.p), sz = D.bots[u.type] ? D.bots[u.type].size : 6;
    const x = Math.cos(u.ang) * (SPAWN - 4), y = Math.sin(u.ang) * (SPAWN - 4);
    const r = Math.max(sz * 0.5, (GLYPH_MIN[u.type] || 2.5) * px1) * (0.6 + 0.4 * p);
    if (!visible(x, y, r * 4 + 10 * px1)) continue;
    const acc = ACC[u.type] || '#fff';
    const blink = 0.55 + 0.45 * Math.abs(Math.sin(time * 9 + u.ang * 5));
    glow(x, y, Math.max(r * 3, 6 * px1), acc, 0.35 * p * blink);
    ctx.strokeStyle = acc; ctx.lineWidth = px1; ctx.globalAlpha = (0.3 + 0.6 * p) * blink;
    ctx.beginPath(); glyphPath(u.type, x, y, r, u.ang + Math.PI); ctx.stroke();
    // inward chevron
    const ix = -Math.cos(u.ang), iy = -Math.sin(u.ang), nx = -iy, ny = ix, d = r * 1.8 + 3 * px1, w = 2.5 * px1 + r * 0.4;
    ctx.beginPath(); ctx.moveTo(x + ix * d + nx * w, y + iy * d + ny * w); ctx.lineTo(x + ix * (d + w), y + iy * (d + w)); ctx.lineTo(x + ix * d - nx * w, y + iy * d - ny * w); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

/* Warden rams, readable (round 4 live-play: half of a first run's damage was Warden rams nobody saw coming, and a player
   focus-fired a Bulwark believing it was the Warden). Every Warden wears corner brackets of a fixed screen size; inside
   RAM_WARN s of contact a dashed line runs to the spot it will hit, the spot pulses, and the brackets turn red and quicken.
   A stunned Warden (EMP) shows calm brackets only: the answer worked. */
const RAM_WARN = 4;
// what ui_tabs.js shows on the Upgrades panel's edge while it covers the fight (API.alert: { k, text, at })
function nowMs() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
function drawRamWarn(s) {
  for (const b of s.bots) {
    if (b.type !== 'boss' || !(b.hp > 0) || b.state !== 'fly') continue;
    const r = Math.hypot(b.x, b.y) || 1, ux = b.x / r, uy = b.y / r, contact = P + b.size * 0.35;
    const tti = b.stun > 0 ? Infinity : (r - contact) / Math.max(1, b.speed || 1), warn = tti < RAM_WARN ? 1 - tti / RAM_WARN : 0;
    const R = Math.max(b.size * 1.25, 15 * px1), arm = Math.max(R * 0.35, 5 * px1);
    const beat = warn ? 0.5 + 0.5 * Math.abs(Math.sin(time * (4 + 10 * warn))) : 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = warn ? '#ff4a5e' : ACC.boss; ctx.lineWidth = 1.6 * px1; ctx.globalAlpha = (warn ? 0.65 + 0.35 * beat : 0.7);
    ctx.beginPath();
    for (let q = 0; q < 4; q++) { const sx = q & 1 ? 1 : -1, sy = q & 2 ? 1 : -1, cx0 = b.x + sx * R, cy0 = b.y + sy * R;
      ctx.moveTo(cx0 - sx * arm, cy0); ctx.lineTo(cx0, cy0); ctx.lineTo(cx0, cy0 - sy * arm); }
    ctx.stroke();
    if (!warn) continue;
    if (warn > 0.3) API.alert = { k: 'ram', text: 'WARDEN RAMMING', at: nowMs() };
    const hx = ux * P, hy = uy * P;
    ctx.setLineDash([4 * px1, 4 * px1]); ctx.lineDashOffset = -time * 30 * px1;
    ctx.globalAlpha = 0.35 + 0.5 * warn; ctx.lineWidth = 1.2 * px1;
    ctx.beginPath(); ctx.moveTo(b.x - ux * R, b.y - uy * R); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.setLineDash([]);
    const a = Math.atan2(uy, ux), span = 0.22 + 0.1 * warn;
    ctx.globalCompositeOperation = 'lighter'; glow(hx, hy, Math.max(10 * px1, 14 * px1 * beat), '#ff4a5e', 0.35 + 0.45 * warn * beat);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.6 + 0.4 * beat; ctx.lineWidth = 2.4 * px1;
    ctx.beginPath(); ctx.arc(0, 0, P + 2 * px1, a - span, a + span); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
// a ram landing says what it cost, at the spot, at any zoom
function ramNum(x, y, v, txt) {
  const n = nums[nCur]; nCur = (nCur + 1) % MAXN;
  n.t = 0; n.life = 1.8; n.x = x; n.y = y; n.txt = txt || '\u2212' + fmt(v); n.col = '#ff5a6e'; n.sz = txt ? 15 : 19;   // long enough to read
}
/* every real hit on the ground says what it cost and what did it (round 5 live-play: 343 health went in 8 s to elite
   Gunships and Dreadnought bombs with nothing on screen but the number top-left falling). Zone damage is summed per zone
   until it pauses for HIT_GAP s, then shown at the spot: "-120 GUNSHIP". Rams say theirs themselves (ramNum). */
const HIT_GAP = 0.3, HIT_MAX = 1, HIT_MIN = 8;
const hit = { amt: 0, first: 0, last: 0, zone: {}, src: {}, cnt: {}, lastZ: -1 };
let shotSrc = null;
function srcName(t) {
  if (!shotSrc) { shotSrc = {}; const add = B => { for (const k in B || {}) { const g = B[k].gun; if (g && g.type && !shotSrc[g.type]) shotSrc[g.type] = String(B[k].name || k).toUpperCase(); } };
    add(D.bots); add(D.enemies2 && D.enemies2.bots);
    shotSrc.bomb = shotSrc.bomb || 'DREADNOUGHT'; }
  return shotSrc[t] || '';
}
function hitAdd(z, amt) { if (!(hit.amt > 0)) hit.first = time; hit.amt += amt; hit.last = time; hit.zone[z] = (hit.zone[z] || 0) + amt; hit.lastZ = z; }
function hitSrc(t, z) { const n = srcName(t) || ''; if (!n) return; const v = z === hit.lastZ ? (hit.zone[z] || 0) : 0; hit.src[n] = (hit.src[n] || 0) + Math.max(1, v); hit.cnt[n] = (hit.cnt[n] || 0) + 1; }
// a ram already said its cost: take it out of the sum
function hitTake(amt) { hit.amt = Math.max(0, hit.amt - amt); }
function topKey(o) { let k = null, v = -1; for (const x in o) if (o[x] > v) { v = o[x]; k = x; } return k; }
function flushHits() {
  if (!(hit.amt > 0) || (time - hit.last < HIT_GAP && time - hit.first < HIT_MAX)) return;   // (steady fire still reports every HIT_MAX s)
  if (hit.amt >= HIT_MIN) { const z = +topKey(hit.zone), c = zoneCenter(isFinite(z) ? z : 0), n1 = topKey(hit.src),
      nm = n1 && hit.cnt[n1] >= 4 && !/S$/.test(n1) ? n1 + 'S' : n1;   // many hits from one kind read as a swarm ("MITES"), not one ship
    ramNum(c.x * 1.08, c.y * 1.08, hit.amt, '\u2212' + fmt(Math.round(hit.amt)) + (nm ? ' ' + nm : ''));
    if (hit.amt >= 25) API.alert = { k: 'hit', text: '\u2212' + fmt(Math.round(hit.amt)) + (nm ? ' ' + nm : ''), at: nowMs() }; }
  hit.amt = 0; hit.zone = {}; hit.src = {}; hit.cnt = {};
}

/* ---------- weapons fx ---------- */
// Mortar shells fly STRAIGHT from the drawn muzzle (frozen at launch) to the sim's impact point (sh.tx, sh.ty),
// where the sim's blast happens at p = 1. A slight ease-out (speed 1.12 -> 0.88 of the mean) keeps the speed near-constant.
const shellFx = new WeakMap();
function shellEase(p) { return p * (1.12 - 0.12 * p); }
function shellPos(sh, p, out) {
  const f = shellFx.get(sh), x0 = f ? f.x0 : sh.sx, y0 = f ? f.y0 : sh.sy, e = shellEase(p);
  out.x = x0 + (sh.tx - x0) * e; out.y = y0 + (sh.ty - y0) * e;
}
const tmp = { x: 0, y: 0 };
function drawShells(s, dt) {
  const shells = s.shells || [];
  if (!shells.length) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const dd = det();
  for (const sh of shells) {
    const col = sh.nova ? '#c9a2ff' : powCol(sh.L);
    const hasArc = sh.sx !== undefined && sh.T > 0;
    const p = hasArc ? clamp01(sh.t / sh.T) : 0.5;
    let f = shellFx.get(sh);
    if (!f) {
      // launch: leave the muzzle of the mount along the line to the target, kick the barrel, flash
      const st = sh.mount ? MST.get(sh.mount) : null;
      f = { x0: hasArc ? sh.sx : sh.x, y0: hasArc ? sh.sy : sh.y, puff: 0 };
      if (st && hasArc && st.mzl > 0) {
        const dx = sh.tx - st.px, dy = sh.ty - st.py, l = Math.hypot(dx, dy) || 1;
        f.x0 = st.px + dx / l * st.mzl; f.y0 = st.py + dy / l * st.mzl;
        if (sh.t < 0.15) { st.kv = Math.min(st.kv + REC_IMP, REC_IMP * 1.3); st.pop = 1; st.aim += angD(st.aim, Math.atan2(dy, dx)) * 0.35;
          const mx = st.mx, my = st.my; st.mx = f.x0; st.my = f.y0; muzzleFlash(st, col, sh.nova ? 1.6 : 1); st.mx = mx; st.my = my;
          if (IMG.smoke && zoom > 1.3) smokePuff(f.x0, f.y0, 3.2, 0.9, 0, 0, dx / l * 5, dy / l * 5, 0.32); }
      }
      shellFx.set(sh, f);
    }
    if (hasArc && (sh.size || 1) >= 0.8 && zoom > 1.6) {
      // faint impact marker that tightens as the shell closes in
      ctx.strokeStyle = col; ctx.lineWidth = px1; ctx.globalAlpha = 0.08 + 0.18 * p;
      circle(sh.tx, sh.ty, (sh.r || 22) * (0.45 + 0.55 * (1 - p))); ctx.stroke();
    }
    if (hasArc) shellPos(sh, p, tmp); else { tmp.x = sh.x; tmp.y = sh.y; }
    if (!visible(tmp.x, tmp.y, 20)) continue;
    const big = (sh.size || 1) >= 0.8;
    const rad = Math.max(1.0 * px1, 1.2 * (sh.size || 1)) * (sh.nova ? 1.5 : 1);
    if (hasArc) {
      // short hot trail: fixed world length along the line, at least a few css px
      const hx = tmp.x, hy = tmp.y, f2 = shellFx.get(sh), dx = sh.tx - f2.x0, dy = sh.ty - f2.y0, l = Math.hypot(dx, dy) || 1;
      const tl = Math.min(l * shellEase(p), Math.max(7 * (sh.size || 1), 6 * px1)), ux = dx / l, uy = dy / l;
      ctx.strokeStyle = col; ctx.globalAlpha = 0.32; ctx.lineWidth = rad * 1.5;
      ctx.beginPath(); ctx.moveTo(hx - ux * tl, hy - uy * tl); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.strokeStyle = '#fff4e0'; ctx.globalAlpha = 0.7; ctx.lineWidth = Math.max(rad * 0.5, 0.7 * px1);
      ctx.beginPath(); ctx.moveTo(hx - ux * tl * 0.45, hy - uy * tl * 0.45); ctx.lineTo(hx, hy); ctx.stroke();
      // faint smoke wisp left behind (pooled particles, dt-based rate)
      if (big && dd >= 1) { f2.puff += dt * 12; while (f2.puff >= 1) { f2.puff--; spawnP(hx - ux * tl * 0.6 + (rnd() - 0.5) * 0.6, hy - uy * tl * 0.6 + (rnd() - 0.5) * 0.6, -ux * 4, -uy * 4, 0.55, 0.9 * (sh.size || 1), '#3a3f47', 3, 2.5); } }
    }
    glow(tmp.x, tmp.y, rad * 3, col, sh.nova ? 0.7 + 0.2 * Math.sin(time * 20) : 0.6);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; circle(tmp.x, tmp.y, rad * 0.5); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
// drone / station tracers: direction from the bullet's own motion, a hot white head and a colored tail that stretches with speed
const bulFx = new WeakMap();
function drawBullets(s) {
  const bl = s.bullets || [];
  if (!bl.length) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const b of bl) {
    let f = bulFx.get(b);
    if (!f) {
      f = { px: b.x, py: b.y, ux: 1, uy: 0, age: 0 };
      if (b.t && b.t.x !== undefined) { const dx = b.t.x - b.x, dy = b.t.y - b.y, l = Math.hypot(dx, dy) || 1; f.ux = dx / l; f.uy = dy / l; }
      bulFx.set(b, f);
      if (visible(b.x, b.y, 6)) flash(b.x + f.ux * 0.8, b.y + f.uy * 0.8, b.big ? 2.4 : 1.2, 0.08, powCol(b.L), b.big ? 4 : 2.5, 0.85);
    } else {
      const dx = b.x - f.px, dy = b.y - f.py, l = Math.hypot(dx, dy);
      if (l > 1e-3) { f.ux += (dx / l - f.ux) * 0.6; f.uy += (dy / l - f.uy) * 0.6; const n = Math.hypot(f.ux, f.uy) || 1; f.ux /= n; f.uy /= n; }
      f.px = b.x; f.py = b.y;
    }
    f.age++;
    if (!visible(b.x, b.y, 12)) continue;
    const col = powCol(b.L), ux = f.ux, uy = f.uy;
    const len = Math.min(b.big ? 12 : 8, (b.big ? 6 : 3.5) + 5 * px1) * Math.min(1, 0.4 + f.age * 0.3), w = b.big ? 1.4 : 0.6;
    ctx.strokeStyle = col; ctx.globalAlpha = 0.45; ctx.lineWidth = Math.max(w * 2, 1.6 * px1);
    ctx.beginPath(); ctx.moveTo(b.x - ux * len, b.y - uy * len); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = Math.max(px1 * 0.8, w * 0.6); ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(b.x - ux * len * 0.4, b.y - uy * len * 0.4); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawClouds(s) {
  const cl = s.clouds || [];
  if (!cl.length) return;
  ctx.globalCompositeOperation = 'lighter';
  for (const c of cl) {
    const a = clamp01(c.t / 2);
    glow(c.x, c.y, c.r * 1.2, '#ff6a1a', 0.35 * a);
    glow(c.x, c.y, c.r * 0.6, '#ffb040', 0.25 * a * (0.7 + 0.3 * Math.sin(time * 13 + c.x)));
    if (rnd() < 0.25 * det()) { const aa = rnd() * TAU, rr = rnd() * c.r; spawnP(c.x + Math.cos(aa) * rr, c.y + Math.sin(aa) * rr, 0, -12, 0.5, 0.7, '#ffa040', 0, 1); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawBeams(s) {
  const bs = s.beams || [];
  if (!bs.length) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (let b of bs) {
    const col = powCol(b.L);
    if (b.arc) {
      const a = clamp01(b.t / 0.25);
      const dx = b.x2 - b.x1, dy = b.y2 - b.y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      ctx.beginPath(); ctx.moveTo(b.x1, b.y1);
      for (let j = 1; j < 6; j++) { const q = j / 6, o = (rnd() - 0.5) * 8; ctx.lineTo(b.x1 + dx * q + nx * o, b.y1 + dy * q + ny * o); }
      ctx.lineTo(b.x2, b.y2);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.4 * a; ctx.lineWidth = Math.max(2.5, 3 * px1); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = a; ctx.lineWidth = Math.max(px1, 0.6); ctx.stroke();
      continue;
    }
    const a = clamp01(b.t / 0.3), w = b.w || 8;
    const bm = b.mount ? MST.get(b.mount) : null;
    if (bm) b = { x1: bm.mx, y1: bm.my, x2: b.x2, y2: b.y2, t: b.t, w: b.w, L: b.L };
    if (glance() > 0.5) {
      // battle framing: a slim gold-edged line that is gone fast. A full-width white beam was the loudest thing on screen
      const q = a * a;
      ctx.strokeStyle = FR; ctx.globalAlpha = 0.3 * q; ctx.lineWidth = 5 * px1 * (0.4 + 0.6 * a);
      ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
      ctx.strokeStyle = FR_HI; ctx.globalAlpha = 0.95 * q; ctx.lineWidth = px1 * (0.5 + 0.9 * a); ctx.stroke();
      glow(b.x1, b.y1, 8 * px1, FR, 0.7 * q);
      continue;
    }
    if (IMG.beam) {
      // crisp: full width for the first frames, then it necks down fast to a hair and fades (afterglow takes over)
      const dx = b.x2 - b.x1, dy = b.y2 - b.y1, len = Math.hypot(dx, dy) || 1, bw = Math.max(w * 2.4, 12 * px1) * (0.18 + 0.82 * a * a * a);
      place(b.x1, b.y1, Math.atan2(dy, dx));
      ctx.globalAlpha = Math.min(1, a * 1.3); drawImg(IMG.beam, 0, -bw / 2, len, bw);
      setWorld();
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = Math.min(1, a * 1.5); ctx.lineWidth = Math.max(0.8 * px1, w * 0.12 * a);
      ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
      if (IMG.flash) {
        const f1 = Math.max(w * 2.2, 16 * px1) * (0.5 + 0.5 * a), f2 = Math.max(w * 1.4, 11 * px1) * (0.5 + 0.5 * a);
        ctx.globalAlpha = a; drawImg(IMG.flash, b.x1 - f1, b.y1 - f1, f1 * 2, f1 * 2);
        drawImg(IMG.flash, b.x2 - f2, b.y2 - f2, f2 * 2, f2 * 2);
      }
      glow(b.x1, b.y1, Math.max(w * 1.4, 9 * px1), col, 0.5 * a);
      continue;
    }
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.18 * a; ctx.lineWidth = Math.max(w * 1.5 * (0.8 + 0.4 * a), 6 * px1);
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
    ctx.globalAlpha = 0.55 * a; ctx.lineWidth = Math.max(w * 0.45 * a, 2.2 * px1); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = a; ctx.lineWidth = Math.max(1.1 * px1, w * 0.14 * a); ctx.stroke();
    glow(b.x1, b.y1, Math.max(w * 1.4, 9 * px1), col, 0.8 * a);
    glow(b.x2, b.y2, Math.max(w * 0.8, 5 * px1), col, 0.5 * a);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawRailAim(s) {
  const R = s.rail; if (!R || !R.targets || !R.targets.length) return;
  const prog = clamp01(1 - R.cd / railCharge(s));
  const col = powCol(s.levels.railgun);
  ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = col;
  for (const t of R.targets) {
    const l = Math.hypot(t.x, t.y) || 1, ux = t.x / l, uy = t.y / l, m = tgtMount.get(t);
    ctx.globalAlpha = (0.1 + 0.5 * prog) * (0.7 + 0.3 * rnd());
    ctx.lineWidth = px1 * (0.6 + 0.9 * prog);
    ctx.beginPath(); if (m) ctx.moveTo(m.mx, m.my); else ctx.moveTo(ux * P, uy * P); ctx.lineTo(t.x, t.y); ctx.stroke();
    const rr = nn(t.size || 6) * 0.5 * (2.2 - 1.2 * prog) + 4 * px1, tk = 3 * px1;
    ctx.globalAlpha = 0.4 + 0.5 * prog;
    ctx.beginPath();
    for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + Math.PI / 4 + prog * 1.2; ctx.moveTo(t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr); ctx.lineTo(t.x + Math.cos(a) * (rr + tk), t.y + Math.sin(a) * (rr + tk)); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawSweep(s) {
  const sw = s.sweep; if (!sw) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const col = '#ffe9a0';
  for (let j = 6; j >= 0; j--) {
    const a = sw.a - j * 0.06, c = Math.cos(a), sn = Math.sin(a);
    ctx.strokeStyle = j ? col : '#ffffff';
    ctx.globalAlpha = j ? 0.2 * (1 - j / 7) : 0.9; ctx.lineWidth = j ? Math.max(6, 5 * px1) : Math.max(1.5, 1.5 * px1);
    ctx.beginPath(); ctx.moveTo(c * P, sn * P); ctx.lineTo(c * (SPAWN + 10), sn * (SPAWN + 10)); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawBolts() {
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const b of bolts) {
    if (b.t >= b.T) continue;
    const p = clamp01(b.t / b.T), hx = b.x1 + (b.x2 - b.x1) * p, hy = b.y1 + (b.y2 - b.y1) * p;
    const q = Math.max(0, p - 0.45), tx = b.x1 + (b.x2 - b.x1) * q, ty = b.y1 + (b.y2 - b.y1) * q;
    if (IMG.bolt) {
      const A = IMG.bolt, L = Math.max(30, 34 * px1), H = L * A.h / A.w * 1.4;
      place(hx, hy, Math.atan2(b.y2 - b.y1, b.x2 - b.x1)); ctx.globalAlpha = 1;
      drawImg(A, -L * 0.85, -H / 2, L, H); setWorld();
      glow(hx, hy, Math.max(5, 7 * px1), ACC.super, 0.7);
      continue;
    }
    ctx.strokeStyle = ACC.super; ctx.globalAlpha = 0.4; ctx.lineWidth = Math.max(4, 4 * px1);
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.strokeStyle = '#ffd0d6'; ctx.globalAlpha = 1; ctx.lineWidth = Math.max(1, 1.2 * px1); ctx.stroke();
    glow(hx, hy, Math.max(5, 7 * px1), ACC.super, 0.9);
  }
  for (const st of strikes) {
    if (st.t <= 0) continue;
    const a = clamp01(st.t / 0.35), sx = st.x - 120, sy = st.y - 320;
    ctx.strokeStyle = FR; ctx.globalAlpha = 0.3 * a; ctx.lineWidth = Math.max(8 * a + 2, 5 * px1);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(st.x, st.y); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = a; ctx.lineWidth = Math.max(2 * a, 1.2 * px1); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}

/* ---------- battle: planetary shield + enemy fire (COMBAT.md, render side) ----------
   Everything here is guarded: with an older sim (no s.shield / s.eshots) nothing new is drawn. */
const SHC = '#4dff9a', SHC_HI = '#d2ffe4';
const ESH = {            // per projectile type: color, hot core, tail length / width (world), head radius (world), min head (css px)
  needle:  { col: '#ff3a2a', core: '#ffd6cc', len: 3.2, w: 0.34, head: 0.45, min: 1.1, glow: 1.6 },
  flak:    { col: '#ff8c2a', core: '#fff0d0', len: 1.6, w: 0.6, head: 0.85, min: 1.6, glow: 2.6 },
  slug:    { col: '#ffd23a', core: '#fffbe0', len: 3.4, w: 1.0, head: 1.0, min: 1.8, glow: 3.2 },
  spore:   { col: '#e040c8', core: '#ffd0f4', len: 0, w: 0, head: 1.3, min: 2.0, glow: 3.4 },
  lance:   { col: '#e8b04a', core: '#fff2cc', len: 0, w: 0.9, head: 1.0, min: 1.6, glow: 3 },
  torpedo: { col: '#ff1f3d', core: '#ffe0e6', len: 6.0, w: 1.5, head: 1.5, min: 2.4, glow: 4.4 },
  bolt:    { col: '#8cff3a', core: '#eaffd8', len: 3.0, w: 0.8, head: 0.9, min: 1.7, glow: 3.0 }   // enemies2 Gunship
};
const ESH_TYPES = ['needle', 'flak', 'slug', 'torpedo', 'bolt'];
const ESH_R = { needle: 1.1, flak: 1.8, slug: 3, spore: 2.4, lance: 2.4, torpedo: 5, bomb: 5, bolt: 2.2 };   // ground-impact blast radius (world)
let shRun = null, shD = 0, shPrevUp = true, shCol = 1, shUp = 1, shUpA = -Math.PI / 2, gShield = null, gShieldR = 0, shLow = 0;
const MAXRIP = 9, ripples = [];
for (let i = 0; i < MAXRIP; i++) ripples.push({ t: 1, T: 1, a: 0, s: 1 });
let ripCur = 0;
const MAXL = 10, lances = [];
for (let i = 0; i < MAXL; i++) lances.push({ t: 1, T: 1, x1: 0, y1: 0, x2: 0, y2: 0 });
let lCur = 0;
const eshFx = new WeakMap();
function shieldR(s) { return ((s.shield && +s.shield.r > 0) ? +s.shield.r : (D.shield && D.shield.r) || 61) + 0.8; }   // drawn a hair outside the absorb radius
function ripple(a, str) { const r = ripples[ripCur]; ripCur = (ripCur + 1) % MAXRIP; r.a = a; r.t = 0; r.T = 0.75 + 0.35 * str; r.s = str; }
function onBattleEvent(e, s) {
  const dd = det(), T = ESH[e.type] || (e.type === 'bomb' ? ESH.torpedo : ESH.flak);
  switch (e.k) {
    case 'efire': {
      if (!visible(e.x, e.y, 6) || (e.type === 'needle' && zoom < 1.5)) break;
      const big = e.type === 'slug' || e.type === 'torpedo' || e.type === 'lance';
      flash(e.x, e.y, T.head * (big ? 2.2 : 1.6), big ? 0.14 : 0.09, T.col, big ? 4 : 2.2, 0.85, big && zoom > 1.4);
      if (big && dd >= 0.7) burst(e.x, e.y, 3, 40, 0.2, 0.5, T.col, 1, 6);
      break;
    }
    case 'shieldhit': {
      if (!s.shield) break;
      const a = Math.atan2(e.y, e.x), mx = Math.max(1, +s.shield.max || 1);
      const str = Math.min(1, 0.35 + 3.5 * (+e.dmg || 0) / mx + (e.type === 'torpedo' || e.type === 'lance' || e.type === 'bomb' ? 0.3 : 0));
      let merged = false;
      for (const r of ripples) if (r.t < 0.15 && Math.abs(angD(r.a, a)) < 0.12) { r.s = Math.min(1, r.s + 0.25 * str); r.t *= 0.5; merged = true; break; }
      if (!merged) ripple(a, str);
      const tx = -Math.sin(a), ty = Math.cos(a), n = merged ? 1 : Math.round((1 + 5 * str) * dd);
      for (let i = 0; i < n; i++) { const sd = rnd() < 0.5 ? -1 : 1, v = 25 + rnd() * 50, o = (rnd() - 0.3) * 18;
        spawnP(e.x, e.y, tx * v * sd + Math.cos(a) * o, ty * v * sd + Math.sin(a) * o, 0.25 + rnd() * 0.2, 0.55, rnd() < 0.5 ? SHC_HI : T.col, 1, 4); }
      flash(e.x, e.y, 2 + 3 * str, 0.16, SHC, 3 + 4 * str, 0.8, str > 0.6);
      if (e.type === 'torpedo' || e.type === 'bomb') addTrauma(0.1, 0.35);
      break;
    }
    case 'ehit': {
      if (e.zone >= 0) hitSrc(e.type, e.zone);
      const R = ESH_R[e.type] || 2, col = T.col;
      if (IMG.fireball) explode(e.x, e.y, R, 3 + R * 1.6, { smoke: R >= 2.4, spk: col, sparks: 2 + R * 1.5, debris: R >= 3 ? 3 : 1 });
      else { flash(e.x, e.y, R * 2, 0.3, col, 3 + R, 0.9); burst(e.x, e.y, Math.round((4 + R * 2) * dd), 40 + R * 10, 0.4, 0.7, col, 1, 3); }
      flash(e.x, e.y, R * 1.4, 0.18, '#ffd9a8', 2 + R, 0.7);
      if (e.mount) { const st = MST.get(e.mount); if (st) { st.hit = 1; burst(st.px, st.py, Math.round(6 * Math.max(0.5, dd)), 60, 0.4, 0.6, '#ffd27a', 1, 3); } }
      if (e.type === 'torpedo' || e.type === 'bomb') addTrauma(0.15, 0.45);
      break;
    }
    case 'eshotdown': {
      const col = T.col, R = (ESH_R[e.type] || 2) * 0.7;
      flash(e.x, e.y, R * 1.5, 0.2, col, 3 + R, 0.9, R > 2);
      flash(e.x, e.y, R * 0.6, 0.1, '#ffffff', 2, 0.8);
      ring(e.x, e.y, 0.5, R * 2.2, 0.3, col, 1, false, 0, 4 + R);
      burst(e.x, e.y, Math.round((5 + R * 2) * Math.max(0.5, dd)), 50 + R * 12, 0.4, 0.6, col, 1, 3);
      if (dd >= 0.7 && R >= 2) burst(e.x, e.y, 3, 25, 0.8, 0.7, TRIM, 2, 2);
      break;
    }
  }
}
// shield shell: the existing blue rim made into an energy shell; brightness follows hp/max
function drawShield(s, dt) {
  const S = s.shield;
  if (!S || !(+S.max > 0)) return;
  const R = shieldR(s), f = clamp01((+S.hp || 0) / S.max), up = (+S.hp || 0) > 0;
  if (s !== shRun) { shRun = s; shD = f; shPrevUp = up; shCol = 1; shUp = 1; }
  if (shPrevUp && !up) {
    // collapse: the shell bursts outward in shards
    shCol = 0; shUp = 1;
    const n = Math.round(44 * Math.max(0.5, det()));
    for (let i = 0; i < n; i++) { const a = rnd() * TAU, v = 30 + rnd() * 70, c = Math.cos(a), sn = Math.sin(a), tg = (rnd() - 0.5) * 40;
      spawnP(c * R, sn * R, c * v - sn * tg, sn * v + c * tg, 0.45 + rnd() * 0.35, 0.7, rnd() < 0.5 ? SHC_HI : SHC, 1, 2.4); }
    flash(0, 0, R * 1.2, 0.45, SHC, 0, 0.35);
    ring(0, 0, R, R + 20, 0.6, SHC_HI, 2, false, 0, 0);
    addTrauma(0.5);
  } else if (!shPrevUp && up) {
    // re-form: a sweep runs round the shell both ways from the top and closes at the bottom
    shUp = 0; shCol = 1; shUpA = -Math.PI / 2;
  }
  shPrevUp = up;
  shD += (f - shD) * (1 - Math.exp(-dt * 6));
  shCol = Math.min(1, shCol + dt / 0.7);
  const wasSweep = shUp < 1; shUp = Math.min(1, shUp + dt / 0.9);
  if (wasSweep && shUp >= 1) { ring(0, 0, R - 1, R + 6, 0.45, SHC_HI, 1.5, false, 0, 0); flash(0, 0, R * 1.15, 0.35, SHC, 0, 0.18); }
  for (let i = 0; i < MAXRIP; i++) if (ripples[i].t < ripples[i].T) ripples[i].t += dt;
  if (!visible(0, 0, R + 20)) return;
  if (!gShield || gShieldR !== R) {
    gShieldR = R; gShield = ctx.createRadialGradient(0, 0, R - 3.2, 0, 0, R + 2.6);
    gShield.addColorStop(0, 'rgba(77,255,154,0)'); gShield.addColorStop(0.55, 'rgba(77,255,154,0.5)'); gShield.addColorStop(0.72, 'rgba(210,255,228,0.65)'); gShield.addColorStop(1, 'rgba(77,255,154,0)');
  }
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  // low: unstable flicker; the lower, the harsher
  shLow = up && shD < 0.3 ? 1 - shD / 0.3 : 0;
  const flick = shLow > 0 ? 1 - shLow * 0.55 * Math.abs(Math.sin(time * 29) * Math.sin(time * 13.7 + 1.3)) - (Math.sin(time * 7.1) > 0.92 ? 0.4 * shLow : 0) : 1;
  const sweepE = shUp < 1 ? easeIO(shUp) : 1;
  const hitG = clamp01((+S.hitT || 0) / 0.4);
  // the tutorial's shield step: the shell itself breathes (slow, thin), in place of a gold ring over it (owner, 2026-12-17)
  const TU = window.SDTutorial, tp = TU && TU.pulse === 'shield' ? (calmFx() ? 0.6 : 0.5 - 0.5 * Math.cos(time * TAU / 1.8)) : 0;
  if (up) {
    const vis = (0.3 + 0.7 * shD) * flick * (shUp < 1 ? sweepE * sweepE : 1) * (1 + 1.6 * tp);
    // 1) soft band
    ctx.fillStyle = gShield; ctx.globalAlpha = Math.min(1, (0.34 * vis + 0.14 * hitG) * (0.62 + 0.38 * clamp01(zoom - 1)));
    ctx.beginPath(); ctx.arc(0, 0, R + 2.6, 0, TAU); ctx.arc(0, 0, Math.max(0, R - 3.2), 0, TAU, true); ctx.fill();
    // 2) crisp shell line
    ctx.strokeStyle = SHC; ctx.globalAlpha = Math.min(1, (0.14 + 0.36 * shD) * flick * (shUp < 1 ? sweepE : 1) * (0.7 + 0.3 * clamp01(zoom - 1)) * (1 + 1.4 * tp)); ctx.lineWidth = Math.max(0.2, 0.8 * px1 * (1 + 0.8 * tp));
    if (shUp < 1) { ctx.beginPath(); ctx.arc(0, 0, R, shUpA - Math.PI * sweepE, shUpA + Math.PI * sweepE); ctx.stroke(); }
    else { circle(0, 0, R); ctx.stroke(); }
    if (tp > 0 || (TU && TU.pulse === 'shield')) {   // tutorial pulse: a clear green line and a soft halo that breathe together
      ctx.strokeStyle = SHC; ctx.globalAlpha = 0.35 + 0.55 * tp; ctx.lineWidth = Math.max(0.6, 1.6 * px1 * (1 + 0.6 * tp)); circle(0, 0, R); ctx.stroke();
      ctx.strokeStyle = SHC_HI; ctx.globalAlpha = 0.08 + 0.22 * tp; ctx.lineWidth = Math.max(2, 6 * px1); circle(0, 0, R); ctx.stroke(); }
    // 3) hex shimmer, close up only: two offset dashed rows read as a honeycomb band drifting along the shell
    if (zoom >= 1.6) {
      const k = clamp01((zoom - 1.6) / 1.2) * vis;
      ctx.setLineDash([1.6, 1.0]); ctx.lineWidth = Math.max(0.35, 0.7 * px1); ctx.strokeStyle = SHC_HI;
      ctx.globalAlpha = 0.09 * k; ctx.lineDashOffset = time * 0.6; circle(0, 0, R - 0.55); ctx.stroke();
      ctx.lineDashOffset = time * 0.6 + 1.3; circle(0, 0, R + 0.55); ctx.stroke();
      ctx.setLineDash([]);
    }
  } else {
    // down: broken flickering remnants
    const q = Math.sin(time * 23) * Math.sin(time * 5.3);
    if (q > 0.25) {
      ctx.setLineDash([3, 9]); ctx.lineDashOffset = time * 3; ctx.strokeStyle = SHC; ctx.globalAlpha = 0.08 * q; ctx.lineWidth = Math.max(0.3, 0.8 * px1);
      circle(0, 0, R); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // re-form sweep heads
  if (shUp < 1) {
    for (const sd of [-1, 1]) {
      const a = shUpA + sd * Math.PI * sweepE, x = Math.cos(a) * R, y = Math.sin(a) * R;
      glow(x, y, Math.max(4, 7 * px1), SHC_HI, 0.8 * (1 - shUp * 0.5));
      ctx.strokeStyle = SHC_HI; ctx.globalAlpha = 0.5 * (1 - shUp * 0.4); ctx.lineWidth = Math.max(1.2, 1.6 * px1);
      ctx.beginPath(); ctx.arc(0, 0, R, sd > 0 ? a - 0.35 : a, sd > 0 ? a : a + 0.35); ctx.stroke();
    }
  }
  // collapse ring
  if (shCol < 1) {
    const p = shCol, e = 1 - (1 - p) * (1 - p);
    ctx.strokeStyle = SHC_HI; ctx.globalAlpha = 0.6 * (1 - p) * (1 - p); ctx.lineWidth = Math.max(2.4 * (1 - p), 1 * px1);
    circle(0, 0, R + 14 * e); ctx.stroke();
  }
  // impact ripples: fronts run along the shell both ways from the hit, a hex patch flares where it hit
  for (let i = 0; i < MAXRIP; i++) {
    const r = ripples[i]; if (r.t >= r.T) continue;
    const p = r.t / r.T, k = (1 - p) * (1 - p) * r.s, d = (0.06 + 0.55 * r.s) * (1 - (1 - p) * (1 - p));
    const hx = Math.cos(r.a) * R, hy = Math.sin(r.a) * R;
    if (!visible(hx, hy, R * d + 12)) continue;
    ctx.strokeStyle = SHC_HI; ctx.globalAlpha = 0.75 * k; ctx.lineWidth = Math.max(0.3 + 1.2 * (1 - p) * r.s, 0.9 * px1);
    ctx.beginPath(); ctx.arc(0, 0, R, r.a + d - 0.07, r.a + d + 0.07); ctx.moveTo(Math.cos(r.a - d - 0.07) * R, Math.sin(r.a - d - 0.07) * R); ctx.arc(0, 0, R, r.a - d - 0.07, r.a - d + 0.07); ctx.stroke();
    if (zoom >= 1.5) { ctx.setLineDash([1.3, 0.8]); ctx.lineDashOffset = 0; ctx.strokeStyle = SHC; ctx.globalAlpha = 0.6 * k * (1 - p); ctx.lineWidth = Math.max(2.2 * r.s, 1.2 * px1);
      ctx.beginPath(); ctx.arc(0, 0, R, r.a - 0.12 - d * 0.5, r.a + 0.12 + d * 0.5); ctx.stroke(); ctx.setLineDash([]); }
    glow(hx, hy, Math.max(3 + 4 * r.s, 6 * px1) * (1 + 0.6 * p), SHC, 0.85 * k * (1 - p));
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
// enemy projectiles: straight lines, each type its own color, size and trail; batched by type
function drawEShots(s, dt) {
  const es = s.eshots;
  if (!es || !es.length) { drawLances(dt); return; }
  const shUpNow = s.shield ? (+s.shield.hp || 0) > 0 : false;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  // pass 0: bookkeeping (first sight), lances and spores/flak heads that are not streaks
  for (const e of es) {
    if (!isFinite(e.x) || !isFinite(e.y)) continue;
    let f = eshFx.get(e);
    if (!f) {
      const dx = (e.tx - e.sx) || 0, dy = (e.ty - e.sy) || 0, l = Math.hypot(dx, dy) || 1;
      f = { ux: dx / l, uy: dy / l, ph: rnd() * TAU, puff: 0 };
      eshFx.set(e, f);
      if (e.type === 'lance' || e.beam) {
        const L = lances[lCur]; lCur = (lCur + 1) % MAXL;
        const stop = shUpNow && !e.inside && isFinite(e.hx);
        L.x1 = e.sx; L.y1 = e.sy; L.x2 = stop ? e.hx : e.tx; L.y2 = stop ? e.hy : e.ty; L.t = 0; L.T = 0.38;
      }
    }
  }
  const gl = glance(), fat = 1 + 0.7 * gl;   // zoomed out, enemy fire is bolder and mostly its own colour (a white core reads as ours)
  for (const type of ESH_TYPES) {
    const T = ESH[type];
    // tails (one path), then hot cores (one path)
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath(); let n = 0;
      for (const e of es) {
        if (e.type !== type || !(e.x + 10 >= vL && e.x - 10 <= vR && e.y + 10 >= vT && e.y - 10 <= vB)) continue;
        const f = eshFx.get(e); if (!f) continue;
        const trav = Math.hypot(e.x - e.sx, e.y - e.sy), len = Math.min(trav, Math.max(T.len, (type === 'needle' ? 5 + 2 * gl : 3) * px1)) * (pass ? 0.4 - 0.15 * gl : 1);
        ctx.moveTo(e.x - f.ux * len, e.y - f.uy * len); ctx.lineTo(e.x, e.y); n++;
      }
      if (!n) break;
      if (pass === 0) { ctx.strokeStyle = T.col; ctx.globalAlpha = 0.55 + 0.45 * gl; ctx.lineWidth = Math.max(T.w * 2, 1.4 * px1) * fat; }
      else { ctx.strokeStyle = T.core; ctx.globalAlpha = 0.95; ctx.lineWidth = Math.max(T.w * 0.7, 0.85 * px1); }
      ctx.stroke();
    }
  }
  // heads. Zoomed out (many shots, few px each): one batched halo + core disc path per type.
  // Up close: per-shot bloom sprites, spore wobble, torpedo engine + smoke.
  const dd = det();
  let nVis = 0;
  for (const e of es) if (e.x + 8 >= vL && e.x - 8 <= vR && e.y + 8 >= vT && e.y - 8 <= vB) nVis++;
  if (zoom < 1.8 || nVis > 28) {
    for (const type of ['flak', 'slug', 'spore', 'torpedo', 'bolt']) {
      const T = ESH[type];
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath(); let n = 0;
        for (const e of es) {
          if (e.type !== type || !(e.x + 8 >= vL && e.x - 8 <= vR && e.y + 8 >= vT && e.y - 8 <= vB)) continue;
          const rr = pass ? Math.max(T.head * 0.5, T.min * 0.5 * px1) : Math.max(T.head * T.glow * 0.45, T.min * 1.25 * px1) * (1 + 0.3 * gl);
          ctx.moveTo(e.x + rr, e.y); ctx.arc(e.x, e.y, rr, 0, TAU); n++;
        }
        if (!n) break;
        ctx.fillStyle = pass ? T.core : T.col; ctx.globalAlpha = pass ? 0.9 : 0.32 + 0.4 * gl; ctx.fill();
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
    drawLances(dt);
    return;
  }
  for (const e of es) {
    const T = ESH[e.type]; if (!T || e.type === 'lance' || e.beam) continue;
    if (!(e.x + 12 >= vL && e.x - 12 <= vR && e.y + 12 >= vT && e.y - 12 <= vB)) continue;
    const f = eshFx.get(e); if (!f) continue;
    let x = e.x, y = e.y;
    if (e.type === 'spore') {
      // organic wobble across the line, fading out near the target so it still lands where the sim says
      const p = e.T > 0 ? clamp01(e.t / e.T) : 0, w = Math.sin(time * 7 + f.ph) * 1.1 * Math.min(1, (1 - p) * 4);
      x += -f.uy * w; y += f.ux * w;
      glow(x - f.ux * 2.2, y - f.uy * 2.2, Math.max(T.head * 1.3, 2 * px1), T.col, 0.35);
      glow(x, y, Math.max(T.head * T.glow * (0.9 + 0.15 * Math.sin(time * 11 + f.ph)), T.min * 2.6 * px1), T.col, 0.75);
      ctx.fillStyle = T.core; ctx.globalAlpha = 0.9; circle(x, y, Math.max(T.head * 0.45, T.min * 0.45 * px1)); ctx.fill();
      continue;
    }
    const pul = e.type === 'flak' ? 0.8 + 0.2 * Math.sin(time * 30 + f.ph) : 1;
    glow(x, y, Math.max(T.head * T.glow, T.min * 2.4 * px1) * pul, T.col, e.type === 'needle' ? 0.5 : 0.8);
    if (e.type === 'torpedo') {
      // engine flare at the tail + smoke trail (pooled, dt-based)
      const tx = x - f.ux * T.len, ty = y - f.uy * T.len;
      glow(tx, ty, Math.max(2.2 * (0.8 + 0.3 * rnd()), 3 * px1), '#ff8a5a', 0.7);
      glow(x, y, Math.max(0.9, 1.6 * px1), '#ffffff', 0.8);
      if (dd >= 0.7 && nVis < 12) { f.puff += dt * 7; while (f.puff >= 1) { f.puff--; spawnP(tx + (rnd() - 0.5), ty + (rnd() - 0.5), -f.ux * 6 + (rnd() - 0.5) * 4, -f.uy * 6 + (rnd() - 0.5) * 4, 0.9, 1.1, '#2e3138', 3, 2); } }
    } else if (e.type === 'slug' && dd >= 0.7 && rnd() < 1 - Math.exp(-dt * 10)) {
      spawnP(x, y, -f.ux * 15 + (rnd() - 0.5) * 10, -f.uy * 15 + (rnd() - 0.5) * 10, 0.25, 0.5, T.col, 1, 4);
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
  drawLances(dt);
}
// Warden lance: an instant gold beam that snaps on, holds a beat, then necks down and fades
function drawLances(dt) {
  let any = false;
  for (let i = 0; i < MAXL; i++) {
    const L = lances[i]; if (L.t >= L.T) continue;
    L.t += dt; const p = clamp01(L.t / L.T), a = p < 0.15 ? 1 : (1 - p) / 0.85;
    if (!any) { any = true; ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; }
    const T = ESH.lance;
    ctx.beginPath(); ctx.moveTo(L.x1, L.y1); ctx.lineTo(L.x2, L.y2);
    ctx.strokeStyle = T.col; ctx.globalAlpha = 0.4 * a; ctx.lineWidth = Math.max(T.w * 3 * (0.4 + 0.6 * a), 2.4 * px1); ctx.stroke();
    ctx.strokeStyle = T.core; ctx.globalAlpha = a; ctx.lineWidth = Math.max(T.w * 0.6 * a, 0.9 * px1); ctx.stroke();
    glow(L.x1, L.y1, Math.max(3, 5 * px1), T.col, 0.7 * a);
    glow(L.x2, L.y2, Math.max(2.5, 4 * px1), T.core, 0.6 * a);
  }
  if (any) { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt'; }
}

/* ---------- particles / rings / flashes ---------- */
// staged squads sit just outside gun range; mark each with a dim red bracket on the band, brighter as its assault nears
const assaults = [];   // squads ordered in: { a: angle, t }
function drawAssaults(dt) {
  if (!assaults.length) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.strokeStyle = '#ff5a48';
  for (let i = assaults.length - 1; i >= 0; i--) {
    const e = assaults[i]; e.t += dt; const p = e.t / 0.6; if (p >= 1) { assaults.splice(i, 1); continue; }
    const R = 200 - 26 * (1 - (1 - p) * (1 - p));
    ctx.globalAlpha = 0.6 * (1 - p); ctx.lineWidth = 2 * px1; ctx.beginPath(); ctx.arc(0, 0, R, e.a - 0.13, e.a + 0.13); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
// a squad massing past the side of the screen: an arrowhead at the edge pointing to it
function edgeMark(x, y, heat, pulse) {
  const hw = cssW / 2 / K, d = 7 * px1, sd = x > camX ? 1 : -1, ex = camX + sd * (hw - 5 * px1), ey = camY + (y - camY) * (hw - 5 * px1) / Math.max(1, Math.abs(x - camX));
  ctx.fillStyle = '#ff5a48'; ctx.globalAlpha = 0.45 + 0.3 * heat + 0.2 * pulse;
  ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - sd * d, ey - d * 0.8); ctx.lineTo(ex - sd * d, ey + d * 0.8); ctx.closePath(); ctx.fill();
}
function drawStaging(s) {
  if (!s.squads || !s.squads.length || !s.bots) return;
  const byId = new Map(); for (const b of s.bots) if (b.hp > 0) byId.set(b.id, b);
  const BT = (typeof D !== 'undefined' && D.battle) || null, maxT = BT ? BT.maxStage : 9;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const sq of s.squads) {
    if (sq.done || sq.state !== 'stage') continue;
    let cx = 0, cy = 0, n = 0, rr = 0;
    for (const id of sq.members) { const b = byId.get(id); if (!b) continue; cx += b.x; cy += b.y; n++; }
    if (!n) continue;
    const a = Math.atan2(cy, cx), R = Math.hypot(cx / n, cy / n) - 10;
    for (const id of sq.members) { const b = byId.get(id); if (b) rr = Math.max(rr, Math.hypot(b.x - cx / n, b.y - cy / n)); }
    const span = Math.min(0.5, Math.max(0.1, (rr + 10) / Math.max(60, R))), heat = Math.min(1, sq.t / maxT);
    const pulse = 0.5 + 0.5 * Math.sin((sq.t + sq.id) * (3 + 5 * heat));
    if (glance() > 0.5 && Math.abs(cx / n - camX) > cssW / 2 / K + 4 * px1) { edgeMark(cx / n, cy / n, heat, pulse); continue; }
    ctx.strokeStyle = '#ff5a48'; ctx.globalAlpha = 0.12 + 0.18 * heat + 0.08 * pulse; ctx.lineWidth = (1.4 + 1.2 * heat) * px1;
    ctx.beginPath(); ctx.arc(0, 0, R, a - span, a + span); ctx.stroke();
    // end ticks pointing at the planet
    for (const e of [a - span, a + span]) { const c = Math.cos(e), sn = Math.sin(e);
      ctx.beginPath(); ctx.moveTo(c * R, sn * R); ctx.lineTo(c * (R - 5), sn * (R - 5)); ctx.stroke(); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawRings() {
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < MAXR; i++) {
    const r = rings[i]; if (r.t >= r.T || r.delay > 0) continue;
    const p = r.t / r.T, e = 1 - (1 - p) * (1 - p);
    let rad = r.r0 + (r.r1 - r.r0) * e;
    if (r.minPx > 0) rad = Math.max(rad, r.minPx * px1 * e);
    rad = nn(rad); if (rad <= 0 || !visible(r.x, r.y, rad + 4 * px1)) continue;
    if (r.img && IMG.shock) {
      const A = IMG.shock, W = rad / (A.d.ring || 0.45);
      ctx.globalAlpha = 0.85 * (1 - p) * (1 - p * 0.5);
      drawImg(A, r.x - W, r.y - W, W * 2, W * 2);
      continue;
    }
    if (r.fill) { ctx.fillStyle = r.col; ctx.globalAlpha = 0.35 * (1 - p) * (1 - p); circle(r.x, r.y, rad); ctx.fill(); }
    else { ctx.strokeStyle = r.col; ctx.globalAlpha = 0.9 * (1 - p); ctx.lineWidth = r.w * px1 * (1 - p * 0.6); circle(r.x, r.y, rad); ctx.stroke(); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawFlashes() {
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < MAXF; i++) {
    const f = flashes[i]; if (f.t >= f.T) continue;
    const p = f.t / f.T, k = 1 - p;
    const r = Math.max(f.r * (0.6 + 0.6 * Math.sqrt(p)), f.minPx * px1 * (0.7 + 0.5 * p));
    if (f.img && IMG.flash) {
      if (!visible(f.x, f.y, r * 1.6)) continue;
      ctx.globalAlpha = Math.min(1, f.a * k * k * 1.1);
      drawImg(IMG.flash, f.x - r * 1.6, f.y - r * 1.6, r * 3.2, r * 3.2);
      continue;
    }
    glow(f.x, f.y, r, f.col, f.a * k * k);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawParticles() {
  let setW = false;
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i]; if (p.life <= 0 || p.kind < 2) continue;
    if (p.x < vL || p.x > vR || p.y < vT || p.y > vB) continue;
    const a = p.life / p.max;
    if (p.kind === 3 && IMG.smoke) {
      const A = IMG.smoke, nf = A.cols * A.rows, w = Math.max(p.sz * 2.4, 3 * px1);
      place(p.x, p.y, p.rot * 0.05); ctx.globalAlpha = 0.5 * a;
      drawFrame(A, Math.min(nf - 1, Math.floor((1 - a) * nf)), -w / 2, -w / 2, w, w); setW = true;
    } else if (p.kind === 3) { ctx.fillStyle = p.col; ctx.globalAlpha = 0.3 * a; circle(p.x, p.y, p.sz); ctx.fill(); }
    else if (IMG.debris) {
      const w = Math.max(p.sz * 2.2, 2.2 * px1);
      place(p.x, p.y, p.rot); ctx.globalAlpha = Math.min(1, a * 2);
      drawFrame(IMG.debris, p.fr % (IMG.debris.cols * IMG.debris.rows), -w / 2, -w / 2, w, w); setW = true;
    } else {
      ctx.fillStyle = p.col; ctx.globalAlpha = Math.min(1, a * 2);
      const sz = Math.max(p.sz, 0.8 * px1), c = Math.cos(p.rot) * sz, sn = Math.sin(p.rot) * sz;
      ctx.beginPath(); ctx.moveTo(p.x + c, p.y + sn); ctx.lineTo(p.x - sn * 0.5, p.y + c * 0.5); ctx.lineTo(p.x - c, p.y - sn); ctx.closePath(); ctx.fill();
    }
  }
  if (setW) { setWorld(); setW = false; }
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const SP = IMG.spark;
  // draw budget: in a heavy brawl, draw every other spark a little brighter instead of all of them
  let nsp = 0;
  for (let i = 0; i < MAXP; i++) { const p = parts[i]; if (p.life > 0 && p.kind <= 1 && p.x >= vL && p.x <= vR && p.y >= vT && p.y <= vB) nsp++; }
  const stride = nsp > 90 ? 2 : 1, boost = stride > 1 ? 1.35 : 1;
  let sk = 0;
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i]; if (p.life <= 0 || p.kind > 1) continue;
    if (p.x < vL || p.x > vR || p.y < vT || p.y > vB) continue;
    if (stride > 1 && (sk++ & 1)) continue;
    const a = Math.min(1, p.life / p.max * boost);
    ctx.globalAlpha = a;
    if (p.kind === 1 && SP) {
      const v = Math.hypot(p.vx, p.vy), len = Math.max(p.sz * 3, v * 0.05, 3 * px1), h = Math.max(p.sz * 0.9, 1.2 * px1);
      place(p.x, p.y, Math.atan2(p.vy, p.vx)); drawImg(SP, -len, -h / 2, len, h); setW = true;
    } else if (p.kind === 1) {
      ctx.strokeStyle = p.col; ctx.lineWidth = Math.max(px1 * 0.9, p.sz * 0.5);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
    } else {
      const z = Math.max(px1, p.sz * (0.4 + 0.6 * a));
      ctx.fillStyle = p.col; ctx.fillRect(p.x - z / 2, p.y - z / 2, z, z);
    }
  }
  if (setW) setWorld();
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawNumbers() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (let i = 0; i < MAXN; i++) {
    const n = nums[i]; if (n.t >= 1) continue;
    const p = n.t, pop = p < 0.1 ? 1.25 - (p / 0.1) * 0.25 : 1;
    const sp = worldToScreen(n.x, n.y);
    const x = sp.x, y = sp.y - 8 - 22 * (1 - (1 - p) * (1 - p));
    if (x < -40 || x > cssW + 40 || y < -40 || y > cssH + 40) continue;
    ctx.globalAlpha = p < 0.6 ? 1 : Math.max(0, (1 - p) / 0.4);
    ctx.font = '800 ' + Math.round(n.sz * pop * 1.18) + 'px SDD, "Barlow Condensed", -apple-system, system-ui, sans-serif';
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(2,4,10,0.85)'; ctx.strokeText(n.txt, x, y);
    ctx.fillStyle = n.col; ctx.fillText(n.txt, x, y);
  }
  ctx.globalAlpha = 1; ctx.lineJoin = 'miter';
}
function drawScreenFx(s) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (gradeCan) {
    ctx.globalAlpha = 1; ctx.drawImage(gradeCan, 0, 0, cssW, cssH);
    if (warmCan) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(warmCan, 0, 0, cssW, cssH); ctx.globalCompositeOperation = 'source-over'; }
  } else if (gVignette) { ctx.globalAlpha = 1; ctx.fillStyle = gVignette; ctx.fillRect(0, 0, cssW, cssH); }
  const v = dangerT > 0 ? 0.5 * Math.abs(Math.sin(dangerT * 4)) : 0;   // the Dreadnought's arrival only: a lasting red screen hides red enemies
  if (v > 0.01 && gDanger) { ctx.globalAlpha = v; ctx.fillStyle = gDanger; ctx.fillRect(0, 0, cssW, cssH); }
  if (screenFlash > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = screenFlash * 0.35; ctx.fillStyle = screenFlashCol; ctx.fillRect(0, 0, cssW, cssH); ctx.globalCompositeOperation = 'source-over'; }
  ctx.globalAlpha = 1;
}

/* ---------- first-sighting enemy intro (intro.js decides when; this draws it) ---------- */
// the warp in the enemy's own colours, kept to reds / oranges / magentas: never the shield's emerald or the defenses' gold
const INTRO_COL = { mite: '#ff3a2a', dropper: '#ff8c2a', bulwark: '#ff9a3a', hive: '#e040c8', boss: '#ff6a3a', super: '#e0283f',
  gunship: '#ff5a3a', aegis: '#ff4a6a', jammer: '#b25cff', splitter: '#ff5a48', splinter: '#ff5a48' };
function introView() { const I = root.SDIntro; if (!I || !I.view) return null; let v; try { v = I.view(); } catch (e) { return null; }
  // a defense: where its gun is drawn this frame (guns glide to new spots when another is built), not where the sim already put it,
  // so the outline and the tag stay on the gun while it moves
  if (v && v.def && v.def !== 'station') { let st = null; for (const m of MST.values()) if (m.wp === v.def && (!st || m.id > st.id)) st = m;
    if (st) { v.x = Math.cos(st.ang) * P; v.y = Math.sin(st.ang) * P; } }
  return v; }
function drawIntroFx() {   // world space: a charge-up portal and a glow that builds, then resolves into the unit with a bright pop
  const v = introView(); if (!v || !v.fx || !isFinite(v.x) || !isFinite(v.y)) return;
  const col = v.def ? FR : (INTRO_COL[v.type] || '#ff5a3a'), R = Math.max(nn(v.size) * 0.5 * (v.def ? 1 : drawK(v.size)), 4 * px1), c = clamp01(v.charge), fade = 1 - smooth(v.T - 0.6, v.T, v.t);
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  if (v.def && c < 1) {   // a new defense deploys: a gold drop beam comes down from orbit onto its spot
    const d = Math.hypot(v.x, v.y) || 1, ux = v.x / d, uy = v.y / d, L = R * 14 * (1 - c * 0.35);
    const g = ctx.createLinearGradient(v.x, v.y, v.x + ux * L, v.y + uy * L);
    g.addColorStop(0, 'rgba(255,240,200,0.9)'); g.addColorStop(0.35, 'rgba(255,198,90,0.45)'); g.addColorStop(1, 'rgba(255,198,90,0)');
    ctx.globalAlpha = 0.35 + 0.55 * c; ctx.strokeStyle = g;
    ctx.lineWidth = Math.max(2 * px1, R * (0.9 - 0.5 * c)); ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(v.x + ux * L, v.y + uy * L); ctx.stroke();
    ctx.lineWidth = Math.max(1 * px1, R * 0.18); ctx.globalAlpha = 0.6 + 0.4 * c; ctx.stroke();
  }
  if (c < 1) {
    const rr = R * (1.3 + 4.2 * (1 - c) * (1 - c)), a = 0.25 + 0.6 * c;
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.6 * px1, R * 0.12);
    for (let i = 0; i < 3; i++) { const a0 = time * (2.2 + c * 3) + i * TAU / 3; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(v.x, v.y, nn(rr), a0, a0 + 1.1); ctx.stroke(); }
    ctx.globalAlpha = 0.18 + 0.3 * c; ctx.lineWidth = Math.max(0.8 * px1, R * 0.05); circle(v.x, v.y, rr * 1.18); ctx.stroke();
  }
  // the glow only lives while the unit warps in; once it has resolved nothing bright sits on it, so the unit itself reads (owner's ask)
  const live = c < 1 ? 1 : v.burst;
  if (live > 0.01) {
    glow(v.x, v.y, R * (2 + 1.6 * c), col, (0.16 + 0.22 * c) * live);
    if (c > 0.55) glow(v.x, v.y, R * 1.1, '#ffffff', Math.min(0.5, (c - 0.55) * 1.1) * live * live);
  }
  if (v.burst > 0) {
    const p = 1 - v.burst, e = 1 - (1 - p) * (1 - p);
    ctx.strokeStyle = col; ctx.globalAlpha = 0.7 * v.burst; ctx.lineWidth = Math.max(1.2 * px1, R * 0.08) * (1 - p * 0.5);
    circle(v.x, v.y, R * (1.3 + 4.5 * e)); ctx.stroke();
  }
  // held on screen: a thin pulsing outline around the unit (gold for our defenses, the enemy's own colour for enemies)
  const o = c >= 1 ? (1 - v.burst) * fade : 0;
  if (o > 0.01) {
    // one thin line close round the unit, a slow breath of light on it; a faint dark edge only so it reads on the bright planet
    const ph = 0.5 + 0.5 * Math.sin(time * 2.8), rr = R * 1.45, lw = Math.max(1.1 * px1, R * 0.045), lc = v.def ? FR : col;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(2,3,8,0.4)'; ctx.globalAlpha = o; ctx.lineWidth = lw * 1.9; circle(v.x, v.y, rr); ctx.stroke();
    ctx.strokeStyle = lc; ctx.globalAlpha = o * (0.6 + 0.4 * ph); ctx.lineWidth = lw; circle(v.x, v.y, rr); ctx.stroke();
    glow(v.x, v.y, rr * 1.15, lc, 0.08 * o * ph);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
}
function drawIntroSpot(s) {   // world space: a dark veil with a soft round hole on the unit, then the unit itself above it
  const v = introView(); if (!v || !v.fx || !isFinite(v.x) || !isFinite(v.y)) return;
  const a = clamp01(v.bars); if (a < 0.01) return;
  const R = Math.max(nn(v.size) * 0.5 * (v.def ? 1 : drawK(v.size)), 4 * px1), hole = Math.max(R * 3.4, 30 * px1);
  const g = ctx.createRadialGradient(v.x, v.y, hole, v.x, v.y, hole * 2.6);
  g.addColorStop(0, 'rgba(2,3,8,0)'); g.addColorStop(1, 'rgba(2,3,8,' + (0.66 * a).toFixed(3) + ')');
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = g; ctx.fillRect(vL, vT, vR - vL, vB - vT);
  const b = v.bot;
  if (b && b.hp > 0 && s.bots.indexOf(b) >= 0) {
    const n = hpQ.length;
    drawBot(b, s, 0, true); flushGlyphs(); flushBlendGlyphs(); flushWarps();
    hpQ.length = n;   // its health bar was already queued and drawn under the veil this frame
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
}
function drawIntroBars() {   // screen space: thin letterbox bars inside the play area, and the name tag beside the unit
  API._introTag = null;
  const v = introView(); if (!v) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const top = insetTop, bot = Math.min(cssH - insetBot, isFinite(v.sy) ? 2 * v.sy - insetTop : cssH - insetBot), bh = Math.round(Math.max(0, (bot - top)) * 0.11 * clamp01(v.bars));
  if (bh > 0) {   // anchored to the screen's edges (the HUD has faded): no strip of live battle above or below a bar (blind review, 2026-12-16)
    const a = clamp01(v.bars), bf = Math.round(Math.max(0, bot - top) * 0.11), th = (top + bf) * a, bb = (cssH - (bot - bf)) * a;
    ctx.globalAlpha = 0.9; ctx.fillStyle = '#020306'; ctx.fillRect(0, 0, cssW, th); ctx.fillRect(0, cssH - bb, cssW, bb); }
  if (v.tagA > 0.01 && isFinite(v.x) && isFinite(v.y)) {
    const col = v.def ? FR : (INTRO_COL[v.type] || '#ff5a3a'), sp = worldToScreen(v.x, v.y), rs = Math.max(6, nn(v.size) * 0.5 * (v.def ? 1 : drawK(v.size)) * K * 1.6);   // clears the pulsing outline (drawIntroFx)
    const F1 = '800 19px SDD, "Barlow Condensed", -apple-system, system-ui, sans-serif', F2 = '600 15px SDD, "Barlow Condensed", -apple-system, system-ui, sans-serif';
    ctx.font = F1; const w1 = ctx.measureText(v.name).width || 0; ctx.font = F2; let role = v.role || ''; let w2 = role ? (ctx.measureText('\u00b7 ' + role).width || 0) : 0;
    const pad = 10, gap = 7, h = 30; let w = pad * 2 + w1 + (role ? gap + w2 : 0);
    if (w > cssW - 16 && role) { role = ''; w2 = 0; w = pad * 2 + w1; }
    // beside the unit when it fits; otherwise above it (below if there is no room), never over it
    let x = sp.x + rs + 12, y = sp.y - h / 2, side = true;
    if (x + w > cssW - 8) { x = sp.x - rs - 12 - w; if (x < 8) side = false; }
    if (!side) { x = sp.x - w / 2; y = sp.y - rs - 12 - h; if (y < top + bh + 6) y = sp.y + rs + 12; }
    x = Math.max(8, Math.min(cssW - 8 - w, x)); y = Math.max(top + bh + 6, Math.min(bot - bh - 6 - h, y));
    const ts = v.tagS > 1 && !calmFx() ? v.tagS : 1;   // the tag slams in (scaled about its own centre)
    if (ts !== 1) { const qx = x + w / 2, qy = y + h / 2; ctx.setTransform(dpr * ts, 0, 0, dpr * ts, dpr * (qx - qx * ts), dpr * (qy - qy * ts)); }
    ctx.globalAlpha = v.tagA;
    ctx.fillStyle = 'rgba(8,10,16,0.84)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = col; ctx.globalAlpha = v.tagA * 0.7; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = col; ctx.fillRect(x, y, 2, h);
    ctx.beginPath();
    if (side) { const lx = x > sp.x ? x : x + w; ctx.moveTo(lx, y + h / 2); ctx.lineTo(sp.x + (x > sp.x ? rs : -rs), sp.y); }
    else { const up = y < sp.y; ctx.moveTo(sp.x, up ? y + h : y); ctx.lineTo(sp.x, sp.y + (up ? -rs : rs)); }
    ctx.stroke();
    ctx.globalAlpha = v.tagA; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = F1; ctx.fillStyle = '#ffffff'; ctx.fillText(v.name, x + pad, y + h / 2 + 0.5);
    if (role) { ctx.font = F2; ctx.fillStyle = v.def ? FR_HI : '#ffb4a4'; ctx.fillText('\u00b7 ' + role, x + pad + w1 + gap, y + h / 2 + 0.5); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    API._introTag = { x, y, w, h, s: ts, text: v.name + (role ? ' \u00b7 ' + role : ''), textW: w1 + (role ? gap + w2 : 0), pad };
  }
  API._introTap = null;
  if (v.tapA > 0.01) {   // the intro holds until a tap: say so, softly breathing, inside the bottom bar
    const br = calmFx() ? 1 : 0.62 + 0.38 * (0.5 + 0.5 * Math.cos((v.wait || 0) * 3.4));
    ctx.globalAlpha = v.tapA * br; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 15px SDD, "Barlow Condensed", -apple-system, system-ui, sans-serif'; ctx.fillStyle = '#fff0c8';
    const ty = bh > 16 ? bot - bh / 2 : Math.max(top + 20, cssH - insetBot - 26); if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
    ctx.fillText('TAP TO CONTINUE', cssW / 2, ty + 0.5); if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    API._introTap = { x: cssW / 2, y: ty, a: v.tapA };
  }
  ctx.globalAlpha = 1;
}

/* ---------- frame ---------- */
function frame(s, events, dtReal) {
  if (!ctx || !s) return;
  ZR = Sim && Sim.spinOf ? Sim.spinOf(s) : 0;
  if (!sized) resize(canvas.clientWidth || cssW, canvas.clientHeight || cssH, root.devicePixelRatio || 1, { top: 0, bottom: 0 });
  const dtR = Math.min(0.1, Math.max(0, +dtReal || 0));
  // camera (real time, so it stays responsive in slow motion)
  const Cam = root.SDCamera;
  if (Cam && Cam.update) {
    Cam.update(dtR, s);
    const g = Cam.get();
    camX = isFinite(g.x) ? g.x : 0; camY = isFinite(g.y) ? g.y : 0; zoom = isFinite(g.zoom) && g.zoom > 0 ? g.zoom : 1;
  }
  govern(+dtReal || 0);
  K = scale * zoom; px1 = 1 / K;
  if (events) for (let i = 0; i < events.length; i++) onEvent(events[i], s);
  // slow-motion hint for ui.js after a boss kill, an EMP or the planet's fall (slowBeat)
  if (slowT > 0) { const u = 1 - slowT / slowLen; API.timeScaleHint = slowTo + (1 - slowTo) * u * u; slowT = Math.max(0, slowT - dtR); }
  else API.timeScaleHint = 1;
  // an intro's near-pause (intro.js: eases to 0.1, holds, eases back); the lower of the two wins
  { const I = root.SDIntro, its = I && I.timeScale ? +I.timeScale() : 1; if (isFinite(its) && its < API.timeScaleHint) API.timeScaleHint = Math.max(0.05, its);
    const iv = introView(); introBot = iv && iv.fx && iv.bot ? iv.bot : null; }
  dtRealNow = dtR; trauma = Math.max(0, trauma - 1.4 * dtR);   // real time: a slow beat never stretches the shake
  const dt = dtR * API.timeScaleHint;
  time += dt;
  updateFx(dt);
  updateVfx(dt);
  // trauma shake, gentler when zoomed out
  // in screen px at any zoom (the old one shrank to under 3 px for a Dreadnought at battle zoom), and a smooth wobble in real time
  // rather than a new random spot every frame, so it reads as a jolt and not as jitter, at 60 and 120 Hz alike
  const t2 = trauma * trauma, W = (a, b, p) => 0.65 * Math.sin(shakeT * a + p) + 0.35 * Math.sin(shakeT * b + p * 2.3); shakeT = trauma > 0 ? shakeT + dtR : rnd() * 10;
  shX = 13 * t2 * W(61, 97, 0); shY = 13 * t2 * W(53, 109, 1.7); shR = (1.1 * Math.PI / 180) * t2 * W(47, 83, 3.1);
  if (API.calm) { shX = shY = shR = 0; screenFlash = 0; }   // reduce flashes / motion setting (ui_hud.js): no shake, no full-screen flash
  // visible world bounds (+margin for shake/rotation)
  const m = 24 * px1;
  const hw = cssW / 2 / K, hh = cssH / 2 / K, ox = (cx - cssW / 2) / K, oy = (cy - cssH / 2) / K;
  const extra = Math.abs(shR) * Math.max(hw, hh);
  vL = camX - hw - ox - m - extra; vR = camX + hw - ox + m + extra; vT = camY - hh - oy - m - extra; vB = camY + hh - oy + m + extra;

  drawSky();
  drawArena();
  drawPlanet(s);
  drawClouds(s);
  drawMounts(s, dt);
  drawShield(s, dt);
  drawWarnings(s);
  if (Sim && Sim.stationPos && (!Sim.built || Sim.built(s, 'station'))) {   // Command Core: the station appears once built
    drawStation(Sim.stationPos(s, 0), 1);
    if (Sim.has && Sim.has(s.meta, 'station', 'twinst')) drawStation(Sim.stationPos(s, 1), -1);
  }
  for (const b of s.bots) if (!b.boss) drawBot(b, s, dt);
  flushGlyphs(); flushBlendGlyphs();
  for (const b of s.bots) if (b.boss) drawBot(b, s, dt);
  flushGlyphs();
  drawRamWarn(s);
  flushWarps();
  drawGhosts(dt);
  { const t = sprLast; sprLast = sprNow; sprNow = t; sprNow.length = 0; }
  drawHpBars();
  drawE2Arcs(dt);
  drawDrones(s, dt);
  drawRailAim(s);
  drawBullets(s);
  drawShells(s, dt);
  drawBeams(s);
  drawW2(s, dt);
  drawAfterglows(dt);
  drawEShots(s, dt);
  drawSweep(s);
  drawBolts();
  drawSmoke();
  drawParticles();
  drawExpl();
  drawFlashes();
  drawRings();
  drawIntroSpot(s);  // an intro dims the battle around the unit it shows and draws that unit again on top, so nothing covers it
  drawIntroFx();     // first-sighting enemy intro: the played-up warp-in (intro.js)
  drawAssaults(dt);
  drawStaging(s);   // massing squads: a dim bracket on the staging band so the player sees where the next assault comes from
  // in-run decisions (ui_inrun.js): strike markers, focus reticle, selected gun's range (screen space; drawNumbers resets the transform)
  if (root.SDInRunFx && root.SDInRunFx.draw) { try { root.SDInRunFx.draw(ctx, s, dt, { dpr, K, w2s: worldToScreen }); } catch (e) { /* overlay never breaks the frame */ } ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
  flushHits();
  drawNumbers();
  drawScreenFx(s);
  drawIntroBars();   // letterbox bars and the name tag go over everything
}

Object.assign(API, { init, resize, frame, addTrauma, slowBeat, worldToScreen, screenToWorld, fmt, timeScaleHint: 1, assetsReady: 0,
  getView: () => ({ x: camX, y: camY, zoom, K, cx, cy }), _mounts: () => MST,
  perf: () => ({ dpr, deviceDpr: reqDpr, w: canvas ? canvas.width : 0, h: canvas ? canvas.height : 0, steppedDown: resI, sky: bgHeld }), _gov: gov });
root.SDRender = API;
if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
