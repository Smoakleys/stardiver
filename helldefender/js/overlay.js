// 2D layer over the battle: damage numbers, combo callouts and coins flying to your gold.
import * as THREE from '../lib/three.js';

const v = new THREE.Vector3();

export class Overlay {
  constructor(canvas, camera) {
    this.cv = canvas; this.cx = canvas.getContext('2d'); this.camera = camera;
    this.nums = []; this.coins = []; this.combo = null;
    this.pending = 0;           // gold still in flight to the HUD
    this.onCoin = null;
    this.resize();
  }
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.cv.width = this.w * this.dpr; this.cv.height = this.h * this.dpr;
  }
  toScreen(x, y, z) {
    v.set(x, y, z).project(this.camera);
    return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h, v.z < 1];
  }
  num(x, y, z, value, kill) {
    if (value < 1) return;
    if (this.nums.length > 40) this.nums.shift();
    const [sx, sy, ok] = this.toScreen(x, y, z); if (!ok) return;
    const big = value >= 100;
    this.nums.push({ x: sx + (Math.random() - 0.5) * 16, y: sy, t: 0, life: 0.75, text: fmtN(value), kill, big });
  }
  coin(x, y, z, gold, target) {
    this.pending += gold;
    const [sx, sy, ok] = this.toScreen(x, y, z);
    if (!ok || this.coins.length > 28) { // too many in flight: bank it straight away
      this.pending -= gold; this.onCoin && this.onCoin(false); return;
    }
    this.coins.push({ sx, sy, t: -Math.random() * 0.12, life: 0.55 + Math.random() * 0.15, gold, tx: target[0], ty: target[1], bend: (Math.random() - 0.5) * 120 });
  }
  callout(text, tier) {
    this.combo = { text, tier, t: 0, life: 1.1 };
  }
  update(dt) {
    for (const n of this.nums) n.t += dt;
    this.nums = this.nums.filter(n => n.t < n.life);
    for (const c of this.coins) c.t += dt;
    const done = this.coins.filter(c => c.t >= c.life);
    if (done.length) { for (const c of done) this.pending -= c.gold; this.onCoin && this.onCoin(true); }
    this.coins = this.coins.filter(c => c.t < c.life);
    if (this.combo) { this.combo.t += dt; if (this.combo.t > this.combo.life) this.combo = null; }
    this.draw();
  }
  draw() {
    const x = this.cx, d = this.dpr;
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, this.w, this.h);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    for (const n of this.nums) {
      const k = n.t / n.life;
      const pop = k < 0.15 ? 1 + (1 - k / 0.15) * 0.6 : 1;
      const size = (n.big ? 30 : n.kill ? 24 : 19) * pop;
      x.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      x.font = `700 ${size}px Teko, Impact, sans-serif`;
      const yy = n.y - 46 * (1 - (1 - k) * (1 - k));
      x.lineWidth = 5; x.strokeStyle = '#1a0610'; x.strokeText(n.text, n.x, yy);
      x.fillStyle = n.big ? '#ffd24a' : n.kill ? '#ffe9b0' : '#ffffff'; x.fillText(n.text, n.x, yy);
    }
    x.globalAlpha = 1;
    for (const c of this.coins) {
      if (c.t < 0) continue;
      const k = c.t / c.life, e = k * k;                 // ease in: hangs, then zips to the counter
      const px = c.sx + (c.tx - c.sx) * e + Math.sin(k * Math.PI) * c.bend;
      const py = c.sy + (c.ty - c.sy) * e - Math.sin(k * Math.PI) * 60;
      const r = 7 * (1 - k * 0.3);
      x.fillStyle = '#6a3a00'; x.beginPath(); x.arc(px, py + 1.5, r, 0, 6.28); x.fill();
      x.fillStyle = '#ffd24a'; x.beginPath(); x.arc(px, py, r, 0, 6.28); x.fill();
      x.fillStyle = '#fff3c0'; x.beginPath(); x.arc(px - r * 0.3, py - r * 0.3, r * 0.35, 0, 6.28); x.fill();
    }
    if (this.combo) {
      const c = this.combo, k = c.t / c.life;
      const pop = k < 0.12 ? 0.4 + (k / 0.12) * 0.9 : k < 0.22 ? 1.3 - (k - 0.12) / 0.1 * 0.3 : 1;
      const size = (34 + c.tier * 8) * pop;
      x.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      x.save(); x.translate(this.w / 2, this.h * 0.3); x.rotate(-0.05);
      x.font = `700 ${size}px Teko, Impact, sans-serif`;
      const tw = x.measureText(c.text).width, fit = Math.min(1, this.w * 0.9 / tw);
      x.scale(fit, fit);
      x.lineWidth = 8; x.strokeStyle = '#2a0408'; x.strokeText(c.text, 0, 0);
      const g = x.createLinearGradient(0, -size / 2, 0, size / 2);
      g.addColorStop(0, '#fff2a0'); g.addColorStop(0.5, '#ffb030'); g.addColorStop(1, '#ff4a1a');
      x.fillStyle = g; x.fillText(c.text, 0, 0);
      x.restore(); x.globalAlpha = 1;
    }
  }
}

function fmtN(n) {
  n = Math.round(n);
  if (n < 1000) return '' + n;
  if (n < 1e6) return (n / 1000).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '') + 'K';
  return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
}
