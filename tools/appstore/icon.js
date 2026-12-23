/* Renders icon.html to the app icon: node tools/appstore/icon.js  (1024 x 1024, no transparency, as Apple asks) */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../..'), out = path.join(root, 'ios/Stardiver/Assets.xcassets/AppIcon.appiconset/icon.png');
const srv = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', q.url.includes('.html') ? 'text/html' : 'application/octet-stream'); r.end(b); }));
srv.listen(0, async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.goto('http://127.0.0.1:' + srv.address().port + '/tools/appstore/icon.html');
  await p.waitForFunction(() => document.title === 'ready');
  await p.screenshot({ path: out });
  await b.close(); srv.close();
  console.log(path.relative(root, out));
});
