#!/usr/bin/env node
/* Stardiver motion check. Plays a scripted tour of the whole UI on a phone-sized screen, one exact 60 Hz frame at a time
   (recorder.js owns the clock, so a slow machine misses nothing), and lists every piece of UI that jumps, pops in, snaps or
   vanishes between two frames.

     node tools/motion/motion.js                 # this checkout: the whole tour (about a minute)
     node tools/motion/motion.js --part panels   # one part: tutorial, coach (later unlock cards), panels, intros, run (waves, boss, prestige, overrun)
     node tools/motion/motion.js --verbose       # every hit, not the first four of a kind

   Exit code 1 when anything is found. A new popup needs a line in the tour below (open it, close it, let it be interrupted). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PART = arg('part', 'all'), URL0 = arg('url', null), DEVICE = arg('device', 'iPhone 13'), VERBOSE = process.argv.includes('--verbose');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json' };

function serve() {
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' })));
}

class Tour {
  constructor(page) { this.p = page; }
  note(t) { return this.p.evaluate(n => { MO.note = n; }, t); }
  step(n, blind) { return this.p.evaluate(([k, b]) => MO.step(k, b), [n, !!blind]); }
  js(f, a) { return this.p.evaluate(f, a); }
  async at(x, y) { await this.p.touchscreen.tap(x, y); await this.step(1); }
  async tap(sel) {
    const c = await this.p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(), on = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (e.closest('.card') && !(on && e.contains(on))) e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel);
    if (!c) { console.log('  (tour: nothing to tap at ' + sel + ')'); return false; }
    await this.at(c.x, c.y); return true;
  }
  // do what the tutorial asks, the way a player would
  async tutorial(maxTurns, untilWave) {
    for (let i = 0; i < maxTurns; i++) {
      const q = await this.p.evaluate(() => {
        const I = SDIntro.view && SDIntro.view(), c = document.getElementById('sdTut'), a = document.getElementById('sdArrow'), r = document.getElementById('sdRing');
        const vis = e => e && !e.classList.contains('hidden') && !e.classList.contains('out'), go = c.querySelector('[data-tut="go"]'), s = SDUI.state;
        const pk = document.querySelector('#sdPerk:not(.hidden) .op'), md = document.querySelector('#modal:not(.hidden) .primary');
        return { wave: s.wave, intro: !!(I && I.held), step: SDTutorial.step, card: vis(c), go: !!go && !/LATER/.test(go.textContent), tapOn: !!c.querySelector('.tap'), perk: !!pk, modal: !!md,
          ring: vis(a) && vis(r) ? [+r.dataset.cx, +r.dataset.cy] : null };
      });
      if (q.wave >= untilWave) return;
      await this.note('tutorial ' + (q.step || '-') + ' w' + q.wave);
      if (q.modal) return;
      if (q.intro) { await this.step(110); await this.at(195, 420); await this.step(70); }
      else if (q.card && q.go) { await this.step(60); await this.tap('#sdTut [data-tut="go"]'); await this.step(60); }
      else if (q.card && q.tapOn) { await this.step(60); await this.tap('#sdTut .vg'); await this.step(3); await this.tap('#sdTut .vg'); await this.step(60); }
      else if (q.card && q.ring) { await this.step(60); const g = await this.p.evaluate(() => { const r = document.getElementById('sdRing'); return [+r.dataset.cx, +r.dataset.cy]; }); await this.at(g[0], g[1]); await this.step(50); }
      else if (q.perk) { await this.step(40); await this.tap('#sdPerk .op'); }
      else if (await this.js(() => { const p = document.getElementById('sdPerkPill'); return p && !p.classList.contains('hidden'); })) { await this.tap('#sdPerkPill'); await this.step(50); }
      else { await this.step(45); if (i % 6 === 5) await this.p.evaluate(() => { const s = SDUI.state; ['mortar', 'station', 'railgun'].forEach(k => { if (s.levels[k] > 0) SDSim.buy(s, k); }); }); }
    }
  }
  // a player well into the game: everything open, no first-time cards or intros in the way
  async veteran(wave) {
    await this.js(w => {
      const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 1, seen: {} };
      SDCommand.levels().forEach(e => (e.adds || []).concat(['treeuse', 'guns', 'run2']).forEach(k => { m.tut.seen[k] = 1; }));
      m.seen = {}; Object.keys(SDIntro.KINDS).forEach(k => { m.seen[k] = 1; }); m.seen.splinter = 1; Object.keys(SDIntro.DEFS).forEach(k => { m.seen['def:' + k] = 1; m.seen['gun2:' + k] = 1; });
      m.lifetimeSp = 5000; m.sp = 500; m.bestWave = w; m.runs = 5; m.w50 = 1; SDCommand.ensure(m); m.cmd.best = w; m.cmd.lv = SDCommand.fromBest(m); SDUI.save(); SDUI.launchRun(1);
    }, wave);
    await this.step(200, true);
    await this.js(() => { const s = SDUI.state; s.scrap = 1e6; ['mortar', 'station', 'railgun', 'flak', 'tesla'].forEach(k => { for (let i = 0; i < 12; i++) SDSim.buy(s, k); }); s.scrap = 5000; });
    await this.step(200, true);
  }
  async panels() {
    const T = async (note, f) => { await this.note(note); await f(); };
    await T('upgrades open', async () => { await this.tap('#tabUp'); await this.step(50); });
    await T('buy', async () => { await this.tap('#upList .buy'); await this.step(50); });
    await T('gun details open', async () => { await this.tap('#upList .ds:nth-child(2) .art, #upList .ds:nth-child(2)'); await this.step(40); });
    await T('gun details close', async () => { await this.at(195, 200); await this.step(40); });
    await T('switch to research', async () => { await this.tap('#tabRes'); await this.step(50); });
    await T('switch to upgrades', async () => { await this.tap('#tabUp'); await this.step(50); });
    await T('upgrades close', async () => { await this.tap('#tabUp'); await this.step(50); });
    await T('upgrades open, closed mid-way, opened again', async () => { await this.tap('#tabUp'); await this.step(6); await this.tap('#tabUp'); await this.step(5); await this.tap('#tabUp'); await this.step(50); await this.tap('#shX'); await this.step(50); });
    await T('stats open', async () => { await this.tap('#statsBtn'); await this.step(40); });
    await T('stats close', async () => { await this.tap('[data-sds="close"]'); await this.step(40); });
    await T('settings open', async () => { await this.tap('#gearBtn'); await this.step(40); });
    await T('settings to reset question and back', async () => { await this.tap('[data-act="reset"]'); await this.step(40); await this.tap('[data-act="b0"]'); await this.step(40); });
    await T('settings close', async () => { await this.tap('[data-act="close"]'); await this.step(40); });
    await T('level line details', async () => { await this.tap('#cmdLine'); await this.step(30); await this.at(195, 420); await this.step(40); });
    await T('gun card open', async () => { await this.js(() => SDInRunUI.openGun && SDInRunUI.openGun('mortar')); await this.step(40); });
    await T('gun card to another gun', async () => { await this.js(() => SDInRunUI.openGun && SDInRunUI.openGun('station')); await this.step(40); });
    await T('gun card close', async () => { await this.js(() => SDInRunUI.closeCard()); await this.step(40); });
    await T('perk offered', async () => { await this.js(() => SDRail.closeSheet()); await this.js(() => { const s = SDUI.state; SDPerks.ensure(s); s.pk.offers.push({ w: 3, ids: SDPerks.list().slice(0, 3).map(p => p.id || p) }); s.pk.offers.push({ w: 6, ids: SDPerks.list().slice(3, 6).map(p => p.id || p) }); }); await this.step(60); await this.tap('#sdPerkPill'); await this.step(60); });
    await T('perk card with upgrades opening under it', async () => { await this.tap('#tabUp'); await this.step(50); await this.tap('#tabUp'); await this.step(80); });
    await T('perk hidden to a pill and back', async () => { await this.tap('#sdPerk .hide'); await this.step(40); await this.tap('#sdPerkPill'); await this.step(40); });
    await T('perk picked, next one waiting', async () => { await this.step(40); await this.tap('#sdPerk .op'); await this.step(60); });
    await T('last perk picked', async () => { await this.tap('#sdPerk .op'); await this.step(60); });
    await T('EMP', async () => { await this.tap('#sdStrike'); await this.step(50); });
    await T('three toasts, one leaving at a time', async () => { for (const t of ['One', 'Two', 'Three']) { await this.js(x => SDUI.toast(x), t); await this.step(25); } await this.step(190); });
    await T('toasts with upgrades opening', async () => { await this.js(() => SDUI.toast('Hello')); await this.step(20); await this.tap('#tabUp'); await this.step(40); await this.tap('#tabUp'); await this.step(160); });
    await T('camera moved: recenter', async () => { await this.js(() => SDCamera.focus(60, 40, 2.4)); await this.step(60); await this.tap('#recenter'); await this.step(90); });
  }
  // the intro cut short by the player's own pinch or drag, and moved on by a tap
  async intros() {
    const T = async (note, f) => { await this.note(note); await f(); };
    for (const k of ['def:mortar', 'def:railgun']) {
      await T('intro ' + k + ', tapped on', async () => { await this.js(x => { SDIntro.play(x); }, k); for (let i = 0; i < 60 && !(await this.js(() => SDIntro.active())); i++) await this.step(10); await this.step(130); await this.at(195, 400); await this.step(100); });
    }
    await T('intro cut by the camera', async () => { await this.js(() => { SDIntro.play('def:flak'); }); for (let i = 0; i < 60 && !(await this.js(() => SDIntro.active())); i++) await this.step(10); await this.step(130); await this.js(() => SDCamera.recenter()); await this.step(80); });
    await T('intro with the upgrades open', async () => { await this.step(420, true); await this.tap('#tabUp'); await this.step(300); await this.js(() => { SDIntro.play('def:tesla'); }); for (let i = 0; i < 60 && !(await this.js(() => SDIntro.active())); i++) await this.step(10); await this.step(130); await this.at(195, 400); await this.step(120); });
  }
  async run() {
    const T = async (note, f) => { await this.note(note); await f(); };
    await T('wave to wave', async () => { await this.step(420); });
    await T('boss arrives', async () => { await this.js(() => { SDUI.state.wave = 9; }); for (let i = 0; i < 80; i++) { await this.step(30, true); if (await this.js(() => SDUI.state.boss || SDUI.state.queueBots === 0)) break; } await this.step(120); });
    await T('boss dies', async () => { await this.js(() => { const s = SDUI.state; if (s.boss) s.boss.hp = 0.01; }); await this.step(150); });
    await T('prestige question', async () => { await this.js(() => { SDUI.state.highestCleared = Math.max(SDUI.state.highestCleared, 14); }); await this.step(20); await this.js(() => document.getElementById('prestigeBtn').click()); await this.step(40); });
    await T('prestige yes, research screen', async () => { await this.tap('#modal .primary'); await this.step(60); });
    await T('research: a node tapped', async () => { await this.tap('#rsTree .gb.can'); await this.step(40); await this.at(195, 700); await this.step(50); });
    await T('launch run', async () => { await this.tap('#launchBtn'); await this.step(120); });
    await T('overrun', async () => { await this.js(() => { const s = SDUI.state; s.zones.forEach((z, i) => { s.zones[i] = 0; }); s.overrun = true; }); for (let i = 0; i < 20 && !(await this.js(() => !document.getElementById('modal').classList.contains('hidden'))); i++) await this.step(20); await this.step(60); await this.tap('#modal .primary'); await this.step(60); });
  }
}

(async () => {
  const S = URL0 ? null : await serve(), url = URL0 || S.url, browser = await chromium.launch();
  let bad = 0;
  const run = async (name, f) => {
    if (PART !== 'all' && PART !== name) return;
    const ctx = await browser.newContext(Object.assign({}, devices[DEVICE], { deviceScaleFactor: 1 })), page = await ctx.newPage();
    page.on('pageerror', e => { bad++; console.log('  script error: ' + e.message); });
    page.on('console', m => { if (m.type() === 'error') console.log('  console: ' + m.text().slice(0, 200)); });
    await page.addInitScript({ path: path.join(__dirname, 'recorder.js') });
    await page.goto(url); await page.waitForFunction(() => window.SDTutorial && window.SDUI && window.SDUI.state);
    if (process.env.TRACK) await page.evaluate(t => { MO.track = t.split(';'); }, process.env.TRACK);
    const T = new Tour(page); await f(T);
    if (process.env.TRACK) fs.writeFileSync('/tmp/track-' + name + '.json', JSON.stringify(await page.evaluate(() => MO.log)));
    const flags = await page.evaluate(() => MO.flags); bad += flags.length;
    console.log('\n== ' + name + ': ' + flags.length + ' found');
    const g = {}; flags.forEach(x => { const k = x.who + '  ' + x.kind; (g[k] = g[k] || []).push(x); });
    Object.keys(g).sort((a, b) => g[b].length - g[a].length).forEach(k => { const v = g[k]; console.log(`  ${String(v.length).padStart(3)}x ${k}  ` + v.slice(0, VERBOSE ? 99 : 4).map(x => `[${x.note} @${x.f}: ${x.d}]`).join(' ')); });
    await ctx.close();
  };
  // the parts share nothing, so they run side by side
  await Promise.all([run('tutorial', T => T.tutorial(90, 4)),
  run('coach', async T => { await T.js(() => { const m = SDUI.meta; m.tut = { v: 1, main: 99, skip: 0, seen: { mortar: 1 } }; delete m.mortarDue; Object.keys(SDIntro.KINDS).forEach(k => { m.seen = m.seen || {}; m.seen[k] = 1; }); m.bestWave = 14; m.runs = 2; m.lifetimeSp = 40; m.sp = 6; SDCommand.ensure(m); m.cmd.best = 14; m.cmd.lv = SDCommand.fromBest(m); SDUI.launchRun(1); });
    await T.step(120); await T.js(() => { SDUI.state.scrap = 4000; }); await T.tutorial(90, 6); }),
  run('panels', async T => { await T.veteran(30); await T.panels(); }),
  run('intros', async T => { await T.veteran(30); await T.intros(); }),
  run('run', async T => { await T.veteran(50); await T.run(); })]);
  await browser.close(); if (S) S.srv.close();
  console.log(bad ? '\n' + bad + ' motion faults' : '\nNo motion faults'); process.exit(bad ? 1 : 0);
})();
