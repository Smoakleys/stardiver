#!/usr/bin/env node
/* Stardiver live play. A playtester plays the real game one action at a time, the way a person holds a phone: look at the
   screen, decide, act, see what happened. Unlike the frame camera (tools/frames), nothing is scripted ahead and nobody gets
   to see the future: you only ever see what is on the screen now.

   Time is honest about thumbs. The game is frozen while you think, but every tap lands a reaction time AFTER the last picture
   you saw (default 0.45 s, --react), so if something moves, pops up or closes in that gap, your finger lands on whatever is
   there by then, exactly as it would on a phone. Every picture you get back shows that: what you saw, where your finger
   actually landed, and what happened after.

     node tools/live/live.js start --dir /tmp/me [--start fresh|returning|veteran:30] [--react 0.45] [--device "iPhone 13"] [--url U]
     node tools/live/live.js do --dir /tmp/me "tap 195 600" [--say "what I expect / why I'm doing this"]
     node tools/live/live.js stop --dir /tmp/me

   Actions (CSS pixels, 390 x 664 on the default iPhone 13; pictures are 2x):
     look                   just look at the screen now (no time passes)
     tap X Y                one tap
     taps X Y X Y ...       quick taps in a row, a quarter second apart (mashing)
     hold X Y 0.8s          press and hold
     drag X1 Y1 X2 Y2 0.3s  swipe or drag
     pinch X Y 0.5          two-finger zoom (0.5 = out, 2 = in)
     wait 3s                keep watching (up to 5 minutes; long waits come back as a few pictures)
     away 2h                leave the app (home button) and come back that much later
     reopen                 close the app completely and open it again (same phone, same save)
   Options on "do": --say "..." your think-aloud for this moment (kept in the session log, next to what happened)
                    --film  also save every frame of this action (slow-motion replay) to a contact sheet

   Every "do" prints the picture to look at (a strip: you saw → finger lands → +0.3 s → +1 s, or the stages of a wait) and the
   game clock. DIR/session.md is the running log of the whole session (your words and what happened, with picture names);
   DIR/frames/ holds every saved frame. One session per DIR; start a new DIR for a new session. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const argv = process.argv.slice(2), CMD = argv[0];
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i > 0 ? argv[i + 1] : d; };
const flag = n => argv.includes('--' + n);
const DIR = path.resolve(opt('dir', '/tmp/live'));
const secs = t => { const m = /^([\d.]+)\s*(ms|s|m|h)?$/.exec(String(t || '1s')); if (!m) throw new Error('bad time: ' + t + ' (try 2s, 500ms, 3m, 2h)'); return +m[1] * ({ ms: 0.001, s: 1, m: 60, h: 3600 }[m[2] || 's']); };

if (CMD === 'start') {
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(path.join(DIR, 'frames'), { recursive: true });
  const out = fs.openSync(path.join(DIR, 'server.log'), 'a');
  const kid = spawn(process.execPath, [__filename, 'serve', ...argv.slice(1)], { detached: true, stdio: ['ignore', out, out] }); kid.unref();
  const t0 = Date.now();
  (function wait() {
    if (fs.existsSync(path.join(DIR, 'port'))) return call('look', '', false).then(r => { console.log(r); process.exit(0); });
    if (Date.now() - t0 > 90000) { console.error('the game did not start; see ' + path.join(DIR, 'server.log')); process.exit(1); }
    setTimeout(wait, 300);
  })();
} else if (CMD === 'do') {
  const act = argv.slice(1).filter((a, i, A) => !a.startsWith('--') && !(i > 0 && /^--(say|dir)$/.test(A[i - 1])))[0];
  if (!act) { console.error('usage: live.js do --dir DIR "tap 195 600" [--say "..."] [--film]'); process.exit(2); }
  call(act, opt('say', ''), flag('film')).then(r => { console.log(r); }, e => { console.error(String(e.message || e)); process.exit(1); });
} else if (CMD === 'stop') {
  call('stop', '', false).then(r => console.log(r), () => console.log('not running'));
} else if (CMD === 'serve') {
  serve().catch(e => { console.error(e); process.exit(1); });
} else {
  console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); process.exit(CMD ? 2 : 0);
}

function call(action, say, film) {
  const port = +fs.readFileSync(path.join(DIR, 'port'), 'utf8');
  return new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/' }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => r.statusCode === 200 ? ok(b) : no(new Error(b))); });
    q.on('error', no); q.end(JSON.stringify({ action, say, film }));
  });
}

async function serve() {
  const { chromium, devices } = require('playwright');
  const { PRE, SETUP } = require('../frames/start');
  const START = opt('start', 'fresh'), REACT = +opt('react', 0.45), DEVICE = opt('device', 'iPhone 13'), URL0 = opt('url', null);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
  let base = URL0;
  if (!base) {
    const srv = http.createServer((q, r) => {
      const f = path.join(ROOT, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
      if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
      fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
    });
    await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port + '/';
  }
  const browser = await chromium.launch();
  const ctx = await browser.newContext(Object.assign({}, devices[DEVICE], { deviceScaleFactor: 2 }));
  await ctx.addInitScript({ content: PRE });
  await ctx.addInitScript({ path: path.join(ROOT, 'tools', 'motion', 'recorder.js') });
  const comp = await browser.newPage({ viewport: { width: 1240, height: 560 } });   // makes the strips
  let P, cdp, frame = 0, f0 = 0, n = 0, last = null, errors = [];
  const md = path.join(DIR, 'session.md'), FR = path.join(DIR, 'frames');
  const T = () => (frame - f0) / 60;
  const clock = () => { const t = T(); return t < 60 ? t.toFixed(1) + ' s' : Math.floor(t / 60) + ' min ' + (t % 60).toFixed(0) + ' s'; };
  const step = async k => { while (k > 0) { const c = Math.min(k, 600); frame = await P.evaluate(c => MO.step(c, true), c); k -= c; } };
  const fast = async k => { await P.evaluate(() => { window.__noDraw = 1; }); await step(k); await P.evaluate(() => { window.__noDraw = 0; }); await step(2); };
  const shot = async () => { const name = 'f' + String(++n).padStart(4, '0') + '.jpg'; await P.screenshot({ path: path.join(FR, name), type: 'jpeg', quality: 74 }); return name; };
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i + 1, radiusX: 6, radiusY: 6, force: 1 })) });
  // what was under the finger (for the session log only: a player sees pictures, not element names)
  const under = (x, y) => P.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); if (!e) return 'nothing';
    if (e.tagName === 'CANVAS') return 'the battlefield'; const t = (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    let p = e; while (p && !p.id) p = p.parentElement; return (p ? '#' + p.id + ' ' : '') + e.tagName.toLowerCase() + (t ? ' "' + t + '"' : ''); }, [x, y]);
  async function open() {
    P = await ctx.newPage(); errors = [];
    P.on('pageerror', e => errors.push('script error: ' + e.message)); P.on('console', m => { if (m.type() === 'error') errors.push('console error: ' + m.text().slice(0, 160)); });
    await P.goto(base); await P.waitForFunction(() => window.SDUI && window.SDUI.state && window.MO);
    cdp = await ctx.newCDPSession(P); frame = await P.evaluate(() => MO.step(1, true));
  }
  await open();
  const [kind, num] = START.split(':'); if (!SETUP[kind]) throw new Error('no such start: ' + START);
  await SETUP[kind](P, +num || 30); frame = await P.evaluate(() => MO.step(1, true)); f0 = frame;
  last = await shot();
  fs.writeFileSync(md, `# Live session (${START}, ${DEVICE}, reaction ${REACT} s)\n\nStarts on ${last}.\n\n`);

  async function strip(cells, title) {   // cells: [{ f, cap, dot: [x,y] }]
    const W = 300, H = Math.round(W * 664 / 390);
    const html = `<body style="margin:0;background:#0b0d12;color:#e8ecf4;font:15px -apple-system,Segoe UI,sans-serif"><div style="padding:6px 10px;font-weight:600">${title.replace(/</g, '&lt;')}</div><div style="display:flex;gap:8px;padding:0 8px 8px">` +
      cells.map(c => `<div style="position:relative;width:${W}px"><img src="data:image/jpeg;base64,${fs.readFileSync(path.join(FR, c.f)).toString('base64')}" style="width:${W}px;height:${H}px;display:block;border-radius:6px">` +
        (c.dot ? `<div style="position:absolute;left:${c.dot[0] / 390 * W - 13}px;top:${c.dot[1] / 664 * H - 13}px;width:22px;height:22px;border:3px solid #ff3b6b;border-radius:50%;box-shadow:0 0 0 2px #0008"></div>` : '') +
        `<div style="padding:3px 2px;font-size:13px;color:#aab3c5">${c.cap}</div></div>`).join('') + '</div></body>';
    await comp.setViewportSize({ width: cells.length * (W + 8) + 8, height: H + 70 }); await comp.setContent(html);
    const name = 's' + String(n).padStart(4, '0') + '.jpg'; await comp.screenshot({ path: path.join(DIR, name), type: 'jpeg', quality: 80 }); return path.join(DIR, name);
  }
  async function film(k, label) {   // slow-motion: save every one of the next k frames, as contact sheets
    const names = []; for (let i = 0; i < k; i++) { await step(1); names.push(await shot()); }
    const sheets = [];
    for (let i = 0; i < names.length; i += 12) {
      const g = names.slice(i, i + 12), html = '<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(4,260px);gap:4px;font:13px sans-serif;color:#fff">' +
        g.map((x, j) => `<div><img src="data:image/jpeg;base64,${fs.readFileSync(path.join(FR, x)).toString('base64')}" style="width:260px;display:block"><div style="padding:2px 4px">${label} +${i + j + 1}f (${((i + j + 1) / 60).toFixed(2)} s)</div></div>`).join('') + '</body>';
      await comp.setViewportSize({ width: 4 * 260 + 12, height: 400 }); await comp.setContent(html);
      const s = path.join(DIR, 'film-' + String(n).padStart(4, '0') + '-' + (i / 12 + 1) + '.jpg'); await comp.screenshot({ path: s, type: 'jpeg', quality: 72, fullPage: true }); sheets.push(s);
    }
    return { names, sheets };
  }

  async function act(line, wantFilm) {
    const [cmd, ...a] = line.trim().split(/\s+/), v = a.map(Number), saw = last, tStart = clock();
    let cells = [{ f: saw, cap: 'you saw · ' + tStart }], extra = [], note = '';
    const tapLike = async (pts, how) => {   // reaction time, then the finger: frame under the finger, then +0.3 s and +1 s
      await step(Math.round(REACT * 60));
      const where = await Promise.all(pts.map(p => under(p[0], p[1])));
      const down = await shot(); cells.push({ f: down, cap: 'finger lands · ' + clock(), dot: pts[0] });
      const fd = frame; await how(); note = 'under the finger: ' + where.join(' / ');
      if (wantFilm) { const off = frame - fd, r = await film(Math.max(1, 60 - off), cmd); extra = r.sheets; cells.push({ f: r.names[Math.max(0, 18 - off - 1)], cap: '+0.3 s' }); last = r.names[r.names.length - 1]; cells.push({ f: last, cap: '+1 s · ' + clock() }); return; }
      await step(Math.max(1, 18 - (frame - fd))); cells.push({ f: await shot(), cap: '+0.3 s · ' + clock() });
      await step(Math.max(1, 60 - (frame - fd))); last = await shot(); cells.push({ f: last, cap: '+1 s · ' + clock() });
    };
    if (cmd === 'look') { last = await shot(); cells = [{ f: last, cap: 'now · ' + clock() }]; }
    else if (cmd === 'tap') await tapLike([[v[0], v[1]]], async () => { await touch('touchStart', [[v[0], v[1]]]); await step(4); await touch('touchEnd', []); });
    else if (cmd === 'taps') { const pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); if (!pts.length) throw new Error('taps needs X Y pairs');
      await tapLike(pts, async () => { for (const p of pts) { await touch('touchStart', [p]); await step(4); await touch('touchEnd', []); await step(11); } }); }
    else if (cmd === 'hold') await tapLike([[v[0], v[1]]], async () => { await touch('touchStart', [[v[0], v[1]]]); await step(Math.max(1, Math.round(secs(a[2] || '0.8s') * 60))); await touch('touchEnd', []); });
    else if (cmd === 'drag') await tapLike([[v[0], v[1]]], async () => { const k = Math.max(2, Math.round(secs(a[4] || '0.3s') * 60)); await touch('touchStart', [[v[0], v[1]]]);
      for (let i = 1; i <= k; i++) { const t = i / k; await touch('touchMove', [[v[0] + (v[2] - v[0]) * t, v[1] + (v[3] - v[1]) * t]]); await step(1); } await touch('touchEnd', []); });
    else if (cmd === 'pinch') await tapLike([[v[0], v[1]]], async () => { const sc = v[2] || 0.5, k = 20, d0 = 60, x = v[0], y = v[1]; await touch('touchStart', [[x - d0, y], [x + d0, y]]);
      for (let i = 1; i <= k; i++) { const d = d0 * (1 + (sc - 1) * i / k); await touch('touchMove', [[x - d, y], [x + d, y]]); await step(1); } await touch('touchEnd', []); });
    else if (cmd === 'wait') { const k = Math.round(Math.min(300, secs(a[0])) * 60), stops = k <= 120 ? [k] : [Math.round(k / 3), Math.round(k / 3), k - 2 * Math.round(k / 3)];
      if (wantFilm) extra = await film(frame, Math.min(k, 240), 'wait');
      for (const s of stops) { if (s > 600) await fast(s); else await step(s); last = await shot(); cells.push({ f: last, cap: clock() }); } }
    else if (cmd === 'away') { await P.evaluate(() => { window.__hidden = 1; document.dispatchEvent(new Event('visibilitychange')); }); await step(2);
      await P.evaluate(ms => { MO.away(ms); window.__hidden = 0; document.dispatchEvent(new Event('visibilitychange')); }, secs(a[0] || '1h') * 1000);
      await step(18); cells.push({ f: await shot(), cap: 'back after ' + (a[0] || '1h') + ' · +0.3 s' }); await step(42); last = await shot(); cells.push({ f: last, cap: '+1 s · ' + clock() }); }
    else if (cmd === 'reopen') { const was = frame - f0; await P.close(); await open(); f0 = frame - was; await step(30); cells.push({ f: await shot(), cap: 'opened again · 0.5 s' }); await step(60); last = await shot(); cells.push({ f: last, cap: '1.5 s' }); }
    else throw new Error('unknown action "' + line + '" (look, tap, taps, hold, drag, pinch, wait, away, reopen)');
    const img = await strip(cells, line + '   ·   ' + tStart + ' → ' + clock());
    return { img, extra, note, tStart };
  }

  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', d => b += d); q.on('end', async () => {
      try {
        const { action, say, film: wf } = JSON.parse(b || '{}');
        if (action === 'stop') { r.end('stopped. Your session log: ' + md); fs.appendFileSync(md, '\n(session ended at ' + clock() + ')\n'); setTimeout(() => browser.close().then(() => process.exit(0)), 100); return; }
        const before = errors.length, res = await act(action, wf);
        const errs = errors.slice(before);
        fs.appendFileSync(md, `- **${res.tStart}** \`${action}\`${say ? ' — "' + say.replace(/\n/g, ' ') + '"' : ''}\n  - picture: ${path.basename(res.img)}${res.extra.length ? ' · film: ' + res.extra.map(x => path.basename(x)).join(', ') : ''}${res.note ? ' · ' + res.note : ''}${errs.length ? '\n  - ' + errs.join('; ') : ''}\n`);
        r.end('look at: ' + res.img + (res.extra.length ? '\nslow-motion film: ' + res.extra.join(' ') : '') + '\ngame clock: ' + clock() + (errs.length ? '\nthe page reported an error: ' + errs[0] : ''));
      } catch (e) { r.statusCode = 500; r.end(String(e && e.message || e)); }
    });
  });
  srv.listen(0, '127.0.0.1', () => fs.writeFileSync(path.join(DIR, 'port'), String(srv.address().port)));
}
