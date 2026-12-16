/* Stardiver balance harness: plays whole careers headless with the game's own sim, to see waves 1-50 as a player would.
   node tools/balance/sim50.js [--careers 3] [--to 50] [--style greedy|mortar] [--out FILE]
   A "career" = runs back to back from a fresh save until wave --to is reached (or 40 runs). Each run: buy the cheapest
   thing every 0.5 s (style greedy) , fire EMP when worth it, pick the first perk, ride until overrun, then spend SP on the
   cheapest tree tier and relaunch (warp when open). Writes a per-wave table: time to clear, lowest shield, scrap, what
   was new (enemies, unlocks, cinematics due). Game time at 1x. */
'use strict';
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), http = require('http');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const RUNS = +arg('runs', 40), CAREERS = +arg('careers', 3), TO = +arg('to', 50), STYLE = arg('style', 'greedy'), OUT = arg('out', 'balance-report.json');
const root = path.resolve(__dirname, '../..');
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, b) => { if (e) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream'); r.end(b); }); });
(async () => {
  await new Promise(ok => srv.listen(0, ok));
  const b = await chromium.launch(), p = await b.newPage();
  await p.goto('http://127.0.0.1:' + srv.address().port + '/index.html');
  await p.waitForFunction(() => window.SDSim && window.SD_DATA && window.SDUI);
  const all = [];
  for (let c = 0; c < CAREERS; c++) {
    const res = await p.evaluate(({ TO, STYLE, RUNS, seed }) => {
      const Sim = window.SDSim, D = window.SD_DATA, K = window.SDStrike, PK = window.SDPerks, CMD = Sim.CMD;
      const meta = Sim.newMeta(); meta.seenX = {};
      const waves = {}, runs = []; let career = 0, best = 0;
      const dt = 1 / 30;
      for (let r = 0; r < RUNS && best < TO; r++) {
        const warp = CMD.has(meta, 'warp') && Sim.warpWave ? Sim.warpWave(meta) : 0;
        const s = Sim.newRun(meta, warp > 1 ? warp : undefined); s.seed = (seed * 7919 + r * 104729) >>> 0 || 1;
        let t = 0, buyT = 0, curW = s.wave, wT = 0, minSh = 1, lost = 0, scr0 = s.scrap, earned = 0;
        const run = { r, start: s.wave, t0: career };
        while (!s.overrun && t < 3 * 3600) {
          const sc = s.scrap; Sim.step(s, dt); t += dt; career += dt; wT += dt;
          if (s.scrap > sc) earned += s.scrap - sc;
          // the player: buy, EMP, perks
          if ((buyT -= dt) <= 0) { buyT = 0.5;
            const bad = {};
            for (let n = 0; n < 40; n++) { let bk = null, bc = Infinity;
              for (const k of Object.keys(s.levels)) { if (bad[k] || (STYLE === 'mortar' && k !== 'mortar')) continue; let c; try { c = Sim.upgradeCost(s, k); } catch (e) { continue; }
                if (isFinite(c) && c <= s.scrap && c < bc) { bc = c; bk = k; } }
              if (!bk) break; if (!Sim.buy(s, bk)) bad[bk] = 1; }
            if (K && K.ready(s) && K.worth(s) > 6) K.fire(s);
            const o = PK && PK.offer(s); if (o) PK.pick(s, 0);
            for (const bt of s.bots) { const ty = bt.elite ? 'elite' : bt.type; if (ty && !meta.seenX[ty]) { meta.seenX[ty] = s.wave; const ww = waves[s.wave] = waves[s.wave] || { n: 0, t: 0, minSh: 1, scrap: 0, first: null }; ww.newFoe = (ww.newFoe || []).concat(ty); } }
          }
          const sh = s.zones.reduce((a, z) => a + Math.max(0, z), 0) / (D.world.zones * D.world.zoneHP); if (isFinite(sh)) minSh = Math.min(minSh, sh);   // planet health left
          if (s.wave !== curW) {
            const w = curW; if (w > 0) { const o = waves[w] = waves[w] || { n: 0, t: 0, minSh: 1, zlost: 0, scrap: 0, first: null };
              o.n++; o.t += wT; o.minSh = Math.min(o.minSh, minSh); o.scrap += earned; if (o.first === null) o.first = Math.round(career); }
            curW = s.wave; wT = 0; minSh = 1; earned = 0;
          }
          for (const e of s.events) {
            if (e.k === 'cmdup') (waves[s.wave] = waves[s.wave] || { n: 0, t: 0, minSh: 1, scrap: 0, first: null }).unlock = (e.adds || []).concat((e.foes || []).map(f => 'foe:' + f));
          }
          s.events.length = 0;
          best = Math.max(best, s.wave);
          if (best >= TO + 1) break;
        }
        const zl = s.zones.reduce((a, z) => a + Math.max(0, z), 0);
        run.end = s.wave; run.levels = JSON.stringify(s.levels); run.dmg = s.stats ? JSON.stringify(s.stats.planetBy || s.stats.hurt || '').slice(0, 200) : ''; run.t = Math.round(t); run.sp = s.overrun ? Sim.doPrestige(s, true) : 0; run.overrun = !!s.overrun;
        // spend SP: cheapest tier, round robin
        for (let n = 0; n < 200; n++) { let bk = null, bc = Infinity; for (const wp of Object.keys(meta.tree || {})) { const br = meta.tree[wp]; const c = br.tiers < 8 ? Sim.tierCost(br.tiers + 1) : D.tree.masteryCost(br.mastery + 1); if (c <= meta.sp && c < bc) { bc = c; bk = wp; } } if (!bk || !Sim.buyTier(meta, bk)) break; }
        run.spLeft = meta.sp; run.lifetimeSp = meta.lifetimeSp; run.tiers = Object.keys(meta.tree || {}).map(k => k + meta.tree[k].tiers).join(' ');
        runs.push(run);
      }
      return { waves, runs, careerH: +(career / 3600).toFixed(2), best };
    }, { TO, STYLE, RUNS, seed: c + 1 });
    all.push(res);
    for (const r of res.runs) console.log('  run', r.r, r.start + '-' + r.end, r.levels, r.tiers, 'sp', r.lifetimeSp);
    console.log('career ' + (c + 1) + ': best wave ' + res.best + ' in ' + res.careerH + ' h game time, runs: ' + res.runs.map(r => r.start + '-' + r.end + '(' + Math.round(r.t / 60) + 'm,+' + r.sp + 'sp)').join(' '));
  }
  // merge: first career's per-wave table, averaged where several careers hit the wave
  const rows = [];
  for (let w = 1; w <= TO; w++) { const xs = all.map(a => a.waves[w]).filter(Boolean); if (!xs.length) { rows.push({ w }); continue; }
    const n = xs.reduce((a, x) => a + x.n, 0);
    rows.push({ w, tries: n, secs: Math.round(xs.reduce((a, x) => a + x.t, 0) / n), minSh: Math.round(100 * Math.min(...xs.map(x => x.minSh))), firstAtMin: Math.round(Math.min(...xs.map(x => x.first ?? 1e9)) / 60),
      unlock: (xs.find(x => x.unlock) || {}).unlock, newFoe: (xs.find(x => x.newFoe) || {}).newFoe }); }
  fs.writeFileSync(OUT, JSON.stringify({ careers: all.map(a => ({ best: a.best, h: a.careerH, runs: a.runs })), rows }, null, 1));
  console.log('w  tries secs minSh% firstReached(min)  new');
  for (const r of rows) console.log([r.w, r.tries || '-', r.secs || '-', r.minSh ?? '-', r.firstAtMin ?? '-', (r.unlock || []).join(',') + ' ' + (r.newFoe || []).join(',')].join('\t'));
  await b.close(); srv.close();
})();
