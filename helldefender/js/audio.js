// Synthesised sound. Nothing is loaded; every sound is built from oscillators and noise.
let ctx = null, master = null, comp = null, noiseBuf = null, muted = false;
const last = {};

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch (e) { return; }
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5;
  comp.attack.value = 0.003; comp.release.value = 0.25;
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
  master.connect(comp); comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.9; }
export const isMuted = () => muted;

function gate(name, ms) {
  const t = performance.now();
  if (last[name] && t - last[name] < ms) return false;
  last[name] = t; return true;
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function noise(t, dur, f0, f1, q, peak, type = 'lowpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  s.playbackRate.value = 0.7 + Math.random() * 0.6;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}

function tone(t, dur, f0, f1, peak, type = 'sine', a = 0.004) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, a, peak, dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

// size: 0 (pebble) .. 1 (big bomb) .. 3 (hellbomb)
export function boom(size = 1) {
  if (!ctx) return;
  if (!gate('boom' + Math.round(size * 4), size > 1.5 ? 60 : 45)) return;
  const t = ctx.currentTime;
  const s = Math.min(3, size);
  noise(t, 0.25 + s * 0.45, 2400 + s * 600, 60, 0.7, 0.35 + s * 0.12);
  tone(t, 0.18 + s * 0.35, 110 + 40 / (s + 0.3), 30, 0.5 + s * 0.15, 'sine');
  if (s >= 0.8) noise(t + 0.02, 0.6 + s * 0.8, 500, 40, 1.2, 0.25 + s * 0.08);
  if (s >= 2) { tone(t, 2.2, 55, 18, 0.9, 'sine', 0.01); noise(t + 0.1, 2.6, 900, 30, 0.6, 0.5); }
}

export function thwip(tier = 0) {
  if (!ctx || !gate('thwip', 40)) return;
  const t = ctx.currentTime;
  if (tier === 0) { tone(t, 0.09, 900, 260, 0.25, 'triangle'); noise(t, 0.08, 3000, 900, 1, 0.12, 'bandpass'); }
  else if (tier <= 2) { tone(t, 0.16, 180, 60, 0.5); noise(t, 0.12, 1800, 300, 0.8, 0.25); }
  else if (tier === 4) { noise(t, 0.5, 4000, 600, 0.6, 0.25, 'bandpass'); tone(t, 0.3, 300, 900, 0.12, 'sawtooth'); }
  else { tone(t, 0.25, 140, 40, 0.7); noise(t, 0.25, 2500, 200, 0.7, 0.4); }
}

export function stretch(amount) {
  if (!ctx || !gate('stretch', 70)) return;
  const t = ctx.currentTime;
  tone(t, 0.06, 200 + amount * 500, 220 + amount * 520, 0.05, 'triangle');
}

export function hit() {
  if (!ctx || !gate('hit', 30)) return;
  const t = ctx.currentTime;
  noise(t, 0.07, 1400, 300, 1.5, 0.18, 'bandpass');
}

export function splat(size = 1) {
  if (!ctx || !gate('splat', 35)) return;
  const t = ctx.currentTime;
  // metal crunch: a clank, a burst of grit, a low thud
  tone(t, 0.07, 1400 - size * 300, 500, 0.12, 'square');
  tone(t + 0.01, 0.1, 620 - size * 120, 240, 0.1, 'square');
  noise(t, 0.12 + size * 0.06, 5000, 800, 0.8, 0.22 + size * 0.06, 'bandpass');
  tone(t, 0.14 + size * 0.06, 150 - size * 30, 45, 0.35 + size * 0.1, 'sine');
}

export function tick() {
  if (!ctx || !gate('tick', 45)) return;
  const t = ctx.currentTime;
  tone(t, 0.05, 2100 + Math.random() * 300, 2100, 0.035, 'square');
}

export function combo(tier) {
  if (!ctx) return;
  const t = ctx.currentTime;
  [523, 659, 784, 1047, 1319].slice(0, 2 + tier).forEach((f, i) => tone(t + i * 0.04, 0.22, f, f, 0.08, 'sawtooth'));
}

export function wallHit() {
  if (!ctx || !gate('wall', 120)) return;
  const t = ctx.currentTime;
  noise(t, 0.12, 700, 120, 2, 0.22, 'bandpass'); tone(t, 0.1, 140, 70, 0.18, 'square');
}

export function coin() {
  if (!ctx || !gate('coin', 50)) return;
  const t = ctx.currentTime;
  tone(t, 0.08, 1320, 1320, 0.06, 'square'); tone(t + 0.06, 0.14, 1760, 1760, 0.06, 'square');
}

export function buy() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [523, 659, 784].forEach((f, i) => tone(t + i * 0.05, 0.16, f, f, 0.12, 'triangle'));
}

export function deny() {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(t, 0.12, 200, 150, 0.15, 'square'); tone(t + 0.1, 0.14, 150, 110, 0.15, 'square');
}

export function evolve() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [262, 330, 392, 523, 659, 784].forEach((f, i) => tone(t + i * 0.06, 0.4, f, f, 0.1, 'sawtooth'));
  tone(t, 1.2, 65, 40, 0.6); noise(t, 1, 3000, 100, 0.5, 0.2);
}

export function horn() {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(t, 1.1, 98, 92, 0.35, 'sawtooth', 0.15); tone(t, 1.1, 147, 139, 0.2, 'sawtooth', 0.15);
}

export function charge() {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(t, 0.5, 200, 1200, 0.15, 'sawtooth');
}

export function whistle(dur = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(t, dur, 2200, 500, 0.08, 'sine', 0.05);
}

export function victory() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [392, 523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.08, 0.5, f, f, 0.1, 'triangle'));
}
