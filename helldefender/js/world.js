// The stage: a dusty no-man's-land at golden hour, a burning city behind the robot army,
// the concrete wall, launchers and turrets.
import * as THREE from '../lib/three.js';
import { RoomEnvironment } from '../lib/three.js';
import { LAUNCH } from './data.js';
import { toon, ink } from './style.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Packed dirt and sand with tyre ruts, cracks and stones.
function groundTexture() {
  const N = 1024, r = rng(5), c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d');
  x.fillStyle = '#9c8466'; x.fillRect(0, 0, N, N);
  const blot = (n, s0, s1, hue, sat, l0, l1, a0, a1) => {
    for (let i = 0; i < n; i++) {
      const px = r() * N, py = r() * N, s = s0 + r() * (s1 - s0);
      x.fillStyle = `hsla(${hue + r() * 10},${sat}%,${l0 + r() * (l1 - l0)}%,${a0 + r() * (a1 - a0)})`;
      for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { x.beginPath(); x.ellipse(px + ox, py + oy, s, s * (0.5 + r() * 0.5), r() * 3, 0, 6.28); x.fill(); }
    }
  };
  blot(500, 30, 120, 30, 22, 38, 56, 0.05, 0.12);   // broad patches
  blot(3000, 2, 9, 28, 15, 30, 60, 0.2, 0.45);      // grit
  // tyre ruts running toward the wall
  for (let k = 0; k < 5; k++) {
    const x0 = r() * N;
    for (const off of [0, 34]) {
      x.strokeStyle = 'rgba(60,44,30,0.1)'; x.lineWidth = 10; x.beginPath();
      for (let y = 0; y <= N; y += 16) x.lineTo(x0 + off + Math.sin(y / 140 + k) * 30, y);
      x.stroke();
    }
  }
  // dry cracks
  x.strokeStyle = 'rgba(50,36,24,0.55)'; x.lineWidth = 1.6;
  for (let k = 0; k < 60; k++) {
    let px = r() * N, py = r() * N, a = r() * 6.28; x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < 8; i++) { a += (r() - 0.5) * 1.4; px += Math.cos(a) * 10; py += Math.sin(a) * 10; x.lineTo(px, py); }
    x.stroke();
  }
  // stones with a lit top
  for (let k = 0; k < 500; k++) {
    const px = r() * N, py = r() * N, s = 1.5 + r() * 4;
    x.fillStyle = 'rgba(40,30,22,0.6)'; x.beginPath(); x.arc(px + 1, py + 1.5, s, 0, 6.28); x.fill();
    x.fillStyle = `hsl(30,10%,${50 + r() * 25}%)`; x.beginPath(); x.arc(px, py, s, 0, 6.28); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function concreteTexture() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), r = rng(3);
  x.fillStyle = '#b8b2a8'; x.fillRect(0, 0, N, N);
  for (let i = 0; i < 1400; i++) { x.fillStyle = `hsla(35,6%,${45 + r() * 35}%,${0.05 + r() * 0.12})`; x.fillRect(r() * N, r() * N, 1 + r() * 6, 1 + r() * 6); }
  // panel seams and stains
  x.fillStyle = 'rgba(40,36,32,0.55)'; x.fillRect(0, 0, 3, N); x.fillRect(N / 2, 0, 2, N);
  for (let i = 0; i < 10; i++) { const px = r() * N; const g = x.createLinearGradient(0, 0, 0, N); g.addColorStop(0, 'rgba(60,50,40,0)'); g.addColorStop(1, 'rgba(60,50,40,0.25)'); x.fillStyle = g; x.fillRect(px, N * 0.3, 4 + r() * 10, N); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hazardTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32; const x = c.getContext('2d');
  x.fillStyle = '#f2b420'; x.fillRect(0, 0, 128, 32);
  x.fillStyle = '#1a1a1a';
  for (let i = -2; i < 8; i++) { x.beginPath(); x.moveTo(i * 32, 32); x.lineTo(i * 32 + 16, 32); x.lineTo(i * 32 + 32, 0); x.lineTo(i * 32 + 16, 0); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildWorld(scene, renderer) {
  scene.background = new THREE.Color(0xd8a070);
  scene.fog = new THREE.Fog(0xc89a72, 60, 230);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `varying vec3 vP; uniform float uT;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        float y = vP.y;
        vec3 hor = vec3(0.98,0.68,0.42), mid = vec3(0.62,0.52,0.56), top = vec3(0.20,0.24,0.36);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, y));
        c = mix(c, top, smoothstep(0.15, 0.6, y));
        vec3 sd = normalize(vec3(-0.35, 0.12, -1.0));
        float d = max(0.0, dot(vP, sd));
        c += vec3(1.0,0.7,0.35) * pow(d, 12.0) * 0.6 + vec3(1.0,0.95,0.8) * smoothstep(0.9993, 0.9996, d);
        vec2 q = vP.xz/(y+0.25)*1.6 + vec2(uT*0.01, 0.0);
        float cl = n(q*vec2(0.7,2.5))*0.6 + n(q*vec2(1.6,5.0))*0.4;
        c = mix(c, c*vec3(0.78,0.72,0.75), smoothstep(0.5,0.8,cl)*smoothstep(0.02,0.22,y));
        gl_FragColor = vec4(c,1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), skyMat);
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x8a6a50, 1.1));
  const sun = new THREE.DirectionalLight(0xffd8a8, 3.2);
  sun.position.set(-22, 34, 26); sun.target.position.set(0, 0, -26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 40, bottom: -40, near: 5, far: 120 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = -150; ground.receiveShadow = true; scene.add(ground);

  const r = rng(11);
  // ruined city on the horizon, hazed by distance
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x8a7468, roughness: 1 });
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 0.9 - Math.PI * 0.95;
    const d = 215 + r() * 50, w = 6 + r() * 14, h = 6 + r() * 26 * (r() < 0.2 ? 1.7 : 1);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.6 + r() * 0.6)), cityMat);
    b.position.set(Math.cos(a) * d, h / 2 - 1, Math.sin(a) * d - 10); b.rotation.y = r() * 0.4;
    b.rotation.z = r() < 0.15 ? (r() - 0.5) * 0.25 : 0;
    scene.add(b);
  }
  // concrete tank traps and barriers along the edges of the field
  const hedgeGeo = (() => {
    const bar = () => new THREE.BoxGeometry(0.22, 2.2, 0.22);
    const a = bar(); a.rotateZ(0.95); const b = bar(); b.rotateZ(-0.95); const c = bar(); c.rotateX(0.95);
    const g = new THREE.BufferGeometry();
    const m = [a, b, c].map(x => x.toNonIndexed());
    const pos = []; const nor = [];
    m.forEach(x => { pos.push(...x.attributes.position.array); nor.push(...x.attributes.normal.array); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.translate(0, 0.75, 0); return g;
  })();
  const steel = new THREE.MeshStandardMaterial({ color: 0x5a5650, metalness: 0.7, roughness: 0.5 });
  const traps = new THREE.InstancedMesh(hedgeGeo, steel, 70);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 70; i++) {
    const side = i % 2 ? 1 : -1, z = -14 - r() * 160;
    const xx = side * (18 + r() * 10 + (-z) * 0.22);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 3);
    m4.compose(new THREE.Vector3(xx, 0, z), q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.9 + r() * 0.5));
    traps.setMatrixAt(i, m4);
  }
  traps.castShadow = true; scene.add(traps);
  const block = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 1.1, 1), new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.9 }), 40);
  for (let i = 0; i < 40; i++) {
    const side = i % 2 ? 1 : -1, z = -10 - r() * 150;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (r() - 0.5) * 1.2);
    m4.compose(new THREE.Vector3(side * (16 + r() * 18 + (-z) * 0.2), 0.5, z), q, new THREE.Vector3(1, 1, 1));
    block.setMatrixAt(i, m4);
  }
  block.castShadow = true; scene.add(block);
  // a few wrecked hulks: dead robots of earlier waves
  const wreckMat = new THREE.MeshStandardMaterial({ color: 0x3a3632, metalness: 0.6, roughness: 0.6 });
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, z = -20 - r() * 120;
    const w = new THREE.Mesh(new THREE.BoxGeometry(1.4 + r(), 0.9, 2 + r()), wreckMat);
    w.position.set(side * (13 + r() * 12 + (-z) * 0.2), 0.3, z); w.rotation.set((r() - 0.5) * 0.6, r() * 3, (r() - 0.5) * 0.6);
    w.castShadow = true; scene.add(w);
  }

  const wall = buildWall(scene);
  return { sky, skyMat, lavaMat: { uniforms: { uT: { value: 0 } } }, wall, sun };
}

function buildWall(scene) {
  const g = new THREE.Group(); scene.add(g);
  const tex = concreteTexture(); tex.repeat.set(30, 1);
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.85, metalness: 0.05 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x4a4844, roughness: 0.7, metalness: 0.4 });
  const H = 3.4, D = 3.2, W = 90;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat);
  body.position.set(0, H / 2, D / 2); body.receiveShadow = true; g.add(body);
  // hazard band along the top front edge
  const hz = hazardTexture(); hz.repeat.set(90, 1);
  const band = new THREE.Mesh(new THREE.BoxGeometry(W, 0.35, 0.06), new THREE.MeshStandardMaterial({ map: hz, roughness: 0.6 }));
  band.position.set(0, H - 0.3, -0.04); g.add(band);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.7, D + 1.4), darkMat);
  plinth.position.set(0, 0.35, D / 2 - 0.3); g.add(plinth);
  // parapet blocks
  const merlons = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.9, 0.6), mat, 40);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) { m4.makeTranslation(-45 + i * 2.35 + 0.6, H + 0.45, 0.3); merlons.setMatrixAt(i, m4); }
  merlons.castShadow = true; g.add(merlons);
  // steel buttresses
  for (let x = -40; x <= 40; x += 10) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, H + 0.4, 1.0), darkMat);
    b.position.set(x, (H + 0.4) / 2, -0.35); g.add(b);
  }
  // razor wire coils in front
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.03, 4, 12), new THREE.MeshStandardMaterial({ color: 0x8a8680, metalness: 0.8, roughness: 0.3 }));
  const coils = new THREE.InstancedMesh(coil.geometry, coil.material, 120);
  for (let i = 0; i < 120; i++) { m4.makeRotationY(Math.PI / 2).setPosition(-45 + i * 0.75, 0.42, -1.3); coils.setMatrixAt(i, m4); }
  g.add(coils);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.45, 16), darkMat);
  plat.position.set(LAUNCH.x, H + 0.25, LAUNCH.z); g.add(plat);
  // floodlights instead of torches
  const torches = [];
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.6)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (let x = -40; x <= 40; x += 10) {
    if (x === 0) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.6, 6), darkMat); pole.position.set(x, H + 1.2, 1.2); g.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.3), darkMat); lamp.position.set(x, H + 2.05, 1.1); g.add(lamp);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, H + 2.05, 0.9); s.scale.set(1.2, 1.2, 1); g.add(s); torches.push(s);
  }
  return { group: g, body, mat, torches, H };
}

// ---------- Launcher models ----------
const wood = () => toon({ color: 0x9a5a2e });
const iron = () => toon({ color: 0x4a4658 });
const brass = () => toon({ color: 0xf0b040 });
const glowM = (c) => { const m = new THREE.MeshBasicMaterial({ color: c }); return m; };

export function buildLauncher(tier) {
  const root = new THREE.Group();      // yaw
  const pitch = new THREE.Group();      // pitch / recoil
  root.add(pitch);
  const L = { root, pitch, tier, sling: null, muzzle: new THREE.Object3D(), glow: [] };
  if (tier <= 1) {
    // Y-fork slingshot; tier 1 is a big iron-banded war sling
    const big = tier === 1;
    const wm = wood(), im = iron();
    const s = big ? 1.35 : 1;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * s, 0.16 * s, 1.1 * s, 7), wm);
    handle.position.y = 0.55 * s; pitch.add(handle);
    const armG = new THREE.CylinderGeometry(0.1 * s, 0.12 * s, 1.0 * s, 7);
    const tips = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(armG, wm);
      arm.position.set(side * 0.32 * s, 1.45 * s, 0); arm.rotation.z = -side * 0.55; pitch.add(arm);
      const tip = new THREE.Object3D(); tip.position.set(side * 0.58 * s, 1.88 * s, 0); pitch.add(tip); tips.push(tip);
      if (big) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.15 * s, 0.035, 5, 10), im); band.position.copy(arm.position); band.rotation.x = Math.PI / 2; pitch.add(band); }
    }
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.12, 0.3), toon({ color: 0x3a2214 }));
    pitch.add(pouch);
    const ammo = new THREE.Mesh(big ? new THREE.SphereGeometry(0.22, 10, 8) : new THREE.DodecahedronGeometry(0.17, 0),
      big ? new THREE.MeshBasicMaterial({ color: 0xffa040 }) : toon({ color: 0xb0a8b8 }));
    pitch.add(ammo);
    const bandMat = new THREE.LineBasicMaterial({ color: 0x1a0c08 });
    const bandGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    const bands = new THREE.Line(bandGeo, bandMat); bands.frustumCulled = false; pitch.add(bands);
    // thick bands as tubes look better than lines on phones: two thin boxes we stretch
    const strapM = toon({ color: 0x2a1a12 });
    const straps = [0, 1].map(() => { const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), strapM); b.userData.noInk = true; pitch.add(b); return b; });
    bands.visible = false;
    L.sling = { tips, pouch, ammo, straps, rest: new THREE.Vector3(0, 1.82 * s, -0.05), s };
    L.muzzle.position.set(0, 1.88 * s, 0); pitch.add(L.muzzle);
    // stand the sling on a post so it sits proud of the wall
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.9, 8), wm); post.position.y = 0.45; root.add(post);
    pitch.position.y = 0.9;
    root.scale.setScalar(1.55);
  } else if (tier === 2) {
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 1.8), wood()); carriage.position.y = 0.45; root.add(carriage);
    for (const sx of [-0.75, 0.75]) for (const sz of [-0.55, 0.55]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.16, 12), iron()); w.rotation.z = Math.PI / 2; w.position.set(sx, 0.38, sz); root.add(w);
    }
    pitch.position.y = 0.95;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 2.2, 14), iron()); barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.6; pitch.add(barrel);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.1, 6, 14), brass()); lip.position.z = -1.7; pitch.add(lip);
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), iron()); back.position.z = 0.5; pitch.add(back);
    L.muzzle.position.set(0, 0, -1.8); pitch.add(L.muzzle);
    root.scale.setScalar(0.85);
  } else if (tier === 3) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.4, 10), iron()); base.position.y = 0.2; root.add(base);
    pitch.position.y = 0.8;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 2.0, 14), iron()); tube.position.y = 0.6; pitch.add(tube);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.66 - i * 0.04, 0.08, 6, 14), brass()); b.rotation.x = Math.PI / 2; b.position.y = -0.1 + i * 0.6; pitch.add(b); }
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.2, 0.2), iron()); leg.position.set(0, 0.2, 0.7); leg.rotation.x = -0.5; root.add(leg);
    L.muzzle.position.set(0, 1.65, 0); pitch.add(L.muzzle);
    L.pitchBase = -0.45;
    root.scale.setScalar(0.85);
  } else if (tier === 4) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 0.8, 8), iron()); base.position.y = 0.4; root.add(base);
    pitch.position.y = 1.3;
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 1.9), toon({ color: 0x6a7a50 })); pitch.add(box);
    for (let i = 0; i < 7; i++) {
      const col = i % 4, row = Math.floor(i / 4);
      const t = new THREE.Mesh(new THREE.CircleGeometry(0.19, 10), new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
      t.position.set(-0.66 + col * 0.44 + row * 0.22, 0.25 - row * 0.5, -0.96); t.rotation.y = Math.PI; pitch.add(t);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.16, 1.92), toon({ color: 0xd8a020 })); stripe.position.y = -0.5; pitch.add(stripe);
    L.muzzle.position.set(0, 0, -1); pitch.add(L.muzzle);
    L.pitchBase = -0.35;
    root.scale.setScalar(0.85);
  } else {
    // tier 5 hellcannon / tier 6 hellbomb launcher
    const nuke = tier === 6;
    const dark = toon({ color: 0x3a2234 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 0.9, 12), dark); base.position.y = 0.45; root.add(base);
    const ringG = glowM(nuke ? 0x9cff5a : 0xff4a10);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.09, 6, 24), ringG); ring.rotation.x = Math.PI / 2; ring.position.y = 0.9; root.add(ring); L.glow.push(ring);
    pitch.position.y = 1.6;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(nuke ? 0.9 : 0.6, nuke ? 1.1 : 0.85, nuke ? 3.2 : 3.4, 16), dark);
    barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.9; pitch.add(barrel);
    for (let i = 0; i < 4; i++) {
      const v = new THREE.Mesh(new THREE.TorusGeometry((nuke ? 0.98 : 0.7) + 0.05, 0.07, 6, 18), ringG);
      v.position.z = -0.2 - i * 0.65; pitch.add(v); L.glow.push(v);
    }
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(nuke ? 0.8 : 0.5, 16), glowM(nuke ? 0xd8ff9a : 0xffb040));
    mouth.position.z = -2.62; mouth.rotation.y = Math.PI; pitch.add(mouth); L.glow.push(mouth);
    if (nuke) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.3), toon({ color: 0xe0b020 }));
      st.position.set(0, -0.6, 0.6); pitch.add(st);
    }
    L.muzzle.position.set(0, 0, -2.7); pitch.add(L.muzzle);
    root.scale.setScalar(0.85);
  }
  ink(root, 0.045);
  L.baseScale = root.scale.x;
  return L;
}

// ---------- Turret models ----------
export function buildTurret(kind) {
  const g = new THREE.Group(); const head = new THREE.Group(); g.add(head);
  const im = iron();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.5, 8), toon({ color: 0x4a3c34 }));
  base.position.y = 0.25; g.add(base);
  head.position.y = 0.6;
  let muzzle = new THREE.Object3D();
  if (kind === 'bow') {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), toon({ color: 0x5a3a2a })); body.position.y = 0.45; head.add(body);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.4, 7), toon({ color: 0x2a3a22 })); hood.position.y = 1.0; head.add(hood);
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.03, 4, 12, Math.PI), wood()); bow.position.set(0, 0.6, -0.3); bow.rotation.set(0, Math.PI / 2, Math.PI / 2); head.add(bow);
    muzzle.position.set(0, 0.6, -0.4);
  } else if (kind === 'gun') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.7), im); box.position.y = 0.25; head.add(box);
    for (const sx of [-0.12, 0.12]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), im); b.rotation.x = Math.PI / 2; b.position.set(sx, 0.28, -0.7); head.add(b); }
    muzzle.position.set(0, 0.28, -1.15);
  } else if (kind === 'cannon') {
    const box = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), im); box.position.y = 0.3; head.add(box);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.2, 10), im); b.rotation.x = Math.PI / 2; b.position.set(0, 0.35, -0.6); head.add(b);
    muzzle.position.set(0, 0.35, -1.2);
  } else {
    const box = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 0.5, 8), im); box.position.y = 0.25; head.add(box);
    const crys = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), new THREE.MeshBasicMaterial({ color: 0x8fe8ff })); crys.position.set(0, 0.8, 0); crys.scale.y = 1.7; head.add(crys);
    muzzle.position.set(0, 0.8, 0);
  }
  head.add(muzzle);
  ink(g, 0.04);
  return { g, head, muzzle };
}
