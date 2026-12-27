/* Quick browser preview of the App Store screenshots: node tools/appstore/shots.js [out dir] [scene ...]
   The ones to upload come from the real app in the iOS simulator (ios-shots.sh, run by the "iOS app" GitHub workflow). */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../..'), out = process.argv[2] || 'store-shots';
const scenes = process.argv.slice(3).length ? process.argv.slice(3) : ['battle', 'emp', 'boss', 'upgrades', 'research'];
const body = fs.readFileSync(path.join(__dirname, 'scene.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream'); r.end(b); }); });
srv.listen(0, async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  await Promise.all(scenes.map(async sc => {
    const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });   // 1206 x 2622
    p.on('pageerror', e => console.log(sc, 'ERROR', e.message));
    await p.goto('http://127.0.0.1:' + srv.address().port + '/index.html');
    console.log(await p.evaluate('(async () => { const SCENE = ' + JSON.stringify(sc) + ';\n' + body + '\n})()'));
    await p.screenshot({ path: path.join(out, sc + '.png') });
    await p.close();
  }));
  await b.close(); srv.close();
});
