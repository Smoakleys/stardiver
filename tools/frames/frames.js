#!/usr/bin/env node
/* Stardiver frame camera. Plays the real game on a phone screen from a script of player actions, on an exact 60 Hz clock
   (tools/motion/recorder.js owns time, so a slow machine misses nothing), and saves what the player sees: every frame
   around each tap, and a steady frame through the waits. For reviewing the interface frame by frame, as a player.

     node tools/frames/frames.js --start fresh --script my-play.txt --out frames-out/me

   --start   fresh          a brand-new install, first launch
             returning      played a couple of days ago, reached wave 14, a few things still new
             veteran:30     well into the game: everything unlocked and seen, a strong build, at wave 30 (any number)
   --script  a text file, one action per line (# starts a comment):
             tap X Y            tap the screen at X,Y (CSS pixels: 390x664 on the default iPhone 13; frame images are 2x)
             hold X Y 0.8s      press and hold
             drag X1 Y1 X2 Y2 0.3s
             pinch X Y 0.5      two fingers, scale (0.5 = zoom out, 2 = zoom in)
             wait 3s            let time pass (one frame saved every --every frames)
             film 1s            let time pass saving EVERY frame (true frame by frame)
             skip 2m            let time pass without saving (fast)
             away 3h            leave the app for that long, then come back
             shot               save the current frame now
   --every N   frames between saves during "wait" (default 15, a quarter second)
   --after N   frames saved one by one after each tap/hold/drag (default 24, 0.4 s)
   --device "iPhone 13" (any Playwright phone)  --url U (default: this checkout)
   Writes OUT/f00042.jpg (frame 42; 60 frames = 1 s), OUT/log.txt (which frame shows what action), and OUT/sheet-NN.jpg
   (contact sheets, 12 frames each, labelled, for skimming). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const START = arg('start', 'fresh'), SCRIPT = arg('script', null), OUT = path.resolve(arg('out', 'frames-out')), URL0 = arg('url', null);
const PROBE = process.argv.includes('--probe');   // (for checks, not for reviews: logs game state after each action)
const EVERY = +arg('every', 15), AFTER = +arg('after', 24), DEVICE = arg('device', 'iPhone 13');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };

function serve() {
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' })));
}
const secs = t => { const m = /^([\d.]+)\s*(ms|s|m|h|f)?$/.exec(String(t || '1s')); if (!m) throw new Error('bad time: ' + t); return +m[1] * ({ ms: 0.001, s: 1, m: 60, h: 3600, f: 1 / 60 }[m[2] || 's']); };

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
  returning: async P => { await P.evaluate(() => { const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 0, seen: { mortar: 1 } }; delete m.mortarDue; m.seen = m.seen || {}; m.seen['def:mortar'] = 1; Object.keys(SDIntro.KINDS).forEach(k => { m.seen[k] = 1; }); m.bestWave = 14; m.runs = 2; m.lifetimeSp = 40; m.sp = 6; SDCommand.ensure(m); m.cmd.best = 14; m.cmd.lv = SDCommand.fromBest(m); SDUI.save(); SDUI.launchRun(1); }); },
  veteran: async (P, w) => {
    await P.evaluate(w => { const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 1, seen: {} };
      SDCommand.levels().forEach(e => (e.adds || []).concat(['treeuse', 'guns', 'run2']).forEach(k => { m.tut.seen[k] = 1; }));
      m.seen = {}; Object.keys(SDIntro.KINDS).forEach(k => { m.seen[k] = 1; }); m.seen.splinter = 1; Object.keys(SDIntro.DEFS).forEach(k => { m.seen['def:' + k] = 1; m.seen['gun2:' + k] = 1; });
      m.lifetimeSp = 5000; m.sp = 500; m.bestWave = w; m.runs = 5; m.w50 = w >= 50 ? 1 : 0; SDCommand.ensure(m); m.cmd.best = w; m.cmd.lv = SDCommand.fromBest(m); SDUI.save(); SDUI.launchRun(1); }, w);
    await P.evaluate(() => MO.step(200, true));
    await P.evaluate(w => { const s = SDUI.state; s.wave = Math.max(s.wave, w - 1); s.scrap = 1e7; ['mortar', 'station', 'railgun', 'flak', 'tesla'].forEach(k => { for (let i = 0; i < 12; i++) SDSim.buy(s, k); }); s.scrap = 4000 + w * 300; }, w);
    await P.evaluate(() => MO.step(200, true));
  }
};

(async () => {
  if (!SCRIPT) { console.log('need --script FILE (see the top of this file)'); process.exit(2); }
  const lines = fs.readFileSync(SCRIPT, 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const S = URL0 ? null : await serve(), browser = await chromium.launch();
  const ctx = await browser.newContext(Object.assign({}, devices[DEVICE], { deviceScaleFactor: 2 })), P = await ctx.newPage();
  const log = [], saved = [], note = m => { log.push(m); };
  P.on('pageerror', e => note('!! script error: ' + e.message));
  P.on('console', m => { if (m.type() === 'error') note('!! console error: ' + m.text().slice(0, 200)); });
  await P.addInitScript({ content: PRE });
  await P.addInitScript({ path: path.join(ROOT, 'tools', 'motion', 'recorder.js') });
  await P.goto(URL0 || S.url); await P.waitForFunction(() => window.SDUI && window.SDUI.state && window.MO);
  const [kind, num] = START.split(':'); if (!SETUP[kind]) throw new Error('no such start: ' + START);
  await SETUP[kind](P, +num || 30);
  const cdp = await ctx.newCDPSession(P);
  let frame = await P.evaluate(() => MO.step(1, true)), f0 = frame, label = 'start';
  const T = () => ((frame - f0) / 60).toFixed(2) + 's';
  const step = async n => { frame = await P.evaluate(k => MO.step(k, true), n); };
  const shot = async why => { const n = 'f' + String(frame - f0).padStart(5, '0') + '.jpg'; await P.screenshot({ path: path.join(OUT, n), type: 'jpeg', quality: 78 }); saved.push({ n, t: T(), why }); note('   ' + n + '  ' + T() + (why ? '  ' + why : '')); };
  const burst = async (k, why) => { for (let i = 0; i < k; i++) { await step(1); await shot(i === 0 ? 'after ' + why : ''); } };
  const run = async (n, every, why) => { let left = Math.round(n); while (left > 0) { const k = Math.min(every, left); await step(k); left -= k; await shot(why); why = ''; } };
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i + 1, radiusX: 6, radiusY: 6, force: 1 })) });
  await shot('start (' + START + ')');
  for (const L of lines) {
    const [cmd, ...a] = L.split(/\s+/), n = a.map(Number);
    note(T() + '  > ' + L);
    if (cmd === 'tap') { await touch('touchStart', [[n[0], n[1]]]); await step(4); await touch('touchEnd', []); await burst(AFTER, L); }
    else if (cmd === 'hold') { await touch('touchStart', [[n[0], n[1]]]); const k = Math.max(1, Math.round(secs(a[2] || '0.8s') * 60)); for (let i = 0; i < k; i++) { await step(1); if (i % 6 === 0) await shot(i ? '' : 'holding'); } await touch('touchEnd', []); await burst(AFTER, L); }
    else if (cmd === 'drag') { const k = Math.max(2, Math.round(secs(a[4] || '0.3s') * 60)); await touch('touchStart', [[n[0], n[1]]]);
      for (let i = 1; i <= k; i++) { const t = i / k; await touch('touchMove', [[n[0] + (n[2] - n[0]) * t, n[1] + (n[3] - n[1]) * t]]); await step(1); if (i % 3 === 0) await shot(i === 3 ? 'dragging' : ''); }
      await touch('touchEnd', []); await burst(AFTER, L); }
    else if (cmd === 'pinch') { const sc = n[2] || 0.5, k = 20, d0 = 60, x = n[0], y = n[1]; await touch('touchStart', [[x - d0, y], [x + d0, y]]);
      for (let i = 1; i <= k; i++) { const d = d0 * (1 + (sc - 1) * i / k); await touch('touchMove', [[x - d, y], [x + d, y]]); await step(1); }
      await touch('touchEnd', []); await burst(AFTER, L); }
    else if (cmd === 'wait') await run(secs(a[0]) * 60, EVERY, L);
    else if (cmd === 'film') await run(secs(a[0]) * 60, 1, L);
    else if (cmd === 'skip') { await P.evaluate(() => { window.__noDraw = 1; }); await step(Math.round(secs(a[0]) * 60)); await P.evaluate(() => { window.__noDraw = 0; }); await step(2); await shot(L + ' (done)'); }
    else if (cmd === 'away') { await P.evaluate(() => { window.__hidden = 1; document.dispatchEvent(new Event('visibilitychange')); }); await step(2);
      await P.evaluate(ms => { MO.away(ms); window.__hidden = 0; document.dispatchEvent(new Event('visibilitychange')); }, secs(a[0]) * 1000); await burst(AFTER, 'back after ' + a[0]); }
    else if (cmd === 'shot') await shot('shot');
    else if (cmd === 'js' && PROBE) { await P.evaluate(L.slice(3)); await step(1); }   // checks only: set up a moment (never in a review)
    else note('   (unknown action: ' + L + ')');
    if (PROBE) note('   state ' + JSON.stringify(await P.evaluate(() => { const s = SDUI.state, d = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };
      return { wave: s.wave, phase: s.phase, scrap: Math.round(s.scrap), perks: s.pk ? s.pk.order.length : 0, offers: s.pk ? s.pk.offers.length : 0, emp: window.SDStrike ? SDStrike.ready(s) : null,
        perk: d('sdPerk'), modal: d('modal'), sheet: d('sheet'), intro: !!(SDIntro.active && SDIntro.active()), cam: SDCamera.get(), lv: Object.assign({}, s.levels) }; })));
  }
  fs.writeFileSync(path.join(OUT, 'log.txt'), log.join('\n') + '\n');
  // contact sheets: 12 frames each (4 x 3), labelled with frame and time
  for (let i = 0, k = 1; i < saved.length; i += 12, k++) {
    const g = saved.slice(i, i + 12), html = '<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(4,260px);gap:4px;font:13px sans-serif;color:#fff">' +
      g.map(x => `<div><img src="data:image/jpeg;base64,${fs.readFileSync(path.join(OUT, x.n)).toString('base64')}" style="width:260px;display:block"><div style="padding:2px 4px">${x.n.slice(1, 6)} · ${x.t} ${x.why ? '· ' + x.why.replace(/</g, '') : ''}</div></div>`).join('') + '</body>';
    const sp = await browser.newPage({ viewport: { width: 4 * 260 + 12, height: 400 } }); await sp.setContent(html); await sp.waitForTimeout(50);
    await sp.screenshot({ path: path.join(OUT, 'sheet-' + String(k).padStart(2, '0') + '.jpg'), type: 'jpeg', quality: 72, fullPage: true }); await sp.close();
  }
  console.log(saved.length + ' frames in ' + OUT + ' (log.txt, sheet-*.jpg)');
  await browser.close(); if (S) S.srv.close();
})().catch(e => { console.error(e); process.exit(1); });
