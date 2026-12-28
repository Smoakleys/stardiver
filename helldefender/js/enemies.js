// The robot army. Each robot is a rig of parts (body, head, legs, arms); every part is one
// instanced mesh, so hundreds of robots walk with real leg swings in a handful of draw calls.
import * as THREE from '../lib/three.js';
import { mergeGeometries, RoundedBoxGeometry } from '../lib/three.js';
import { ENEMIES, STOP_Z } from './data.js';

// ---------- geometry helpers ----------
const E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3();
function put(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  geo.applyMatrix4(new THREE.Matrix4().compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), SC.set(sx, sy, sz)));
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
  return geo;
}
const rb = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
const cyl = (r1, r2, h, s = 12) => new THREE.CylinderGeometry(r1, r2, h, s);
const sph = (r, a = 12, b = 8) => new THREE.SphereGeometry(r, a, b);

// palette
const ARMOR = 0x5a616b, PLATE = 0x3c424b, GUN = 0x25282e, DARK = 0x16181c, HAZ = 0xf2b420, RED = 0xd8302a, BLACK = 0x15171b;
const EYE = 0xff2a1a, EYE2 = 0xff7a1a, CYAN = 0xff4a3a;

// A part: { body: [geos], glow: [geos], pivot: [x,y,z], kind: 'legL' | ... }
function walkerRig(o = {}) {
  const A = o.armor || ARMOR, P = o.plate || PLATE;
  const body = [
    put(rb(0.46, 0.22, 0.34, 0.06), GUN, 0, 0.02, 0),                       // pelvis
    put(rb(0.62, 0.5, 0.42, 0.1), A, 0, 0.42, 0),                            // torso
    put(rb(0.5, 0.26, 0.08, 0.04), P, 0, 0.45, 0.22),                        // chest plate
    put(rb(0.4, 0.42, 0.22, 0.06), DARK, 0, 0.42, -0.26),                    // backpack
    put(cyl(0.05, 0.05, 0.5, 6), GUN, 0.12, 0.6, -0.36),                     // exhaust
    put(cyl(0.05, 0.05, 0.5, 6), GUN, -0.12, 0.6, -0.36),
    put(rb(0.22, 0.2, 0.3, 0.07), P, 0.4, 0.62, 0),                          // shoulder pads
    put(rb(0.22, 0.2, 0.3, 0.07), P, -0.4, 0.62, 0),
    put(cyl(0.09, 0.11, 0.12, 10), GUN, 0, 0.72, 0),                         // neck
    put(rb(0.08, 0.08, 0.02, 0.01), HAZ, 0.18, 0.5, 0.265),
  ];
  const bodyGlow = [put(cyl(0.07, 0.07, 0.02, 12), CYAN, 0, 0.47, 0.27, Math.PI / 2)];
  const head = [
    put(rb(0.34, 0.27, 0.34, 0.09), A, 0, 0.14, 0),
    put(rb(0.36, 0.1, 0.2, 0.03), BLACK, 0, 0.15, 0.1),
    put(cyl(0.015, 0.015, 0.3, 4), GUN, 0.12, 0.38, -0.08),
    put(sph(0.03, 6, 4), RED, 0.12, 0.53, -0.08),
  ];
  const headGlow = [put(rb(0.28, 0.045, 0.02, 0.01), EYE, 0, 0.16, 0.205)];
  const leg = [
    put(rb(0.17, 0.42, 0.2, 0.06), P, 0, -0.2, 0),
    put(cyl(0.08, 0.08, 0.2, 10), GUN, 0, -0.44, 0, 0, 0, Math.PI / 2),
  ];
  // the shin hangs from the knee, so it can bend on the swing
  const shin = [
    put(rb(0.15, 0.44, 0.19, 0.05), A, 0, -0.24, 0.02),
    put(rb(0.2, 0.08, 0.34, 0.03), DARK, 0, -0.49, 0.06),
  ];
  const arm = [
    put(cyl(0.07, 0.07, 0.16, 10), GUN, 0, 0, 0, 0, 0, Math.PI / 2),
    put(rb(0.13, 0.32, 0.14, 0.05), P, 0, -0.17, 0),
    put(rb(0.16, 0.18, 0.42, 0.05), GUN, 0, -0.36, 0.12),                   // gun forearm
    put(cyl(0.035, 0.035, 0.3, 8), BLACK, 0, -0.36, 0.42, Math.PI / 2),
  ];
  const armGlow = [put(sph(0.03, 6, 4), EYE2, 0, -0.36, 0.58)];
  const parts = [
    { kind: 'body', pivot: [0, 0.98, 0], body, glow: bodyGlow },
    { kind: 'head', pivot: [0, 1.76, 0.02], body: head, glow: headGlow },
    { kind: 'legL', pivot: [-0.15, 0.98, 0], body: leg },
    { kind: 'legR', pivot: [0.15, 0.98, 0], body: leg.map(g => g.clone()) },
    { kind: 'shinL', pivot: [-0.15, 0.54, 0], body: shin },
    { kind: 'shinR', pivot: [0.15, 0.54, 0], body: shin.map(g => g.clone()) },
    { kind: 'armL', pivot: [-0.44, 1.56, 0], body: arm, glow: armGlow },
    { kind: 'armR', pivot: [0.44, 1.56, 0], body: arm.map(g => g.clone()), glow: armGlow.map(g => g.clone()) },
  ];
  if (o.shield) {
    parts.find(p => p.kind === 'armL').body = [...arm.map(g => g.clone()),
      put(rb(0.08, 1.05, 0.7, 0.04), o.shield, -0.12, -0.3, 0.3),
      put(rb(0.1, 0.9, 0.04, 0.02), HAZ, -0.12, -0.3, 0.66)];
    parts.find(p => p.kind === 'armL').glow = [put(rb(0.09, 0.06, 0.5, 0.01), EYE, -0.17, 0.05, 0.3)];
  }
  return parts;
}

function dogRig() {
  const body = [
    put(rb(0.5, 0.32, 1.0, 0.1), GUN, 0, 0, 0),
    put(rb(0.44, 0.12, 0.8, 0.05), HAZ, 0, 0.18, -0.02),
    put(rb(0.3, 0.2, 0.3, 0.06), DARK, 0, 0.26, -0.25),
    put(cyl(0.035, 0.035, 0.36, 6), BLACK, 0.08, 0.36, -0.25, Math.PI / 2),
    put(cyl(0.035, 0.035, 0.36, 6), BLACK, -0.08, 0.36, -0.25, Math.PI / 2),
    put(cyl(0.02, 0.02, 0.4, 4), GUN, 0, 0.2, -0.65, 0.9),
  ];
  const head = [
    put(rb(0.32, 0.24, 0.42, 0.08), ARMOR, 0, 0, 0.18),
    put(rb(0.22, 0.12, 0.18, 0.04), DARK, 0, -0.06, 0.42),
  ];
  const headGlow = [put(sph(0.045, 8, 6), EYE, 0.09, 0.04, 0.39), put(sph(0.045, 8, 6), EYE, -0.09, 0.04, 0.39)];
  const leg = [
    put(rb(0.12, 0.34, 0.14, 0.04), ARMOR, 0, -0.16, 0),
    put(cyl(0.06, 0.06, 0.15, 8), GUN, 0, -0.34, 0, 0, 0, Math.PI / 2),
    put(rb(0.09, 0.34, 0.1, 0.03), GUN, 0, -0.5, -0.06, 0.35),
    put(rb(0.13, 0.06, 0.18, 0.02), BLACK, 0, -0.68, -0.02),
  ];
  const mk = (kind, x, z) => ({ kind, pivot: [x, 0.7, z], body: leg.map(g => g.clone()) });
  return [
    { kind: 'body', pivot: [0, 0.72, 0], body, glow: [put(rb(0.06, 0.04, 0.5, 0.01), EYE2, 0, 0.25, 0.1)] },
    { kind: 'head', pivot: [0, 0.82, 0.5], body: head, glow: headGlow },
    mk('legFL', -0.22, 0.38), mk('legFR', 0.22, 0.38), mk('legBL', -0.22, -0.38), mk('legBR', 0.22, -0.38),
  ];
}

function mechRig(o = {}) {
  const A = o.armor || 0x8a8f72, T = o.trim || HAZ, G = o.glow || EYE;
  const body = [
    put(rb(0.9, 0.4, 0.7, 0.1), GUN, 0, 0, 0),
    put(rb(1.25, 0.8, 0.95, 0.16), A, 0, 0.58, 0),
    put(rb(1.3, 0.14, 0.98, 0.05), T, 0, 0.24, 0),
    put(rb(0.7, 0.3, 0.12, 0.05), DARK, 0, 0.7, 0.48),
    put(rb(0.5, 0.5, 0.4, 0.08), DARK, 0, 0.6, -0.6),
    put(rb(0.38, 0.4, 0.6, 0.08), A, 0.78, 0.9, 0),                       // missile pods
    put(rb(0.38, 0.4, 0.6, 0.08), A, -0.78, 0.9, 0),
    ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([a, b]) => put(cyl(0.06, 0.06, 0.05, 8), BLACK, 0.78 + a * 0.08, 0.9 + b * 0.09, 0.31, Math.PI / 2)),
    ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([a, b]) => put(cyl(0.06, 0.06, 0.05, 8), BLACK, -0.78 + a * 0.08, 0.9 + b * 0.09, 0.31, Math.PI / 2)),
  ];
  const bodyGlow = [put(rb(0.5, 0.1, 0.03, 0.02), G, 0, 0.72, 0.555)];
  if (o.core) bodyGlow.push(put(sph(0.2, 14, 10), G, 0, 0.42, 0.5, 0, 0, 0, 1, 1, 0.5));
  const leg = [
    put(rb(0.3, 0.6, 0.36, 0.08), A, 0, -0.28, 0.05, -0.3),
    put(cyl(0.13, 0.13, 0.36, 12), GUN, 0, -0.58, 0.14, 0, 0, Math.PI / 2),
    put(rb(0.24, 0.56, 0.3, 0.07), GUN, 0, -0.84, 0.02, 0.35),
    put(rb(0.4, 0.12, 0.6, 0.04), DARK, 0, -1.12, 0.05),
  ];
  const gun = [
    put(cyl(0.16, 0.16, 0.3, 12), GUN, 0, 0, 0, 0, 0, Math.PI / 2),
    put(rb(0.32, 0.36, 0.5, 0.07), A, 0, -0.22, 0.12),
    ...[0, 1, 2, 3, 4, 5].map(i => put(cyl(0.04, 0.04, 0.7, 6), BLACK, Math.cos(i) * 0.09, -0.22 + Math.sin(i) * 0.09, 0.62, Math.PI / 2)),
    put(cyl(0.15, 0.15, 0.08, 12), DARK, 0, -0.22, 0.42, Math.PI / 2),
  ];
  return [
    { kind: 'body', pivot: [0, 1.22, 0], body, glow: bodyGlow },
    { kind: 'legL', pivot: [-0.33, 1.2, 0], body: leg },
    { kind: 'legR', pivot: [0.33, 1.2, 0], body: leg.map(g => g.clone()) },
    { kind: 'armL', pivot: [-0.82, 1.6, 0.05], body: gun, glow: [put(sph(0.06, 6, 4), EYE2, 0, -0.22, 0.98)] },
    { kind: 'armR', pivot: [0.82, 1.6, 0.05], body: gun.map(g => g.clone()), glow: [put(sph(0.06, 6, 4), EYE2, 0, -0.22, 0.98)] },
  ];
}

const RIGS = {
  imp: () => walkerRig(),
  runner: () => dogRig(),
  brute: () => mechRig(),
  gunner: () => walkerRig({ armor: 0x8a3a2a, plate: 0x4a2620 }),
  knight: () => walkerRig({ armor: 0x5a6a86, plate: 0x3c4658, shield: 0x2c3444 }),
  lord: () => mechRig({ armor: 0x2a2c32, trim: RED, glow: 0xff3a10, core: true }),
};

// Main body colour of each kind, used for scrap when they blow apart.
export const KIND_COL = { imp: ARMOR, runner: GUN, brute: 0x8a8f72, knight: 0x5a6a86, gunner: 0x8a3a2a, lord: 0x2a2c32 };

const CAP = { imp: 700, runner: 320, brute: 150, knight: 240, gunner: 200, lord: 4 };
const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _one = new THREE.Vector3(1, 1, 1);

export class Horde {
  constructor(scene) {
    this.scene = scene;
    this.kinds = {};
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.38, envMapIntensity: 1.1 });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    for (const k of Object.keys(CAP)) {
      const parts = RIGS[k]().map(p => {
        const geo = mergeGeometries(p.body); geo.computeBoundingSphere();
        const mesh = new THREE.InstancedMesh(geo, mat, CAP[k]);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[k] * 3).fill(1), 3);
        mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true;
        scene.add(mesh);
        let glow = null;
        if (p.glow && p.glow.length) {
          const gg = mergeGeometries(p.glow);
          glow = new THREE.InstancedMesh(gg, glowMat, CAP[k]);
          glow.instanceMatrix = mesh.instanceMatrix; glow.count = 0; glow.frustumCulled = false;
          scene.add(glow);
        }
        return { kind: p.kind, pivot: new THREE.Vector3(...p.pivot), mesh, glow };
      });
      this.kinds[k] = { parts, list: [] };
    }
    this.all = [];
    this.pops = [];   // robots that just blew apart
    this.hits = [];   // damage dealt this frame
    this.alive = 0;
    this.wallHalf = 7;
  }

  clear() { this.all.length = 0; this.alive = 0; for (const k in this.kinds) this.kinds[k].list.length = 0; }

  spawn(type, x, z, hpMul) {
    const d = ENEMIES[type];
    if (this.kinds[type].list.length >= CAP[type]) return null;
    const e = {
      type, d, x, z, y: 0, hp: d.hp * hpMul, max: d.hp * hpMul,
      speed: d.speed * (0.88 + Math.random() * 0.24), phase: Math.random() * 6.28,
      tx: (Math.random() * 2 - 1) * this.wallHalf * 0.92, slot: Math.random() * 1.2,
      state: 'walk', vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, wx: 0, wz: 0, ry: 0,
      flash: 0, burn: 0, burnDps: 0, stun: 0, t: 0, dead: false, rise: 0.5, seed: Math.random() * 1000,
    };
    this.kinds[type].list.push(e); this.all.push(e); this.alive++;
    return e;
  }

  blast(x, z, r, dmg, knock, burnDps = 0, y = 0) {
    const kills = [];
    for (const e of this.all) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z, er = e.d.r, d2 = dx * dx + dz * dz, rr = r + er;
      if (d2 > rr * rr) continue;
      const d = Math.sqrt(d2);
      const fall = Math.max(0.6, 1 - Math.max(0, d - er) / r * 0.4);
      const dealt = Math.min(e.hp, dmg * fall);
      e.hp -= dmg * fall; e.flash = 0.08;
      this.hits.push({ x: e.x, y: e.y + 2 * e.d.s, z: e.z, dmg: dealt, kill: e.hp <= 0 });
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

  sinkAll() {
    for (const e of this.all) if (!e.dead) { e.dead = true; e.state = 'sink'; e.t = 0; }
    this.alive = 0;
  }

  hitOne(e, dmg) {
    if (e.dead) return false;
    this.hits.push({ x: e.x, y: e.y + 2 * e.d.s, z: e.z, dmg: Math.min(e.hp, dmg), kill: e.hp <= dmg });
    e.hp -= dmg; e.flash = 0.07;
    if (e.hp <= 0) { this.kill(e, 0, -1, 3, false); return true; }
    return false;
  }

  kill(e, nx, nz, push, blast) {
    e.dead = true; this.alive--;
    e.state = 'fly'; e.t = 0;
    const up = blast ? Math.min(26, 7 + push * 1.2) : 5;
    const out = blast ? Math.min(20, push) : 1.5;
    e.vx = nx * out + (Math.random() - 0.5) * 3; e.vz = nz * out + (Math.random() - 0.5) * 3 - (blast ? 0 : 2);
    e.vy = up * (0.7 + Math.random() * 0.5);
    e.wx = (Math.random() - 0.5) * 9; e.wz = (Math.random() - 0.5) * 9;
    if (e.type === 'lord') { e.vy = 5; e.vx *= 0.2; e.vz *= 0.2; e.wx *= 0.1; e.wz *= 0.1; }
  }

  nearest(x, z, range) {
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

  // Robots keep their distance: a spatial hash pushes overlapping walkers apart.
  separate() {
    const cell = 2.5, grid = new Map();
    for (const e of this.all) {
      e.px = 0; e.pz = 0;
      if (e.dead || (e.state !== 'walk' && e.state !== 'attack')) continue;
      const k = Math.floor(e.x / cell) + ',' + Math.floor(e.z / cell);
      let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(e);
    }
    for (const e of this.all) {
      if (e.dead || (e.state !== 'walk' && e.state !== 'attack')) continue;
      const cx = Math.floor(e.x / cell), cz = Math.floor(e.z / cell);
      for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
        const b = grid.get((cx + ix) + ',' + (cz + iz)); if (!b) continue;
        for (const o of b) {
          if (o === e) continue;
          const dx = e.x - o.x, dz = e.z - o.z, d2 = dx * dx + dz * dz, rr = (e.d.r + o.d.r) * 0.85;
          if (d2 >= rr * rr || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), push = (rr - d) / rr * 4 * (o.d.mass / (e.d.mass + o.d.mass)) * 2;
          e.px += dx / d * push;
          // at the wall they only spread sideways; walking they also queue up behind
          if (e.state === 'walk') e.pz += Math.min(0, dz / d * push);
        }
      }
    }
  }

  update(dt) {
    this.separate();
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
        e.phase += dt * e.speed * (e.type === 'runner' ? 2.6 : 2.2) / Math.sqrt(e.d.s);
        // gunners stop mid-field and shoot at the wall from there
        const stopZ = e.d.range ? -(e.d.range + e.slot * 4) : STOP_Z - e.d.r - e.slot;
        // steer: head for its own spot on the wall along a gentle weave, turning to face where it walks
        const near = Math.min(1, Math.max(0, (e.z + 60) / 60));
        const weave = Math.sin(e.z * 0.12 + e.seed) * 0.25 * (1 - near * 0.7);
        const want = THREE.MathUtils.clamp((e.tx - e.x) * 0.35 * near, -0.6, 0.6) + weave;
        e.hx = (e.hx || 0) + (want - (e.hx || 0)) * Math.min(1, dt * 3);
        const sp = e.speed, len = Math.hypot(e.hx, 1);
        e.x += e.hx / len * sp * dt + (e.px || 0) * dt;
        e.z += 1 / len * sp * dt + (e.pz || 0) * dt;
        const face = Math.atan2(e.hx, 1);
        e.ry += (face - e.ry) * Math.min(1, dt * 6);
        if (e.z >= stopZ) { e.z = stopZ; e.state = 'attack'; e.phase = Math.random() * 6; }
      } else if (e.state === 'attack') {
        e.phase += dt * 7;
        e.ry += (0 - e.ry) * Math.min(1, dt * 6);
        e.x += (e.px || 0) * dt;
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
        if (e.y <= 0 && e.t > 0.05) {
          this.pops.push({ x: e.x, z: e.z, type: e.type, s: e.d.s, hard: Math.min(1, -e.vy / 25) });
          this.remove(i); continue;
        }
      } else if (e.state === 'sink') {
        e.t += dt; e.y -= dt * 2.2 * e.d.s;
        if (e.t > 1.2) { this.remove(i); continue; }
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

  // Pose of one part: walk cycle, attack swings, and while flying apart, each part drifts off on its own.
  pose(e, part, out) {
    const ph = e.phase, k = part.kind;
    let rx = 0, ry = 0, rz = 0, ox = 0, oy = 0, oz = 0;
    const walking = e.state === 'walk' || e.state === 'stagger';
    if (walking) {
      const sw = Math.sin(ph) * (e.type === 'brute' || e.type === 'lord' ? 0.45 : 0.6);
      if (k === 'legL') rx = sw; else if (k === 'legR') rx = -sw;
      else if (k === 'shinL' || k === 'shinR') {
        // follow the thigh to the knee, then bend the knee while the leg swings forward
        const a = k === 'shinL' ? sw : -sw, c = Math.cos(ph) * (k === 'shinL' ? -1 : 1);
        oy = 0.44 - 0.44 * Math.cos(a); oz = -0.44 * Math.sin(a);
        rx = a + Math.max(0, c) * 0.9;
      }
      else if (k === 'armL') rx = -sw * 0.4 - (e.type === 'knight' ? 0.3 : 0.1);
      else if (k === 'armR') rx = sw * 0.4 - 0.1;
      else if (k === 'legFL' || k === 'legBR') rx = sw * 0.9; else if (k === 'legFR' || k === 'legBL') rx = -sw * 0.9;
      else if (k === 'head') ry = Math.sin(ph * 0.5 + e.seed) * 0.15;
    } else if (e.state === 'attack') {
      const a = Math.sin(ph);
      if (e.type === 'gunner') { if (k === 'armL' || k === 'armR') rx = -1.5 + Math.max(0, Math.sin(ph * 2)) * 0.15; }
      else if (k === 'armL') rx = -1.4 - Math.max(0, a) * 0.8; else if (k === 'armR') rx = -1.4 - Math.max(0, -a) * 0.8;
      else if (k === 'head') rx = 0.15;
      else if (k.startsWith('legF')) rx = -0.3 + Math.max(0, a) * 0.5;
    } else if (e.state === 'fly') {
      // pieces separate: each part gets its own velocity from the robot's seed
      const t = e.t, h = Math.sin(e.seed * 13.1 + part.pivot.x * 7 + part.pivot.z * 3 + part.pivot.y);
      const g = Math.cos(e.seed * 7.7 + part.pivot.y * 5 + part.pivot.x);
      if (k !== 'body') {
        ox = (part.pivot.x * 3 + h * 1.5) * t; oz = g * 2 * t; oy = (2 + Math.abs(g) * 2) * t - 6 * t * t;
        rx = h * 9 * t; rz = g * 9 * t;
      }
    }
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    _p.set(part.pivot.x + ox, part.pivot.y + oy, part.pivot.z + oz);
    return out.compose(_p, _q, _one);
  }

  draw() {
    for (const k in this.kinds) {
      const { parts, list } = this.kinds[k];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        const s = e.d.s * (e.rise > 0 ? 1 - e.rise / 0.5 * 0.85 : 1);
        let y = e.y, rx = e.rx, rz = e.rz;
        if (e.state === 'walk') { y = Math.abs(Math.cos(e.phase)) * 0.08 * e.d.s; rz = Math.sin(e.phase) * 0.05; rx = 0.06; }
        else if (e.state === 'attack') rx = 0.1 + Math.max(0, Math.sin(e.phase)) * 0.12;
        _e.set(rx, e.ry, rz); _q.setFromEuler(_e);
        _p.set(e.x, y, e.z); _s.setScalar(s);
        _m.compose(_p, _q, _s);
        if (e.flash > 0) _c.setRGB(4, 4, 4);
        else if (e.burn > 0 && !e.dead) _c.setRGB(1.8, 0.9, 0.5);
        else if (e.dead) _c.setRGB(0.45, 0.42, 0.4);
        else _c.setRGB(1, 1, 1);
        for (const p of parts) {
          this.pose(e, p, _l);
          _l.premultiply(_m);
          p.mesh.setMatrixAt(i, _l);
          p.mesh.setColorAt(i, _c);
        }
      }
      for (const p of parts) {
        p.mesh.count = list.length; if (p.glow) p.glow.count = list.length;
        p.mesh.instanceMatrix.needsUpdate = true; p.mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
