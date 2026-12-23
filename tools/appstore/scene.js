/* Puts the running game into one App Store screenshot scene. Used as a function body by shots.js (browser) and
   ios-shots.sh (the real app in the iOS simulator), with SCENE defined before it. Everything shown is the game itself:
   a commander who got to that wave, with the levels the game's own model gives a run at that wave. Returns JSON text. */
const wait = ms => new Promise(ok => setTimeout(ok, ms));
for (let i = 0; i < 600 && !(window.SDUI && window.SDSim && window.SDTutorial && window.SDStrike); i++) await wait(100);
const Sim = window.SDSim, UI = window.SDUI, D = window.SD_DATA;
const CFG = {
  battle:   { wave: 24, lv: 9, near: 26 },
  emp:      { wave: 27, lv: 9, near: 26, emp: true },
  boss:     { wave: 40, lv: 21, boss: true },
  upgrades: { wave: 30, lv: 17, near: 10, tab: 'tabUp' },
  research: { wave: 36, lv: 17, near: 8, tab: 'tabRes' },
};
const c = CFG[SCENE], m = UI.meta;
window.SDTutorial.skip();
m.tut.seen = { run2: 1, guns: 1 };                                          // no unlock cards or first-sighting intros over the shot
for (const e of D.command.levels) for (const k of (e.adds || []).concat(e.foes || [])) m.tut.seen[k] = 1;
m.seen = {};
for (const k of Object.keys(window.SDIntro.KINDS).concat('splinter', 'elite')) m.seen[k] = 1;
for (const k of Object.keys(window.SDIntro.DEFS)) { m.seen[k] = 1; m.seen['def:' + k] = 1; m.seen['guns:' + k] = 1; }
m.bestWave = c.wave; m.runs = 9; m.lifetimeSp = 40; m.sp = 34; m.warpOn = true; delete m.mortarDue;
m.tree.mortar.tiers = 4; m.tree.station.tiers = 3; m.tree.railgun.tiers = 3;
m.cmd = { lv: 1, best: c.wave, built: { mortar: 1, station: 1, railgun: 1 } };
m.cmd.lv = Sim.CMD.fromBest(m);
if (m.ach && window.SDLong && m.ach.got) m.ach.pend = 0;
UI.launchRun(c.wave);
const s = UI.state;
s.seed = 77123;
for (let i = 0; i < 16; i++) for (const k of ['mortar', 'station', 'railgun', 'flak', 'tesla', 'missile', 'lance', 'defense']) {
  const have = s.scrap; s.scrap = 1e15;                                     // an even spread of guns for this wave
  if (k === 'defense') window.SDEnemies2 && window.SDEnemies2.buyDefense && window.SDEnemies2.buyDefense(s);
  else if ((s.levels[k] || 0) < c.lv) for (let n = 0; n < 3; n++) Sim.buy(s, k);
  s.scrap = have;
}
for (const k in s.levels) if (s.levels[k] > c.lv) s.levels[k] = c.lv;      // behind on upgrades, so the fight gets close
s.drones = []; Sim.syncDrones(s); Sim.layoutMounts(s);
s.scrap = 48200 * c.wave;
const big = b => b.boss || b.type === 'boss' || b.type === 'super';
const close = () => s.bots.filter(b => b.hp > 0 && Math.hypot(b.x, b.y) < 170);
let t = 0;
const step = n => { for (let i = 0; i < n; i++) { Sim.step(s, 1 / 60); t += 1 / 60; const o = window.SDPerks && window.SDPerks.offer(s); if (o) window.SDPerks.pick(s, 0); s.events.length = 0; } };
for (; t < 240 && !s.overrun;) { step(6);
  if (c.boss ? close().some(big) && Math.min(...s.bots.filter(big).map(b => Math.hypot(b.x, b.y))) < 150 : close().length >= c.near && t > 6) break; }
for (const b of s.bots) { b.spot = 0; }
UI.hints.zoom = UI.hints.prestige = 1;
if (c.boss) { const b = s.bots.find(big); if (b) window.SDCamera.focus(b.x / 2, b.y / 2, 1.35); }
if (c.tab) for (let i = 0; i < 20; i++) await new Promise(ok => requestAnimationFrame(ok));
if (c.tab) document.getElementById(c.tab).click();
const frame = () => new Promise(ok => requestAnimationFrame(ok));
if (c.emp) {
  const k = window.SDStrike.ensure(s); k.ch = 1; for (let i = 0; i < 20; i++) await frame();
  window.SDStrike.fire(s);
  while (k.p && k.p.t < k.p.T * 0.3) await frame();
} else for (let i = 0; i < 45; i++) await frame();                          // frames, not time: the simulator is slow
document.getElementById('toasts').textContent = '';
window.requestAnimationFrame = () => 0;                                     // hold this frame for the camera
const top = document.getElementById('top').getBoundingClientRect(), boss = document.getElementById('boss').getBoundingClientRect();
if (boss.height && boss.top < top.bottom) return JSON.stringify({ scene: SCENE, error: 'FAILED: boss bar over the top strip', top: top.bottom, boss: boss.top });
return JSON.stringify({ scene: SCENE, wave: s.wave, t: Math.round(t), bots: s.bots.length, near: close().length, overrun: s.overrun, levels: s.levels, health: Math.round(s.zones.reduce((a, z) => a + z, 0)) });
