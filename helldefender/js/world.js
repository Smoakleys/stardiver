// The stage: sky, hellscape, the wall, the launcher and turrets.
import * as THREE from '../lib/three.js';
import { LAUNCH } from './data.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function groundTexture() {
  const N = 1024, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'); const r = rng(7);
  x.fillStyle = '#3a3c40'; x.fillRect(0, 0, N, N);
  // mottled rock
  for (let i = 0; i < 2600; i++) {
    const px = r() * N, py = r() * N, s = 4 + r() * 40;
    const l = 10 + r() * 22;
    x.fillStyle = `hsla(${210 + r() * 30},${4 + r() * 8}%,${l + 8}%,${0.05 + r() * 0.08})`;
    x.beginPath(); x.ellipse(px, py, s, s * (0.5 + r() * 0.5), r() * 3, 0, 6.28); x.fill();
  }
  // pebbles
  for (let i = 0; i < 2200; i++) {
    x.fillStyle = `hsla(220,6%,${14 + r() * 24}%,0.7)`;
    x.fillRect(r() * N, r() * N, 1 + r() * 3, 1 + r() * 2);
  }
  // glowing cracks
  const crack = (sx, sy, len, w) => {
    let px = sx, py = sy, a = r() * 6.28;
    const pts = [[px, py]];
    for (let i = 0; i < len; i++) { a += (r() - 0.5) * 1.2; px += Math.cos(a) * 9; py += Math.sin(a) * 9; pts.push([px, py]); }
    for (const [lw, col] of [[w * 5, 'rgba(255,60,0,0.10)'], [w * 2.4, 'rgba(255,90,10,0.35)'], [w, 'rgba(255,190,80,0.9)']]) {
      x.strokeStyle = col; x.lineWidth = lw; x.lineCap = 'round'; x.beginPath();
      pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke();
    }
  };
  for (let i = 0; i < 8; i++) crack(r() * N, r() * N, 6 + r() * 18, 0.8 + r() * 1.4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 7);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function stoneTexture() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'); const r = rng(3);
  x.fillStyle = '#8a8c90'; x.fillRect(0, 0, N, N);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `hsla(215,6%,${30 + r() * 40}%,${0.08 + r() * 0.15})`;
    x.fillRect(r() * N, r() * N, 2 + r() * 14, 2 + r() * 8);
  }
  // mortar lines
  x.strokeStyle = 'rgba(30,22,18,0.75)'; x.lineWidth = 3;
  for (let row = 0; row < 4; row++) {
    const y = row * 64; x.beginPath(); x.moveTo(0, y); x.lineTo(N, y); x.stroke();
    for (let k = 0; k < 3; k++) { const xx = ((k + (row % 2) * 0.5) * N / 2.5) % N; x.beginPath(); x.moveTo(xx, y); x.lineTo(xx, y + 64); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(scene) {
  scene.background = new THREE.Color(0x1a1016);
  scene.fog = new THREE.Fog(0x2a1c22, 70, 200);

  // sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `varying vec3 vP; uniform float uT;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        float y = vP.y;
        vec3 top = vec3(0.04,0.03,0.06), mid = vec3(0.16,0.07,0.09), hor = vec3(0.62,0.22,0.10);
        vec3 c = mix(hor, mid, smoothstep(-0.02, 0.16, y));
        c = mix(c, top, smoothstep(0.12, 0.6, y));
        vec2 q = vP.xz/(y+0.25)*2.0 + vec2(uT*0.01, uT*0.004);
        float cl = n(q)*0.6+n(q*2.3)*0.3+n(q*5.1)*0.1;
        c = mix(c, c*0.45, smoothstep(0.45,0.8,cl)*smoothstep(0.02,0.25,y));
        c += vec3(0.5,0.12,0.02)*smoothstep(0.55,0.9,cl)*smoothstep(0.3,0.05,y)*0.5;
        gl_FragColor = vec4(c,1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), skyMat);
  scene.add(sky);

  // lights
  const hemi = new THREE.HemisphereLight(0xfff0e0, 0x404858, 1.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe2c8, 2.4); sun.position.set(-20, 30, -40); scene.add(sun);
  const back = new THREE.DirectionalLight(0x8aa0ff, 0.8); back.position.set(10, 10, 30); scene.add(back);

  // ground
  const gTex = groundTexture();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ map: gTex }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = -150; scene.add(ground);
  // emissive crack layer drawn above the ground so cracks glow in the dark
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshBasicMaterial({ map: gTex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.14, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(0, 0.01, -150); scene.add(glow);

  // lava rivers either side of the killing field
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } }, fog: false,
    vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 vU; uniform float uT;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){ vec2 p=vU*vec2(4.0,60.0)+vec2(0.0,uT*0.6); float v=n(p)*0.6+n(p*2.7+3.0)*0.4;
        vec3 c=mix(vec3(0.6,0.06,0.0),vec3(1.0,0.75,0.25),smoothstep(0.45,0.85,v));
        float e=smoothstep(0.0,0.18,vU.x)*smoothstep(1.0,0.82,vU.x);
        gl_FragColor=vec4(c*e + vec3(0.2,0.0,0.0)*(1.0-e),1.0);} `,
  });
  for (const side of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(8, 260, 1, 40);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + Math.sin(y * 0.05 + side) * 5); }
    const lava = new THREE.Mesh(geo, lavaMat);
    lava.rotation.x = -Math.PI / 2; lava.position.set(side * (34 + 0), 0.03, -125);
    lava.rotation.z = side * 0.1;
    scene.add(lava);
  }

  // jagged mountains + volcano
  const mtnMat = new THREE.MeshLambertMaterial({ color: 0x1c1820 });
  const r = rng(11);
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 1.25 - Math.PI * 1.125;
    const d = 190 + r() * 70;
    const h = 22 + r() * 50, w = 18 + r() * 30;
    const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 5 + Math.floor(r() * 3), 1), mtnMat);
    m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d - 20);
    m.rotation.y = r() * 3;
    scene.add(m);
  }
  const volc = new THREE.Mesh(new THREE.CylinderGeometry(12, 60, 70, 9, 1, true), mtnMat);
  volc.position.set(40, 33, -270); scene.add(volc);
  const crater = new THREE.Mesh(new THREE.CircleGeometry(12, 9), new THREE.MeshBasicMaterial({ color: 0xff6a10, fog: false }));
  crater.rotation.x = -Math.PI / 2; crater.position.set(40, 68, -270); scene.add(crater);

  // rock spires on the field edges
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x34343a });
  for (let i = 0; i < 40; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -10 - r() * 170;
    const x = side * (24 + r() * 30 + (-z) * 0.18);
    const h = 3 + r() * 12;
    const m = new THREE.Mesh(new THREE.ConeGeometry(1.5 + r() * 3, h, 5), rockMat);
    m.position.set(x, h / 2 - 0.5, z); m.rotation.set((r() - 0.5) * 0.3, r() * 3, (r() - 0.5) * 0.3);
    scene.add(m);
  }

  const wall = buildWall(scene);
  return { sky, skyMat, lavaMat, wall, sun };
}

function buildWall(scene) {
  const g = new THREE.Group(); scene.add(g);
  const tex = stoneTexture(); tex.repeat.set(16, 1);
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xc8ccd2, roughness: 0.95, metalness: 0 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x4a4c52, roughness: 1 });
  const H = 3.4, D = 3.2, W = 90;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat);
  body.position.set(0, H / 2, D / 2); g.add(body);
  // base plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.8, D + 1.2), darkMat);
  plinth.position.set(0, 0.4, D / 2 - 0.2); g.add(plinth);
  // crenellations on the front edge
  const merlonG = new THREE.BoxGeometry(1.3, 1.1, 0.7);
  const nM = 60;
  const merlons = new THREE.InstancedMesh(merlonG, mat, nM);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < nM; i++) { m4.makeTranslation(-45 + i * 1.53 + 0.4, H + 0.55, 0.35); merlons.setMatrixAt(i, m4); }
  g.add(merlons);
  // buttresses
  for (let x = -40; x <= 40; x += 10) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.6, H + 0.6, 1.2), darkMat);
    b.position.set(x, (H + 0.6) / 2, -0.4); g.add(b);
  }
  // spikes in front of the wall
  const spikeG = new THREE.ConeGeometry(0.16, 1.4, 4).rotateX(-0.9);
  const spikes = new THREE.InstancedMesh(spikeG, new THREE.MeshStandardMaterial({ color: 0x2a2220, metalness: 0.6, roughness: 0.4 }), 120);
  for (let i = 0; i < 120; i++) { m4.makeTranslation(-45 + i * 0.76, 0.4, -0.9 - (i % 3) * 0.35); spikes.setMatrixAt(i, m4); }
  g.add(spikes);
  // torches: emissive cores, sprites flicker in game loop
  const torches = [];
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,230,160,1)'); gr.addColorStop(0.3, 'rgba(255,140,40,0.7)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (let x = -40; x <= 40; x += 10) {
    if (x === 0) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 5), darkMat);
    pole.position.set(x, H + 1.1, 0.35); g.add(pole);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, H + 1.85, 0.35); s.scale.set(1.6, 1.9, 1); g.add(s); torches.push(s);
  }
  // central launcher platform
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.45, 10), darkMat);
  plat.position.set(LAUNCH.x, H + 0.25, LAUNCH.z); g.add(plat);
  return { group: g, body, mat, torches, H };
}

// ---------- Launcher models ----------
const wood = () => new THREE.MeshStandardMaterial({ color: 0x6a4024, roughness: 0.85 });
const iron = () => new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.45, metalness: 0.75 });
const brass = () => new THREE.MeshStandardMaterial({ color: 0xb08030, roughness: 0.35, metalness: 0.8 });
const glowM = (c) => new THREE.MeshBasicMaterial({ color: c });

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
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 1 }));
    pitch.add(pouch);
    const ammo = new THREE.Mesh(big ? new THREE.SphereGeometry(0.22, 10, 8) : new THREE.DodecahedronGeometry(0.17, 0),
      big ? new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff4a00, emissiveIntensity: 1.2 }) : new THREE.MeshStandardMaterial({ color: 0x777068 }));
    pitch.add(ammo);
    const bandMat = new THREE.LineBasicMaterial({ color: 0x1a0c08 });
    const bandGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    const bands = new THREE.Line(bandGeo, bandMat); bands.frustumCulled = false; pitch.add(bands);
    // thick bands as tubes look better than lines on phones: two thin boxes we stretch
    const strapM = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 1 });
    const straps = [0, 1].map(() => { const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), strapM); pitch.add(b); return b; });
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
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 1.9), new THREE.MeshStandardMaterial({ color: 0x3a4030, roughness: 0.6, metalness: 0.4 })); pitch.add(box);
    for (let i = 0; i < 7; i++) {
      const col = i % 4, row = Math.floor(i / 4);
      const t = new THREE.Mesh(new THREE.CircleGeometry(0.19, 10), new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
      t.position.set(-0.66 + col * 0.44 + row * 0.22, 0.25 - row * 0.5, -0.96); t.rotation.y = Math.PI; pitch.add(t);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.16, 1.92), new THREE.MeshStandardMaterial({ color: 0xd8a020 })); stripe.position.y = -0.5; pitch.add(stripe);
    L.muzzle.position.set(0, 0, -1); pitch.add(L.muzzle);
    L.pitchBase = -0.35;
    root.scale.setScalar(0.85);
  } else {
    // tier 5 hellcannon / tier 6 hellbomb launcher
    const nuke = tier === 6;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1010, roughness: 0.4, metalness: 0.8 });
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
      const st = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0xe0b020 }));
      st.position.set(0, -0.6, 0.6); pitch.add(st);
    }
    L.muzzle.position.set(0, 0, -2.7); pitch.add(L.muzzle);
    root.scale.setScalar(0.85);
  }
  L.baseScale = root.scale.x;
  return L;
}

// ---------- Turret models ----------
export function buildTurret(kind) {
  const g = new THREE.Group(); const head = new THREE.Group(); g.add(head);
  const im = iron();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x4a3c34, roughness: 1 }));
  base.position.y = 0.25; g.add(base);
  head.position.y = 0.6;
  let muzzle = new THREE.Object3D();
  if (kind === 'bow') {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), new THREE.MeshStandardMaterial({ color: 0x5a3a2a })); body.position.y = 0.45; head.add(body);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.4, 7), new THREE.MeshStandardMaterial({ color: 0x2a3a22 })); hood.position.y = 1.0; head.add(hood);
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
  return { g, head, muzzle };
}
