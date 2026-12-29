#!/usr/bin/env node
/* Rough handling: random taps mixed with leaving the app, reloads, turning the phone and losing, on a phone-sized screen.
   Reports script errors, broken numbers, a frozen battle, and screens with nothing to tap.

     node tools/playtest/chaos.js                      # this checkout: a fresh save and saves at waves 5, 20 and 45, ~1 min
     node tools/playtest/chaos.js --url https://smoakleys.github.io/stardiver/ --seconds 30

   Exit code 1 when anything is found. The random order is seeded, but play is real time, so runs differ a little. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(__dirname, '..', '..'), SECS = +arg('seconds', 55), WAVES = [0, 5, 20, 45];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, path.normalize(p));
    fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : b); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' })));
}
function saveAt(w) {
  const L = w * 4;
  return JSON.stringify({ v: 4, hints: {}, meta: { sp: 20, lifetimeSp: 20, bestWave: w, runs: 0, tree: {}, cmd: { lv: 1, best: w, built: { station: 1, railgun: 1 } }, seen: {}, tut: { v: 1, main: 99, skip: 0, seen: {} }, pref: {} },
    run: { wave: w - 1, hc: w - 1, scrap: 1e5, earned: 1e5, levels: { mortar: L, station: w >= 3 ? L : 0, railgun: w >= 7 ? L : 0 }, seed: 123, t: 300, phaseT: 1, built: { station: 1, railgun: 1 }, mid: false } });
}
async function run(browser, url, w) {
  let seed = w * 7 + 3; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ctx = await browser.newContext(Object.assign({}, devices['iPhone 13'], { deviceScaleFactor: 1 })), p = await ctx.newPage(), bad = new Set();
  p.on('pageerror', e => bad.add('script error: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ').replace(/\?v=\w+/g, '')));
  await p.addInitScript(sv => {   // leave(s): the app in the background for s seconds of clock time
    let hid = false, off = 0; const N = Date.now; Date.now = () => N() + off;
    Object.defineProperty(document, 'hidden', { get: () => hid });
    const flip = v => { hid = v; document.dispatchEvent(new Event('visibilitychange')); };
    window.__leave = s => { flip(true); off += s * 1000; flip(false); };
    if (sv && !sessionStorage.__s) { sessionStorage.__s = 1; localStorage.setItem('stardiver_pd_v4', sv); }
  }, w ? saveAt(w) : null);
  const ready = () => p.waitForFunction(() => window.SDUI, null, { timeout: 15000 });
  await p.goto(url); await ready();
  const end = Date.now() + SECS * 1000; let lastT = -1, n = 0, lostAt = 0;
  while (Date.now() < end) {
    const r = R(); let a = 'tap';
    try {
      if (r < 0.62) await p.touchscreen.tap(5 + R() * 380, 30 + R() * 620);
      else if (r < 0.7) { a = 'button'; const bs = await p.locator('button:visible').all(), b = bs.length && await bs[Math.floor(R() * bs.length)].boundingBox({ timeout: 500 }).catch(() => null); if (b) await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
      else if (r < 0.8) { a = 'leave'; await p.evaluate(s => window.__leave(s), [1, 5, 40, 3000][Math.floor(R() * 4)]); }
      else if (r < 0.85) { a = 'reload'; await p.reload(); await ready(); }
      else if (r < 0.88) { a = 'turn'; await p.setViewportSize({ width: 750, height: 342 }); await sleep(200); await p.setViewportSize({ width: 390, height: 664 }); }
      else if (r < 0.9) { a = 'lose'; await p.evaluate(() => { const s = window.SDUI.state; if (s && window.SDUI.screen === 'run' && s.wave > 0) s.overrun = true; }); }
      else { a = 'wait'; await sleep(700); }
      await sleep(120); n++;
      const s = await p.evaluate(() => { const U = window.SDUI, s = U.state, modal = !document.getElementById('modal').classList.contains('hidden');
        const pz = U.pausedBy || '';
        return { t: s ? s.t : 0, wave: s ? s.wave : 0, scr: U.screen, modal, pz, hold: !!(s && s.hold), nan: !!s && [s.scrap].concat(s.zones, ...s.bots.map(b => [b.x, b.y, b.hp])).some(v => !isFinite(v)) }; });
      if (s.nan) bad.add('broken number in the battle after ' + a);
      if (s.scr !== 'overrun' || s.modal) lostAt = 0; else if (!lostAt) lostAt = Date.now(); else if (Date.now() - lostAt > 3500) bad.add('loss screen with nothing to tap');   // the planet's fall plays 1.5 s first
      if (a === 'wait' && s.scr === 'run' && !s.modal && !s.hold && s.t === lastT && !/^(menu|stats|dialog|sideways)$/.test(s.pz)) bad.add('battle frozen at wave ' + s.wave + (s.pz ? ' (paused by ' + s.pz + ')' : ''));   // the menu and Battle Stats pause on purpose (#29)
      lastT = s.t;
    } catch (e) { bad.add(a + ' failed: ' + e.message.split('\n')[0]); }
  }
  await ctx.close();
  return { w, n, bad: [...bad] };
}
(async () => {
  const local = arg('url', null) ? null : await serve(), url = arg('url', null) || local.url, browser = await chromium.launch();
  const out = await Promise.all(WAVES.map(w => run(browser, url, w)));
  for (const o of out) { console.log((o.w ? 'wave ' + o.w : 'fresh save') + ': ' + o.n + ' actions, ' + (o.bad.length || 'no') + ' problems'); o.bad.forEach(b => console.log('  - ' + b)); }
  await browser.close(); if (local) local.srv.close();
  process.exit(out.some(o => o.bad.length) ? 1 : 0);
})();
