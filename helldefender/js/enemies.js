// The horde. One instanced mesh per enemy kind; bodies get flung by blasts.
import * as THREE from '../lib/three.js';
import { mergeGeometries } from '../lib/three.js';
import { ENEMIES, STOP_Z } from './data.js';
import { toon, inkMat } from './style.js';

function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  geo = geo.toNonIndexed();
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  const c = new THREE.Color(color); const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
  return geo;
}

// All models face -z... they walk toward +z, so their front is +z.
function model(kind) {
  const B = THREE;
  const P = [];
  const eye = 0xffe04a;
  if (kind === 'imp') {
    P.push(part(new B.CylinderGeometry(0.28, 0.36, 0.7, 6), 0xff3a22, 0, 0.75, 0));
    P.push(part(new B.SphereGeometry(0.26, 7, 5), 0xff5a30, 0, 1.25, 0.04));
    P.push(part(new B.ConeGeometry(0.07, 0.3, 4), 0x2a1410, -0.15, 1.5, 0, 0, 0, 0.4));
    P.push(part(new B.ConeGeometry(0.07, 0.3, 4), 0x2a1410, 0.15, 1.5, 0, 0, 0, -0.4));
    P.push(part(new B.BoxGeometry(0.08, 0.05, 0.04), eye, -0.09, 1.28, 0.25));
    P.push(part(new B.BoxGeometry(0.08, 0.05, 0.04), eye, 0.09, 1.28, 0.25));
    P.push(part(new B.CylinderGeometry(0.09, 0.07, 0.45, 5), 0x701810, -0.14, 0.22, 0));
    P.push(part(new B.CylinderGeometry(0.09, 0.07, 0.45, 5), 0x701810, 0.14, 0.22, 0));
    P.push(part(new B.CylinderGeometry(0.06, 0.05, 0.5, 5), 0x8a2014, -0.36, 0.8, 0.1, 0.5, 0, 0.3));
    P.push(part(new B.CylinderGeometry(0.06, 0.05, 0.5, 5), 0x8a2014, 0.36, 0.8, 0.1, 0.5, 0, -0.3));
    P.push(part(new B.ConeGeometry(0.05, 0.5, 4), 0x701810, 0, 0.6, -0.35, -1.1));
  } else if (kind === 'runner') {
    P.push(part(new B.CylinderGeometry(0.2, 0.26, 0.75, 6), 0xe03ab8, 0, 0.8, 0, 0.45));
    P.push(part(new B.ConeGeometry(0.22, 0.5, 6), 0xff5ad8, 0, 1.25, 0.3, 1.5));
    P.push(part(new B.BoxGeometry(0.06, 0.04, 0.04), 0x9cff5a, -0.07, 1.27, 0.48));
    P.push(part(new B.BoxGeometry(0.06, 0.04, 0.04), 0x9cff5a, 0.07, 1.27, 0.48));
    P.push(part(new B.CylinderGeometry(0.07, 0.05, 0.55, 5), 0x3a1028, -0.12, 0.25, 0));
    P.push(part(new B.CylinderGeometry(0.07, 0.05, 0.55, 5), 0x3a1028, 0.12, 0.25, 0));
    P.push(part(new B.ConeGeometry(0.05, 0.5, 4), 0xd8d0c0, -0.28, 0.85, 0.35, 1.3));
    P.push(part(new B.ConeGeometry(0.05, 0.5, 4), 0xd8d0c0, 0.28, 0.85, 0.35, 1.3));
  } else if (kind === 'brute') {
    P.push(part(new B.BoxGeometry(0.95, 0.85, 0.7), 0xd42820, 0, 0.95, 0));
    P.push(part(new B.SphereGeometry(0.55, 8, 6), 0xe83a28, 0, 1.35, -0.05, 0, 0, 0, 1.2, 0.8, 1));
    P.push(part(new B.SphereGeometry(0.22, 7, 5), 0x8a2a1a, 0, 1.55, 0.35));
    P.push(part(new B.ConeGeometry(0.1, 0.5, 5), 0xe8dcc0, -0.32, 1.85, 0.2, 0.3, 0, 0.5));
    P.push(part(new B.ConeGeometry(0.1, 0.5, 5), 0xe8dcc0, 0.32, 1.85, 0.2, 0.3, 0, -0.5));
    P.push(part(new B.BoxGeometry(0.09, 0.06, 0.04), eye, -0.08, 1.58, 0.55));
    P.push(part(new B.BoxGeometry(0.09, 0.06, 0.04), eye, 0.08, 1.58, 0.55));
    P.push(part(new B.CylinderGeometry(0.2, 0.26, 0.9, 6), 0x5a1410, -0.62, 0.8, 0.1, 0.2, 0, 0.15));
    P.push(part(new B.CylinderGeometry(0.2, 0.26, 0.9, 6), 0x5a1410, 0.62, 0.8, 0.1, 0.2, 0, -0.15));
    P.push(part(new B.SphereGeometry(0.24, 6, 5), 0x3a0e0a, -0.66, 0.3, 0.2));
    P.push(part(new B.SphereGeometry(0.24, 6, 5), 0x3a0e0a, 0.66, 0.3, 0.2));
    P.push(part(new B.CylinderGeometry(0.2, 0.17, 0.55, 6), 0x3a0e0a, -0.25, 0.27, 0));
    P.push(part(new B.CylinderGeometry(0.2, 0.17, 0.55, 6), 0x3a0e0a, 0.25, 0.27, 0));
    for (let i = 0; i < 4; i++) P.push(part(new B.ConeGeometry(0.08, 0.35, 4), 0xe8dcc0, -0.3 + i * 0.2, 1.45, -0.4, -0.8));
  } else if (kind === 'knight') {
    P.push(part(new B.CylinderGeometry(0.3, 0.36, 0.8, 7), 0x9a8ab8, 0, 0.8, 0));
    P.push(part(new B.CylinderGeometry(0.24, 0.26, 0.38, 7), 0xb0a0d0, 0, 1.38, 0));
    P.push(part(new B.BoxGeometry(0.34, 0.06, 0.05), 0xff3a10, 0, 1.38, 0.25));
    P.push(part(new B.ConeGeometry(0.06, 0.35, 4), 0x2a2a2e, 0, 1.7, 0));
    P.push(part(new B.BoxGeometry(0.65, 0.85, 0.1), 0x3a3a42, 0.05, 0.85, 0.42));
    P.push(part(new B.BoxGeometry(0.12, 0.6, 0.12), 0xb0281a, 0.05, 0.85, 0.48));
    P.push(part(new B.CylinderGeometry(0.1, 0.08, 0.5, 5), 0x2a2a30, -0.14, 0.22, 0));
    P.push(part(new B.CylinderGeometry(0.1, 0.08, 0.5, 5), 0x2a2a30, 0.14, 0.22, 0));
    P.push(part(new B.BoxGeometry(0.05, 1.1, 0.05), 0xc0c0c8, -0.42, 1.0, 0.2, 0.4));
  } else {
    // demon lord
    P.push(part(new B.CylinderGeometry(0.5, 0.7, 1.1, 8), 0x8a1010, 0, 1.05, 0));
    P.push(part(new B.SphereGeometry(0.42, 9, 7), 0xa01810, 0, 1.85, 0.05));
    P.push(part(new B.SphereGeometry(0.2, 8, 6), 0xff6a10, 0, 1.2, 0.48));
    P.push(part(new B.ConeGeometry(0.12, 0.9, 6), 0x1a0806, -0.35, 2.35, 0, -0.2, 0, 0.7));
    P.push(part(new B.ConeGeometry(0.12, 0.9, 6), 0x1a0806, 0.35, 2.35, 0, -0.2, 0, -0.7));
    P.push(part(new B.BoxGeometry(0.12, 0.07, 0.05), 0xfff070, -0.13, 1.9, 0.4));
    P.push(part(new B.BoxGeometry(0.12, 0.07, 0.05), 0xfff070, 0.13, 1.9, 0.4));
    P.push(part(new B.CylinderGeometry(0.18, 0.22, 1.1, 7), 0x2a0606, -0.7, 1.1, 0.1, 0.1, 0, 0.3));
    P.push(part(new B.CylinderGeometry(0.18, 0.22, 1.1, 7), 0x2a0606, 0.7, 1.1, 0.1, 0.1, 0, -0.3));
    P.push(part(new B.CylinderGeometry(0.22, 0.18, 0.6, 7), 0x1a0404, -0.28, 0.3, 0));
    P.push(part(new B.CylinderGeometry(0.22, 0.18, 0.6, 7), 0x1a0404, 0.28, 0.3, 0));
    // wings
    P.push(part(new B.ConeGeometry(0.7, 1.6, 3), 0x5a0a2a, -0.9, 1.7, -0.35, 0, 0, 1.0, 1, 1, 0.12));
    P.push(part(new B.ConeGeometry(0.7, 1.6, 3), 0x5a0a2a, 0.9, 1.7, -0.35, 0, 0, -1.0, 1, 1, 0.12));
    // great blade
    P.push(part(new B.BoxGeometry(0.12, 1.8, 0.3), 0xff5a10, 0.85, 1.4, 0.4, 0.3));
  }
  const g = mergeGeometries(P); g.computeBoundingSphere();
  return g;
}

const CAP = { imp: 800, runner: 360, brute: 160, knight: 260, lord: 4 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Horde {
  constructor(scene) {
    this.scene = scene;
    this.kinds = {};
    const mat = toon({ vertexColors: true });
    const shadowTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
    })();
    let total = 0;
    for (const k of Object.keys(CAP)) {
      const mesh = new THREE.InstancedMesh(model(k), mat, CAP[k]);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[k] * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0; mesh.frustumCulled = false;
      scene.add(mesh);
      // ink outline shares the body's instance matrices
      const ink = new THREE.InstancedMesh(mesh.geometry, inkMat(0.045), CAP[k]);
      ink.instanceMatrix = mesh.instanceMatrix; ink.count = 0; ink.frustumCulled = false;
      scene.add(ink);
      this.kinds[k] = { mesh, ink, list: [] };
      total += CAP[k];
    }
    this.shadow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }), total);
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadow.frustumCulled = false; this.shadow.renderOrder = 1; this.shadow.count = 0;
    scene.add(this.shadow);
    this.all = [];        // every live or tumbling body
    this.pops = [];       // bodies that just burst, for main to dress with effects
    this.hits = [];       // damage dealt this frame, for the numbers
    this.alive = 0;
    this.wallHalf = 7;
  }

  clear() { this.all.length = 0; this.alive = 0; for (const k in this.kinds) this.kinds[k].list.length = 0; }

  spawn(type, x, z, hpMul) {
    const d = ENEMIES[type];
    if (this.kinds[type].list.length >= CAP[type]) return null;
    const e = {
      type, d, x, z, y: 0, hp: d.hp * hpMul, max: d.hp * hpMul,
      speed: d.speed * (0.85 + Math.random() * 0.3), phase: Math.random() * 6.28,
      tx: (Math.random() * 2 - 1) * this.wallHalf * 0.92, slot: (Math.random() * 1.2),
      state: 'walk', vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, wx: 0, wz: 0, ry: 0,
      flash: 0, burn: 0, burnDps: 0, stun: 0, t: 0, dead: false, rise: 0.6,
    };
    this.kinds[type].list.push(e); this.all.push(e); this.alive++;
    return e;
  }

  // Apply blast damage. Returns array of killed enemies.
  blast(x, z, r, dmg, knock, burnDps = 0, y = 0) {
    const kills = [];
    const r2 = r * r;
    for (const e of this.all) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z;
      const er = e.d.r;
      const d2 = dx * dx + dz * dz;
      const rr = r + er;
      if (d2 > rr * rr) continue;
      if (y > 3 && e.type !== 'lord') continue;
      const d = Math.sqrt(d2);
      const fall = Math.max(0.35, 1 - Math.max(0, d - er) / r * 0.65);
      const dealt = Math.min(e.hp, dmg * fall);
      e.hp -= dmg * fall;
      e.flash = 0.09;
      this.hits.push({ x: e.x, y: e.y + 1.4 * e.d.s, z: e.z, dmg: dealt, kill: e.hp <= 0 });
      if (burnDps > 0) { e.burn = Math.max(e.burn, 2.2); e.burnDps = Math.max(e.burnDps, burnDps); }
      const nx = d > 0.01 ? dx / d : Math.random() - 0.5, nz = d > 0.01 ? dz / d : Math.random() - 0.5;
      const push = knock * fall / e.d.mass;
      if (e.hp <= 0) { this.kill(e, nx, nz, push + 2, true); kills.push(e); }
      else if (push > 1.2 && e.type !== 'lord') { e.state = 'stagger'; e.vx = nx * push * 0.6; e.vz = nz * push * 0.6; e.vy = Math.min(6, push * 0.4); e.stun = 0.35; }
    }
    return kills;
  }

  ignite(x, z, r, dps) {
    for (const e of this.all) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z, rr = r + e.d.r;
      if (dx * dx + dz * dz > rr * rr) continue;
      e.burn = Math.max(e.burn, 0.6); e.burnDps = Math.max(e.burnDps, dps);
    }
  }

  // Wave lost: survivors sink back into the earth.
  sinkAll() {
    for (const e of this.all) if (!e.dead) { e.dead = true; e.state = 'sink'; e.t = 0; }
    this.alive = 0;
  }

  hitOne(e, dmg) {
    if (e.dead) return false;
    this.hits.push({ x: e.x, y: e.y + 1.4 * e.d.s, z: e.z, dmg: Math.min(e.hp, dmg), kill: e.hp <= dmg });
    e.hp -= dmg; e.flash = 0.07;
    if (e.hp <= 0) { this.kill(e, 0, -1, 3, false); return true; }
    return false;
  }

  kill(e, nx, nz, push, blast) {
    e.dead = true; this.alive--;
    e.state = 'fly'; e.t = 0;
    const up = blast ? Math.min(30, 8 + push * 1.3) : 5;
    const out = blast ? Math.min(22, push) : 1.5;
    e.vx = nx * out + (Math.random() - 0.5) * 3; e.vz = nz * out + (Math.random() - 0.5) * 3 - (blast ? 0 : 2);
    e.vy = up * (0.7 + Math.random() * 0.5);
    e.wx = (Math.random() - 0.5) * 18; e.wz = (Math.random() - 0.5) * 18;
    if (e.type === 'lord') { e.vy = 6; e.vx *= 0.2; e.vz *= 0.2; e.wx *= 0.1; e.wz *= 0.1; }
  }

  nearest(x, z, range, filter) {
    let best = null, bd = range * range;
    for (const e of this.all) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  frontmost() {
    let best = null;
    for (const e of this.all) if (!e.dead && (!best || e.z > best.z)) best = e;
    return best;
  }

  // dt game time. Returns wall damage dealt this frame and burn kills.
  update(dt, time) {
    let wallDmg = 0; const burnKills = []; let attackers = 0;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const e = this.all[i];
      e.flash = Math.max(0, e.flash - dt);
      if (e.rise > 0) e.rise = Math.max(0, e.rise - dt);
      if (!e.dead && e.burn > 0) {
        e.burn -= dt; e.hp -= e.burnDps * dt;
        if (e.hp <= 0) { this.kill(e, Math.random() - 0.5, Math.random() - 0.5, 4, true); burnKills.push(e); }
      }
      if (e.state === 'walk') {
        e.phase += dt * e.speed * 2.4;
        const stopZ = STOP_Z - e.d.r - e.slot;
        // drift toward the visible wall section as they near it
        const near = Math.min(1, Math.max(0, (e.z + 60) / 60));
        e.x += (e.tx - e.x) * Math.min(1, dt * 0.9 * near * near);
        e.z += e.speed * dt;
        if (e.z >= stopZ) { e.z = stopZ; e.state = 'attack'; e.phase = Math.random() * 6; }
      } else if (e.state === 'attack') {
        e.phase += dt * 7;
        wallDmg += e.d.dps * dt; attackers++;
      } else if (e.state === 'stagger') {
        e.stun -= dt;
        e.vy -= 30 * dt; e.x += e.vx * dt; e.z += e.vz * dt; e.y = Math.max(0, e.y + e.vy * dt);
        e.vx *= 1 - dt * 3; e.vz *= 1 - dt * 3;
        if (e.stun <= 0 && e.y <= 0) { e.state = 'walk'; e.y = 0; }
      } else if (e.state === 'fly') {
        e.t += dt;
        e.vy -= 30 * dt;
        e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
        e.rx += e.wx * dt; e.rz += e.wz * dt;
        if (e.z > STOP_Z - 0.3 && e.y < 3.6) { e.z = STOP_Z - 0.3; e.vz = -Math.abs(e.vz) * 0.3; }
        // the body bursts the moment it slams back into the ground
        if (e.y <= 0 && e.t > 0.05) {
          this.pops.push({ x: e.x, z: e.z, type: e.type, s: e.d.s, hard: Math.min(1, -e.vy / 25) });
          this.remove(i); continue;
        }
      } else if (e.state === 'sink') {
        e.t += dt; e.y -= dt * 2.2 * e.d.s;
        if (e.t > 1.2) { this.remove(i); continue; }
      } else if (e.state === 'corpse') {
        e.t += dt;
        if (e.t > 1.6) e.y -= dt * 0.8 * e.d.s;
        if (e.t > 3.2) { this.remove(i); continue; }
      }
    }
    return { wallDmg, burnKills, attackers };
  }

  remove(i) {
    const e = this.all[i];
    this.all[i] = this.all[this.all.length - 1]; this.all.pop();
    const l = this.kinds[e.type].list; const j = l.indexOf(e);
    if (j >= 0) { l[j] = l[l.length - 1]; l.pop(); }
  }

  draw() {
    let si = 0;
    for (const k in this.kinds) {
      const { mesh, list } = this.kinds[k];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        const s = e.d.s;
        let y = e.y, rx = e.rx, rz = e.rz, sc = s;
        if (e.state === 'walk') { y = Math.abs(Math.sin(e.phase)) * 0.18 * s; rz = Math.sin(e.phase) * 0.12; rx = 0.08; }
        else if (e.state === 'attack') { const a = Math.sin(e.phase); rx = 0.15 + Math.max(0, a) * 0.45; y = Math.max(0, -a) * 0.05; }
        if (e.rise > 0) sc = s * (1 - e.rise / 0.6 * 0.8);
        _e.set(rx, e.ry, rz); _q.setFromEuler(_e);
        _p.set(e.x, y, e.z); _s.setScalar(sc);
        _m.compose(_p, _q, _s); mesh.setMatrixAt(i, _m);
        if (e.flash > 0) _c.setRGB(5, 5, 4.5);
        else if (e.burn > 0 && !e.dead) _c.setRGB(1.9, 1.0, 0.55);
        else if (e.dead) _c.setRGB(0.35, 0.3, 0.28);
        else _c.setRGB(1, 1, 1);
        mesh.setColorAt(i, _c);
        if (e.state !== 'corpse') {
          const hs = e.d.r * 2.4 * Math.max(0.3, 1 - e.y * 0.08);
          _q.identity(); _p.set(e.x, 0.06, e.z); _s.set(hs, 1, hs);
          _m.compose(_p, _q, _s); this.shadow.setMatrixAt(si++, _m);
        }
      }
      mesh.count = list.length; this.kinds[k].ink.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.shadow.count = si; this.shadow.instanceMatrix.needsUpdate = true;
  }
}
