// The stage: blood-moon sky, basalt plates with lava seams, the wall, launchers and turrets.
import * as THREE from '../lib/three.js';
import { LAUNCH } from './data.js';
import { toon, ink } from './style.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Cracked basalt plates. Returns the colour map and a glow map (lava in some seams).
function groundTextures() {
  const N = 1024, cell = 128, r = rng(7);
  const col = document.createElement('canvas'), glo = document.createElement('canvas');
  col.width = col.height = glo.width = glo.height = N;
  const c = col.getContext('2d'), g = glo.getContext('2d');
  c.fillStyle = '#120a12'; c.fillRect(0, 0, N, N);
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  const n = N / cell, pts = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) pts.push([(x + 0.2 + r() * 0.6) * cell, (y + 0.2 + r() * 0.6) * cell]);
  const P = (i, j) => { const ii = (i + n) % n, jj = (j + n) % n; const p = pts[jj * n + ii]; return [p[0] + (i - ii) * cell, p[1] + (j - jj) * cell]; };
  // each plate = the quad between four neighbouring jittered points, shrunk to leave a seam
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
    const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
    const lava = r() < 0.12;
    const shade = 30 + r() * 12;
    for (const [ox, oy] of [[0, 0], [-N, 0], [0, -N], [-N, -N]]) {
      const path = (k) => { const ctx = k; ctx.beginPath(); q.forEach(([x, y], m) => { const px = cx + (x - cx) * 0.93 + ox, py = cy + (y - cy) * 0.93 + oy; m ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.closePath(); };
      path(c);
      c.fillStyle = `hsl(${262 + r() * 18},${12 + r() * 8}%,${shade * 0.5}%)`; c.fill();
      // bevel: lighter top edge
      c.strokeStyle = `hsla(265,20%,${shade * 0.75}%,0.6)`; c.lineWidth = 3; c.stroke();
      if (lava) { path(g); g.strokeStyle = '#c0400c'; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ffb050'; g.lineWidth = 1.6; g.stroke(); }
    }
    // pits and pebbles
    for (let k = 0; k < 4; k++) { c.fillStyle = `hsla(265,15%,${8 + r() * 10}%,0.8)`; c.beginPath(); c.arc(cx + (r() - 0.5) * cell * 0.6, cy + (r() - 0.5) * cell * 0.6, 2 + r() * 5, 0, 6.28); c.fill(); }
  }
  const mk = cv => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: mk(col), glow: mk(glo) };
}

function stoneTexture() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'); const r = rng(3);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, N, N);
  for (let row = 0; row < 4; row++) {
    const y = row * 64, off = (row % 2) * 48;
    for (let k = -1; k < 4; k++) {
      const x0 = off + k * 96;
      x.fillStyle = `hsl(250,${6 + r() * 6}%,${80 + r() * 14}%)`; x.fillRect(x0 + 3, y + 3, 90, 58);
    }
  }
  x.fillStyle = 'rgba(20,8,14,0.9)';
  for (let row = 0; row <= 4; row++) x.fillRect(0, row * 64 - 2, N, 4);
  for (let row = 0; row < 4; row++) { const off = (row % 2) * 48; for (let k = 0; k < 4; k++) x.fillRect(off + k * 96 - 2, row * 64, 4, 64); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(scene) {
  scene.background = new THREE.Color(0x12081a);
  scene.fog = new THREE.Fog(0x2a1030, 80, 210);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `varying vec3 vP; uniform float uT;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        float y = vP.y;
        vec3 top = vec3(0.05,0.02,0.10), mid = vec3(0.22,0.05,0.20), hor = vec3(0.95,0.25,0.12);
        vec3 c = mix(hor, mid, smoothstep(-0.02, 0.12, y));
        c = mix(c, top, smoothstep(0.1, 0.5, y));
        // blood moon
        vec3 md = normalize(vec3(0.32, 0.30, -1.0));
        float d = acos(clamp(dot(vP, md), -1.0, 1.0));
        float disk = smoothstep(0.125, 0.118, d);
        vec3 moon = mix(vec3(1.0,0.35,0.15), vec3(1.0,0.75,0.45), smoothstep(0.12, 0.0, d)*0.6);
        moon *= 0.85 + 0.15*n(vP.xy*40.0);
        c += vec3(1.0,0.2,0.08) * exp(-d*7.0) * 0.55;
        c = mix(c, moon, disk);
        // drifting cloud bands in front of it
        vec2 q = vP.xz/(y+0.3)*2.2 + vec2(uT*0.012, 0.0);
        float cl = n(q*vec2(0.6,2.2))*0.65 + n(q*vec2(1.3,4.0))*0.35;
        c = mix(c, vec3(0.08,0.02,0.09), smoothstep(0.55,0.78,cl)*smoothstep(0.02,0.2,y)*0.85);
        gl_FragColor = vec4(c,1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), skyMat);
  scene.add(sky);

  // lights: warm key from behind the player, violet fill, hot red rim from the moon
  scene.add(new THREE.HemisphereLight(0xc8b0ff, 0x2a1020, 1.4));
  const sun = new THREE.DirectionalLight(0xffe0c0, 2.6); sun.position.set(-12, 30, 28); scene.add(sun);
  const rim = new THREE.DirectionalLight(0xff3a1a, 2.2); rim.position.set(20, 14, -60); scene.add(rim);

  const gt = groundTextures();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ map: gt.map, color: 0xffffff }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = -150; scene.add(ground);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshBasicMaterial({ map: gt.glow, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.6, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(0, 0.02, -150); scene.add(glow);

  // lava rivers either side of the killing field
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } }, fog: false,
    vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 vU; uniform float uT;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){ vec2 p=vU*vec2(4.0,60.0)+vec2(0.0,uT*0.6); float v=n(p)*0.6+n(p*2.7+3.0)*0.4;
        vec3 c=mix(vec3(0.9,0.15,0.02),vec3(1.0,0.85,0.35),step(0.62,v));
        float e=smoothstep(0.0,0.12,vU.x)*smoothstep(1.0,0.88,vU.x);
        gl_FragColor=vec4(mix(vec3(0.07,0.02,0.06),c,e),1.0);} `,
  });
  for (const side of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(9, 260, 1, 40);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + Math.sin(y * 0.05 + side) * 5); }
    const lava = new THREE.Mesh(geo, lavaMat);
    lava.rotation.x = -Math.PI / 2; lava.position.set(side * 34, 0.03, -125); lava.rotation.z = side * 0.1;
    scene.add(lava);
  }

  // black jagged ridges against the red horizon
  const mtnMat = new THREE.MeshBasicMaterial({ color: 0x0c0610 });
  const r = rng(11);
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 1.25 - Math.PI * 1.125;
    const d = 190 + r() * 70, h = 22 + r() * 55, w = 16 + r() * 28;
    const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 4 + Math.floor(r() * 3), 1), mtnMat);
    m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d - 20); m.rotation.y = r() * 3;
    scene.add(m);
  }
  // spires along the field edges, inked
  const rockMat = toon({ color: 0x4a3a58 });
  const spires = new THREE.Group();
  for (let i = 0; i < 40; i++) {
    const side = i % 2 ? 1 : -1, z = -10 - r() * 170;
    const x = side * (24 + r() * 30 + (-z) * 0.18), h = 3 + r() * 12;
    const m = new THREE.Mesh(new THREE.ConeGeometry(1.5 + r() * 3, h, 5), rockMat);
    m.position.set(x, h / 2 - 0.5, z); m.rotation.set((r() - 0.5) * 0.3, r() * 3, (r() - 0.5) * 0.3);
    spires.add(m);
  }
  ink(spires, 0.12); scene.add(spires);

  const wall = buildWall(scene);
  return { sky, skyMat, lavaMat, wall, sun };
}

function buildWall(scene) {
  const g = new THREE.Group(); scene.add(g);
  const tex = stoneTexture(); tex.repeat.set(18, 1);
  const mat = toon({ map: tex, color: 0xd8d0e8 });
  const darkMat = toon({ color: 0x5a4a6a });
  const H = 3.4, D = 3.2, W = 90;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat);
  body.position.set(0, H / 2, D / 2); g.add(body);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.8, D + 1.2), darkMat);
  plinth.position.set(0, 0.4, D / 2 - 0.2); g.add(plinth);
  const merlons = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 1.1, 0.7), toon({ color: 0xc8c0dc }), 60);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) { m4.makeTranslation(-45 + i * 1.53 + 0.4, H + 0.55, 0.35); merlons.setMatrixAt(i, m4); }
  g.add(merlons);
  for (let x = -40; x <= 40; x += 10) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.6, H + 0.6, 1.2), darkMat);
    b.position.set(x, (H + 0.6) / 2, -0.4); g.add(b);
  }
  const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.16, 1.4, 4).rotateX(-0.9), toon({ color: 0x2a2230 }), 120);
  for (let i = 0; i < 120; i++) { m4.makeTranslation(-45 + i * 0.76, 0.4, -0.9 - (i % 3) * 0.35); spikes.setMatrixAt(i, m4); }
  spikes.userData.noInk = true; g.add(spikes);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.45, 10), darkMat);
  plat.position.set(LAUNCH.x, H + 0.25, LAUNCH.z); g.add(plat);
  ink(g, 0.06);
  // torches
  const torches = [];
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.3, 'rgba(255,150,40,0.8)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (let x = -40; x <= 40; x += 10) {
    if (x === 0) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 5), darkMat);
    pole.position.set(x, H + 1.1, 0.35); g.add(pole);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, H + 1.85, 0.35); s.scale.set(1.6, 1.9, 1); g.add(s); torches.push(s);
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
