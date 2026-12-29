/* Shared by the frame camera (frames.js) and live play (tools/live): the page setup that makes a run exact and repeatable,
   and the starting saves a review can begin from. */
'use strict';
// before the game loads: draw for real, but let "skip" switch drawing off; document.hidden can be set for "away"
const PRE = `(function () {
  window.MO_DRAW = 1; window.__noDraw = 0; window.__hidden = 0;
  // the same run every time: a fixed wall clock to start from (the game seeds from it) and a seeded Math.random
  var r = 0x2545F491; Date.now = function () { return 1767225600000; };   // (recorder.js reads it once, then runs its own clock)
  Math.random = function () { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; return (r >>> 0) / 4294967296; };
  var C2 = CanvasRenderingContext2D.prototype;
  ['drawImage','fill','stroke','fillRect','strokeRect','fillText','strokeText','clearRect','putImageData'].forEach(function (k) { var f = C2[k]; C2[k] = function () { if (!window.__noDraw) return f.apply(this, arguments); }; });
  if (window.WebGLRenderingContext) ['drawArrays','drawElements'].forEach(function (k) { var f = WebGLRenderingContext.prototype[k]; WebGLRenderingContext.prototype[k] = function () { if (!window.__noDraw) return f.apply(this, arguments); }; });
  Object.defineProperty(Document.prototype, 'hidden', { get: function () { return !!window.__hidden; } });
  Object.defineProperty(Document.prototype, 'visibilityState', { get: function () { return window.__hidden ? 'hidden' : 'visible'; } });
})();`;

const SETUP = {
  fresh: async () => {},
  returning: async P => { await P.evaluate(() => { const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 0, seen: { mortar: 1 } }; delete m.mortarDue; m.seen = m.seen || {}; m.seen['def:mortar'] = 1; Object.keys(SDIntro.KINDS).forEach(k => { m.seen[k] = 1; }); m.bestWave = 14; m.runs = 2; m.lifetimeSp = 8; m.sp = 4; SDCommand.ensure(m); m.cmd.best = 14; m.cmd.lv = SDCommand.fromBest(m); SDUI.save(); SDUI.launchRun(1); }); },
  // a career's real earnings by that best wave (tools/balance/pacing.js: ~15 SP a run, ~60 by wave 51). It was 5000 SP
  // (x501 damage), so late-game testers never saw danger.
  veteran: async (P, w) => {
    await P.evaluate(w => { const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 1, seen: {} };
      SDCommand.levels().forEach(e => (e.adds || []).concat(['treeuse', 'guns', 'run2']).forEach(k => { m.tut.seen[k] = 1; }));
      m.seen = {}; Object.keys(SDIntro.KINDS).forEach(k => { m.seen[k] = 1; }); m.seen.splinter = 1; Object.keys(SDIntro.DEFS).forEach(k => { m.seen['def:' + k] = 1; m.seen['gun2:' + k] = 1; });
      m.lifetimeSp = Math.max(20, Math.round(w * w / 50)); m.sp = Math.round(m.lifetimeSp * 0.3); m.bestWave = w; m.runs = Math.max(2, Math.round(w / 12)); m.w50 = w >= 50 ? 1 : 0; SDCommand.ensure(m); m.cmd.best = w; m.cmd.lv = SDCommand.fromBest(m); SDUI.save(); SDUI.launchRun(1); }, w);
    await P.evaluate(() => MO.step(200, true));
    await P.evaluate(w => { const s = SDUI.state; s.wave = Math.max(s.wave, w - 1); s.scrap = 1e7; ['mortar', 'station', 'railgun', 'flak', 'tesla', 'missile', 'lance'].forEach(k => { for (let i = 0; i < Math.round(w * 1.1); i++) SDSim.buy(s, k); });   // about what a casual player owns at that wave (pacing.js run 1: ~38 a gun, Defense 17 at wave 34)
      if (window.SDEnemies2) for (let i = 0; i < Math.round(w * 0.5); i++) SDEnemies2.buyDefense(s); s.scrap = 4000 + w * 300; }, w);
    await P.evaluate(() => MO.step(200, true));
  }
};


module.exports = { PRE, SETUP };
