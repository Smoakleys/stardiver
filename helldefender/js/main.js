// Helldefender: hold the wall, pull the sling, grow into a hellbomb.
import * as THREE from '../lib/three.js';
import { G, LAUNCH, MIN_RANGE, MAX_RANGE, LAUNCHERS, STRIKE, ENEMIES, UPGRADES, TURRET_TIERS, hpMul, goldMul, waveRecipe, waveBonus } from './data.js';
import * as A from './audio.js';
import { FX, COL } from './fx.js';
import { Horde, KIND_COL } from './enemies.js';
import { buildWorld, buildLauncher, buildTurret, setLook, LOOKS } from './world.js';
import { UI, fmt } from './ui.js';
import { Overlay } from './overlay.js';
import { makeAmmo, updateAmmo, killAmmo, updateFading } from './ammo.js';

// ---------- save ----------
const KEY = 'helldefender_v1';
const fresh = () => ({ look: 0, wave: 1, gold: 0, tier: 0, up: Object.fromEntries(UPGRADES.map(u => [u.id, 0])), charge: 0, seenHand: false, seenShop: false, seenStrike: false, muted: false, best: 1 });
let save = fresh();
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.wave) save = Object.assign(fresh(), s, { up: Object.assign(fresh().up, s.up) }); } catch (e) { }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { } };
A.setMuted(save.muted);

// ---------- renderer ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 1200);
const camBase = new THREE.Vector3(0, 12.5, 6.5);
const camLook = new THREE.Vector3(0, 0, -18);
const camHome = { pos: camBase.clone(), look: camLook.clone() };
let camTarget = null; // cinematic camera goal
let camKick = 0;

renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const world = buildWorld(scene, renderer);
setLook(world, scene, renderer, save.look || 0);
const fx = new FX(scene, camera);
const horde = new Horde(scene);
const ui = new UI();
const overlay = new Overlay(document.getElementById('ov'), camera);
overlay.onCoin = () => A.tick();
const WALL_H = world.wall.H;

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  const aspect = w / h;
  camera.aspect = aspect;
  // keep a wall section about 15 m wide in view in portrait, more in landscape
  camera.fov = aspect < 1 ? THREE.MathUtils.clamp(64 - (aspect - 0.46) * 20, 52, 66) : 48;
  camera.updateProjectionMatrix();
  fx.setScale(h * pixelRatio / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
  // the horde funnels to the part of the wall the player can see
  const dist = camBase.distanceTo(new THREE.Vector3(0, 2, 0));
  const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * aspect * dist;
  horde.wallHalf = THREE.MathUtils.clamp(halfW * 0.82, 5, 16);
  overlay.resize();
  placeTurrets();
}
window.addEventListener('resize', layout);

// Timers on the game's own clock (real seconds, not slowed by slow motion), so a test clock drives them too.
const timers = [];
let clock = 0;
function later(fn, ms) { timers.push({ at: clock + ms / 1000, fn }); }
function runTimers(dt) {
  clock += dt;
  for (let i = 0; i < timers.length; i++) if (timers[i].at <= clock) { const t = timers.splice(i--, 1)[0]; t.fn(); }
}

// ---------- game state ----------
const S = {
  combo: 0, comboT: 0,
  mode: 'title', t: 0, timeScale: 1, slowT: 0, slowTo: 1, freeze: 0,
  wallHp: 100, wallMax: 100, wallHitT: 0,
  spawnQ: [], spawnT: 0, total: 0, killed: 0, earned: 0,
  cd: 0, queued: null, aiming: false, strikeAim: false,
  lord: null, done: false,
};
const pull = { active: false, sx: 0, sy: 0, x: 0, y: 0, power: 0, angle: 0, target: new THREE.Vector3(), aim: new THREE.Vector3(), locked: false, valid: false, id: null };

const eff = id => UPGRADES.find(u => u.id === id).eff(save.up[id] || 0);
const weapon = () => {
  const L = LAUNCHERS[save.tier];
  return { ...L, dmg: L.dmg * eff('dmg'), r: L.r * eff('blast'), cd: L.cd * eff('rate'), burn: (L.burn || 0) * eff('dmg') };
};
const strikeNeed = () => Math.min(90, STRIKE.kills + save.wave * 1.2);

// ---------- launcher ----------
let launcher = null;
const launcherHome = new THREE.Vector3(LAUNCH.x, WALL_H + 0.45, LAUNCH.z);
const sling = { off: new THREE.Vector3(), vel: new THREE.Vector3(), ammoT: 1 };
function setLauncher(tier) {
  if (launcher) scene.remove(launcher.root);
  launcher = buildLauncher(tier);
  launcher.root.position.copy(launcherHome);
  launcher.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(launcher.root);
  launcher.kick = 0;
}
setLauncher(save.tier);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
function updateLauncher(dt) {
  const L = launcher; if (!L) return;
  const power = pull.active ? pull.power : 0;
  const yaw = pull.active || S.queued ? -pull.angle : L.root.rotation.y * 0.9;
  L.root.rotation.y += (yaw - L.root.rotation.y) * Math.min(1, dt * 14);
  L.kick = Math.max(0, L.kick - dt * 4);
  if (L.tier === 2 || L.tier >= 5) L.pitch.rotation.x = 0.12 + (1 - power) * 0.1 + power * 0.32 - L.kick * 0.3;
  if (L.tier === 3) L.pitch.rotation.x = -(0.1 + power * 0.35) + L.kick * 0.15;
  if (L.tier === 4) L.pitch.rotation.x = 0.15 + power * 0.4 - L.kick * 0.2;
  if (L.tier >= 2) L.pitch.position.z = L.kick * 0.6;
  for (const g of L.glow) { const k = 0.6 + Math.sin(S.t * 4) * 0.2 + power * 0.6; g.scale.setScalar(1 + power * 0.06); }
  if (L.sling) {
    const s = L.sling;
    // spring the pouch toward its goal: pulled back while aiming
    const goal = _v.set(0, -power * 0.7 * s.s, power * 2.6 * s.s);
    if (pull.active) { sling.off.lerp(goal, Math.min(1, dt * 25)); sling.vel.set(0, 0, 0); }
    else {
      const k = 260, d = 9;
      sling.vel.x += (-k * sling.off.x - d * sling.vel.x) * dt; sling.vel.y += (-k * sling.off.y - d * sling.vel.y) * dt; sling.vel.z += (-k * sling.off.z - d * sling.vel.z) * dt;
      sling.off.addScaledVector(sling.vel, dt);
    }
    s.pouch.position.copy(s.rest).add(sling.off);
    s.ammo.position.copy(s.pouch.position); s.ammo.position.y += 0.1;
    sling.ammoT = Math.min(1, sling.ammoT + dt * 5);
    // reloaded ammo pops into the pouch instead of appearing in one frame
    if (S.cd > 0) sling.readyT = 0; else sling.readyT = Math.min(1, (sling.readyT || 0) + dt * 9);
    const g = sling.readyT, back = 1 + 2.2 * Math.pow(g - 1, 3) + 1.2 * Math.pow(g - 1, 2);
    s.ammo.visible = g > 0;
    s.ammo.scale.setScalar(Math.max(0.001, back));
    s.straps.forEach((b, i) => {
      const tip = s.tips[i].position;
      const p = s.pouch.position;
      _v2.subVectors(p, tip); const len = _v2.length();
      b.position.copy(tip).addScaledVector(_v2, 0.5);
      b.quaternion.setFromUnitVectors(Z, _v2.normalize());
      b.scale.set(0.07 * s.s, 0.04, len);
    });
  }
}

// ---------- aim preview ----------
const dotN = 26;
const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }), dotN);
dots.frustumCulled = false; dots.renderOrder = 5; dots.visible = false; scene.add(dots);
const ringTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.16)'; x.beginPath(); x.arc(64, 64, 56, 0, 6.28); x.fill();
  x.strokeStyle = 'rgba(20,10,5,0.75)'; x.lineWidth = 12; x.beginPath(); x.arc(64, 64, 56, 0, 6.28); x.stroke();
  x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.arc(64, 64, 56, 0, 6.28); x.stroke();
  x.fillStyle = 'rgba(20,10,5,0.75)'; x.beginPath(); x.arc(64, 64, 10, 0, 6.28); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.arc(64, 64, 6, 0, 6.28); x.fill();
  return new THREE.CanvasTexture(c);
})();
const reticle = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex, color: 0xff5a2a, transparent: true, depthWrite: false, depthTest: false }));
reticle.renderOrder = 6; reticle.visible = false; scene.add(reticle);
const _m = new THREE.Matrix4();

function flightTime(dist, kind) {
  if (kind === 'rocket') return 0.45 + dist * 0.008;
  if (kind === 'stone' || kind === 'pot' || kind === 'bomb') return 0.25 + dist * 0.0072;
  return 0.45 + dist * 0.011;
}
function solve(from, to, t) {
  return new THREE.Vector3((to.x - from.x) / t, (to.y - from.y + 0.5 * G * t * t) / t, (to.z - from.z) / t);
}
function muzzleWorld(out) { launcher.root.updateMatrixWorld(true); return launcher.muzzle.getWorldPosition(out); }

function updatePreview() {
  const show = pull.active && pull.valid && S.mode === 'fight';
  dots.visible = reticle.visible = show || S.strikeAim && pull.active;
  if (S.strikeAim) { dots.visible = false; if (pull.active) { reticle.position.copy(pull.target).setY(0.1); const r = STRIKE.r(save.up.strike); reticle.scale.setScalar(r); reticle.material.color.set(0xff2a10); } return; }
  if (!show) return;
  const w = weapon();
  const from = muzzleWorld(_v);
  pull.aim.copy(pull.target);
  pull.locked = false;
  const dist = Math.hypot(pull.aim.x - from.x, pull.aim.z - from.z);
  const t = flightTime(dist, w.shot);
  const v = solve(from, pull.aim, t);
  for (let i = 0; i < dotN; i++) {
    const tt = (i + 1) / (dotN + 1) * t;
    _v2.set(from.x + v.x * tt, from.y + v.y * tt - 0.5 * G * tt * tt, from.z + v.z * tt);
    const s = 1 + tt * 0.7;
    _m.makeScale(s, s, s).setPosition(_v2); dots.setMatrixAt(i, _m);
  }
  dots.instanceMatrix.needsUpdate = true;
  reticle.position.copy(pull.aim).setY(0.1);
  const r = w.r * (w.cluster ? 1.8 : w.volley ? 1.5 : 1);
  // the ring is the blast size, but near the wall it is capped so it never fills the screen
  reticle.scale.setScalar(Math.min(Math.max(1.2, r), 0.16 * camera.position.distanceTo(reticle.position)));
  reticle.material.color.set(S.cd > 0 ? 0x9a9a9a : 0xffffff);
  // the aim fades in as the pull begins, so the first frames don't flash a ring over the sling
  const fade = THREE.MathUtils.clamp((clock - pull.t0) / 0.14, 0, 1) * (pull.power > 0.015 || clock - pull.t0 > 0.2 ? 1 : 0);
  reticle.material.opacity = fade; dots.material.opacity = 0.95 * fade;
}

// ---------- input ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundAt(cx, cy, out) {
  ndc.set(cx / window.innerWidth * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(groundPlane, out);
}
function aimFromPull() {
  const h = window.innerHeight;
  const dx = pull.x - pull.sx, dy = pull.y - pull.sy;
  // full power is reached at the screen's bottom edge when the pull starts low
  const room = Math.max(170, Math.min(h * 0.36, h - pull.sy - 24));
  // the first 12 px of drag only wake the aim, so a tiny pull lands right at the foot of the wall
  const p = THREE.MathUtils.clamp((dy - 12) / room, 0, 1);
  pull.power = p;
  pull.valid = Math.hypot(dx, dy) > 10 && dy > -20;
  const range = MIN_RANGE + (MAX_RANGE - MIN_RANGE) * Math.pow(p, 1.12);
  pull.angle = THREE.MathUtils.clamp(-dx / (h * 0.32), -1, 1) * 0.95;
  pull.target.set(LAUNCH.x + Math.sin(pull.angle) * range, 0, LAUNCH.z - Math.cos(pull.angle) * range);
}

canvas.addEventListener('pointerdown', e => {
  A.unlock();
  if (S.mode !== 'fight' || pull.active) return;
  canvas.setPointerCapture(e.pointerId);
  pull.active = true; pull.id = e.pointerId; pull.t0 = clock;
  pull.sx = pull.x = e.clientX; pull.sy = pull.y = e.clientY;
  if (S.strikeAim) { groundAt(e.clientX, e.clientY, pull.target); return; }
  aimFromPull();
  hideHand();
});
canvas.addEventListener('pointermove', e => {
  if (!pull.active || e.pointerId !== pull.id) return;
  pull.x = e.clientX; pull.y = e.clientY;
  if (S.strikeAim) { groundAt(e.clientX, e.clientY, pull.target); return; }
  const before = pull.power;
  aimFromPull();
  if (Math.abs(pull.power - before) > 0.08) A.stretch(pull.power);
});
const endPull = e => {
  if (!pull.active || e.pointerId !== pull.id) return;
  pull.active = false;
  if (S.mode !== 'fight') return;
  if (S.strikeAim) {
    if (groundAt(e.clientX, e.clientY, pull.target) && pull.target.z < -4) callStrike(pull.target.clone());
    return;
  }
  if (!pull.valid) return;
  const aim = pull.target.clone();
  if (S.cd <= 0) fire(aim, pull.power);
  else S.queued = { target: aim, power: pull.power, until: S.t + 0.7 };
};
canvas.addEventListener('pointerup', endPull);
canvas.addEventListener('pointercancel', e => { if (e.pointerId === pull.id) pull.active = false; });

ui.el.strike.addEventListener('click', () => {
  if (S.mode !== 'fight') return;
  if (S.strikeAim) { S.strikeAim = false; ui.tip(null); return; }
  if (save.charge < strikeNeed()) { A.deny(); ui.tip('Strike charges as you kill'); later(() => { if (!S.strikeAim) ui.tip(null); }, 1500); return; }
  A.charge();
  S.strikeAim = true; ui.tip('Tap the robots');
});
ui.el.mute.addEventListener('click', () => { save.muted = !save.muted; A.setMuted(save.muted); persist(); muteIcon(); });
function muteIcon() { ui.el.muteP.setAttribute('d', save.muted ? 'M4 9v6h4l5 4V5L8 9zm11.5.5 5 5m0-5-5 5' : 'M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z'); ui.el.muteP.setAttribute('stroke', save.muted ? 'currentColor' : 'none'); ui.el.muteP.setAttribute('stroke-width', '2'); }
muteIcon();
// looks: chips on the title screen, a button in the HUD that cycles them
function applyLook(i) {
  save.look = i; persist(); setLook(world, scene, renderer, i);
  document.querySelectorAll('#looks button').forEach(b => b.classList.toggle('on', +b.dataset.l === i));
}
document.querySelectorAll('#looks button').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); A.unlock(); applyLook(+b.dataset.l); }));
document.getElementById('look').addEventListener('click', () => { applyLook(((save.look || 0) + 1) % LOOKS.length); ui.banner(LOOKS[save.look].name.toUpperCase(), '', 900); });
applyLook(save.look || 0);

// ---------- projectiles ----------
const shotGeo = {
  stone: new THREE.DodecahedronGeometry(0.32, 0),
  pot: new THREE.SphereGeometry(0.26, 10, 8),
  bomb: new THREE.SphereGeometry(0.34, 12, 10),
  shell: new THREE.CapsuleGeometry(0.2, 0.45, 4, 8),
  bomblet: new THREE.SphereGeometry(0.16, 8, 6),
  rocket: new THREE.CylinderGeometry(0.11, 0.13, 0.9, 6),
  orb: new THREE.SphereGeometry(0.55, 14, 10),
  hellbomb: new THREE.CapsuleGeometry(0.55, 1.3, 6, 12),
  arrow: new THREE.CylinderGeometry(0.03, 0.03, 0.8, 4),
  tshell: new THREE.SphereGeometry(0.18, 8, 6),
  meteor: new THREE.DodecahedronGeometry(1.4, 1),
};
const shotMat = {
  stone: new THREE.MeshStandardMaterial({ color: 0xd8d0c4, roughness: 0.8, emissive: 0x403020 }),
  pot: new THREE.MeshBasicMaterial({ color: 0xffa040 }),
  bomb: new THREE.MeshStandardMaterial({ color: 0x1a1818, roughness: 0.4, metalness: 0.6 }),
  shell: new THREE.MeshStandardMaterial({ color: 0x3a3a30, metalness: 0.6, roughness: 0.4 }),
  bomblet: new THREE.MeshStandardMaterial({ color: 0x2a2a26, metalness: 0.5 }),
  rocket: new THREE.MeshStandardMaterial({ color: 0xd8d0c0, metalness: 0.3 }),
  orb: new THREE.MeshBasicMaterial({ color: 0xffd080 }),
  hellbomb: new THREE.MeshStandardMaterial({ color: 0x3a3a20, metalness: 0.7, roughness: 0.3, emissive: 0x2a5a10 }),
  arrow: new THREE.MeshBasicMaterial({ color: 0xe8d8b0 }),
  tshell: new THREE.MeshStandardMaterial({ color: 0x2a2a2a }),
  meteor: new THREE.MeshStandardMaterial({ color: 0x3a1a10, emissive: 0xff4a00, emissiveIntensity: 0.8, roughness: 1 }),
};
const shots = [];
function launchShot(kind, from, to, t, opts) {
  const ammo = makeAmmo(scene, kind);
  const s = { kind, ammo, p: from.clone(), v: solve(from, to, t), to: to.clone(), t: 0, T: t, ...opts };
  updateAmmo(ammo, s.p, s.v, 0, camera);
  shots.push(s); return s;
}

// Where flying coins land: the gold counter.
function goldTarget() {
  const r = ui.el.goldBox.getBoundingClientRect();
  return [r.left + 18, r.top + r.height / 2];
}

function fire(target, power) {
  const w = weapon();
  const from = muzzleWorld(new THREE.Vector3());
  const dist = Math.hypot(target.x - from.x, target.z - from.z);
  S.cd = w.cd; S.queued = null;
  sling.ammoT = 0;
  launcher.kick = 1;
  camKick = Math.min(1.6, camKick + 0.45 + save.tier * 0.12);
  A.thwip(save.tier);
  if (save.tier <= 1) { sling.vel.set(0, power * 5, -power * 30); }
  else {
    const mz = from;
    fx.flash(mz.x, mz.y, mz.z, 2 + save.tier * 0.6, 0.12);
    for (let i = 0; i < 5 + save.tier * 2; i++) fx.smoke.spawn(mz.x, mz.y, mz.z, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, -6 - Math.random() * 8, 0.45, 0.4, 1 + save.tier * 0.25, COL.smokeL, COL.smoke, 2, -0.5, 0.28);
    fx.shake(0.06 + save.tier * 0.025, 0.3);
  }
  const base = { dmg: w.dmg, r: w.r, burn: w.burn, tier: save.tier };
  if (w.volley) {
    for (let i = 0; i < w.volley; i++) {
      later(() => {
        if (S.mode !== 'fight' && S.mode !== 'clear') return;
        const a = Math.random() * 6.28, u = i === 0 ? 0 : 1.2 + Math.random() * w.r * 1.2;
        const to = target.clone().add(new THREE.Vector3(Math.cos(a) * u, 0, Math.sin(a) * u));
        const f = muzzleWorld(new THREE.Vector3()).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.4, 0));
        launchShot('rocket', f, to, flightTime(dist, 'rocket') * (0.9 + Math.random() * 0.2), { ...base });
        if (i) A.thwip(4);
      }, i * 55);
    }
    return;
  }
  launchShot(w.shot, from, target, flightTime(dist, w.shot), { ...base, cluster: w.cluster });
  if (save.tier >= 6) A.whistle(flightTime(dist, w.shot));
}

function impact(s) {
  const { x, z } = s.p;
  const k = s.kind;
  let r = s.r, dmg = s.dmg, knock = 6 + r * 3.2;
  if (k === 'stone') { fx.thud(x, z, r); A.hit(); knock = 4; }
  else if (k === 'pot') { fx.explode(x, z, r, 1); fx.burnAt(x, z, r * 0.9, 2.6, s.burn); A.boom(0.5); }
  else if (k === 'bomb') { fx.explode(x, z, r, 2); A.boom(1); }
  else if (k === 'shell') { fx.explode(x, z, r, 3); A.boom(1.1); }
  else if (k === 'bomblet') { fx.explode(x, z, r, 2); A.boom(0.6); }
  else if (k === 'rocket') { fx.explode(x, z, r, 4); A.boom(0.9); }
  else if (k === 'orb') { fx.explode(x, z, r, 5); fx.burnAt(x, z, r * 0.8, 3.5, s.burn); A.boom(1.8); haptic(30); }
  else if (k === 'hellbomb') { hellbombFx(x, z, r); fx.burnAt(x, z, r * 0.7, 4, s.burn); }
  else if (k === 'arrow') { knock = 1.5; fx.fire.spawn(x, 0.6, z, 0, 2, 0, 0.2, 0.6, 0.1, COL.yellow, COL.orange, 0, 0); }
  else if (k === 'tshell') { fx.explode(x, z, r, 2); A.boom(0.45); }
  else if (k === 'meteor') { fx.explode(x, z, r, 5); fx.explode(x, z, r * 0.6, 4); fx.burnAt(x, z, r * 0.8, 3, dmg * 0.05); A.boom(2.2); haptic(60); S.freeze = 0.06; }
  const kills = horde.blast(x, z, r, dmg, knock, k === 'pot' || k === 'orb' ? s.burn : 0);
  for (const e of kills) reward(e);
  if (kills.length >= 6 && k !== 'arrow') { fx.shake(0.15, 0.6); if (kills.length >= 12) slow(0.45, 0.35); }
}

function hellbombFx(x, z, r) {
  fx.hellbomb(x, z, r);
  ui.flash(0.6, 600);
  A.boom(3);
  haptic([80, 40, 160]);
  slow(0.18, 1.0);
}

function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.t += dt;
    s.v.y -= G * dt;
    s.p.addScaledVector(s.v, dt);
    updateAmmo(s.ammo, s.p, s.v, dt, camera);
    if (s.kind !== 'arrow') fx.trailPuff(s.p.x, s.p.y, s.p.z, s.kind);
    // mortar shell splits on the way down
    if (s.cluster && s.v.y < 0 && s.p.y < 14) {
      for (let k = 0; k < s.cluster; k++) {
        const a = (k / s.cluster) * 6.28 + Math.random() * 0.6, u = 1.5 + Math.random() * s.r * 1.1;
        const to = s.to.clone().add(new THREE.Vector3(Math.cos(a) * u, 0, Math.sin(a) * u));
        launchShot('bomblet', s.p.clone(), to, 0.32 + Math.random() * 0.18, { dmg: s.dmg * 0.55, r: s.r * 0.62, tier: 3 });
      }
      fx.flash(s.p.x, s.p.y, s.p.z, 3, 0.12);
      for (let k = 0; k < 12; k++) fx.smoke.spawn(s.p.x, s.p.y, s.p.z, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 0.9, 0.6, 2.4, COL.smokeL, COL.smoke, 2, 0, 0.6);
      A.boom(0.3);
      s.cluster = 0; s.p.y = -1; // fall through to removal below without blasting
      killAmmo(scene, s.ammo); shots.splice(i, 1); continue;
    }
    if (s.p.y <= 0.1 || s.t > s.T + 1) {
      s.p.y = Math.max(0, s.p.y);
      killAmmo(scene, s.ammo); shots.splice(i, 1);
      impact(s);
    }
  }
}

// ---------- beams (turret tracers and lasers) ----------
const beams = [];
const beamGeo = new THREE.BoxGeometry(1, 1, 1);
for (let i = 0; i < 24; i++) {
  const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.visible = false; m.renderOrder = 4; scene.add(m); beams.push({ m, t: 0, max: 1, w: 0.05 });
}
function beam(a, b, color, w, life) {
  const B = beams.find(x => x.t <= 0) || beams[0];
  _v.subVectors(b, a); const len = _v.length();
  B.m.position.copy(a).addScaledVector(_v, 0.5);
  B.m.quaternion.setFromUnitVectors(Z, _v.normalize());
  B.m.scale.set(w, w, len); B.m.material.color.set(color);
  B.t = life; B.max = life; B.w = w; B.m.visible = true;
}
function updateBeams(dt) {
  for (const B of beams) {
    if (B.t <= 0) continue; B.t -= dt;
    if (B.t <= 0) { B.m.visible = false; continue; }
    const k = B.t / B.max; B.m.material.opacity = k; B.m.scale.x = B.m.scale.y = B.w * (0.4 + k * 0.6);
  }
}

// ---------- turrets ----------
const SLOTS = [-4.2, 4.2, -7.6, 7.6, -11, 11];
let turrets = [];
let turretKind = null, turretCount = -1;
function turretTier() { const l = save.up.tpow || 0; let t = TURRET_TIERS[0]; for (const x of TURRET_TIERS) if (l >= x.at) t = x; return t; }
function placeTurrets() {
  const n = save.up.towers || 0, tier = turretTier();
  if (n === turretCount && tier.kind === turretKind && turrets.length) { scaleSlots(); return; }
  for (const t of turrets) scene.remove(t.obj.g);
  turrets = [];
  for (let i = 0; i < n; i++) {
    const obj = buildTurret(tier.kind);
    scene.add(obj.g);
    turrets.push({ obj, cd: Math.random() * 0.5, slot: i });
  }
  turretCount = n; turretKind = tier.kind;
  scaleSlots();
}
function scaleSlots() {
  const k = Math.max(0.8, horde.wallHalf / 9);
  turrets.forEach((t, i) => t.obj.g.position.set(SLOTS[i] * k, WALL_H, 1.0));
}
function updateTurrets(dt) {
  if (!turrets.length) return;
  const tier = turretTier();
  const dmg = tier.dmg * eff('tpow');
  for (const t of turrets) {
    t.cd -= dt;
    const pos = t.obj.g.position;
    const target = horde.nearest(pos.x, pos.z, tier.range);
    if (target) {
      const yaw = Math.atan2(-(target.x - pos.x), -(target.z - pos.z));
      t.obj.head.rotation.y += (yaw - t.obj.head.rotation.y) * Math.min(1, dt * 12);
    }
    if (t.cd > 0 || !target || S.mode !== 'fight') continue;
    t.cd = tier.cd * (0.9 + Math.random() * 0.2);
    const m = t.obj.muzzle.getWorldPosition(new THREE.Vector3());
    const hitP = new THREE.Vector3(target.x, 0.9 * target.d.s, target.z);
    if (tier.kind === 'bow') {
      const d = m.distanceTo(hitP), ft = 0.25 + d * 0.012;
      const lead = new THREE.Vector3(target.x, 0, target.z + (target.state === 'walk' ? target.speed * ft : 0));
      launchShot('arrow', m, lead, ft, { dmg, r: 0.7 });
    } else if (tier.kind === 'gun') {
      beam(m, hitP, 0xffd080, 0.07, 0.06);
      fx.fire.spawn(m.x, m.y, m.z, 0, 0, 0, 0.06, 0.8, 0.2, COL.white, COL.orange, 0, 0);
      fx.fire.spawn(hitP.x, hitP.y, hitP.z, (Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4, 0.2, 0.4, 0.1, COL.yellow, COL.orange, 1, 10);
      if (horde.hitOne(target, dmg)) reward(target);
    } else if (tier.kind === 'cannon') {
      const d = m.distanceTo(hitP), ft = 0.4 + d * 0.01;
      const lead = new THREE.Vector3(target.x, 0, target.z + (target.state === 'walk' ? target.speed * ft : 0));
      launchShot('tshell', m, lead, ft, { dmg, r: tier.splash });
      fx.flash(m.x, m.y, m.z, 1.2, 0.08);
    } else {
      beam(m, hitP, 0x8fe8ff, 0.16, 0.12);
      fx.fire.spawn(hitP.x, hitP.y, hitP.z, 0, 2, 0, 0.25, 1.2, 0.2, COL.white, COL.blue, 0, 0);
      if (horde.hitOne(target, dmg)) reward(target);
    }
  }
}

// ---------- strike ----------
function callStrike(at) {
  S.strikeAim = false; ui.tip(null);
  save.charge = 0;
  const l = save.up.strike, kind = STRIKE.kind(l), r = STRIKE.r(l), dmg = STRIKE.dmg(l) * eff('dmg');
  if (kind === 'meteor') {
    const from = at.clone().add(new THREE.Vector3(-30, 70, -40));
    launchShot('meteor', from, at, 1.0, { dmg, r });
    A.whistle(1);
  } else if (kind === 'barrage') {
    const n = 10 + l * 2;
    for (let i = 0; i < n; i++) later(() => {
      if (S.mode !== 'fight') return;
      const a = Math.random() * 6.28, u = Math.sqrt(Math.random()) * r;
      const to = at.clone().add(new THREE.Vector3(Math.cos(a) * u, 0, Math.sin(a) * u));
      launchShot(i === n - 1 ? 'meteor' : 'shell', to.clone().add(new THREE.Vector3(-8, 50, -20)), i === n - 1 ? at : to, 0.8, { dmg: i === n - 1 ? dmg : dmg * 0.4, r: i === n - 1 ? r : r * 0.4 });
    }, i * 70);
    A.whistle(1.2);
  } else {
    launchShot('hellbomb', at.clone().add(new THREE.Vector3(0, 90, -25)), at, 1.6, { dmg, r, burn: dmg * 0.04 });
    A.whistle(1.6);
  }
}

// ---------- rewards ----------
function reward(e) {
  const g = Math.ceil(e.d.gold * goldMul(save.wave));
  save.gold += g; S.earned += g; S.killed++;
  if (save.up.strike > 0) save.charge = Math.min(strikeNeed(), save.charge + (e.type === 'lord' ? 20 : e.type === 'brute' ? 3 : 1));
  overlay.coin(e.x, e.y + 1, e.z, g, goldTarget());
  // kill streaks
  S.combo = S.comboT > 0 ? S.combo + 1 : 1; S.comboT = 1.1;
  const C = [[80, 'APOCALYPSE', 4], [45, 'ANNIHILATION', 3], [28, 'CARNAGE', 3], [18, 'MASSACRE', 2], [11, 'RAMPAGE', 1], [6, 'MULTI KILL', 0]];
  for (const [n, text, tier] of C) if (S.combo === n) { overlay.callout(text, tier); A.combo(tier); if (tier >= 2) { slow(0.4, 0.35); fx.shake(0.25, 0.6); } break; }
  if (e.type === 'brute') { S.freeze = Math.max(S.freeze, 0.035); }
  if (e.type === 'lord') { S.freeze = 0.12; slow(0.25, 1.2); fx.explode(e.x, e.z, 7, 5); A.boom(2.5); haptic([60, 30, 100]); S.lord = null; ui.boss(null); }
}

function haptic(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { } }
function slow(to, secs) { S.slowTo = to; S.slowT = secs; }

// ---------- waves ----------
function startWave() {
  const w = save.wave;
  const { list, span } = waveRecipe(w);
  S.spawnQ = []; S.total = list.length; S.killed = 0; S.earned = 0; S.done = false; S.lord = null;
  // spawn in packs so the horde arrives in surges
  let t = 0.3, i = 0;
  while (i < list.length) {
    const pack = Math.min(list.length - i, 3 + Math.floor(Math.random() * (2 + w / 2)));
    const cx = (Math.random() * 2 - 1) * 0.8;
    for (let k = 0; k < pack; k++, i++) S.spawnQ.push({ type: list[i], t: t + k * 0.12, cx });
    t += (span / list.length) * pack * (0.7 + Math.random() * 0.6);
  }
  S.spawnT = 0;
  S.wallMax = eff('wall'); S.wallHp = S.wallMax;
  S.mode = 'fight'; S.cd = 0; S.queued = null; S.strikeAim = false;
  if (w >= 3 && save.up.strike === 0) { save.up.strike = 1; }
  ui.banner('WAVE ' + w, w % 10 === 0 ? 'Titan incoming' : '', 1300);
  A.horn();
  if (!save.seenHand) showHand();
  persist();
}

function spawnTick(dt) {
  S.spawnT += dt;
  while (S.spawnQ.length && S.spawnQ[0].t <= S.spawnT) {
    const s = S.spawnQ.shift();
    const z = -40 - Math.random() * 8;
    const halfAtZ = 6 + (-z) * 0.26;
    const x = THREE.MathUtils.clamp(s.cx * halfAtZ + (Math.random() - 0.5) * 9, -halfAtZ, halfAtZ);
    const e = horde.spawn(s.type, x, z, hpMul(save.wave));
    // robots warp in with a crackle of light
    if (e) {
      fx.flash(x, 1.2 * e.d.s, z, 3 * e.d.s, 0.18);
      for (let k = 0; k < 6; k++) fx.fire.spawn(x + (Math.random() - 0.5) * e.d.r * 2, Math.random() * 2 * e.d.s, z + (Math.random() - 0.5) * e.d.r * 2, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.35, 0.5, 0.1, COL.white, COL.orange, 1, 4, 0.9);
    }
    if (e && s.type === 'lord') { S.lord = e; A.horn(); ui.banner('TITAN', '', 1400, true); slow(0.5, 0.6); }
  }
}

function waveClear() {
  S.mode = 'clear'; S.done = true;
  const bonus = waveBonus(save.wave);
  save.gold += bonus;
  const cleared = save.wave;
  save.wave++; save.best = Math.max(save.best, save.wave);
  persist();
  A.victory();
  ui.banner('WAVE ' + cleared + ' CLEARED', '+' + fmt(S.earned + bonus) + ' gold', 1500);
  later(() => openShop('Wave ' + cleared + ' cleared', '+' + fmt(S.earned + bonus) + ' gold', false), 1900);
}

function waveLost() {
  S.mode = 'lost';
  persist();
  A.boom(2); haptic([100, 50, 100]);
  for (let i = 0; i < 8; i++) later(() => {
    const x = (Math.random() * 2 - 1) * horde.wallHalf;
    fx.explode(x, -0.5, 2.2, 2, 1);
    fx.debris(x, WALL_H, 0, 10, 9);
  }, i * 90);
  fx.shake(1, 1.2);
  slow(0.3, 1.2);
  ui.banner('WALL BREACHED', 'Upgrade and retry', 1700, true);
  // a loss costs half of what this attempt earned
  const lostGold = Math.floor(S.earned / 2); save.gold = Math.max(0, save.gold - lostGold); persist();
  later(() => { horde.sinkAll(); openShop('Wall breached', 'Lost ' + fmt(lostGold) + ' gold', true); }, 2100);
}

function openShop(title, sub, lost) {
  S.mode = 'shop';
  S.strikeAim = false; ui.tip(null);
  for (const s of shots) killAmmo(scene, s.ammo); shots.length = 0;
  ui.el.banner.classList.add('hidden');
  ui.showShop(game, title, sub, lost);
  ui.el.hand.classList.add('hidden');
  if (!save.seenShop) { save.seenShop = true; persist(); }
}

// ---------- shop actions ----------
const game = {
  get save() { return save; },
  hintCard() {
    if (save.wave > 3) return null;
    let best = null, bc = Infinity;
    for (const u of UPGRADES) { if (u.need && !save.up[u.need]) continue; const c = u.cost(save.up[u.id]); if (save.up[u.id] < u.max && c <= save.gold && c < bc) { bc = c; best = u.id; } }
    return best;
  },
  buy(id, el) {
    if (performance.now() - (ui.shopOpenAt || 0) < 420) return; // ignore a tap that was meant for the battle
    const u = UPGRADES.find(x => x.id === id), l = save.up[id];
    if (l >= u.max) return;
    const c = u.cost(l);
    if (save.gold < c) { A.deny(); el && (el.classList.remove('bought'), void el.offsetWidth); return; }
    save.gold -= c; save.up[id]++;
    A.buy(); persist();
    if (id === 'towers' || id === 'tpow') placeTurrets();
    ui.renderShop(game);
    const again = ui.el.cards.querySelector(`[data-u="${id}"]`);
    if (again) { again.classList.add('bought'); }
  },
  evolve() {
    if (performance.now() - (ui.shopOpenAt || 0) < 420) return;
    const next = LAUNCHERS[save.tier + 1];
    if (!next) return;
    if (save.gold < next.cost) { A.deny(); return; }
    save.gold -= next.cost; save.tier++; persist();
    ui.hideShop(() => evolveCine(next));
  },
};

function evolveCine(next) {
  S.mode = 'cine';
  camTarget = { pos: new THREE.Vector3(3.2, WALL_H + 3.2, LAUNCH.z + 5.5), look: new THREE.Vector3(0, WALL_H + 1.2, LAUNCH.z - 1), k: 3.5 };
  const old = launcher;
  later(() => {
    A.evolve();
    const p = launcherHome;
    fx.flash(p.x, p.y + 1, p.z, 9, 0.5);
    for (let i = 0; i < 70; i++) { const a = Math.random() * 6.28, sp = 3 + Math.random() * 7; fx.fire.spawn(p.x, p.y + 0.8, p.z, Math.cos(a) * sp, 3 + Math.random() * 8, Math.sin(a) * sp, 0.8 + Math.random() * 0.6, 0.5, 0.1, COL.yellow, COL.red, 1, 14); }
    for (let i = 0; i < 20; i++) fx.smoke.spawn(p.x, p.y + 0.5, p.z, (Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6, 1.4, 1, 4, COL.smokeL, COL.smoke, 2, -0.5, 0.7);
    fx.shake(0.4, 0.6);
    setLauncher(save.tier);
    launcher.root.scale.multiplyScalar(0.01);
    launcher.grow = 0;
    ui.banner(next.name.toUpperCase(), '', 1500);
  }, 650);
  later(() => { camTarget = { ...camHome, k: 3 }; }, 2300);
  later(() => { S.mode = 'shop'; ui.showShop(game, 'Launcher evolved', next.name, false); }, 2900);
}

// ---------- onboarding ----------
function showHand() { ui.el.hand.classList.remove('hidden'); }
function hideHand() { if (!ui.el.hand.classList.contains('hidden')) { ui.el.hand.classList.add('hidden'); save.seenHand = true; persist(); } }

// ---------- title ----------
ui.el.play.addEventListener('click', () => {
  A.unlock();
  ui.el.title.classList.add('gone');
  ui.el.hud.classList.remove('off');
  camTarget = { ...camHome, k: 1.6 };
  // a returning player gets the shop first, to spend what they banked
  if (save.wave > 1) later(() => openShop('Wave ' + save.wave, 'Spend before you fight', false), 600);
  else later(() => startWave(), 600);
});
ui.el.fight.addEventListener('click', () => {
  if (performance.now() - (ui.shopOpenAt || 0) < 420) return;
  A.unlock();
  ui.hideShop(() => startWave());
});
if (save.wave > 1) ui.el.titleSub.textContent = 'Wave ' + save.wave;

// ---------- main loop ----------
const SPEED = +new URLSearchParams(location.search).get('speed') || 1;
const MANUAL = { on: new URLSearchParams(location.search).has('manual'), t: 0, skipRender: false };
let lastT = performance.now(), fpsAcc = 0, fpsN = 0, fpsChecked = false;
const titleCam = { pos: new THREE.Vector3(0, 9, 20), look: new THREE.Vector3(0, 3, -40) };
camBase.copy(titleCam.pos); camLook.copy(titleCam.look);

function frame(now) {
  const realDt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  // adaptive resolution: phones that can't hold ~45 fps drop pixel ratio once
  if (!fpsChecked && S.mode === 'fight') { fpsAcc += realDt; fpsN++; if (fpsAcc > 4) { fpsChecked = true; if (fpsN / fpsAcc < 45 && pixelRatio > 1.25) { pixelRatio = 1.25; layout(); } } }
  // time: hit-stop, then slow motion
  if (S.slowT > 0) { S.slowT -= realDt; S.timeScale += (S.slowTo - S.timeScale) * Math.min(1, realDt * 12); }
  else S.timeScale += (1 - S.timeScale) * Math.min(1, realDt * 3);
  let dt = realDt * S.timeScale * SPEED;
  if (S.freeze > 0) { S.freeze -= realDt; dt = 0; }
  S.t += dt;
  runTimers(realDt);

  if (S.mode === 'fight') {
    spawnTick(dt);
    S.cd -= dt;
    if (S.queued && S.cd <= 0) { if (S.t <= S.queued.until) fire(S.queued.target, S.queued.power); S.queued = null; }
    const res = horde.update(dt, S.t);
    for (const e of res.burnKills) reward(e);
    if (res.wallDmg > 0) {
      S.wallHp -= res.wallDmg;
      S.wallHitT -= dt;
      if (S.wallHitT <= 0) {
        S.wallHitT = 0.35; A.wallHit(); ui.wall(S.wallHp / S.wallMax, true);
        // sparks and chips fly where the robots strike the wall
        let n = 0;
        for (const a of horde.all) {
          if (a.state !== 'attack' || a.dead) continue;
          if (a.d.range) {
            // red bolts streak from the gunner to the wall
            const sy = 1.55 * a.d.s, ty = 2 + Math.random() * 1.2, tx = a.x * 0.85, dz = -a.z, T = dz / 55;
            fx.flash(a.x, sy, a.z + 0.5, 1.2, 0.06);
            for (let k = 0; k < 4; k++) fx.fire.spawn(a.x, sy, a.z + 0.4 + k * 0.4, (tx - a.x) / T, (ty - sy) / T, 55, T, 0.6, 0.45, COL.white, COL.red, 0, 0, 1);
            later(() => { fx.flash(tx, ty, -0.1, 1.6, 0.07); for (let k = 0; k < 5; k++) fx.fire.spawn(tx, ty, -0.2, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, -2 - Math.random() * 3, 0.3, 0.3, 0.06, COL.white, COL.orange, 0.6, 22, 1); }, T * 1000);
            continue;
          }
          if (n++ > 3) continue;
          const y = 1.2 + Math.random() * 1.6 * a.d.s / 2;
          for (let k = 0; k < 7; k++) fx.fire.spawn(a.x + (Math.random() - 0.5) * 0.8, y, -0.2, (Math.random() - 0.5) * 6, 2 + Math.random() * 5, -2 - Math.random() * 4, 0.3 + Math.random() * 0.2, 0.3, 0.06, COL.white, COL.yellow, 0.6, 22, 1);
          fx.flash(a.x, y, -0.2, 1.4, 0.06);
          if (Math.random() < 0.4) fx.debris(a.x, y, -0.3, 1, 3);
        }
        fx.shake(0.035, 0.15);
      }
      if (S.wallHp <= 0) { S.wallHp = 0; waveLost(); }
    }
    if (S.mode === 'fight' && !S.sandbox && !S.spawnQ.length && horde.alive <= 0 && !shots.length) waveClear();
    updateTurrets(dt);
  } else {
    horde.update(dt, S.t);
  }
  // burning ground
  for (const b of fx.burnData) if (b.t > 0 && b.dps > 0) horde.ignite(b.x, b.z, b.r, b.dps);
  updateShots(dt);
  updateFading(realDt, camera);
  updateBeams(dt);
  updateLauncher(realDt);
  if (launcher.grow != null) {
    launcher.grow += realDt * 2.2;
    const g = Math.min(1, launcher.grow), o = 1 + Math.sin(g * Math.PI) * 0.25;
    const base = launcher.baseScale;
    launcher.root.scale.setScalar(base * Math.max(0.01, g) * o);
    if (g >= 1) { launcher.root.scale.setScalar(base); launcher.grow = null; }
  }
  updatePreview();
  horde.draw();
  // damage numbers (one per demon hit, capped so a hellbomb doesn't paint the sky)
  if (horde.hits.length) {
    // hits close together this frame read as one number: the blast's total
    const groups = [];
    for (const h of horde.hits) {
      const g = groups.find(g => Math.abs(g.x - h.x) < 5 && Math.abs(g.z - h.z) < 5);
      if (g) { g.dmg += h.dmg; g.n++; g.kill = g.kill || h.kill; g.y = Math.max(g.y, h.y); }
      else groups.push({ ...h, n: 1 });
    }
    for (const g of groups.slice(0, 6)) overlay.num(g.x, g.y + 0.5, g.z, g.dmg, g.kill);
    // every robot that dies blows up where it stood
    let booms = 0;
    for (const h of horde.hits) if (h.kill && booms++ < 10) fx.robotBoom(h.x, h.y * 0.55, h.z, Math.max(1, (h.y - 0.5) / 3));
    if (booms) { A.boom(Math.min(0.9, 0.3 + booms * 0.1)); S.freeze = Math.max(S.freeze, Math.min(0.07, 0.03 + booms * 0.008)); }
    horde.hits.length = 0;
  }
  // bodies bursting as they slam down
  for (const p of horde.pops) {
    fx.pop(p.x, p.z, KIND_COL[p.type], p.s, p.hard);
    A.splat(Math.min(2, p.s - 0.3));
    fx.shake(0.04 * p.s, 0.35);
  }
  horde.pops.length = 0;
  S.comboT -= realDt;
  overlay.update(realDt);

  // dust drifting across the field
  if (Math.random() < 0.25) fx.smoke.spawn(-40 + Math.random() * 10, 0.5 + Math.random() * 2, -10 - Math.random() * 90, 3 + Math.random() * 2, 0.2, 0, 6, 3, 8, COL.dust, COL.dust, 0, 0, 0.12);
  // the city burns: smoke columns and fires on the skyline
  for (const f of world.fires) {
    if (Math.random() < realDt * 9) fx.smoke.spawn(f.x + (Math.random() - 0.5) * 2, f.y, f.z, 1.5 + Math.random(), 5 + Math.random() * 2, 0, 9, 3, 16, COL.smoke, COL.smokeL, 0.15, 0, 0.32);
    if (Math.random() < realDt * 6) fx.fire.spawn(f.x + (Math.random() - 0.5) * 4, f.y - 2 + Math.random() * 2, f.z, 0, 2, 0, 0.9, 7, 3, COL.yellow, COL.red, 0.5, 0, 0.5);
  }
  // torches flicker
  const fk = LOOKS[world.look || 0].flood;
  for (const t of world.wall.torches) { const f = (1 + Math.sin(now * 0.004 + t.position.x) * 0.04) * 1.3 * fk; t.scale.set(f, f, 1); }
  world.skyMat.uniforms.uT.value = now / 1000;
  world.lavaMat.uniforms.uT.value = now / 1000;

  // camera: glide toward the cinematic or home framing
  if (camTarget) {
    const k = Math.min(1, realDt * camTarget.k);
    camBase.lerp(camTarget.pos, k); camLook.lerp(camTarget.look, k);
    if (camBase.distanceTo(camTarget.pos) < 0.01 && camLook.distanceTo(camTarget.look) < 0.01) camTarget = null;
  } else if (S.mode === 'title') {
    // slow drift on the title screen
    camBase.set(Math.sin(now / 5000) * 3, 9, 20);
  }
  fx.update(dt, realDt, camBase);
  // a punch of the camera on every shot, back and up, then it settles
  if (camKick > 0.001) { camera.position.y += camKick * 0.18; camera.position.z += camKick * 0.3; camKick *= Math.pow(0.0008, realDt); }
  camera.lookAt(camLook);

  // the wall darkens and reddens as it takes damage
  const wd = S.mode === 'title' ? 0 : THREE.MathUtils.clamp(1 - S.wallHp / S.wallMax, 0, 1);
  world.wall.mat.color.setRGB(0.78 - wd * 0.4, 0.8 - wd * 0.48, 0.82 - wd * 0.5);
  // HUD
  if (S.mode !== 'title') {
    ui.gold(save.gold - overlay.pending);
    ui.wall(S.wallHp / S.wallMax);
    const prog = S.total ? 1 - (S.spawnQ.length + horde.alive) / S.total : 0;
    ui.wave(save.wave, S.mode === 'fight' ? prog : 1);
    const w = weapon();
    ui.reload(S.cd > 0 ? 1 - S.cd / w.cd : 1, LAUNCHERS[save.tier].name);
    const hasStrike = save.up.strike > 0 && (S.mode === 'fight');
    ui.strike(hasStrike, save.charge / strikeNeed(), S.strikeAim);
    if (hasStrike && !save.seenStrike && save.charge >= strikeNeed() && !S.strikeAim) { ui.tip('Strike ready'); save.seenStrike = true; later(() => { if (!S.strikeAim) ui.tip(null); }, 2600); }
    if (S.lord && !S.lord.dead) ui.boss(S.lord.hp / S.lord.max); else if (S.lord === null) ui.boss(null);
  }

  if (!MANUAL.skipRender) renderer.render(scene, camera);
  if (!MANUAL.on) requestAnimationFrame(frame);
}

layout();
renderer.compile(scene, camera);
document.getElementById('loading').classList.add('gone');
// Test harness: ?manual drives the clock by hand (exact 60 fps frames for the frame camera).
if (!MANUAL.on) requestAnimationFrame(frame);
else lastT = 0;

// test hook for automated playtests
window.HD = {
  // the finger movement that aims at ground point (x, z) for a pull starting at screen y = sy
  pullFor(x, z, sy) {
    const h = window.innerHeight, dx = x - LAUNCH.x, dz = LAUNCH.z - z;
    const range = Math.hypot(dx, dz), angle = Math.atan2(dx, dz);
    const p = Math.pow(THREE.MathUtils.clamp((range - MIN_RANGE) / (MAX_RANGE - MIN_RANGE), 0, 1), 1 / 1.12);
    const room = Math.max(170, Math.min(h * 0.36, h - sy - 24));
    return [-(angle / 0.95) * h * 0.32, 13 + p * room];
  },
  // advance the game by ms in 60 fps steps; only the last step is drawn unless draw=true
  advance(ms, draw = false) { const n = Math.max(1, Math.round(ms / (1000 / 60))); for (let i = 0; i < n; i++) { MANUAL.t += 1000 / 60; MANUAL.skipRender = !draw && i < n - 1; frame(MANUAL.t); } MANUAL.skipRender = false; },
  S, get save() { return save; }, horde, fx, game, fire, startWave, pull, persist, callStrike, THREE,
  cam(p, l) { camTarget = { pos: new THREE.Vector3(...p), look: new THREE.Vector3(...l), k: 60 }; },
  setTier(k) { save.tier = k; setLauncher(k); },
  clump(n, z, type = 'imp') { for (let i = 0; i < n; i++) horde.spawn(type, (Math.random() - 0.5) * 8, z + (Math.random() - 0.5) * 8, 1).rise = 0; }, reset() { save = fresh(); persist(); location.reload(); } };
