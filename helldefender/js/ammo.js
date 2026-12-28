// Projectiles as real objects: a model per kind, a ribbon trail that follows the flight,
// a shadow on the ground that tells you where it is, and squash-and-stretch on launch.
import * as THREE from '../lib/three.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.3, ...o });
const glow = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
const addMat = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

// a lumpy rock: icosahedron with each vertex pushed in or out
function rockGeo(r) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.82 + Math.random() * 0.32);
    const k = seen.get(key); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  g.computeVertexNormals(); return g;
}

// halo sprite for glowing ammo
const haloTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
const halo = (c, s) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.setScalar(s); return sp; };

// soft round shadow on the ground
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// Each kind: model builder, trail look, size of its shadow, whether it points along its flight.
const KINDS = {
  stone: { r: 0.5, trail: { w: 0.42, n: 14, c: 0xffe2b0, add: true, o: 0.85 }, point: false, spin: 9,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(rockGeo(0.5), std({ color: 0xcfc3b0, roughness: 0.9, metalness: 0, emissive: 0x3a2a18 }))); return g; } },
  pot: { r: 0.55, trail: { w: 0.7, n: 18, c: 0xff9a30, add: true, o: 0.95 }, point: false, spin: 6,
    make() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), std({ color: 0x9a4a24, roughness: 0.8, metalness: 0 })));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.24, 10), std({ color: 0x7a3a1c, roughness: 0.8, metalness: 0 })); neck.position.y = 0.44; g.add(neck);
      const rag = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), glow(0xffd060)); rag.position.y = 0.6; g.add(rag);
      g.add(halo(0xff8a20, 3.2)); return g;
    } },
  bomb: { r: 0.55, trail: { w: 0.3, n: 16, c: 0x6a625a, add: false, o: 0.45 }, point: false, spin: 4,
    make() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), std({ color: 0x1c1c20, roughness: 0.35, metalness: 0.7 })));
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.16, 10), std({ color: 0x5a4a30, metalness: 0.8 })); cap.position.y = 0.52; g.add(cap);
      const spark = halo(0xffd070, 1.1); spark.position.y = 0.72; g.add(spark); g.userData.spark = spark; return g;
    } },
  shell: { r: 0.45, trail: { w: 0.28, n: 20, c: 0x8a847c, add: false, o: 0.45 }, point: true,
    make() {
      const g = new THREE.Group(), m = std({ color: 0x4a5236, metalness: 0.6, roughness: 0.4 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.8, 12), m); g.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 12), std({ color: 0xc8a040, metalness: 0.8, roughness: 0.3 })); nose.position.y = 0.61; g.add(nose);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.5), m); f.position.y = -0.4; f.rotation.y = i * Math.PI / 2; g.add(f); }
      return g;
    } },
  bomblet: { r: 0.3, trail: { w: 0.26, n: 8, c: 0xffc070, add: true, o: 0.6 }, point: false, spin: 10,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), std({ color: 0x2a2a26, metalness: 0.6 }))); g.add(halo(0xffa040, 0.9)); return g; } },
  rocket: { r: 0.35, trail: { w: 0.45, n: 20, c: 0xffb050, add: true, o: 0.9 }, point: true,
    make() {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.0, 10), std({ color: 0xe0dcd0, metalness: 0.3 })); g.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 10), std({ color: 0xc83a20 })); nose.position.y = 0.66; g.add(nose);
      for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.34), std({ color: 0xc83a20 })); f.position.y = -0.4; f.rotation.y = i * 2.1; g.add(f); }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 10).rotateX(Math.PI), addMat(0xffc060, 0.9)); flame.position.y = -0.95; g.add(flame); g.userData.flame = flame;
      const hl = halo(0xffa040, 1.6); hl.position.y = -0.7; g.add(hl);
      return g;
    } },
  orb: { r: 0.75, trail: { w: 0.8, n: 18, c: 0xff7a20, add: true, o: 0.95 }, point: false, spin: 3,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), glow(0xffe0a0))); g.add(halo(0xff6a10, 4.2)); return g; } },
  hellbomb: { r: 1.1, trail: { w: 1.6, n: 26, c: 0x8aff5a, add: true, o: 0.7 }, point: true,
    make() {
      const g = new THREE.Group(), m = std({ color: 0x2e3220, metalness: 0.75, roughness: 0.3 });
      g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 1.4, 6, 14), m));
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.63, 0.22, 16), glow(0x9cff5a)); g.add(band);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 16), std({ color: 0xe0b020 })); stripe.position.y = 0.6; g.add(stripe);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.9), m); f.position.y = -1.1; f.rotation.y = i * Math.PI / 2; g.add(f); }
      g.add(halo(0x9cff5a, 4)); return g;
    } },
  meteor: { r: 1.5, trail: { w: 2.6, n: 22, c: 0xff6a20, add: true, o: 0.95 }, point: false, spin: 2,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(rockGeo(1.4), std({ color: 0x3a1a10, emissive: 0xff4a00, emissiveIntensity: 0.9, roughness: 1, metalness: 0 }))); g.add(halo(0xff5a10, 6)); return g; } },
  arrow: { r: 0.2, trail: { w: 0.12, n: 8, c: 0xfff0c0, add: true, o: 0.6 }, point: true,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4), glow(0xe8d8b0))); return g; } },
  tshell: { r: 0.25, trail: { w: 0.22, n: 8, c: 0xffd080, add: true, o: 0.6 }, point: false, spin: 6,
    make() { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), std({ color: 0x2a2a2a }))); return g; } },
};

// soft edges across the ribbon so it reads as a glowing streak, not a flat strip
const streakTex = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 4; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 64, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)');
  gr.addColorStop(0.65, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 4); return new THREE.CanvasTexture(c);
})();

// A tapered ribbon that always faces the camera.
class Trail {
  constructor(scene, spec) {
    this.n = spec.n; this.w = spec.w; this.pts = []; this.scene = scene;
    const N = this.n;
    this.pos = new Float32Array(N * 2 * 3); this.col = new Float32Array(N * 2 * 4);
    const idx = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    const uv = new Float32Array(N * 2 * 2); for (let i = 0; i < N; i++) uv.set([0, i / (N - 1), 1, i / (N - 1)], i * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    this.c = new THREE.Color(spec.c); this.o = spec.o;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: streakTex, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: spec.add ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !spec.add }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
  }
  push(p) { this.pts.unshift(p.clone()); if (this.pts.length > this.n) this.pts.pop(); }
  update(cam, fadeIn = 1) {
    const P = this.pts, N = this.n, side = new THREE.Vector3(), dir = new THREE.Vector3(), view = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const p = P[Math.min(i, P.length - 1)] || new THREE.Vector3();
      const q = P[Math.min(i + 1, P.length - 1)] || p;
      dir.subVectors(i === 0 ? p : P[i - 1] || p, q); if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      view.subVectors(cam.position, p);
      side.crossVectors(dir, view).normalize();
      const k = 1 - i / (N - 1), w = this.w * (0.25 + 0.75 * k) * 0.5;
      this.pos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], i * 6);
      const a = (i < P.length ? 1 : 0) * k * k * this.o * fadeIn;
      const r = this.c.r, g = this.c.g, b = this.c.b;
      this.col.set([r, g, b, a, r, g, b, a], i * 8);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.color.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// Trails linger a moment after the shot lands, then fade out.
const fading = [];
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });

export function makeAmmo(scene, kind) {
  const K = KINDS[kind] || KINDS.stone;
  const obj = K.make();
  obj.traverse(o => { if (o.isMesh) o.castShadow = false; });
  scene.add(obj);
  const trail = new Trail(scene, K.trail);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat.clone()); shadow.renderOrder = 2; scene.add(shadow);
  return { K, obj, trail, shadow, age: 0, spinAxis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize() };
}

const Yax = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
export function updateAmmo(a, p, v, dt, cam) {
  a.age += dt;
  a.obj.position.copy(p);
  if (a.K.point) { _d.copy(v).normalize(); a.obj.quaternion.setFromUnitVectors(Yax, _d); }
  else { _q.setFromAxisAngle(a.spinAxis, (a.K.spin || 5) * dt); a.obj.quaternion.premultiply(_q); }
  // stretch along the flight just after launch, then settle
  const st = Math.max(0, 1 - a.age / 0.12);
  const s = 1 + st * 0.5; a.obj.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
  if (a.obj.userData.flame) a.obj.userData.flame.scale.set(1, 0.8 + Math.random() * 0.6, 1);
  if (a.obj.userData.spark) a.obj.userData.spark.scale.setScalar(0.7 + Math.random() * 0.8);
  // the trail gets sub-steps so fast shots still draw a smooth streak
  a.trail.push(p); a.trail.update(cam, Math.min(1, a.age / 0.18));
  const h = Math.max(0, p.y), sz = a.K.r * 2.4 * (1 + h * 0.06);
  a.shadow.position.set(p.x, 0.06, p.z); a.shadow.scale.set(sz, 1, sz);
  a.shadow.material.opacity = Math.max(0.15, 1 - h / 22);
}

export function killAmmo(scene, a) {
  scene.remove(a.obj); scene.remove(a.shadow);
  fading.push({ t: 0, trail: a.trail });
}

export function updateFading(dt, cam) {
  for (let i = fading.length - 1; i >= 0; i--) {
    const f = fading[i]; f.t += dt;
    // shrink the ribbon from its head so it whips away
    if (f.trail.pts.length > 1) f.trail.pts.shift(); else f.trail.pts.length = 0;
    f.trail.update(cam);
    if (f.t > 0.4 || !f.trail.pts.length) { f.trail.dispose(); fading.splice(i, 1); }
  }
}
