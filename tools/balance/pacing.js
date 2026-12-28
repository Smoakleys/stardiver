/* Stardiver pacing harness: what waves 1-50 feel like to different players, straight in node (no browser, seconds to run).
   node tools/balance/pacing.js [--players casual,expert,mono] [--careers 12] [--runs 1] [--to 50] [--set "path=value,..."]
        [--ban station] [--only-perk id] [--json FILE]
   casual   opens the shop every 6-14 s, buys a mix of affordable things, fires EMP late or not at all, picks a random perk
   expert   buys the cheapest thing the moment it is affordable (Defense too), good EMP, random perk
   mono     like casual, but three of four buys go into the Mortar
   Table per wave (first run unless --runs > 1): share of runs that got there, seconds to clear, seconds with nothing to shoot,
   planet health after it, health lost and to what, buys, and the end of each run. --set overrides tuning (data.js paths) for A/B. */
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), os = require('os'), root = path.resolve(__dirname, '../..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };

function load(sets) {
  const D = require(path.join(root, 'data.js')), Sim = require(path.join(root, 'sim.js')), E2 = require(path.join(root, 'enemies2.js'));
  for (const kv of (sets || '').split(';').filter(Boolean)) { const i = kv.indexOf('='), ks = kv.slice(0, i).split('.'); let o = D;
    for (const k of ks.slice(0, -1)) o = o[k]; o[ks[ks.length - 1]] = (0, eval)('(' + kv.slice(i + 1) + ')'); }
  Sim.init(D);
  return { D, Sim, E2, STK: require(path.join(root, 'strike.js')), PK: require(path.join(root, 'perks.js')) };
}
function career(G, o) {
  const { D, Sim, E2, STK, PK } = G; let seed = (o.seed * 2654435761) >>> 0 || 1;
  const R = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const meta = Sim.newMeta(), out = [], dt = 1 / 30, cas = o.player !== 'expert'; let time = 0;
  for (let r = 0; r < o.runs; r++) {
    const ww = Sim.warpWave(meta), s = Sim.newRun(meta, ww > 1 ? ww : undefined); s.seed = (R() * 4e9) >>> 0 || 1;
    const run = { start: s.wave, waves: {}, buys: {} }; let W = null, shop = 2, emp = 0, pk = 0;
    const hp = () => s.zones.reduce((a, z) => a + Math.max(0, z), 0);
    while (!s.overrun && s.wave <= o.to && s.t < 4 * 3600) {
      const e0 = s.earned, h0 = hp(); Sim.step(s, dt); time += dt;
      if (!W || W.w !== s.wave) { W = run.waves[s.wave] = { w: s.wave, t: 0, quiet: 0, lost: 0, by: {}, buys: 0, earned: 0, at: s.t, sh: 0, near: 0 }; }
      W.t += dt; W.earned += s.earned - e0;
      if (!s.bots.some(b => b.hp > 0 && Math.hypot(b.x, b.y) < 196)) W.quiet += dt;
      if (s.shield.hp <= 0) W.sh += dt;
      let zl = 0, rams = 0, hits = 0;
      for (const e of s.events) { if (e.k === 'zone') zl += e.amt; else if (e.k === 'impact' && !e.sh) { const a = D.bots[e.type].leak || 0; W.by['ram:' + e.type] = (W.by['ram:' + e.type] || 0) + a; rams += a; }
        else if (e.k === 'ehit') { const a = 1; hits++; W.hitn = W.hitn || {}; W.hitn[e.type] = (W.hitn[e.type] || 0) + a; } else if (e.k === 'clear') W.perfect = e.perfect; }
      if (zl > 0) { W.lost += zl; const rest = Math.max(0, zl - rams); if (rest > 0) { const k = hits ? 'fire' : 'drill'; W.by[k] = (W.by[k] || 0) + rest; } }
      s.events.length = 0; W.hp = hp();
      if ((shop -= dt) <= 0) { shop = cas ? 6 + 8 * R() : 0.5;
        for (let n = 0; n < 60; n++) { const c = [];
          for (const k of Object.keys(s.levels)) { if (o.ban && o.ban.includes(k)) continue; if (!Sim.unlocked(s, k)) continue; const p = Sim.upgradeCost(s, k); if (p <= s.scrap) c.push([p, k]); }
          if (!(o.ban && o.ban.includes('mortar2')) && Sim.canSecond && Sim.canSecond(s) && (s.highestCleared || 0) >= 1 && Sim.upgradeCost(s, 'mortar2') <= s.scrap) c.push([Sim.upgradeCost(s, 'mortar2'), 'mortar2']);   // the tutorial hands every new player this one
          if (!(o.ban && o.ban.includes('defense')) && E2.defOpen(s) && E2.defCost(s) <= s.scrap) c.push([E2.defCost(s), 'defense']);
          if (!c.length) break; c.sort((a, b) => a[0] - b[0]);
          let k = c[0][1]; if (o.player === 'casual' && R() < 0.5) k = c[Math.floor(R() * c.length)][1];
          if (o.player === 'mono') { if (R() < 0.75) { if (!c.some(x => x[1] === 'mortar')) break; k = 'mortar'; } }
          if (!(k === 'defense' ? E2.buyDefense(s) : Sim.buy(s, k))) break; W.buys++; run.buys[k] = (run.buys[k] || 0) + 1; } }
      if (STK.ready(s)) { if (STK.worth(s) > (cas ? 10 : 6)) { emp += dt; if (emp > (cas ? 4 : 0.3)) { STK.fire(s); emp = 0; } } }
      const of = PK.offer(s); if (of && (pk += dt) > (cas ? 5 : 1)) { pk = 0; let i = Math.floor(R() * of.ids.length); if (o.perk && of.ids.includes(o.perk)) i = of.ids.indexOf(o.perk); PK.pick(s, i); }
    }
    run.end = s.wave; run.t = s.t; run.levels = Object.assign({ defense: s.defense || 0 }, s.levels); run.dealt = s.dealt; run.sp = Sim.prestigeValue(s, true); run.full = Sim.prestigeValue(s, false);
    Sim.doPrestige(s, true);
    for (let n = 0; n < 200; n++) { let b = null, bc = Infinity; for (const k in meta.tree) { const br = meta.tree[k], c = br.tiers < 8 ? Sim.tierCost(br.tiers + 1) : D.tree.masteryCost(br.mastery + 1); if (c <= meta.sp && c < bc) { bc = c; b = k; } } if (!b || !Sim.buyTier(meta, b)) break; }
    out.push(run);
  }
  return { runs: out, time };
}
if (!isMainThread) { const G = load(workerData.set); parentPort.on('message', j => { if (!j) process.exit(0); parentPort.postMessage(career(G, j)); }); }
else (async () => {
  const jobs = [], N = +arg('careers', 12);
  for (const player of arg('players', 'casual,expert').split(',')) for (let i = 0; i < N; i++) jobs.push({ player, seed: i + 1, runs: +arg('runs', 1), to: +arg('to', 50), ban: (arg('ban', '') || '').split(',').filter(Boolean), perk: arg('only-perk', '') });
  const res = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs.length, os.cpus().length) }, () => new Promise((ok, bad) => { const w = new Worker(__filename, { workerData: { set: arg('set', '') } }); let cur;
    const go = () => { if (next >= jobs.length) { w.postMessage(null); return ok(); } cur = next++; w.postMessage(jobs[cur]); };
    w.on('message', m => { res[cur] = m; go(); }); w.on('error', bad); go(); })));
  const avg = xs => xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  for (const p of [...new Set(jobs.map(j => j.player))]) { const cs = res.filter((_, i) => jobs[i].player === p);
    const R0 = cs.map(c => c.runs[0]);
    if (!process.argv.includes('--brief')) { console.log('\n== ' + p + ', run 1\nw\tgot%\tsecs\tquiet\thp\tlost\tbuys\tshDown\tearned\tlost to');
    for (let w = 1; w <= +arg('to', 50); w++) { const xs = R0.map(r => r.waves[w]).filter(Boolean); if (!xs.length) break; const by = {};
      for (const x of xs) for (const k in x.by) by[k] = (by[k] || 0) + x.by[k] / xs.length;
      console.log([w, Math.round(100 * xs.length / R0.length), Math.round(avg(xs.map(x => x.t))), Math.round(avg(xs.map(x => x.quiet))), Math.round(avg(xs.map(x => x.hp))), Math.round(avg(xs.map(x => x.lost))), avg(xs.map(x => x.buys)).toFixed(1), Math.round(avg(xs.map(x => x.sh))), Math.round(avg(xs.map(x => x.earned))),
        Object.entries(by).filter(e => e[1] >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4).map(e => e[0] + ' ' + Math.round(e[1])).join(', ')].join('\t')); } }
    const nr = Math.max(...cs.map(c => c.runs.length));
    for (let r = 0; r < nr; r++) { const xs = cs.map(c => c.runs[r]).filter(Boolean), e = xs.map(x => x.end).sort((a, b) => a - b);
      console.log(p + ' run ' + (r + 1) + ': starts ' + avg(xs.map(x => x.start)).toFixed(0) + ', ends w' + avg(e).toFixed(1) + ' (' + e[0] + '-' + e[e.length - 1] + '), ' + Math.round(avg(xs.map(x => x.t)) / 60) + ' min, SP ' + avg(xs.map(x => x.sp)).toFixed(1) + ' (prestige ' + avg(xs.map(x => x.full)).toFixed(1) + ')'
        + (r ? '' : ', levels ' + Object.keys(xs[0].levels).map(k => k + ' ' + Math.round(avg(xs.map(x => x.levels[k] || 0)))).join(' '))); } }
  if (arg('json', '')) require('fs').writeFileSync(arg('json'), JSON.stringify(res));
  process.exit(0);
})();
