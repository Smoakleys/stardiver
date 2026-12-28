// Particles, flashes, shockwaves, scorch marks, debris and screen shake.
import * as THREE from '../lib/three.js';
import { toon } from './style.js';

const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vA; varying vec3 vC;
uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / -mv.z;
  vA = aAlpha; vC = aColor;
}`;
const FRAG = `
varying float vA; varying vec3 vC;
uniform float uSoft;
void main(){
  vec2 p = gl_PointCoord*2.0-1.0; float d = dot(p,p);
  if(d>1.0) discard;
  float a = pow(1.0-d, uSoft) * vA;
  gl_FragColor = vec4(vC*a, a);
}`;
const FRAG_SMOKE = `
varying float vA; varying vec3 vC;
void main(){
  vec2 p = gl_PointCoord*2.0-1.0; float d = dot(p,p);
  if(d>1.0) discard;
  float a = (1.0-d)*(1.0-d)*vA;
  gl_FragColor = vec4(vC, a);
}`;

class Pool {
  constructor(scene, n, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.s0 = new Float32Array(n); this.s1 = new Float32Array(n);
    this.c0 = new Float32Array(n * 3); this.c1 = new Float32Array(n * 3);
    this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.a0 = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: additive ? FRAG : FRAG_SMOKE,
      uniforms: { uScale: { value: 300 }, uSoft: { value: 1.6 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = additive ? 3 : 2;
    scene.add(this.pts);
    this.live = 0;
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, drag = 1.5, grav = 0, a0 = 1) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.life[i] = life; this.max[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    this.c0[k] = c0.r; this.c0[k + 1] = c0.g; this.c0[k + 2] = c0.b;
    this.c1[k] = c1.r; this.c1[k + 1] = c1.g; this.c1[k + 2] = c1.b;
    this.drag[i] = drag; this.grav[i] = grav; this.a0[i] = a0;
  }
  update(dt) {
    const { n, pos, vel, life, max, s0, s1, c0, c1, col, size, alpha, drag, grav, a0 } = this;
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) { if (alpha[i] !== 0) { alpha[i] = 0; size[i] = 0; } continue; }
      life[i] -= dt;
      const k = i * 3;
      const f = Math.max(0, 1 - drag[i] * dt);
      vel[k] *= f; vel[k + 1] = vel[k + 1] * f - grav[i] * dt; vel[k + 2] *= f;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      if (pos[k + 1] < 0.05 && grav[i] > 0) { pos[k + 1] = 0.05; vel[k + 1] *= -0.3; }
      const t = 1 - Math.max(0, life[i]) / max[i];
      size[i] = s0[i] + (s1[i] - s0[i]) * Math.sqrt(t);
      const fade = t < 0.08 ? t / 0.08 : 1 - (t - 0.08) / 0.92;
      alpha[i] = a0[i] * Math.max(0, fade);
      const e = Math.min(1, t * 1.6);
      col[k] = c0[k] + (c1[k] - c0[k]) * e; col[k + 1] = c0[k + 1] + (c1[k + 1] - c0[k + 1]) * e; col[k + 2] = c0[k + 2] + (c1[k + 2] - c0[k + 2]) * e;
    }
    const g = this.pts.geometry.attributes;
    g.position.needsUpdate = g.aColor.needsUpdate = g.aSize.needsUpdate = g.aAlpha.needsUpdate = true;
  }
}

function radialTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const C = (h) => new THREE.Color(h);
export const COL = {
  white: C(0xfff6e0), yellow: C(0xffd24a), orange: C(0xff7a1a), red: C(0xd42a0a), deep: C(0x5a0c02),
  smoke: C(0x3a302c), smokeL: C(0x75665c), ash: C(0x1a1615), blood: C(0x7a0a0a), gold: C(0xffcf3a),
  blue: C(0x7fd8ff), green: C(0x9cff5a), dust: C(0xb09070), bone: C(0xb8bec6), ink: C(0x1c1e22),
};

export class FX {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.fire = new Pool(scene, 5000, true);
    this.smoke = new Pool(scene, 2400, false);
    this.trauma = 0; this.shakeT = 0;
    this.flashTex = radialTex([[0, 'rgba(255,250,230,1)'], [0.2, 'rgba(255,200,90,0.9)'], [0.5, 'rgba(255,90,20,0.35)'], [1, 'rgba(255,40,0,0)']]);
    this.flashes = [];
    for (let i = 0; i < 24; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
      s.visible = false; s.renderOrder = 4; scene.add(s); this.flashes.push({ s, t: 0, max: 1, size: 1 });
    }
    // shockwave rings
    const ringTex = radialTex([[0, 'rgba(255,255,255,0)'], [0.8, 'rgba(255,255,255,0)'], [0.9, 'rgba(255,210,150,0.8)'], [1, 'rgba(255,140,50,0)']]);
    this.rings = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; scene.add(m);
      this.rings.push({ m, t: 0, max: 1, r: 1 });
    }
    // scorch decals
    const scTex = radialTex([[0, 'rgba(8,4,3,0.6)'], [0.45, 'rgba(15,8,5,0.45)'], [0.8, 'rgba(25,12,8,0.15)'], [1, 'rgba(0,0,0,0)']]);
    this.scorchN = 140;
    this.scorch = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: scTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), this.scorchN);
    this.scorch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scorch.renderOrder = 1; scene.add(this.scorch);
    this.scorchData = []; this.scorchI = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.scorchN; i++) { this.scorch.setMatrixAt(i, zero); this.scorchData.push({ t: 0, r: 0, x: 0, z: 0, rot: 0 }); }
    // lava glow puddles (burning ground)
    const lavaTex = radialTex([[0, 'rgba(255,170,40,1)'], [0.4, 'rgba(255,80,10,0.7)'], [1, 'rgba(120,10,0,0)']]);
    this.burnN = 40;
    this.burn = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: lavaTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), this.burnN);
    this.burn.renderOrder = 2; scene.add(this.burn);
    this.burnData = []; this.burnI = 0;
    for (let i = 0; i < this.burnN; i++) { this.burn.setMatrixAt(i, zero); this.burnData.push({ t: 0, max: 1, r: 0, x: 0, z: 0, dps: 0 }); }
    // debris chunks
    this.debN = 260;
    this.deb = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 1 }), this.debN);
    this.deb.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.deb);
    this.debData = []; this.debI = 0;
    for (let i = 0; i < this.debN; i++) { this.deb.setMatrixAt(i, zero); this.debData.push({ t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1 }); }
    // gibs: chunky inked pieces in the demon's own colour
    this.gibN = 420;
    this.gib = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.12, 0.34), toon({ color: 0xffffff, metalness: 0.7, roughness: 0.35 }), this.gibN);
    this.gib.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gib.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.gibN * 3).fill(1), 3);
    this.gib.frustumCulled = false; scene.add(this.gib);
    this.gibData = []; this.gibI = 0;
    for (let i = 0; i < this.gibN; i++) { this.gib.setMatrixAt(i, zero); this.gibData.push({ t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1, sx: 1, sy: 1, sz: 1 }); }
    this.light = new THREE.PointLight(0xff8a3a, 0, 60, 1.6);
    this.light.position.set(0, 6, -20); scene.add(this.light);
    this.lightE = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  setScale(px) { this.fire.mat.uniforms.uScale.value = px; this.smoke.mat.uniforms.uScale.value = px; }

  shake(v, cap = 1) { this.trauma = Math.min(Math.max(this.trauma, 0) + v, Math.max(cap, this.trauma)); }

  flash(x, y, z, size, life = 0.25) {
    const f = this.flashes.find(f => f.t <= 0) || this.flashes[0];
    f.s.position.set(x, y, z); f.t = life; f.max = life; f.size = size; f.s.visible = true;
  }

  ring(x, z, r, life = 0.5) {
    const g = this.rings.find(g => g.t <= 0) || this.rings[0];
    g.m.position.set(x, 0.15, z); g.t = life; g.max = life; g.r = r; g.m.visible = true;
  }

  scorchAt(x, z, r) {
    const d = this.scorchData[this.scorchI]; const i = this.scorchI;
    this.scorchI = (this.scorchI + 1) % this.scorchN;
    d.t = 26; d.r = r; d.x = x; d.z = z; d.rot = Math.random() * 6.28; d.i = i;
  }

  burnAt(x, z, r, life, dps) {
    const d = this.burnData[this.burnI]; this.burnI = (this.burnI + 1) % this.burnN;
    d.t = life; d.max = life; d.r = r; d.x = x; d.z = z; d.dps = dps;
  }

  debris(x, y, z, n, power, col) {
    for (let k = 0; k < n; k++) {
      const d = this.debData[this.debI]; this.debI = (this.debI + 1) % this.debN;
      const a = Math.random() * 6.28, u = Math.random();
      d.p.set(x, y + 0.3, z);
      d.v.set(Math.cos(a) * power * (0.3 + u), power * (0.8 + Math.random()), Math.sin(a) * power * (0.3 + u));
      d.w.set(Math.random() * 12, Math.random() * 12, Math.random() * 12);
      d.t = 2.2 + Math.random(); d.s = 0.6 + Math.random() * 1.2;
    }
  }

  // tier: 0 pebble .. 6 hellbomb. r: blast radius in metres.
  explode(x, z, r, tier = 1, y = 0.2) {
    const big = Math.min(1, r / 8);
    const n = Math.round(8 + r * 5 + tier * 3);
    this.flash(x, y + r * 0.35, z, r * 3 + 1.5, 0.14 + big * 0.2);
    // fireball core: a few hot puffs, then cooler orange/red billows
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, u = Math.random(), sp = r * (1.5 + u * 3.5);
      const hot = i < n * 0.3;
      this.fire.spawn(x + Math.cos(a) * u * r * 0.35, y + u * r * 0.35, z + Math.sin(a) * u * r * 0.35,
        Math.cos(a) * sp * 0.7, sp * (0.35 + Math.random() * 0.8), Math.sin(a) * sp * 0.7,
        (hot ? 0.22 : 0.28 + Math.random() * 0.22) + big * 0.3, r * (hot ? 0.9 : 0.7) + 0.8, r * (hot ? 1.8 : 2.4) + 1.4,
        hot ? COL.yellow : COL.orange, Math.random() < 0.5 ? COL.red : COL.deep, 4, -3, hot ? 0.8 : 0.45);
    }
    // sparks
    const sparks = Math.round(8 + r * 5 + tier * 4);
    for (let i = 0; i < sparks; i++) {
      const a = Math.random() * 6.28, sp = 8 + Math.random() * (10 + r * 5);
      this.fire.spawn(x, y + 0.3, z, Math.cos(a) * sp, 6 + Math.random() * (8 + r * 3), Math.sin(a) * sp,
        0.5 + Math.random() * 0.8, 0.5, 0.2, COL.yellow, COL.red, 1.2, 22, 1);
    }
    // smoke column
    const sm = Math.round(2 + r * 1.2);
    for (let i = 0; i < sm; i++) {
      const a = Math.random() * 6.28, u = Math.random();
      this.smoke.spawn(x + Math.cos(a) * u * r * 0.6, y + 0.5 + u * r * 0.4, z + Math.sin(a) * u * r * 0.6,
        Math.cos(a) * r * 0.9, 2 + Math.random() * (2 + r * 0.6), Math.sin(a) * r * 0.9,
        0.7 + Math.random() * 0.6 + big * 1.0, r * 0.9 + 1, r * 2 + 1.5, COL.smokeL, COL.smokeL, 1.6, -0.6, 0.16);
    }
    // dust skirt
    for (let i = 0; i < Math.round(6 + r * 3); i++) {
      const a = Math.random() * 6.28, sp = r * (3 + Math.random() * 3);
      this.smoke.spawn(x, 0.4, z, Math.cos(a) * sp, 0.6, Math.sin(a) * sp, 0.7 + Math.random() * 0.6, r * 0.6, r * 1.8 + 1.5, COL.dust, COL.smoke, 3, 0, 0.4);
    }
    if (r >= 2.5) this.ring(x, z, r * 2.2, 0.35 + big * 0.35);
    this.scorchAt(x, z, r * 1.15);
    if (tier >= 2) this.debris(x, 0, z, Math.round(3 + r), 5 + r * 1.5);
    // lighting
    const e = 4 + r * 7;
    if (e >= this.lightE * 0.6) { this.light.position.set(x, 3 + r * 0.5, z); this.lightE = e; this.light.distance = 18 + r * 7; }
    this.shake(0.08 + big * 0.45 + tier * 0.03, 0.4 + big * 0.6);
  }

  // A demon bursting: chunks, a hot flash, embers, a puff of black smoke.
  pop(x, z, color, s = 1, hard = 0.5) {
    const c = new THREE.Color(color), bone = COL.bone;
    const n = Math.round(6 + s * 3);
    for (let k = 0; k < n; k++) {
      const d = this.gibData[this.gibI], i = this.gibI; this.gibI = (this.gibI + 1) % this.gibN;
      const a = Math.random() * 6.28, sp = (3 + Math.random() * 6) * (0.7 + hard * 0.6) * Math.sqrt(s);
      d.p.set(x + (Math.random() - 0.5) * s * 0.6, 0.4 + Math.random() * s * 0.8, z + (Math.random() - 0.5) * s * 0.6);
      d.v.set(Math.cos(a) * sp, 5 + Math.random() * 7 * (0.6 + hard), Math.sin(a) * sp);
      d.w.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      d.t = 1.1 + Math.random() * 0.7; d.s = (0.5 + Math.random() * 0.8) * Math.sqrt(s);
      d.sx = 0.6 + Math.random() * 0.8; d.sy = 0.6 + Math.random() * 0.8; d.sz = 0.6 + Math.random() * 0.8;
      this.gib.setColorAt(i, k < 2 ? bone : k === 2 ? COL.ink : c);
    }
    this.gib.instanceColor.needsUpdate = true;
    this.flash(x, 0.8 * s, z, 2.2 * s + 1, 0.1);
    for (let k = 0; k < 10 + s * 4; k++) {
      const a = Math.random() * 6.28, sp = 2 + Math.random() * 5;
      this.fire.spawn(x, 0.8 * s, z, Math.cos(a) * sp * 1.6, 4 + Math.random() * 8, Math.sin(a) * sp * 1.6, 0.35 + Math.random() * 0.4, 0.35, 0.08, COL.white, COL.yellow, 0.8, 22, 1);
    }
    for (let k = 0; k < 3; k++) this.smoke.spawn(x + (Math.random() - 0.5) * s, 0.6 * s, z + (Math.random() - 0.5) * s, (Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2, 1.1, 0.8 * s, 2.4 * s, COL.smoke, COL.smokeL, 1.5, -0.5, 0.38);
    this.scorchAt(x, z, 0.8 * s);
  }

  // A rock landing: dust and grit, no fire.
  // A robot blowing up: fireball, sparks, oily smoke.
  robotBoom(x, y, z, s = 1) {
    this.flash(x, y, z, 5.5 * s, 0.16);
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * 6.28, u = Math.random(), sp = (2 + Math.random() * 4) * Math.sqrt(s);
      this.fire.spawn(x, y, z, Math.cos(a) * sp * u, (Math.random() - 0.2) * sp, Math.sin(a) * sp * u, 0.32 + Math.random() * 0.3, 2.6 * s, 0.6 * s, COL.white, COL.orange, 3, -2, 0.9);
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * 6.28, sp = 5 + Math.random() * 10;
      this.fire.spawn(x, y, z, Math.cos(a) * sp, 3 + Math.random() * 9, Math.sin(a) * sp, 0.4 + Math.random() * 0.4, 0.4, 0.1, COL.white, COL.yellow, 0.6, 24, 1);
    }
    for (let i = 0; i < 7; i++) this.smoke.spawn(x + (Math.random() - 0.5) * s, y, z + (Math.random() - 0.5) * s, (Math.random() - 0.5) * 2, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 2, 1.2 + Math.random() * 0.6, 1.4 * s, 3.6 * s, COL.ash, COL.smoke, 1.2, -0.4, 0.6);
  }
  thud(x, z, r) {
    this.flash(x, 0.6, z, 2.6, 0.09);
    this.ring(x, z, r * 1.15, 0.32);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.28, sp = 3 + Math.random() * 6;
      this.smoke.spawn(x, 0.3, z, Math.cos(a) * sp, 1 + Math.random() * 2, Math.sin(a) * sp, 0.6 + Math.random() * 0.4, 0.8, r * 1.8, i % 2 ? COL.bone : COL.smoke, COL.smokeL, 3, 0, 0.8);
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 6.28, sp = 3 + Math.random() * 5;
      this.fire.spawn(x, 0.3, z, Math.cos(a) * sp, 4 + Math.random() * 4, Math.sin(a) * sp, 0.4, 0.35, 0.15, COL.yellow, COL.orange, 1, 22, 0.8);
    }
    this.debris(x, 0, z, 6, 6);
    this.scorchAt(x, z, r * 0.7);
    this.shake(0.08, 0.22);
  }

  // A full hellbomb: blinding core, rising mushroom, enormous ring.
  hellbomb(x, z, r) {
    this.explode(x, z, r * 0.6, 6);
    this.flash(x, 6, z, r * 5, 0.55);
    this.ring(x, z, r * 3.2, 1.1);
    for (let i = 0; i < 200; i++) {
      const a = Math.random() * 6.28, u = Math.sqrt(Math.random());
      const h = Math.random();
      // stem
      if (i < 80) {
        this.fire.spawn(x + Math.cos(a) * u * r * 0.18, 0.5 + h * 4, z + Math.sin(a) * u * r * 0.18,
          Math.cos(a) * 1.5, 10 + h * 16, Math.sin(a) * 1.5, 1.6 + Math.random() * 1.2, 3, 7, COL.yellow, COL.deep, 0.9, 2, 0.4);
      } else {
        // cap rolling outward
        this.fire.spawn(x + Math.cos(a) * u * r * 0.25, 16 + h * 6, z + Math.sin(a) * u * r * 0.25,
          Math.cos(a) * (6 + u * 10), 3 + h * 5, Math.sin(a) * (6 + u * 10), 2.2 + Math.random() * 1.4, 4, 10, COL.orange, COL.deep, 0.8, 0.5, 0.35);
      }
    }
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * 6.28, u = Math.random();
      this.smoke.spawn(x + Math.cos(a) * u * r * 0.3, 2 + u * 22, z + Math.sin(a) * u * r * 0.3,
        Math.cos(a) * (3 + u * 8), 5 + u * 9, Math.sin(a) * (3 + u * 8), 4 + Math.random() * 3, 6, 16, COL.smokeL, COL.ash, 0.5, -0.4, 0.55);
    }
    for (let i = 0; i < 80; i++) {
      const a = Math.random() * 6.28, sp = r * 2.6;
      this.smoke.spawn(x, 0.6, z, Math.cos(a) * sp, 0.5, Math.sin(a) * sp, 2 + Math.random(), 4, 14, COL.dust, COL.smoke, 1.4, 0, 0.7);
    }
    this.debris(x, 0, z, 60, 22);
    this.burnAt(x, z, r * 0.9, 6, 0);
    this.light.position.set(x, 12, z); this.lightE = 45; this.light.distance = 120;
    this.shake(1.3, 1.6);
  }

  trailPuff(x, y, z, kind) {
    switch (kind) {
      case 'stone': this.fire.spawn(x, y, z, 0, 0, 0, 0.16, 0.42, 0.05, COL.white, COL.yellow, 0, 0, 0.45); break;
      case 'pot': this.fire.spawn(x, y, z, (Math.random() - 0.5), 1, (Math.random() - 0.5), 0.35, 1.1, 0.3, COL.yellow, COL.red, 2, -2); break;
      case 'bomb': this.fire.spawn(x, y + 0.35, z, 0, 0, 0, 0.18, 0.6, 0.1, COL.white, COL.orange, 0, 0);
        this.smoke.spawn(x, y, z, 0, 0.4, 0, 0.6, 0.4, 1.4, COL.smokeL, COL.smoke, 1, 0, 0.35); break;
      case 'shell': case 'bomblet': this.smoke.spawn(x, y, z, 0, 0.3, 0, 0.5, 0.4, 1.2, COL.smokeL, COL.smoke, 1, 0, 0.3); break;
      case 'rocket':
        this.fire.spawn(x, y, z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0.22, 1.4, 0.4, COL.white, COL.orange, 3, 0);
        this.smoke.spawn(x, y, z, 0, 0.6, 0, 1.0, 0.6, 2.2, COL.smokeL, COL.smoke, 1, -0.3, 0.45); break;
      case 'orb': case 'hellbomb':
        for (let i = 0; i < 2; i++) this.fire.spawn(x, y, z, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0.45, kind === 'orb' ? 2.6 : 4, 0.5, COL.white, COL.red, 2, -1);
        this.smoke.spawn(x, y, z, 0, 0.5, 0, 1.2, 1, 3, COL.smokeL, COL.smoke, 1, -0.3, 0.4); break;
      case 'meteor':
        for (let i = 0; i < 3; i++) this.fire.spawn(x, y, z, (Math.random() - 0.5) * 4, 2, (Math.random() - 0.5) * 4, 0.5, 4, 1, COL.white, COL.red, 2, -1);
        this.smoke.spawn(x, y, z, 0, 0, 0, 1.6, 2, 5, COL.smokeL, COL.smoke, 1, 0, 0.5); break;
    }
  }

  blood(x, y, z, n = 6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, sp = 2 + Math.random() * 5;
      this.smoke.spawn(x, y, z, Math.cos(a) * sp, 3 + Math.random() * 5, Math.sin(a) * sp, 0.5 + Math.random() * 0.4, 0.5, 0.3, COL.blood, COL.deep, 1, 22, 0.9);
    }
  }

  burnEmbers(x, z, r) {
    const a = Math.random() * 6.28, u = Math.sqrt(Math.random()) * r;
    this.fire.spawn(x + Math.cos(a) * u, 0.3, z + Math.sin(a) * u, 0, 2 + Math.random() * 3, 0, 0.5 + Math.random() * 0.5, 1.2, 0.2, COL.yellow, COL.red, 1, -2, 0.9);
  }

  coins(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      this.fire.spawn(x, y + 0.5, z, Math.cos(a) * 2, 7 + Math.random() * 3, Math.sin(a) * 2, 0.6, 0.5, 0.35, COL.gold, COL.gold, 0.5, 20, 1);
    }
  }

  update(dt, realDt, camBase) {
    this.fire.update(dt); this.smoke.update(dt);
    for (const f of this.flashes) {
      if (f.t <= 0) continue; f.t -= dt;
      if (f.t <= 0) { f.s.visible = false; continue; }
      const k = f.t / f.max;
      f.s.material.opacity = Math.min(0.85, k * 1.3);
      const sc = f.size * (1.1 - k * 0.4); f.s.scale.set(sc, sc, sc);
    }
    for (const g of this.rings) {
      if (g.t <= 0) continue; g.t -= dt;
      if (g.t <= 0) { g.m.visible = false; continue; }
      const k = 1 - g.t / g.max;
      const s = g.r * (0.2 + 0.8 * (1 - (1 - k) * (1 - k)));
      g.m.scale.set(s, s, s); g.m.material.opacity = (1 - k) * 0.7;
    }
    const m = this._m, q = this._q, v = this._v, s = this._s;
    let dirty = false;
    for (let i = 0; i < this.scorchN; i++) {
      const d = this.scorchData[i];
      if (d.t <= 0) continue; d.t -= dt; dirty = true;
      const k = d.t <= 0 ? 0 : Math.min(1, d.t / 6) * Math.min(1, (26 - d.t) * 12 + 0.2);
      q.setFromAxisAngle(this._up || (this._up = new THREE.Vector3(0, 1, 0)), d.rot);
      v.set(d.x, 0.04 + (i % 7) * 0.002, d.z); s.setScalar(d.r * Math.max(0.001, k));
      m.compose(v, q, s); this.scorch.setMatrixAt(i, m);
    }
    if (dirty) this.scorch.instanceMatrix.needsUpdate = true;
    dirty = false;
    for (let i = 0; i < this.burnN; i++) {
      const d = this.burnData[i];
      if (d.t <= 0) continue; d.t -= dt; dirty = true;
      const k = d.t <= 0 ? 0 : Math.min(1, d.t / 1.2) * (0.85 + Math.sin(performance.now() * 0.01 + i) * 0.15);
      v.set(d.x, 0.08, d.z); s.setScalar(d.r * Math.max(0.001, k)); q.identity();
      m.compose(v, q, s); this.burn.setMatrixAt(i, m);
      if (Math.random() < d.r * 0.6 * dt * 20) this.burnEmbers(d.x, d.z, d.r);
    }
    if (dirty) this.burn.instanceMatrix.needsUpdate = true;
    dirty = false;
    for (let i = 0; i < this.debN; i++) {
      const d = this.debData[i];
      if (d.t <= 0) continue; d.t -= dt; dirty = true;
      d.v.y -= 26 * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.12) { d.p.y = 0.12; d.v.y *= -0.35; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.6); }
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      q.setFromEuler(d.r); s.setScalar(d.t <= 0 ? 0 : d.s * Math.min(1, d.t * 2));
      m.compose(d.p, q, s); this.deb.setMatrixAt(i, m);
    }
    if (dirty) this.deb.instanceMatrix.needsUpdate = true;
    dirty = false;
    for (let i = 0; i < this.gibN; i++) {
      const d = this.gibData[i];
      if (d.t <= 0) continue; d.t -= dt; dirty = true;
      d.v.y -= 30 * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.15) { d.p.y = 0.15; d.v.y *= -0.4; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.5); }
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      q.setFromEuler(d.r);
      const k = d.t <= 0 ? 0 : d.s * Math.min(1, d.t * 3);
      s.set(k * d.sx, k * d.sy, k * d.sz);
      m.compose(d.p, q, s); this.gib.setMatrixAt(i, m);
    }
    if (dirty) this.gib.instanceMatrix.needsUpdate = true;
    this.lightE *= Math.max(0, 1 - realDt * 7);
    this.light.intensity = this.lightE * 6;
    // shake (real time so slow-motion keeps a readable rumble)
    this.trauma = Math.max(0, this.trauma - realDt * 1.6);
    this.shakeT += realDt;
    const sh = this.trauma * this.trauma;
    const t = this.shakeT * 30;
    this.camera.position.set(
      camBase.x + sh * 0.9 * (Math.sin(t * 1.3) + Math.sin(t * 2.7) * 0.5),
      camBase.y + sh * 0.7 * (Math.sin(t * 1.7 + 2) + Math.sin(t * 3.1) * 0.5),
      camBase.z + sh * 0.4 * Math.sin(t * 1.1 + 4));
  }
}
