#!/usr/bin/env node
/* Stardiver playtester. Plays the real game on a phone-sized screen from a fresh save, as several kinds of player at once,
   and reports the flow problems a player would hit: prompts that force an action, stick around, or pile up; cinematics
   that cut in or get skipped by accident; taps that do nothing; things cut off or covering each other; freezes; errors.

     node tools/playtest/playtest.js                     # plays the local copy (this repo), all four players, to wave 11
     node tools/playtest/playtest.js --url https://smoakleys.github.io/stardiver/
     node tools/playtest/playtest.js --players follower,masher --waves 6 --minutes 4

   Options: --url U  --players a,b  --waves N (stop after this wave; default 11)  --minutes M (per player; default 9)
            --speed 1|2 (game speed; default 2)  --device "iPhone 13" (any Playwright device; default iPhone 13)
            --out DIR (default playtest-report)  --parallel N (default 2)  --no-fail (exit 0 even with major findings)
   Writes DIR/report.md (read this), DIR/report.json, DIR/shots/*.png and DIR/<player>-timeline.txt.
   Exit code 1 when anything major was found, so it can gate a publish.
   Needs Playwright (`npm i -D playwright && npx playwright install chromium` on a fresh machine). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright');
const { Judge, short } = require('./rules');
const { Player, PERSONAS } = require('./personas');

const ROOT = path.resolve(__dirname, '..', '..');
function arg(name, def) { const i = process.argv.indexOf('--' + name); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : def; }
const OPT = {
  url: arg('url', null), players: arg('players', Object.keys(PERSONAS).join(',')).split(','), waves: +arg('waves', 11), minutes: +arg('minutes', 9),
  speed: +arg('speed', 2), device: arg('device', 'iPhone 13'), out: path.resolve(arg('out', 'playtest-report')), parallel: +arg('parallel', 2),
  fail: !process.argv.includes('--no-fail')
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, path.normalize(p));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (err, b) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' })));
}

function clock(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

async function play(browser, name, url) {
  const P = PERSONAS[name]; if (!P) throw new Error('no such player: ' + name);
  const dev = devices[OPT.device]; if (!dev) throw new Error('no such device: ' + OPT.device);
  const ctx = await browser.newContext(Object.assign({}, dev, { deviceScaleFactor: 2 }));
  const page = await ctx.newPage();
  await page.addInitScript({ path: path.join(__dirname, 'observer.js') });
  const judge = new Judge(name), lines = [], t0 = Date.now();
  const tl = path.join(OPT.out, name + '-timeline.txt'); fs.writeFileSync(tl, '');
  const log = m => { const l = clock(Date.now() - t0) + '  ' + m; lines.push(l); fs.appendFileSync(tl, l + '\n'); };   // written as it goes: tail -f to watch
  page.on('pageerror', e => judge.feed([{ k: 'error', msg: e.message, where: 'pageerror', at: 0 }], judge.sample || { t: 0, surfaces: [] }));
  page.on('console', m => { if (m.type() === 'error') log('console error: ' + m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.SDUI && window.SDUI.state && window.__PT, null, { timeout: 30000 });
  if (OPT.speed === 2) await page.evaluate(() => window.SDUI.setSpeed(2));
  const player = new Player(name, page, judge, log);
  const findings = [];
  let n = 0, lastWave = -1, endWhy = 'time budget';
  const shot = async (f) => {
    n++; const file = `${name}-${String(n).padStart(2, '0')}-${f.rule}.png`;
    try { await page.screenshot({ path: path.join(OPT.out, 'shots', file) }); f.shot = 'shots/' + file; } catch (e) { f.shot = null; }
  };
  log(`${name}: ${P.about}. ${OPT.device}, game speed ${OPT.speed}x, ${url}`);
  while (Date.now() - t0 < OPT.minutes * 60000) {
    let d;
    try { d = await page.evaluate(() => window.__PT.drain()); } catch (e) { log('page gone: ' + e.message); endWhy = 'page crashed'; break; }
    const s = d.sample;
    for (const e of d.ev) {   // the timeline: what a player would have seen and done
      if (e.k === 'show' && e.kind !== 'toast') log(`SHOW  ${e.name}: "${short(e.text, 90)}"` + (e.buttons.length ? `  [${e.buttons.map(b => b.label).join(' | ')}]` : '') + (e.tapHint ? ' (tap to go on)' : ''));
      else if (e.k === 'show') log(`toast "${short(e.text, 80)}"`);
      else if (e.k === 'hide' && !/toast/.test(e.key)) log(`hide  ${e.key} after ${(e.dur / 1000).toFixed(1)} s`);
      else if (e.k === 'tap') log(`TAP   (${e.x},${e.y}) on ${e.ctrlLabel ? '"' + e.ctrlLabel + '"' : e.tgt}${e.why ? '  <- ' + e.why : ''}${e.intro ? '  [during intro]' : ''}`);
      else if (e.k === 'intro') log(`INTRO ${e.ph} ${e.name || e.key}` + (e.ph === 'release' ? ` after ${(e.shown / 1000).toFixed(1)} s` : ''));
      else if (e.k === 'error') log(`ERROR ${e.msg} ${e.where || ''}`);
    }
    const fresh = judge.feed(d.ev, s);
    for (const f of fresh) {
      if (f.pre) { const g = { rule: 'cut-in' }; await shot(g); judge.preShot(f.pre, g.shot); continue; }
      log(`!! ${f.sev.toUpperCase()} ${f.title}`); if (f.shot === true) await shot(f); findings.push(f);
    }
    if (s.wave !== lastWave) { lastWave = s.wave; log(`--- wave ${s.wave} (shield ${s.hp}%, scrap ${s.scrap})`); if (s.wave > 0 && s.wave % 3 === 0) await shot({ rule: 'wave' + s.wave }); }
    if (s.ended) { endWhy = `run ended at wave ${s.wave}`; await shot({ rule: 'end' }); break; }
    if (s.wave > OPT.waves) { endWhy = `reached wave ${s.wave}`; break; }
    let r; try { r = await P.act(player, s); } catch (e) { log('player error: ' + e.message); }
    if (r && r.stuck) { const f = judge.stuck(r.stuck.key, r.stuck.text, `The ${name} player tapped what it pointed at (or its button) 9 times and the step never finished. The playtester moved it on by script to keep going.`); if (f) { await shot(f); findings.push(f); log(`!! MAJOR ${f.title}`); } }
    await sleep(120);
  }
  log(`stopped: ${endWhy}`);
  const final = await page.evaluate(() => { const s = window.SDUI.state; return { wave: s.wave, hp: s.shield ? Math.round(100 * s.shield.hp / s.shield.max) : null, tut: window.SDUI.meta.tut }; }).catch(() => ({}));
  await ctx.close();
  return { name, about: P.about, endWhy, final, findings: judge.findings(), assisted: player.assisted, secs: Math.round((Date.now() - t0) / 1000) };
}

function report(runs, url) {
  const all = [];
  for (const r of runs) for (const f of r.findings) {
    const same = all.find(a => a.rule === f.rule && a.key === f.key);
    if (same) { same.players.push(r.name); same.count += f.count; if (!same.shot && f.shot) same.shot = f.shot; for (const a of f.also || []) if (!same.also.includes(a)) same.also.push(a); }
    else all.push(Object.assign({}, f, { players: [r.name] }));
  }
  const order = { major: 0, minor: 1, info: 2 };
  all.sort((a, b) => order[a.sev] - order[b.sev] || b.players.length - a.players.length);
  const L = [];
  L.push(`# Stardiver playtest`, '', `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${url} · ${OPT.device} · game speed ${OPT.speed}x`, '');
  const cnt = s => all.filter(f => f.sev === s).length;
  L.push(`**${cnt('major')} major, ${cnt('minor')} minor, ${cnt('info')} to look at.**`, '');
  L.push('| Player | What it does | How far | Time |', '|---|---|---|---|');
  for (const r of runs) L.push(`| ${r.name} | ${r.about} | ${r.endWhy}${r.final && r.final.hp != null ? `, shield ${r.final.hp}%` : ''} | ${r.secs} s |`);
  L.push('');
  for (const sev of ['major', 'minor', 'info']) {
    const fs_ = all.filter(f => f.sev === sev); if (!fs_.length) continue;
    L.push(`## ${sev[0].toUpperCase() + sev.slice(1)}`, '');
    for (const f of fs_) {
      L.push(`- **${f.title}** (wave ${f.wave}; ${f.players.join(', ')}${f.count > 1 ? `; ${f.count}×` : ''})  `);
      if (f.detail) L.push(`  ${f.detail}` + (f.also && f.also.length > 1 ? ` Seen on: ${f.also.join(', ')}.` : '') + '  ');
      if (f.shot) L.push(`  ![${f.rule}](${f.shot})` + (f.shotNote ? ` *(${f.shotNote})*` : ''));
    }
    L.push('');
  }
  const ass = runs.filter(r => r.assisted.length); if (ass.length) L.push('Steps the playtester had to push along by script: ' + ass.map(r => r.name + ': ' + r.assisted.join(', ')).join('; '), '');
  L.push('Timelines (every prompt, tap and cinematic, in order): ' + runs.map(r => `[${r.name}](${r.name}-timeline.txt)`).join(', '));
  fs.writeFileSync(path.join(OPT.out, 'report.md'), L.join('\n') + '\n');
  fs.writeFileSync(path.join(OPT.out, 'report.json'), JSON.stringify({ url, opt: OPT, runs: runs.map(r => Object.assign({}, r, { findings: undefined })), findings: all }, null, 1));
  return all;
}

(async () => {
  fs.rmSync(OPT.out, { recursive: true, force: true }); fs.mkdirSync(path.join(OPT.out, 'shots'), { recursive: true });
  let srv = null, url = OPT.url;
  if (!url) { srv = await serve(); url = srv.url; }
  const browser = await chromium.launch();
  const queue = OPT.players.slice(), runs = [];
  console.log(`playtesting ${url} as ${queue.join(', ')} (up to ${OPT.minutes} min each, ${OPT.parallel} at a time)...`);
  await Promise.all(Array.from({ length: Math.max(1, OPT.parallel) }, async () => {
    while (queue.length) { const n = queue.shift(); try { const r = await play(browser, n, url); runs.push(r); console.log(`  ${n}: ${r.endWhy}, ${r.findings.length} findings`); } catch (e) { console.log(`  ${n}: failed: ${e.message}`); } }
  }));
  await browser.close(); if (srv) srv.srv.close();
  runs.sort((a, b) => OPT.players.indexOf(a.name) - OPT.players.indexOf(b.name));
  const all = report(runs, url);
  const major = all.filter(f => f.sev === 'major');
  console.log(`\n${major.length} major, ${all.length - major.length} other. Report: ${path.join(OPT.out, 'report.md')}`);
  for (const f of major) console.log(`  MAJOR  ${f.title}  [${f.players.join(', ')}]`);
  process.exit(OPT.fail && major.length ? 1 : 0);
})();
