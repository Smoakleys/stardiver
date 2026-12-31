/* Stardiver skin: the game's own look and the feel of every press (2026-12-31, "better than AdVenture Capitalist on feel").
   Loaded after every other UI file (before dev.js and ui_motion.js), so its rules sit on top of theirs.

   What it replaces: the generic "premium dark app" look (hairline gold borders on every box, tiny letter-spaced caps,
   system font, soft glows). What it is instead: hardware. Heavy condensed type (Barlow Condensed, bundled in
   assets/fonts so the app works offline), solid plates with a dark outline, and keys with a real underside that sink
   when pressed and spring back. Gold still means "you can act", cyan the EMP and SP, emerald the shield, crimson danger.

   Rules for new UI:
   - Anything you press gets the press for free (pointerdown adds .prs, instantly; ios :active is late and unreliable).
     Give it a lip: box-shadow 0 Npx 0 <darker>, and in .prs: translateY(N-1px) with a 1px lip.
   - Labels: uppercase, weight 700-800, letter-spacing .03em at most. No middle dots, no spaced-out caps.
   - Panels are opaque plates (--pl-*), never a 1px gold hairline. */
(function () {
  'use strict';
  var F = 'SDD';
  var faces = [500, 600, 700, 800].map(function (w) {
    return '@font-face{font-family:' + F + ';src:url(assets/fonts/barlow-cond-' + w + '.woff2) format("woff2");font-weight:' + w + ';font-style:normal;font-display:block}';
  }).join('');
  var STACK = F + ',"Barlow Condensed","Arial Narrow",-apple-system,system-ui,sans-serif';

  var css = faces + [
    ':root{--pl-a:#2b2824;--pl-b:#1d1b18;--pl-edge:#0a0908;--pl-hi:rgba(255,236,200,.09);',
    '--k-a:#3b3731;--k-b:#2a2722;--k-lip:#100e0c;',
    '--g-a:#ffd666;--g-b:#f5a623;--g-lip:#9a5c0c;--g-ink:#2a1703;',
    '--goldfill:linear-gradient(180deg,var(--g-a),var(--g-b));--panel:linear-gradient(180deg,var(--pl-a),var(--pl-b));--key:linear-gradient(180deg,var(--k-a),var(--k-b));--edge:var(--pl-edge)}',
    'html,body,button,input{font-family:' + STACK + '}',
    'body{font-size:14px;font-weight:600}',
    // one rule kills the spaced-out caps everywhere; the few that need more say so below
    'body *{letter-spacing:.02em !important}',

    /* ---------- presses: every key sinks under the finger and springs back ---------- */
    'button,.gb,.ds .buy,.tab,.side{transition-property:transform,box-shadow,background,border-color,color,opacity,filter;transition-duration:.16s;transition-timing-function:cubic-bezier(.3,1.6,.5,1)}',
    'button.prs,.gb.prs,.ds .buy.prs{transition-duration:.04s;transition-timing-function:ease-out}',
    // kill the old scale-on-:active (it fought the sink and fired late on iPhone)
    '.ds .buy:active,#tabUp:active,#tabRes:active,#shMul:active,#shX:active,button:active{transform:none}',

    // generic key
    'button{border:1.5px solid var(--pl-edge);background:var(--key);border-radius:11px;box-shadow:0 3px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.1);font-weight:700}',
    'button.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.06)}',
    'button.primary,#sdTut .tb button.go{background:var(--goldfill);border:1.5px solid #3a2204;color:var(--g-ink);font-weight:800;text-transform:uppercase;',
    'box-shadow:0 4px 0 var(--g-lip),0 6px 12px rgba(0,0,0,.35),inset 0 1.5px 0 rgba(255,252,225,.75),inset 0 -2px 0 rgba(160,90,10,.35)}',
    'button.primary.prs,#sdTut .tb button.go.prs{transform:translateY(3px);box-shadow:0 1px 0 var(--g-lip),0 2px 4px rgba(0,0,0,.3),inset 0 1.5px 0 rgba(255,252,225,.6)}',
    'button.primary:active{filter:none}.card .btns button,#settings .stack button{font-size:18px !important}',
    'button.danger{background:linear-gradient(180deg,#5a1a24,#3d1018);border-color:#1a0508;color:#ffd9df;box-shadow:0 3px 0 #22070c,inset 0 1px 0 rgba(255,180,190,.15)}',
    // text-like buttons stay flat
    '#sdTut .tb .sk{box-shadow:none !important;border:0 !important;background:transparent !important;transform:none !important}',

    /* ---------- plates ---------- */
    '.card,#sheet,.toast,#sdTut,#sdInfo,#gbBub,#sdPerk{border:2px solid var(--pl-edge) !important;background:var(--panel);box-shadow:0 14px 36px rgba(0,0,0,.6),inset 0 1px 0 var(--pl-hi),inset 0 0 0 1px rgba(255,236,200,.04) !important}',
    '#sdTut::before{border-color:var(--pl-edge) !important;border-width:2px !important}',
    '#sheet{border-radius:18px;border-bottom-width:0 !important}',
    '#shHead{background:linear-gradient(180deg,rgba(255,236,200,.05),rgba(255,236,200,0))}',
    '.card h2,#treeHead h1{font-size:17px;font-weight:800;letter-spacing:.03em !important}',
    '.card p{font-size:16px;font-weight:500;line-height:1.35}.card p.dim{font-size:15px}',

    /* ---------- top HUD ---------- */
    '#waveLbl{font-size:13px !important;font-weight:800;color:rgba(255,240,210,.6);padding-left:0 !important}',
    '#waveNum{font-size:50px !important;font-weight:800 !important;letter-spacing:-.01em !important;margin-top:-2px !important;',
    'text-shadow:0 2px 0 rgba(0,0,0,.55),0 0 22px rgba(0,0,0,.6) !important}',
    '#waveNum.bump{animation:skWave .6s cubic-bezier(.3,1.6,.5,1)}@keyframes skWave{0%{transform:scale(1)}25%{transform:scale(1.32) translateY(2px);color:var(--rg)}100%{transform:scale(1)}}',
    '#sdhLbl{font-size:13px !important;font-weight:800;color:rgba(255,240,210,.55)}',
    '#sdhHp{font-size:22px !important;font-weight:800 !important}',
    '#sdhBars{padding:3px;border-radius:6px;background:#0b0a09;box-shadow:inset 0 1px 2px rgba(0,0,0,.8),0 1px 0 rgba(255,236,200,.07)}',
    '#sdhHpBar{height:7px;border-radius:3px}',
    '#hudR #scrapVal{height:32px !important;line-height:32px !important;padding:0 12px 0 10px !important;font-size:23px !important;font-weight:800;border-radius:9px;',
    'background:linear-gradient(180deg,#1c1913,#100e0b) !important;box-shadow:inset 0 0 0 1.5px #000,inset 0 1px 0 rgba(255,220,150,.12),0 2px 0 rgba(0,0,0,.4) !important;color:#ffd36a}',
    '#hudR #scrapVal::before{width:9px !important;height:9px !important;margin-right:8px !important;background:linear-gradient(135deg,#fff0b0,#ffc040 55%,#b56d0e) !important;opacity:1 !important}',
    '#hudR #scrapVal.gain{animation:skGain .32s cubic-bezier(.3,1.6,.5,1)}@keyframes skGain{0%{transform:scale(1)}35%{transform:scale(1.1);color:#fff3c4}100%{transform:scale(1)}}',
    '#hudR #scrapVal.spend{animation:skSpend .28s ease-out}@keyframes skSpend{0%{color:#fff;transform:translateY(2px)}100%{transform:none}}',
    '#hudR #spBox{height:26px !important;border-radius:8px;font-size:14px !important;font-weight:800;background:linear-gradient(180deg,#121a20,#0b1014) !important;box-shadow:inset 0 0 0 1.5px #000,inset 0 1px 0 rgba(143,216,255,.14) !important}',
    '#hudR #spVal{font-size:17px !important;font-weight:800}',
    '@media (max-width:360px){#hudR #scrapVal{font-size:19px !important;padding:0 8px 0 7px !important;height:28px !important;line-height:28px !important}#hudR #scrapVal::before{margin-right:5px !important}#waveNum{font-size:42px !important}#sdhHp{font-size:19px !important}}',
    '#hudR #gearBtn{width:38px !important;height:38px !important;min-height:38px !important;border-radius:11px !important;background:var(--key) !important;border:1.5px solid var(--pl-edge) !important;box-shadow:0 3px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.1) !important;color:var(--ww) !important}',
    '#hudR #gearBtn.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '#top #cmdLine{border:1.5px solid #000 !important;background:linear-gradient(180deg,#1f1c18,#141210) !important;box-shadow:inset 0 1px 0 rgba(255,236,200,.08),0 2px 0 rgba(0,0,0,.35) !important}',
    '#top #cmdLine .cgoal{font-size:14px !important;font-weight:800;text-transform:uppercase}',
    // boss bar: a real health bar, not a hairline
    '#boss{border:2px solid #000 !important;background:linear-gradient(180deg,#24201b,#16130f) !important;box-shadow:inset 0 1px 0 rgba(255,236,200,.08),0 3px 0 rgba(0,0,0,.4);padding:6px 10px 8px !important}',
    '#bossName{font-size:16px !important;font-weight:800 !important;text-transform:uppercase}#bossTag{font-size:15px !important;font-weight:800;color:var(--ww) !important}',
    '#bossTrack{height:8px !important;border-radius:3px !important;background:#0a0908 !important;box-shadow:inset 0 1px 2px #000}',
    '#bossFill{background:linear-gradient(180deg,#ffc165,#e0821e) !important;box-shadow:inset 0 1px 0 rgba(255,240,200,.5)}#boss.super #bossFill{background:linear-gradient(180deg,#ff6e84,#c21d3a) !important}',

    /* ---------- bottom dock: keys on a tray; the open tab stays pressed down ---------- */
    '#dock{border:2px solid var(--pl-edge) !important;background:linear-gradient(180deg,#262320,#151311) !important;box-shadow:0 10px 30px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,236,200,.08) !important;padding-bottom:9px !important}',
    '#tabBar .tab{border:1.5px solid var(--pl-edge) !important;background:var(--key) !important;color:var(--ww) !important;box-shadow:0 4px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.12) !important}',
    '#tabBar .tab .tl{font-weight:800;text-transform:uppercase}#tabBar .tab svg{stroke-width:2.2 !important}',
    '#tabBar .tab.prs{transform:translateY(3px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '#tabBar .tab.on{transform:translateY(3px);color:var(--rg) !important;background:linear-gradient(180deg,#24211d,#2e2a24) !important;',
    'box-shadow:0 1px 0 var(--k-lip),inset 0 2px 5px rgba(0,0,0,.6),inset 0 -2px 0 var(--rg) !important}#tabBar .tab.on .tl{color:var(--rg) !important}',
    '#tabBar .tab .dot{min-width:20px !important;height:20px !important;line-height:20px !important;border-radius:10px !important;font-size:14px !important;font-weight:800;border:1.5px solid #1a1206;box-shadow:0 2px 0 rgba(0,0,0,.4);top:-6px !important;right:-5px !important}',
    '#tabRes.locked{border:1.5px dashed rgba(255,240,200,.22) !important;background:transparent !important;box-shadow:none !important;transform:none !important;color:var(--wd) !important}',
    '#tabMid .side{border:1.5px solid var(--pl-edge) !important;background:var(--key) !important;color:var(--ww) !important;box-shadow:0 3px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.1) !important;border-radius:12px !important;font-weight:800}',
    '#tabMid .side.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '#tabMid .side.off,#tabMid #prestigeBtn.off{opacity:.5}',
    '#tabMid #speedBtn.fast{background:var(--goldfill) !important;color:var(--g-ink) !important;box-shadow:0 1px 0 var(--g-lip),inset 0 2px 4px rgba(120,60,0,.45) !important;transform:translateY(2px)}',
    '#tabMid #prestigeBtn.ready{background:var(--goldfill) !important;color:var(--g-ink) !important;box-shadow:0 3px 0 var(--g-lip),inset 0 1px 0 rgba(255,252,225,.7) !important}',
    '#tabMid #prestigeBtn .pv{font-weight:800}',

    /* ---------- upgrade rows: plates; the buy key is the loudest thing on them ---------- */
    '.ds{border:1.5px solid #0c0b09 !important;background:linear-gradient(180deg,#312d28,#23201c) !important;box-shadow:inset 0 1px 0 rgba(255,236,200,.08) !important;border-radius:13px !important}',
    '.ds.cur{background:linear-gradient(180deg,#3a342b,#28241e) !important;box-shadow:inset 4px 0 0 var(--rg),inset 0 1px 0 rgba(255,236,200,.1) !important}',
    '.ds .dart{border:1.5px solid #0c0b09 !important;background:radial-gradient(circle at 50% 40%,#3a332a,#17140f 75%) !important;box-shadow:inset 0 1px 0 rgba(255,236,200,.1)}',
    '.ds .nm{font-weight:800 !important;text-transform:uppercase}',
    '.ds .lvl{font-weight:800 !important;transform-origin:100% 70%}.ds .lvl u{font-weight:600 !important}',
    '.ds .lvl.bump{animation:skLv .4s cubic-bezier(.3,1.7,.5,1)}@keyframes skLv{0%{transform:scale(1)}30%{transform:scale(1.35);color:var(--rg)}100%{transform:scale(1)}}',
    '.ds .r2{font-size:16px}.ds .r2 em{font-weight:700 !important;font-size:14px}.ds .r2 b{font-weight:800 !important}',
    '.ds .ng{font-size:13px !important;font-weight:800 !important}',
    '.ds .lbar{height:6px !important;border-radius:3px !important;background:#0d0c0a !important;box-shadow:inset 0 1px 1px #000}',
    '.ds .lbar i{background:linear-gradient(180deg,#ffd666,#e8981e) !important}',
    // the buy key: recessed and quiet while you can't pay (its savings bar fills), raised gold the moment you can
    '.ds .buy{height:48px !important;min-height:48px !important;margin-bottom:4px;border:1.5px solid #0c0b09 !important;border-radius:11px !important;',
    'background:linear-gradient(180deg,#191714,#211e1a) !important;box-shadow:inset 0 2px 4px rgba(0,0,0,.65),0 1px 0 rgba(255,236,200,.06) !important;color:rgba(255,198,90,.6) !important}',
    '.ds .buy em{font-weight:800 !important}.ds .buy .bl{font-weight:800 !important}',
    '.ds .buy .mk{width:9px !important;height:9px !important}',
    '.ds .buy .sv{height:4px !important;bottom:5px !important;background:#0a0908 !important}.ds .buy .sv i{background:rgba(255,198,90,.55) !important}',
    '.ds .buy.can{background:var(--goldfill) !important;border-color:#3a2204 !important;color:var(--g-ink) !important;',
    'box-shadow:0 4px 0 var(--g-lip),0 6px 10px rgba(0,0,0,.35),inset 0 1.5px 0 rgba(255,252,225,.8),inset 0 -2px 0 rgba(160,90,10,.3) !important;transform:translateY(-2px)}',
    '.ds .buy.can.prs{transform:translateY(2px);box-shadow:0 0 0 var(--g-lip),0 1px 2px rgba(0,0,0,.3),inset 0 1.5px 0 rgba(255,252,225,.6) !important}',
    '.ds .buy.can.held{filter:brightness(1.08)}',
    // newly affordable: one glint across the key, so the eye goes to it (once, not a loop)
    '.ds .buy.can::before{content:"";position:absolute;top:0;bottom:0;left:-60%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,240,.75),transparent);transform:skewX(-18deg);pointer-events:none;animation:skGlint .7s ease-out .05s 1 both}',
    '@keyframes skGlint{from{left:-60%}to{left:130%}}',
    '.ds .buy.max{background:transparent !important;box-shadow:none !important;border:1.5px dashed rgba(255,240,200,.2) !important;color:var(--wd) !important;transform:none}',
    '.ds .buy.flash{animation:none}',
    '.ds .pop{font-size:22px !important;font-weight:800;color:#fff3c4 !important;text-shadow:0 2px 0 #5a3505,0 0 10px rgba(255,198,90,.8) !important}',
    '.ds .pop.need{font-size:15px !important;color:#ffb4a0 !important;text-shadow:0 2px 0 #300 !important}',
    '#shMul{border:1.5px solid var(--pl-edge) !important;background:var(--key) !important;color:var(--rg) !important;box-shadow:0 3px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.1) !important;font-size:18px !important}',
    '#shMul small{font-size:13px !important;font-weight:800}#shMul.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '#shX{border:1.5px solid var(--pl-edge) !important;background:var(--key) !important;box-shadow:0 3px 0 var(--k-lip) !important;color:var(--ww) !important}#shX.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '.ds.lock{border:1.5px dashed rgba(255,240,200,.18) !important;background:rgba(0,0,0,.2) !important;box-shadow:none !important;font-size:15px}',

    /* ---------- research tiles ---------- */
    '.gb{border:1.5px solid #0c0b09 !important;background:var(--key) !important;box-shadow:0 3px 0 var(--k-lip),inset 0 1px 0 rgba(255,240,210,.1) !important}',
    '.gb.prs{transform:translateY(2px);box-shadow:0 1px 0 var(--k-lip) !important}',
    '.gb .tn{font-size:13px !important;line-height:13px !important;font-weight:700 !important}',
    '.gb .ct{font-weight:800 !important;bottom:5px !important}.gb .lv{font-weight:800 !important}',
    '.gb.can{background:linear-gradient(180deg,#463c2c,#2e281f) !important;box-shadow:0 3px 0 var(--k-lip),inset 0 0 0 1.5px var(--rg),inset 0 1px 0 rgba(255,240,210,.18) !important}',
    '.gb.own{box-shadow:0 3px 0 var(--k-lip),inset 0 0 0 1.5px rgba(77,255,154,.55) !important}',
    '.gb.far,.gb.lock{box-shadow:none !important;background:rgba(0,0,0,.25) !important}',
    '#resPane .rs-when{font-size:15px !important;font-weight:800 !important}',

    /* ---------- EMP: a big round key with an underside ---------- */
    '#sdStrike{border:2px solid #061218 !important;box-shadow:0 4px 0 #04090c,0 8px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(180,240,255,.18) !important}',
    '#sdStrike.prs{transform:translateY(3px) !important;box-shadow:0 1px 0 #04090c,inset 0 1px 0 rgba(180,240,255,.12) !important}',
    '#sdStrike b{font-size:18px !important;font-weight:800 !important}#sdStrike i{font-size:15px !important;font-weight:800}',

    /* ---------- moments: banners, toasts, pills, Vega ---------- */
    '.banner .big{font-size:30px !important;font-weight:800 !important;text-transform:uppercase;letter-spacing:.01em !important;gap:14px !important;',
    'text-shadow:0 3px 0 rgba(0,0,0,.7),0 0 24px rgba(0,0,0,.6)}',
    '.banner .big::before,.banner .big::after{height:3px !important;width:34px !important;border-radius:2px;opacity:.8 !important}',
    '.banner .small{font-size:16px !important;font-weight:700;padding-left:0 !important;color:rgba(255,240,210,.75) !important;text-shadow:0 2px 0 rgba(0,0,0,.6)}',
    '.banner.gain .big{font-size:28px !important;color:#ffd36a !important}',
    '.banner{animation-name:skBanner !important}',
    '@keyframes skBanner{0%{opacity:0;transform:scale(1.5)}14%{opacity:1;transform:scale(.96)}22%{transform:scale(1)}78%{opacity:1;transform:scale(1)}100%{opacity:0;transform:translateY(-8px)}}',
    '.sdh-calm .banner{animation-name:sdhFade !important}',
    '.toast{font-size:16px !important;font-weight:800;border-radius:12px !important}',
    '#sdPerkPill{font-size:15px !important;font-weight:800 !important;border:1.5px solid #3a2204 !important;box-shadow:0 3px 0 var(--g-lip),inset 0 1px 0 rgba(255,252,225,.6) !important}',
    '#sdTut .who{font-size:13px !important;font-weight:800 !important}',
    '#sdTut .tx{font-size:18px !important;font-weight:600 !important;line-height:1.22 !important}',
    '#sdTut .ask,#sdTut .tap{font-size:14px !important;font-weight:800 !important}#sdTut .tb .sk{font-size:14px !important}',
    '#sdTut .tb button.go{font-size:16px !important}',
    '#sdTut .rv span{font-size:13px !important;font-weight:800}',
    '#settings .stat{font-size:16px !important}#settings .sdh-opt,#settings .sndOn{font-size:14px !important;font-weight:800}'
  ].join('');

  var st = document.createElement('style'); st.id = 'sdSkin'; st.textContent = css; document.head.appendChild(st);
  // the canvas uses the face too (hit numbers, labels): make sure it is loaded before the first one is drawn
  if (document.fonts && document.fonts.load) [600, 700, 800].forEach(function (w) { document.fonts.load(w + ' 16px ' + F).catch(function () {}); });

  /* ---------- the press: instant on touch, released on lift, cancel or a scroll taking over ---------- */
  var SEL = 'button,.gb,.ds .buy,.tab,.side', held = [];
  function release() { for (var i = 0; i < held.length; i++) held[i].classList.remove('prs'); held = []; }
  window.addEventListener('pointerdown', function (ev) {
    var t = ev.target && ev.target.closest && ev.target.closest(SEL);
    release();
    if (!t || t.disabled) return;
    t.classList.add('prs'); held.push(t);
  }, true);
  ['pointerup', 'pointercancel', 'blur', 'scroll'].forEach(function (k) { window.addEventListener(k, function () { if (held.length) setTimeout(release, 50); }, true); });
  // a touch that slides off the key lets it up (the way a real key feels)
  window.addEventListener('pointermove', function (ev) {
    if (!held.length) return; var r = held[0].getBoundingClientRect(), m = 14;
    if (ev.clientX < r.left - m || ev.clientX > r.right + m || ev.clientY < r.top - m || ev.clientY > r.bottom + m) release();
  }, true);

  window.SDSkin = { FONT: F, STACK: STACK };
})();
