// The game's look: three-tone toon shading and bold ink outlines.
import * as THREE from '../lib/three.js';

const g = new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]);
export const gradient = new THREE.DataTexture(g, 3, 1, THREE.RGBAFormat);
gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
gradient.needsUpdate = true;

export const INK = 0x14080e;

export function toon(opts = {}) {
  return new THREE.MeshToonMaterial({ gradientMap: gradient, ...opts });
}

// Inverted hull: the same mesh drawn back-faces-only, pushed out along its normals.
const cache = new Map();
export function inkMat(width = 0.05, color = INK) {
  const k = width + ':' + color;
  if (cache.has(k)) return cache.get(k);
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>',
      `vec3 transformed = vec3(position) + normalize(normal) * ${width.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'ink' + k;
  cache.set(k, m);
  return m;
}

// Give every mesh under obj an outline child.
export function ink(obj, width = 0.05) {
  const list = [];
  obj.traverse(o => { if (o.isMesh && !o.userData.noInk && !o.userData.isInk) list.push(o); });
  for (const o of list) {
    const h = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, inkMat(width), o.count) : new THREE.Mesh(o.geometry, inkMat(width));
    if (o.isInstancedMesh) { h.instanceMatrix = o.instanceMatrix; h.count = o.count; }
    h.userData.isInk = true; h.renderOrder = o.renderOrder;
    o.add(h);
  }
  return obj;
}
