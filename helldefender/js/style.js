// Shared materials. Metal and concrete lit by an environment map: no outlines.
import * as THREE from '../lib/three.js';

export function toon(opts = {}) {
  return new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.35, ...opts });
}
export function ink(obj) { return obj; }
export function inkMat() { return null; }
