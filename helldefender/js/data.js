// Balance tables. Everything a designer tunes lives here.

export const G = 32;            // gravity for lobbed shots
export const WALL_Z = 0;        // front face of the wall
export const STOP_Z = -1.6;     // where attackers stand to hit the wall
export const LAUNCH = { x: 0, y: 4.2, z: 1.2 };
export const MIN_RANGE = 3, MAX_RANGE = 54;

// Launcher tiers. The launcher itself is rebuilt each time it evolves.
// dmg = blast damage at the centre, r = blast radius, cd = seconds between shots.
export const LAUNCHERS = [
  { id: 'sling',  name: 'Slingshot',   cost: 0,      dmg: 14,  r: 2.7,  cd: 0.36, shot: 'stone'  },
  { id: 'pot',    name: 'Firepot',     cost: 80,     dmg: 18,  r: 3.0,  cd: 0.55, shot: 'pot',    burn: 8 },
  { id: 'bomb',   name: 'Bombard',     cost: 450,    dmg: 40,  r: 4.4,  cd: 0.70, shot: 'bomb'   },
  { id: 'mortar', name: 'Mortar',      cost: 1500,   dmg: 55,  r: 4.6,  cd: 0.85, shot: 'shell',  cluster: 6 },
  { id: 'rocket', name: 'Rocket Pod',  cost: 5000,   dmg: 70,  r: 4.2,  cd: 1.00, shot: 'rocket', volley: 7 },
  { id: 'hell',   name: 'Hellcannon',  cost: 16000,  dmg: 320, r: 8.5,  cd: 1.15, shot: 'orb',    burn: 60 },
  { id: 'nuke',   name: 'Hellbomb',    cost: 50000,  dmg: 1400, r: 15,  cd: 1.9,  shot: 'hellbomb', burn: 200 },
];

// Strike: the charged call-in. Its look grows with its level.
export const STRIKE = {
  kills: 40,                          // kills to charge at level 1
  dmg: l => 120 * Math.pow(1.7, l - 1),
  r: l => Math.min(22, 7 + l * 1.6),
  kind: l => l >= 6 ? 'hellbomb' : l >= 3 ? 'barrage' : 'meteor',
};

// Enemies. hp/gold scale with the wave.
export const ENEMIES = {
  imp:    { hp: 8,   speed: 3.2, dps: 2.5,   gold: 2,  r: 0.85, s: 1.9, mass: 1 },
  runner: { hp: 7,   speed: 5.2, dps: 2,   gold: 2,  r: 0.85, s: 1.8, mass: 0.8 },
  brute:  { hp: 70,  speed: 1.7, dps: 14,  gold: 9,  r: 1.5,  s: 1.8, mass: 4 },
  gunner: { hp: 14,  speed: 2.2, dps: 6,   gold: 3,  r: 0.85, s: 1.9, mass: 1.2, range: 19 },
  knight: { hp: 38,  speed: 2.4, dps: 8,   gold: 5,  r: 1.0,  s: 1.95, mass: 2 },
  lord:   { hp: 1600, speed: 1.0, dps: 70, gold: 220, r: 3.4, s: 4.4, mass: 40 },
};

export const hpMul = w => Math.pow(1.26, w - 1);
export const goldMul = w => Math.pow(1.11, w - 1);

// Wave recipe: returns a list of [type, delay] groups.
export function waveRecipe(w) {
  const out = [];
  const n = Math.round(10 + w * 5 + Math.pow(w, 1.7));
  const runners = w >= 2 ? Math.round(n * Math.min(0.3, 0.06 * (w - 1))) : 0;
  const brutes = w >= 5 ? Math.round(1 + (w - 5) * 0.55 + Math.pow(w, 1.1) * 0.08) : 0;
  const knights = w >= 8 ? Math.round(n * Math.min(0.25, 0.03 * (w - 7))) : 0;
  const gunners = w >= 3 ? Math.round(n * Math.min(0.25, 0.06 * (w - 2))) : 0;
  const imps = Math.max(4, n - runners - brutes - knights - gunners);
  for (let i = 0; i < imps; i++) out.push('imp');
  for (let i = 0; i < runners; i++) out.push('runner');
  for (let i = 0; i < knights; i++) out.push('knight');
  for (let i = 0; i < gunners; i++) out.push('gunner');
  for (let i = 0; i < brutes; i++) out.push('brute');
  // shuffle, but keep the opening few as imps so the wave starts readable
  for (let i = out.length - 1; i > 4; i--) {
    const j = 4 + Math.floor(Math.random() * (i - 3));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (w % 10 === 0) out.splice(Math.floor(out.length * 0.55), 0, 'lord');
  // spawn window grows slowly so density keeps rising
  const span = Math.min(36, 18 + w * 0.9);
  return { list: out, span };
}

// Upgrades bought between waves. lvl -> cost, effect.
export const UPGRADES = [
  { id: 'dmg',    icon: 'dmg',    name: 'Power', desc: '+22% damage', from: 1,   max: 60, cost: l => 30 * Math.pow(1.42, l),  eff: l => Math.pow(1.22, l) },
  { id: 'rate',   icon: 'rate',   name: 'Reload', desc: '8% faster reload', from: 1,  max: 12, cost: l => 45 * Math.pow(1.7, l),   eff: l => Math.pow(0.92, l) },
  { id: 'blast',  icon: 'blast',  name: 'Blast', desc: '+9% blast size', from: 2,   max: 12, cost: l => 55 * Math.pow(1.65, l),  eff: l => 1 + 0.09 * l },
  { id: 'wall',   icon: 'wall',   name: 'Wall', desc: '+30% wall', from: 1,    max: 40, cost: l => 40 * Math.pow(1.45, l),  eff: l => 200 * Math.pow(1.3, l) },
  { id: 'towers', icon: 'towers', name: 'Turret', desc: 'Shoots on its own', from: 3, max: 6,  cost: l => 120 * Math.pow(2.3, l),  eff: l => l },
  { id: 'tpow',   icon: 'tpow',   name: 'Turret power', desc: 'Stronger turrets', from: 3, max: 60, cost: l => 70 * Math.pow(1.45, l), eff: l => Math.pow(1.24, l), need: 'towers' },
  { id: 'strike', icon: 'strike', name: 'Strike', desc: 'Bigger strike', from: 3,  max: 14, cost: l => 180 * Math.pow(1.9, l),  eff: l => l },
];

// Turret looks step up with turret power level.
export const TURRET_TIERS = [
  { at: 0,  kind: 'bow',    dmg: 6,  cd: 0.8,  range: 48 },
  { at: 6,  kind: 'gun',    dmg: 9,  cd: 0.35, range: 56 },
  { at: 14, kind: 'cannon', dmg: 30, cd: 0.9,  range: 66, splash: 2.4 },
  { at: 24, kind: 'laser',  dmg: 14, cd: 0.12, range: 80 },
];

export const waveBonus = w => Math.round(20 * w * goldMul(w) * 0.6);
