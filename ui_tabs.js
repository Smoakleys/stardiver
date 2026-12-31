/* Stardiver: Planet Defense — the bottom tab bar and its panel. Owner: "a few different buttons on a bottom tab. Let's have
   upgrades on the left and research on the right", and for Upgrades: "This should pull up a panel that's easy to click out of.
   The panel shouldn't cover the whole screen it should leave some of the planet visible. Inside this panel it will be organized
   by defense. As you scroll to each defense the image/screen not inside the panel will center and move to that defense."
   - Tab bar: Upgrades (far left), the speed toggle and Prestige (middle), Research (far right). No pause control, ever: nothing
     here stops the game clock, the battle runs while the panel is open.
   - The panel (#sheet) is closed by default. A tab opens it as a sheet above the tab bar, at most 44% of the screen height and
     never more than 55% together with the tab bar, so the planet stays in view above it. It closes on a tap on the battle,
     the X, a swipe down (or tap) on its grab handle, the same tab again, and Escape.
   - Upgrades: one section per defense bought with scrap in the run (Mortar, Drone Station, Railgun, Flak, Tesla, Missile Pod,
     Beam Lance as they open, Defense), each about the panel's height with scroll snap: the defense's art, its name if it fits,
     level / cap, the one or two stats the next level changes (exact, "22 → 23"), the target choice once Target Orders is open,
     and one big buy button with the scrap cost (tap = one level, hold = keep buying; BUILD when not built yet). The next locked
     unlock is one short last section: a lock, its name and the wave that opens it. The section at the top is the current one: it
     is lit. While the panel is open the camera eases (0.5 s) so the whole planet sits centred in the visible part of the
     screen above it, with room for the fight (SDCamera.pinTo). A pinch or drag by the player takes over; closing the panel recenters unless the player moved the camera.
   - Research: the same panel, holding the permanent progression bought with SP (skill tree tiers, Mastery, Depot, Awards). SP is
     spent only between runs (sim rule: SP never raises the power of a run in progress, see longterm.js), so in a run every price
     shows with an "after this run" state, and the skill-tree screen (between runs) uses this same look and buys.
     Before Command Core 7 it shows a lock with 7.
   - The Command Core level and its goal sit in one compact line under the wave bar (#cmdLine).
   Text is never wider than its box: every label is sized by calculation (measure / fitPx below); a word that cannot fit is dropped.
   Exposes window.SDRail (also as window.SDArmory for the hooks in ui.js, ui_inrun.js, ui_enemies.js). */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim, W2 = window.SDWeapons2, E2 = window.SDEnemies2, LT = window.SDLong;
  function $(id) { return document.getElementById(id); }
  var dock = $('dock'), sheet = $('sheet'), shHead = $('shHead'), shX = $('shX'), listBox = $('upList'), upPane = $('upPane'), resPane = $('resPane'),
    tabUp = $('tabUp'), tabRes = $('tabRes'), topEl = $('top'), canvasEl = $('game');
  if (!D || !Sim || !dock || !sheet || !listBox || !resPane || !tabUp || !tabRes) return;
  var CMD = Sim.CMD;
  if (LT && LT.init) LT.init(D, Sim);

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function setText(e, t) { if (e._t !== t) { e._t = t; e.textContent = t; } }
  function setHtml(e, h) { if (e._h !== h) { e._h = h; e.innerHTML = h; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function U() { return window.SDUI || null; }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function fmt(n) { var u = U(); return u && u.fmt ? u.fmt(n) : String(Math.floor(n)); }
  function live() { var u = U(), s = u && u.state; return !!(u && s && u.screen === 'run' && !s.overrun && !s.ended); }
  function IR() { return window.SDInRunUI || null; }
  function cmdOn() { return !!(CMD && CMD.on()); }
  function has(meta, k) { return !Sim.cmdHas || Sim.cmdHas(meta, k); }

  /* ---------- text fitting (by calculation: there is no layout engine to ask in tests, and none is needed) ---------- */
  // conservative glyph widths in em for the UI font at weight 600
  function cw(c) {
    if (c >= '0' && c <= '9') return 0.62;
    if (c === '.' || c === ',' || c === ' ' || c === ':' || c === "'") return 0.32;
    if (c === 'M' || c === 'W' || c === '%') return 0.92;
    if (c === '→') return 1.0;
    if (c === 'I' || c === 'i' || c === 'l' || c === '/') return 0.36;
    if (c >= 'A' && c <= 'Z') return 0.74;
    if (c >= 'a' && c <= 'z') return 0.58;
    return 0.68;
  }
  // the face is Barlow Condensed (ui_skin.js): about 0.75 of these widths, so 0.82 stays on the safe side
  var FACE_W = 0.82, BIG = 1.35;
  function measure(text, px, ls) { text = String(text); var w = 0; for (var i = 0; i < text.length; i++) w += cw(text.charAt(i)) * FACE_W + (ls || 0); return w * px; }
  // the largest font size from max down to min (whole px) at which text fits room; 0 when even min does not fit
  function fitPx(text, room, max, min, ls, big) { if (big) max = Math.round(max * BIG); for (var p = max; p >= min; p--) if (measure(text, p, ls) <= room) return p; return 0; }
  // set a fitted text: the element carries its size and room so a test can check it; a text that cannot fit is not shown
  function fitText(e, text, room, max, min, ls, big) {
    var p = fitPx(text, room, max, min, ls, big), t = p ? text : '';
    setText(e, t);
    var fs = (p || min) + 'px'; if (e._fs !== fs) { e._fs = fs; e.style.fontSize = fs; }
    e.setAttribute('data-room', String(room)); e.setAttribute('data-ls', String(ls || 0));
    return !!p;
  }
  // a number shown exactly, without the trailing zeros of a fixed-decimal format ("10.00 /s" -> "10 /s", "1.50" -> "1.5")
  function trimNum(t) { return String(t).replace(/(\d)\.(\d*?)0+(?!\d)/g, function (m, a, b) { return b ? a + '.' + b : a; }); }

  /* ---------- sizes (px). The rail button is at least BTN_W wide; rooms are worked out from these ---------- */
  var BTN_W = 76, BTN_H = 72, ART = 34, PADX = 6, LV_MAX = 18, CT_MAX = 15, MARK = 13;
  var LV_BESIDE = BTN_W - 2 - (PADX + ART) - PADX - 2;   // level next to the art
  var LV_WIDE = BTN_W - 2 - 2 * PADX;                    // level over the dimmed art (long numbers)
  var CT_ROOM = BTN_W - 2 - 2 * PADX - MARK;             // cost beside its mark
  var BUB_W = 236, BUB_IN = BUB_W - 24 - 2, CHIP_IN = Math.floor((BUB_IN - 12) / 3) - 10;
  /* the panel (sheet): at most SH_VH of the screen height, and with the tab bar at most SH_MAXF of it, so the planet stays in view.
     Each defense section is the panel's scroll view less a peek of the next one; layout() works the px out from the screen. */
  var SH_VH = 0.44, SH_MAXF = 0.55, BAR_H = 76, HEAD_H = 40, PEEK = 28, GAP = 10, LOCK_H = 44, RH = 66, RGAP = 6, ICO = 48, BUYW = 108, BUYH = 50, SH_MAXW = 460, LPAD = 12, SPAD = 12, DART = 64, ROW_H = 30;
  var LY = { H: 844, W: 390, bar: BAR_H, h: 371, top: 397, view: 329, sec: 301, shw: 374, secIn: 322 };
  // a row's widths: the middle column (name + level, one stat, the level bar) and the buy button's inside
  function secRooms() { var mid = LY.secIn - ICO - BUYW - 20; return { mid: mid, name: mid, row: mid, chip: CHIP_IN, buy: BUYW - 2 - 16 }; }

  /* ---------- styles ---------- */
  var css = [
    // the dock: one lit tray (top edge catches the light); the tabs are raised keys on it, speed and prestige sit recessed
    '#dock{background:linear-gradient(180deg,rgba(46,42,37,.96),rgba(22,20,17,.97));border:1px solid rgba(255,198,90,.14);border-top-color:rgba(255,222,160,.3);',
    'border-radius:20px;padding:6px;display:flex;flex-direction:column;gap:6px;color:var(--ww);box-shadow:0 10px 30px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,240,200,.06)}',
    '#dock.collapsed{padding:6px}',
    '#handle{display:none !important}',
    // the panel: warm graphite and gold, a sheet over the lower part of the battle (the battle above it stays visible and live)
    '#shAlert{position:absolute;left:50%;top:0;transform:translateX(-50%);height:28px;max-width:200px;overflow:hidden;text-overflow:ellipsis;padding:0 12px;border-radius:15px;border:1px solid rgba(255,90,110,.8);background:rgba(60,8,16,.92);color:#ffd0d6;font-size:12px;font-weight:700;letter-spacing:.12em;white-space:nowrap;z-index:5;animation:shAl .6s ease-in-out infinite alternate;touch-action:manipulation}',
    '#shAlert::after{content:"";position:absolute;inset:-6px -6px 0}@keyframes shAl{to{box-shadow:0 0 16px rgba(255,60,80,.6)}}.sdh-calm #shAlert{animation:none}',
    '#sheet{position:absolute;left:calc(var(--sal) + 8px);right:calc(var(--sar) + 8px);max-width:' + SH_MAXW + 'px;margin:0 auto;',
    'bottom:' + BAR_H + 'px;height:' + Math.round(SH_VH * 100) + 'vh;max-height:' + Math.round(SH_MAXF * 100) + 'vh;display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;',
    'background:var(--panel);border:1px solid var(--edge);border-radius:20px;',
    'box-shadow:0 -12px 40px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,240,200,.08);color:var(--ww);transition:transform .22s var(--ease);will-change:transform}',
    '#sheet.drag{transition:none}',
    // the sheet, its two pages and the details bubble ease in and out in ui_motion.js; the bubble grows out of its notch
    '#gbBub{transform-origin:48px 100%}#gbBub.below{transform-origin:48px 0}',
    // presses: a quick, soft give under the finger
    '.ds .buy,#tabUp,#tabRes,#shMul,#shX,.gb{transition:transform .12s cubic-bezier(.2,.9,.25,1),border-color .2s,box-shadow .2s,background .2s,filter .2s}',
    '.ds .buy:active,#tabUp:active,#tabRes:active,#shMul:active,#shX:active{transform:scale(.95)}',
    '#shHead{flex:none;height:' + HEAD_H + 'px;position:relative;display:flex;align-items:center;justify-content:center;touch-action:none;cursor:grab}',
    '#shHead .grab{width:46px;height:5px;border-radius:3px;background:rgba(255,240,200,.34);pointer-events:none}',
    '#shX{position:absolute;right:6px;top:3px;width:34px;height:34px;min-height:34px;padding:0;border-radius:50%;border:1px solid rgba(255,240,200,.16);background:rgba(22,19,16,.6);',
    'color:var(--wd);display:flex;align-items:center;justify-content:center}#shX::after{content:"";position:absolute;inset:-6px}',
    '#shX::after{inset:-3px -6px -8px}#cmdLine{position:relative}#cmdLine::after{content:"";position:absolute;left:0;right:0;top:-15px;bottom:-11px}',
    '#shX svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}',
    '#shBody{flex:1;min-height:0;position:relative}',
    '#upList,#resPane{overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:none;padding:0 ' + LPAD + 'px}',
    '#upList::-webkit-scrollbar,#resPane::-webkit-scrollbar,.rs-rail::-webkit-scrollbar{display:none}',
    '#upList{padding-bottom:6px}#resPane{padding-bottom:12px}',
    // one defense row (AdVenture Capitalist style: slim rows, several on screen at once, the buy button on the right)
    '.ds{position:relative;box-sizing:border-box;height:' + RH + 'px;margin:0 0 ' + RGAP + 'px;padding:0 7px 0 7px;border-radius:14px;border:1px solid rgba(255,240,200,.1);',
    'background:linear-gradient(180deg,#38342f,#26231f);display:flex;align-items:center;gap:10px;overflow:hidden;',
    'transition:border-color .2s,box-shadow .2s,background .2s;font-variant-numeric:tabular-nums}',
    '.ds.cur{border-color:rgba(255,198,90,.62);background:linear-gradient(180deg,#423b32,#2b2722);box-shadow:inset 3px 0 0 var(--rg),0 0 14px rgba(255,198,90,.1)}',
    '.ds.new .dart::after{content:"";position:absolute;right:-2px;top:-2px;width:9px;height:9px;border-radius:50%;background:var(--em);box-shadow:0 0 6px var(--em)}',
    '.ds .dart{position:relative;flex:none;width:' + ICO + 'px;height:' + ICO + 'px;border-radius:12px;border:1px solid rgba(255,198,90,.2);',
    'background:radial-gradient(circle at 50% 45%,rgba(255,198,90,.2),rgba(255,198,90,.02) 72%),#1d1a17;color:var(--rg);cursor:pointer}',
    '.ds .dart i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background-size:800% 400%;background-repeat:no-repeat;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}',
    '.ds .dart svg{position:absolute;inset:8px;width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.ds .dn{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:3px;cursor:pointer}',
    '.ds .l1{display:flex;align-items:baseline;justify-content:space-between;gap:6px;height:18px}',
    '.ds .nm{font-weight:700;letter-spacing:.1em;white-space:nowrap;line-height:18px;color:var(--ww)}',
    '.ds .lvl{font-weight:600;white-space:nowrap;line-height:18px;color:var(--ww)}.ds .lvl u{text-decoration:none;color:var(--wd);font-weight:400}',
    '.ds .lvl svg{width:16px;height:16px;vertical-align:-3px;fill:none;stroke:var(--rg);stroke-width:2.2;stroke-linecap:round}',
    '.ds .lb{display:flex;align-items:center;gap:7px;flex:none;height:11px}.ds .lb.hidden{display:none}',
    '.ds .lbar{display:block;flex:1;min-width:0;height:4px;border-radius:2px;background:rgba(255,240,200,.12);overflow:hidden}.ds .lbar i{display:block;height:100%;background:var(--rg);transform-origin:left center;transition:transform .45s cubic-bezier(.22,.8,.24,1)}',
    // next gun: the bar fills toward the level that adds another one of this defense (AdVenture Capitalist style milestones)
    '.ds .ng{flex:none;font-size:10px;font-weight:700;letter-spacing:.1em;line-height:11px;color:var(--rg);white-space:nowrap}.ds .ng:empty{display:none}',
    '.ds.gotgun{animation:dsGun 1.1s cubic-bezier(.22,.8,.24,1)}@keyframes dsGun{0%{box-shadow:inset 0 0 0 2px var(--rg),0 0 24px rgba(255,198,90,.55)}100%{box-shadow:inset 0 0 0 0 rgba(255,198,90,0),0 0 0 rgba(255,198,90,0)}}',
    '.ds .st{display:flex;flex-direction:column;flex:none;height:16px;overflow:hidden}',
    '.ds .r2{display:flex;justify-content:space-between;align-items:baseline;gap:6px;height:16px;line-height:16px}',
    '.ds .r2 em{font-style:normal;font-weight:600;letter-spacing:.12em;color:var(--wd);white-space:nowrap}.ds .r2 b{font-weight:600;white-space:nowrap}',
    '.ds .r2 s{text-decoration:none;color:var(--wd);font-weight:400}.ds .r2 g{color:var(--rg)}',
    '.ds .tg{display:none}',
    '.ds .buy{flex:none;width:' + BUYW + 'px;height:' + BUYH + 'px;min-height:' + BUYH + 'px;padding:0 8px;border-radius:12px;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;',
    'border:1px solid rgba(255,198,90,.35);background:linear-gradient(180deg,rgba(255,198,90,.14),rgba(255,198,90,.04));color:var(--rg);touch-action:pan-y;',
    '-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;font-variant-numeric:tabular-nums}',
    '.ds .buy svg{flex:none;width:15px;height:15px;margin-right:5px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}',
    '.ds .buy .bl{flex:none;font-weight:700;letter-spacing:.1em;margin-right:6px;color:var(--ww);white-space:nowrap}',
    '.ds .buy .mk{flex:none;display:inline-block;width:7px;height:7px;margin-right:6px;background:currentColor;transform:rotate(45deg)}',
    '.ds .buy em{font-style:normal;font-weight:700;white-space:nowrap}',
    '.ds .buy .sv{position:absolute;left:8px;right:8px;bottom:4px;height:3px;border-radius:2px;background:rgba(255,198,90,.14);overflow:hidden;opacity:0;transition:opacity .2s}',
    '.ds .buy .sv i{display:block;height:100%;background:rgba(255,198,90,.7);transform-origin:left center}',
    '.ds .buy.can{border-color:var(--rg);background:var(--goldfill);color:#1d1710;box-shadow:0 0 14px rgba(255,198,90,.3),inset 0 1px 0 rgba(255,250,230,.6)}',
    '.ds .buy.can .bl{color:#1d1710}.ds .buy.can .mk{background:#1d1710}',
    '.ds .buy.poor{color:rgba(255,198,90,.55)}.ds .buy.poor .sv{opacity:1}',
    '.ds .buy.max{border-style:dashed;border-color:rgba(255,240,200,.2);background:transparent;color:var(--wd)}.ds .buy.max .mk,.ds .buy.max svg{display:none}',
    '.ds .buy.held{filter:brightness(1.12)}',
    '.ds .buy.flash{animation:gbFlash .6s ease-out}.ds .buy.shake{animation:shake .25s}.ds .pop.need{color:#ffb4a0;white-space:nowrap;font-size:12px !important}',
    '.ds .pop{position:absolute;right:' + Math.round(BUYW / 2) + 'px;top:8px;transform:translateX(50%);font-weight:800;font-size:15px;color:var(--ww);text-shadow:0 0 8px rgba(255,198,90,.9);pointer-events:none;animation:dsPop .7s ease-out forwards}',
    '@keyframes dsPop{0%{opacity:0;transform:translate(50%,8px) scale(.7)}20%{opacity:1;transform:translate(50%,0) scale(1.15)}100%{opacity:0;transform:translate(50%,-18px) scale(1)}}',
    '.ds.lock{justify-content:center;gap:10px;height:' + LOCK_H + 'px;border-style:dashed;border-color:rgba(255,240,200,.22);background:transparent;color:var(--wd)}',
    '.ds.lock svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.ds.lock b{font-weight:700;letter-spacing:.08em;color:var(--ww)}.ds.lock .lw{font-weight:700;letter-spacing:.1em}',
    '.ds-pad{height:4px}',
    // buy amount (×1 / ×10 / MAX), top left of the panel
    '#shMul{position:absolute;left:8px;top:4px;height:32px;min-height:32px;min-width:58px;padding:0 10px;border-radius:10px;border:1px solid rgba(255,198,90,.5);',
    'background:rgba(255,198,90,.1);color:var(--rg);font-weight:800;font-size:14px;letter-spacing:.06em;display:flex;align-items:center;justify-content:center;gap:4px;touch-action:manipulation}',
    '#shMul small{font-size:10px;font-weight:600;letter-spacing:.12em;color:var(--wd)}#shMul::after{content:"";position:absolute;inset:-6px}',
    '.sdh-calm .ds .buy.flash,.sdh-calm .ds .buy.shake,.sdh-calm #sheet,.sdh-calm .ds .pop{animation:none !important}',
    '.sdh-calm .ds .pop{display:none}',
    // the picture button (rail, research, tree screen)
    '.gb{flex:1 0 ' + BTN_W + 'px;min-width:' + BTN_W + 'px;height:' + BTN_H + 'px;min-height:' + BTN_H + 'px;padding:0;position:relative;overflow:hidden;border-radius:13px;',
    'border:1px solid rgba(255,240,200,.14);background:var(--key);color:var(--ww);touch-action:pan-x;font-variant-numeric:tabular-nums;text-align:left;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}',
    '.gb:active{background:linear-gradient(180deg,#3d372f,#28241f)}',
    '.gb .art{position:absolute;left:' + PADX + 'px;top:5px;width:' + ART + 'px;height:' + ART + 'px;display:block;pointer-events:none}',
    '.gb .art i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background-size:800% 400%;background-repeat:no-repeat;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}',
    '.gb .art svg{position:absolute;inset:3px;width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.gb .lv{position:absolute;right:' + PADX + 'px;top:6px;height:22px;line-height:22px;font-weight:600;white-space:nowrap;text-align:right;pointer-events:none}',
    '.gb .lv svg{width:20px;height:20px;margin-top:2px;stroke-width:2.2;color:var(--rg);fill:none;stroke:currentColor;stroke-linecap:round}',
    '.gb.wide .art{opacity:.35}',
    '.gb .tn{position:absolute;left:' + PADX + 'px;right:' + PADX + 'px;top:6px;font-size:11px;line-height:12.5px;font-weight:600;color:var(--ww);white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;pointer-events:none;hyphens:auto}',
    '.gb .tn~.lv{display:none}.gb:has(.tn) .art{display:none}.gb.far .tn{color:var(--wd)}.gb.own .tn{color:var(--em)}',
    '.gb .ct{position:absolute;left:' + PADX + 'px;right:' + PADX + 'px;bottom:7px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:600;color:var(--rg);white-space:nowrap;pointer-events:none}',
    '.gb .ct .mk{flex:none;display:inline-block;width:7px;height:7px;margin-right:6px;background:var(--rg);transform:rotate(45deg)}',
    '.gb .ct.spc{color:var(--sp)}.gb .ct.spc .mk{background:var(--sp)}.gb .ct em,.rs-sp em,#tabBar .dot,#tabBar .lk7{font-style:normal}',
    '.gb .ct .mk.sp{transform:none;width:8px;height:9px;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}',
    '.gb .ct svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.gb .sv{position:absolute;left:8px;right:8px;bottom:3px;height:3px;border-radius:2px;background:rgba(255,198,90,.16);overflow:hidden;opacity:0;transition:opacity .2s}',
    '.gb .sv i{display:block;height:100%;background:rgba(255,198,90,.7);transform-origin:left center}',
    '.gb.can{border-color:rgba(255,198,90,.75);box-shadow:0 0 14px rgba(255,198,90,.22),inset 0 0 14px rgba(255,198,90,.08)}',
    '.gb.poor .ct{color:rgba(255,198,90,.5)}.gb.poor .ct .mk{background:rgba(255,198,90,.5)}.gb.poor .art{opacity:.6}.gb.poor .lv{color:var(--wd)}.gb.poor .sv{opacity:1}',
    '.gb.max .ct{color:var(--wd);letter-spacing:.12em}.gb.max .ct .mk{display:none}',
    '.gb.new::after{content:"";position:absolute;right:5px;top:5px;width:6px;height:6px;border-radius:50%;background:var(--em);box-shadow:0 0 6px var(--em)}',
    '.gb.new .lv{right:14px}',
    '.gb.lock{border-style:dashed;border-color:rgba(255,240,200,.22);background:transparent;color:var(--wd)}',
    '.gb.lock .lk{position:absolute;left:0;right:0;top:12px;display:flex;justify-content:center;pointer-events:none}.gb.lock .lk svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.gb.lock .ct{color:var(--wd)}',
    '.gb.held{background:linear-gradient(180deg,#4a4033,#2c261e);border-color:var(--rg)}',
    '.gb.flash{animation:gbFlash .6s ease-out}@keyframes gbFlash{0%{box-shadow:0 0 0 2px var(--rg),0 0 22px rgba(255,198,90,.7)}}',
    '.gb.shake{animation:shake .25s}',
    // research states: owned (emerald tick), the next one, later ones, after this run
    '.gb.own{border-color:rgba(77,255,154,.4)}.gb.own .ct{color:var(--em)}.gb.own .art{color:var(--em)}',
    '.gb.far{opacity:.55}.gb.far .ct{color:var(--wd)}.gb.far .ct .mk{background:var(--wd)}',
    '.gb.later .ct{color:rgba(143,216,255,.62)}.gb.later .ct .mk{background:rgba(143,216,255,.62)}.gb.later.go{border-color:rgba(255,198,90,.4)}',
    '.gb .art.gl{color:var(--rg)}.gb.far .art.gl,.gb.later .art.gl{color:var(--wd)}',
    // tab bar
    '#tabBar{display:flex;align-items:center;gap:8px;height:50px}',
    '#tabBar .tab{flex:none;width:92px;height:50px;min-height:50px;padding:0;border-radius:14px;border:1px solid rgba(255,240,200,.08);',
    'background:linear-gradient(180deg,rgba(255,240,200,.09),rgba(255,240,200,.025));box-shadow:inset 0 1px 0 rgba(255,240,200,.08),0 2px 4px rgba(0,0,0,.3);',
    'color:var(--wd);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;position:relative}',
    '#tabBar .tab svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}',
    '#tabBar .tab .tl{font-weight:600;white-space:nowrap;line-height:1}',
    '#tabBar .tab.on{border-color:rgba(255,198,90,.75);background:linear-gradient(180deg,rgba(255,198,90,.24),rgba(255,198,90,.07));color:var(--rg);box-shadow:0 0 16px rgba(255,198,90,.16),inset 0 1px 0 rgba(255,230,170,.22)}#tabBar .tab.on .tl{color:var(--ww)}',
    '#tabBar .tab .dot{position:absolute;right:6px;top:5px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--rg);color:#1a1612;font-size:11px;font-weight:700;line-height:16px;text-align:center;opacity:0;transform:scale(.5);transition:opacity .18s,transform .22s cubic-bezier(.3,1.5,.5,1)}',
    '#tabBar .tab .dot.on{opacity:1;transform:none}',
    '#tabBar .tab .lk7{position:absolute;right:8px;top:6px;font-size:12px;font-weight:700;color:var(--ww)}',
    '#tabRes.locked{border-style:dashed;border-color:rgba(255,240,200,.2);background:transparent;box-shadow:none}',
    '#tabMid{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:8px}',
    '#tabMid .side{flex:none;width:50px;height:44px;min-height:44px;border-radius:22px;border:1px solid rgba(255,240,200,.07);background:rgba(0,0,0,.32);box-shadow:inset 0 1px 3px rgba(0,0,0,.55);color:var(--wd)}',
    '#tabMid .side::after{left:-4px;right:-4px;top:-4px;bottom:-4px}',
    '#tabMid #speedBtn{font-size:14px}#tabMid #speedBtn.fast{color:#1a1612;background:var(--rg);border-color:var(--rg);box-shadow:0 0 12px rgba(255,198,90,.25)}',
    '#tabMid #prestigeBtn{width:72px;flex-direction:row;gap:4px}#tabMid #prestigeBtn .pv{font-size:12px;white-space:nowrap}',
    '@media (max-width:350px){#tabBar .tab{width:78px}#tabMid .side{width:44px}#tabMid #prestigeBtn{width:58px}}',
    '#tabMid #prestigeBtn.ready{color:var(--rg);border-color:rgba(255,198,90,.6);background:rgba(255,198,90,.1);box-shadow:0 0 12px rgba(255,198,90,.2)}',
    '@media (max-width:350px){#tabBar .tab{width:80px}#tabMid{gap:6px}#tabMid .side{width:42px}#tabMid #prestigeBtn{width:58px}}',
    // research sheet
    '#resPane{display:flex;flex-direction:column;gap:6px}',
    '#resPane .rs-grid{display:grid;grid-template-columns:repeat(4,minmax(' + BTN_W + 'px,1fr));gap:8px}#resPane .rs-grid .gb{min-width:0;width:100%}',
    '#resPane .rs-when{height:16px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:11px;font-weight:600;letter-spacing:.14em;color:rgba(255,198,90,.8);white-space:nowrap}',
    '#resPane .rs-when svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.rs-top{display:flex;align-items:center;gap:6px;height:40px}',
    '.rs-sec{flex:none;width:44px;height:40px;min-height:40px;padding:0;border-radius:11px;border:1px solid rgba(255,240,200,.14);background:var(--key);color:var(--wd);position:relative;overflow:hidden}',
    '.rs-sec .art{position:absolute;left:5px;top:3px;width:32px;height:32px}.rs-sec .art i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background-size:800% 400%;background-repeat:no-repeat}',
    '.rs-sec .art svg{position:absolute;inset:5px;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.rs-sec.on{border-color:rgba(255,198,90,.75);background:linear-gradient(180deg,rgba(255,198,90,.2),rgba(255,198,90,.06));color:var(--rg)}',
    '.rs-sec.lock{border-style:dashed;background:transparent}.rs-sec .n{position:absolute;right:4px;bottom:2px;font-size:11px;font-weight:700;color:var(--ww)}',
    '.rs-sp{flex:1;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:6px;font-weight:600;color:var(--sp);white-space:nowrap;font-variant-numeric:tabular-nums}',
    '.rs-sp .mk{flex:none;display:inline-block;width:9px;height:10px;background:var(--sp);clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}',
    '.rs-rail{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;touch-action:pan-x;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}',
    '.rs-lock{display:flex;justify-content:center}.rs-lock .gb{flex:none}',
    // the tree screen uses the same research look (a grid instead of a rail)
    '#tree #tabs,#tree #sdlRow,#tree #treeBody{display:none !important}',
    '#tree{background:linear-gradient(112deg,rgba(6,7,10,.28) 45%,rgba(6,7,10,.86) 92%),url(assets/planet_base.png) 50% calc(100% + 62vw)/min(128vw,620px) no-repeat,url(assets/stars_near.png) center/512px,url(assets/bg_space.jpg) center/cover #0b0a09}#treeFoot{background:linear-gradient(180deg,rgba(22,19,16,.9),rgba(22,19,16,.97));border-top-color:rgba(255,198,90,.16)}#treeHead{border-bottom-color:rgba(255,198,90,.16)}',
    '#rsTree{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;',
    'padding:12px calc(var(--sar) + 14px) 18px calc(var(--sal) + 14px);color:var(--ww)}',
    // the header already shows the balance, so the tabs take the whole row
    '#rsTree .rs-top{margin-bottom:10px;height:46px}#rsTree .rs-sp{display:none}#rsTree .rs-secs{flex:1}#rsTree .rs-sec{flex:1;width:auto;height:46px}#rsTree .rs-sec .art{left:50%;top:5px;margin-left:-16px}',
    '#rsTree .rs-grid{display:grid;grid-template-columns:repeat(4,minmax(' + BTN_W + 'px,1fr));gap:8px}#rsTree .rs-grid .gb{min-width:0;width:100%}',
    // locked nodes stay solid there, so stars do not shine through them
    '#rsTree .gb.far{opacity:1;background:#171512}#rsTree .gb.far>*{opacity:.68}',
    // details bubble (shared)
    '#gbBub{position:absolute;z-index:25;width:' + BUB_W + 'px;padding:12px;border-radius:16px;background:rgba(22,19,16,.95);border:1px solid rgba(255,198,90,.5);',
    'box-shadow:0 14px 34px rgba(0,0,0,.55);color:#fff0c8;font-variant-numeric:tabular-nums;pointer-events:auto}',
    '#gbBub .r1{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}',
    '#gbBub .r1 b{font-weight:600;letter-spacing:.14em;white-space:nowrap}#gbBub .r1 span{font-weight:600;white-space:nowrap}#gbBub .r1 u{text-decoration:none;color:var(--wd);font-weight:400}',
    '#gbBub .lvbar{display:block;height:4px;border-radius:2px;background:rgba(255,240,200,.14);overflow:hidden}#gbBub .lvbar i{display:block;height:100%;background:#fff0c8}',
    '#gbBub .r2{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:10px 0 0}',
    '#gbBub .r2 em{font-style:normal;font-weight:600;letter-spacing:.14em;color:var(--wd);white-space:nowrap}#gbBub .r2 b{font-weight:600;white-space:nowrap}',
    '#gbBub .r2 s{text-decoration:none;color:var(--wd);font-weight:400}#gbBub .r2 g{color:var(--em)}',
    '#gbBub .tx{margin-top:8px;font-size:12px;line-height:1.35;color:var(--wd)}',
    '#gbBub .tsel{display:flex;gap:6px;margin-top:10px}',
    '#gbBub .tsel button{flex:1;min-width:0;height:46px;min-height:46px;padding:0 4px;border-radius:10px;border:1px solid rgba(255,240,200,.16);background:transparent;',
    'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--wd)}',
    '#gbBub .tsel button svg{width:24px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}',
    '#gbBub .tsel button em{font-style:normal;font-size:11px;font-weight:600;letter-spacing:.08em}',
    '#gbBub .tsel button.on{border-color:var(--rg);background:rgba(255,198,90,.14);color:var(--rg)}',
    '#gbBub .tsel.opt button{height:auto;min-height:46px;padding:6px 6px}#gbBub .tsel.opt button em{font-size:12px;letter-spacing:.02em;line-height:1.25;text-align:center;white-space:normal}',
    '#gbBub .tsel button.off{opacity:.55}',
    '#gbBub .tsel.opt{border:0;background:none;padding:0;min-height:0}@media (max-width:350px){#rsTree .rs-grid,#resPane .rs-grid{grid-template-columns:repeat(4,1fr) !important}}',
    '#gbBub .rsbuy{width:100%;height:48px;min-height:48px;margin-top:12px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:16px;font-weight:700;letter-spacing:.06em;',
    'border:1px solid rgba(255,198,90,.35);background:rgba(255,198,90,.06);color:rgba(255,198,90,.55)}#gbBub .rsbuy .mk{width:9px;height:10px;background:currentColor;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}',
    '#gbBub .rsbuy.can{border-color:var(--rg);background:var(--goldfill);color:#1d1710}',
    '#gbBub .when{margin-top:10px;display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;letter-spacing:.14em;color:rgba(255,198,90,.85);white-space:nowrap}',
    '#gbBub .when svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '#gbBub .notch{position:absolute;bottom:-7px;width:12px;height:12px;transform:rotate(45deg);background:rgba(22,19,16,.95);border-right:1px solid rgba(255,198,90,.5);border-bottom:1px solid rgba(255,198,90,.5)}',
    '#gbBub.below .notch{bottom:auto;top:-7px;border:0;border-left:1px solid rgba(255,198,90,.5);border-top:1px solid rgba(255,198,90,.5)}',
    // Command Core line under the wave bar
    '#cmdLine{display:flex;align-items:center;gap:8px;height:22px;margin:6px 0 4px;pointer-events:auto;cursor:pointer;color:#fff0c8}',
    '#cmdLine .hex{position:relative;width:22px;height:22px;flex:none}#cmdLine .hex svg{position:absolute;inset:0;width:22px;height:22px;fill:#ffc65a}',
    '#cmdLine .hex b{position:absolute;inset:0;text-align:center;line-height:22px;font-weight:700;color:#1a1612}',
    '#cmdLine .hex{display:none}',   // one number (owner 2026-12-16): the wave IS the level, so the line only shows the next unlock
    '#cmdLine .cbar{flex:1;height:4px;border-radius:2px;background:rgba(255,198,90,.18);overflow:hidden}#cmdLine .cbar i{display:block;height:100%;background:#ffc65a;transform-origin:left center}',
    '#cmdLine .cgoal{font-size:11px;font-weight:600;letter-spacing:.1em;white-space:nowrap;font-variant-numeric:tabular-nums}',
    '#cmdLine.foe .cgoal{color:#ff8a9b}',
    '#cmdLine .crew{position:relative;width:22px;height:22px;flex:none;border-radius:50%;border:1px dashed rgba(255,198,90,.6);color:#ffc65a;overflow:hidden}',
    '#cmdLine .crew i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background-size:800% 400%;background-repeat:no-repeat}',
    '#cmdLine .crew svg{position:absolute;inset:3px;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '#cmdLine.lvup .crew{animation:cmdUp 1.2s ease-out 2}@keyframes cmdUp{50%{filter:drop-shadow(0 0 8px rgba(255,198,90,.95))}}',
    '.sdh-calm .gb.shake,.sdh-calm .gb.flash,.sdh-calm #cmdLine.lvup .crew{animation:none !important}'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- art and glyphs ---------- */
  var SPR = {   // sprite sheets: 8 x 4 facing frames; frame 28 (col 4, row 3) faces up-right
    mortar: ['assets/head_mortar.png', '57.1429% 100%', 46], railgun: ['assets/head_rail.png', '57.1429% 100%', 46],
    station: ['assets/station.png', '0% 0%', 38], flak: ['assets/head_flak.png', '57.1429% 100%', 46], tesla: ['assets/head_tesla.png', '57.1429% 100%', 46],
    missile: ['assets/head_missile.png', '57.1429% 100%', 46], lance: ['assets/head_lance.png', '57.1429% 100%', 46]
  };
  var G = {
    defense: '<path d="M14 3l9 3.5v7c0 5.5-4 9.2-9 11-5-1.8-9-5.5-9-11v-7z" stroke="#4dff9a"/><path d="M10 14h8M14 10v8" stroke="#4dff9a"/>',
    lock: '<rect x="5" y="10.5" width="12" height="9" rx="2"/><path d="M7.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    star: '<path d="M14 3.5l3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7L3.9 10.9l7-1z"/>',
    crate: '<path d="M4 9l10-5 10 5v10l-10 5-10-5z"/><path d="M4 9l10 5 10-5M14 14v10"/>',
    trophy: '<path d="M9 4h10v6a5 5 0 0 1-10 0z"/><path d="M9 6H5.5a3 3 0 0 0 3.5 4M19 6h3.5a3 3 0 0 1-3.5 4M14 15v4M10 23h8M11 19h6"/>',
    node1: '<circle cx="14" cy="14" r="6.5"/>', node1f: '<circle cx="14" cy="14" r="6.5" fill="currentColor"/>',
    node2a: '<circle cx="8.5" cy="14" r="5" fill="currentColor"/><circle cx="19.5" cy="14" r="5"/>', node2b: '<circle cx="8.5" cy="14" r="5"/><circle cx="19.5" cy="14" r="5" fill="currentColor"/>',
    supply: '<path d="M4 9l10-5 10 5v10l-10 5-10-5z"/><path d="M4 9l10 5 10-5M14 14v10"/>', deploy: '<circle cx="14" cy="15" r="8"/><path d="M14 15V10M11 3h6M14 3v4"/>',
    overdrive: '<path d="M5 8l7 6-7 6M14 8l7 6-7 6"/>', briefing: '<rect x="6" y="5" width="16" height="19" rx="2"/><path d="M10 11h8M10 15h8M10 19h5"/>',
    readout: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3"/>'
  };
  // 16 px glyphs (tabs, cost row, Command line)
  var I16 = {
    up: '<path d="M10 16V4M5 9l5-5 5 5"/><path d="M4 18h12"/>',
    res: '<path d="M7.5 2.5h5M8.5 2.5v5L4 15.5a1.3 1.3 0 0 0 1.1 2h9.8a1.3 1.3 0 0 0 1.1-2L11.5 7.5v-5"/><path d="M6.5 12h7"/>',
    lock: '<rect x="4.5" y="9" width="11" height="8" rx="1.8"/><path d="M6.8 9V6.8a3.2 3.2 0 0 1 6.4 0V9"/>',
    plus: '<path d="M8 3v10M3 8h10"/>', tick: '<path d="M3.5 8.5l3 3 6-7"/>',
    info: '<path d="M5 4.2v.1M5 6.5v4"/>',
    flag: '<path d="M3 14V2.5M3 3h8l-2 3 2 3H3"/>',
    strike: '<circle cx="8" cy="8" r="2"/><path d="M3.8 3.8a6 6 0 0 0 0 8.4M12.2 3.8a6 6 0 0 1 0 8.4"/>', pref: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/>',
    focus: '<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="1.5"/>', perks: '<path d="M8 2l1.7 3.6 4 .5-2.9 2.7.7 3.9L8 10.8l-3.5 1.9.7-3.9L2.3 6.1l4-.5z"/>',
    tree: '<path d="M6 2.5h4M6.8 2.5v4L3.5 13a1 1 0 0 0 .9 1.5h7.2a1 1 0 0 0 .9-1.5L9.2 6.5v-4"/>',
    defense: '<path d="M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"/>', stats: '<path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5"/>',
    readout: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
    depot: '<path d="M2.5 5L8 2.5 13.5 5v6L8 13.5 2.5 11z"/><path d="M2.5 5L8 7.5 13.5 5M8 7.5v6"/>',
    awards: '<path d="M5 2.5h6v3.5a3 3 0 0 1-6 0z"/><path d="M8 9v3M5.5 13.5h5"/>', warp: '<path d="M3 4l5 4-5 4M8 4l5 4-5 4"/>'
  };
  function svg16(k, vb) { return '<svg viewBox="0 0 ' + (vb || 16) + ' ' + (vb || 16) + '">' + (I16[k] || '') + '</svg>'; }
  function sprite(k, box) { var a = SPR[k]; if (!a) return ''; var sz = Math.round(a[2] * box / ART);
    return '<i style="width:' + sz + 'px;height:' + sz + 'px;background-image:url(' + a[0] + ');background-position:' + a[1] + '"></i>'; }
  function artHtml(k, glyph) {
    if (SPR[k]) return '<span class="art">' + sprite(k, ART) + '</span>';
    return '<span class="art gl"><svg viewBox="0 0 28 28">' + (G[glyph || k] || G.star) + '</svg></span>';
  }
  var TGT = {
    closest: ['NEAR', '<path d="M2 1a10 10 0 0 1 0 14"/><circle cx="10" cy="8" r="2.4" fill="currentColor"/><path d="M15 8h7" stroke-dasharray="1.5 2.5" opacity=".5"/>'],
    furthest: ['FAR', '<path d="M2 1a10 10 0 0 1 0 14"/><path d="M8 8h8" stroke-dasharray="1.5 2.5" opacity=".5"/><circle cx="20" cy="8" r="2.4" fill="currentColor"/>'],
    largest: ['BIG', '<path d="M2 1a10 10 0 0 1 0 14"/><circle cx="15" cy="8" r="5.6" fill="currentColor"/>']
  };

  /* ---------- what is on the rail (helpers kept from the Armory) ---------- */
  var BASE = ['mortar', 'station', 'railgun'], ALLW = BASE.concat(W2 ? W2.LIST.filter(function (w) { return D.weapons2 && D.weapons2[w]; }) : []);
  var SHORT = { mortar: 'MORTAR', station: 'DRONES', railgun: 'RAILGUN', flak: 'FLAK', tesla: 'TESLA', missile: 'MISSILE', lance: 'LANCE', defense: 'DEFENSE' };
  function title(k) {
    if (k === 'defense') return 'Defense';
    if (k === 'mortar2') return '2nd Mortar';
    var W = D.weapons[k] || (D.weapons2 && D.weapons2[k]);
    return (CMD && CMD.info(k).name) || (W && (W.title || W.name)) || k;
  }
  function defOn() { return !!(E2 && E2.defOpen && D.enemies2 && D.enemies2.on !== false && D.enemies2.def); }
  function wOpen(s, k) {
    if (!Sim.unlocked(s, k)) return false;
    if (W2 && W2.isW2 && W2.isW2(k)) return !!W2.unlocked(s.meta, k);
    return true;
  }
  function items(s) {
    var out = [];
    if (!s || !s.levels) return out;
    for (var i = 0; i < ALLW.length; i++) if (wOpen(s, ALLW[i])) out.push(ALLW[i]);
    // Defense keeps one place (third, where it opens), and each new gun joins at the end: rows never move down under the
    // thumb (2026-12-25 review: five testers pressed where Defense had been and bought the gun inserted above it)
    if (defOn() && E2.defOpen(s)) out.splice(Math.min(2, out.length), 0, 'defense');
    // the second Mortar (bought once, sim.js buySecond): opens with Defense once wave 1 is cleared (both rows arrive together),
    // right under the Mortar, where later rows never push it. Bought, it stays (BUILT) until the panel closes: a row never
    // vanishes under the finger
    var m2 = false;
    if (Sim.canSecond && Sim.canSecond(s) && (s.highestCleared || 0) >= 1) { m2 = true; m2Shown = true; }
    else if (m2Shown && tab === 'up' && Sim.built(s, 'mortar2')) m2 = true;
    else m2Shown = false;
    if (m2) out.splice(out.indexOf('mortar') + 1, 0, 'mortar2');
    return out;
  }
  var m2Shown = false;
  function isBuilt(s, k) {
    if (k === 'defense') return true;
    if (k === 'mortar2') return false;   // drawn as a build to the end (BUILT once bought, see maxed)
    if (W2 && W2.isW2 && W2.isW2(k)) return (s.levels[k] || 0) > 0;
    return Sim.built(s, k);
  }
  function levelOf(s, k) { return k === 'defense' ? (s.defense || 0) : (s.levels[k] || 0); }
  function costOf(s, k) { return k === 'defense' ? E2.defCost(s) : Sim.upgradeCost(s, k); }
  function capOf(s, k) { if (k === 'defense') return (D.enemies2.def && D.enemies2.def.max) || Infinity; return Sim.levelCap(s, k); }
  function maxed(s, k) {
    if (k === 'defense') return E2.defMaxed(s);
    if (k === 'mortar2') return Sim.built(s, 'mortar2');
    return isBuilt(s, k) && (s.levels[k] || 0) >= Sim.levelCap(s, k);
  }
  function canBuy(s, k) { return !maxed(s, k) && s.scrap >= costOf(s, k); }
  // the Command level that raises this weapon's level cap next
  function capLv(s, wp) {
    if (!cmdOn()) return 0;
    var L = s.levels[wp] || 0, lv = CMD.level(s.meta), ls = CMD.levels();
    for (var i = 0; i < ls.length; i++) if (ls[i].lv > lv && ls[i].cap && ls[i].cap[wp] !== undefined && ls[i].cap[wp] > L) return ls[i].lv;
    return 0;
  }
  // the one lock tile: the next Command level that opens something bought on the rail
  function railKey(k) { return ALLW.indexOf(k) >= 0 || (k === 'defense' && defOn()); }
  function teaser(s) {
    if (!cmdOn() || !s || !s.meta) return null;
    var lv = CMD.level(s.meta), ls = CMD.levels();
    for (var i = 0; i < ls.length; i++) { var e = ls[i]; if (e.lv <= lv) continue;
      var a = e.adds || []; for (var j = 0; j < a.length; j++) if (railKey(a[j])) return { k: a[j], lv: e.lv, wave: e.wave || 0, sp: e.sp || 0 }; }
    return null;
  }
  function mounts(s, k) { return W2 && W2.isW2 && W2.isW2(k) ? W2.mountCount(s, k) : Sim.mountCount(s, k); }
  // the next level that adds another gun of this defense: { n: the gun it adds, at: that level, from: the last such level }
  function gunStep(k, L, s) {
    var tb = (D.mounts && D.mounts[k]) || (D.mounts2 && D.mounts2[k]); if (!tb) return null;
    var plus = k === 'mortar' && s && Sim.built(s, 'mortar2') ? 1 : 0;   // a second Mortar bought: every milestone adds the next one
    var have = 0, from = 0; for (var i = 0; i < tb.length; i++) { if (L >= tb[i]) { have++; from = tb[i]; } else return i + 1 + plus > tb.length ? null : { n: i + 1 + plus, at: tb[i], from: from }; }
    return null;
  }
  // the exact changes the next level makes: [label, now, next] (the sim's own formulas, as on the gun card)
  function statLines(s, k) {
    var out = [], ir = IR();
    if (k === 'defense') {
      // the shield as Defense's own boost: the shield itself also grows with the guns and the wave and refills as it is hit, so
      // "64 -> 80" drifted with no buy (round 3: three testers thought it was a bug)
      var L = s.defense || 0, rep0 = E2.repairOf(s), sh0 = E2.shieldMult(s), sh1, rep1;
      s.defense = L + 1; try { rep1 = E2.repairOf(s); sh1 = E2.shieldMult(s); } finally { s.defense = L; }
      var pc = function (m) { return '+' + Math.round((m - 1) * 100) + '%'; };
      if (pc(sh1) !== pc(sh0)) out.push(['Shield', pc(sh0), pc(sh1)]);
      out.push(['Repair per wave', String(rep0), String(rep1)]);
      return out;
    }
    if (!ir || !ir.gunStats) return out;
    var a = ir.gunStats(s, k), b = ir.nextStats(s, k);
    for (var i = 0; i < b.rows.length; i++) if (a.rows[i] && a.rows[i][1] !== b.rows[i][1]) out.push([b.rows[i][0], trimNum(a.rows[i][1]), trimNum(b.rows[i][1])]);
    if (Sim.mountCount && k !== 'station') {
      var L2 = s.levels[k] || 0, m0 = mounts(s, k), m1; s.levels[k] = L2 + 1; try { m1 = mounts(s, k); } finally { s.levels[k] = L2; }
      if (m1 !== m0) out.unshift(['Guns', String(m0), String(m1)]);
    }
    return out;
  }
  // the one change a row has room for: a new gun or drone, else the stat that grows most (a Mortar's first levels are about fire
  // rate, +30% a level, and the row used to say damage 10 → 11)
  function biggest(ls) {
    var best = null, bg = -1;
    for (var i = 0; i < ls.length; i++) {
      if (ls[i][0] === 'Guns' || ls[i][0] === 'Drones') return ls[i];
      var a = parseFloat(String(ls[i][1]).replace(/,/g, '')), b = parseFloat(String(ls[i][2]).replace(/,/g, '')), g = a > 0 && b > 0 ? Math.max(a / b, b / a) : 0;
      if (g > bg + 1e-6) { bg = g; best = ls[i]; }
    }
    return best;
  }
  // a row keeps naming the same stat while that stat still changes (round 3: the Mortar's line flipped RATE / DAMAGE / GUNS
  // between levels and buy amounts, and players could not tell what they were buying); a new gun or drone still wins
  function sticky(t, ls) {
    for (var i = 0; i < ls.length; i++) if (ls[i][0] === 'Guns' || ls[i][0] === 'Drones') return ls[i];
    if (t._lab) for (var j = 0; j < ls.length; j++) if (ls[j][0] === t._lab) return ls[j];
    var b = biggest(ls); if (b) t._lab = b[0]; return b;
  }
  // the stats n levels from now (what a ×10 / MAX press gives), exact
  function statLinesAt(s, k, n) {
    if (n <= 1) return statLines(s, k);
    var L = levelOf(s, k), ir = IR(), now = {}, hi, i;
    if (k === 'defense') statLines(s, k).forEach(function (r) { now[r[0]] = r[1]; });
    else { if (ir && ir.gunStats) ir.gunStats(s, k).rows.forEach(function (r) { now[r[0]] = trimNum(r[1]); }); now.Guns = String(mounts(s, k)); }
    setLv(s, k, L + n - 1); try { hi = statLines(s, k); } finally { setLv(s, k, L); }
    var out = []; for (i = 0; i < hi.length; i++) { var a = now[hi[i][0]] !== undefined ? now[hi[i][0]] : hi[i][1]; if (a !== hi[i][2]) out.push([hi[i][0], a, hi[i][2]]); }
    return out;
  }
  var SLAB = { 'damage per shell': 'DAMAGE', 'damage per shot': 'DAMAGE', 'damage per hit': 'DAMAGE', 'beam damage': 'DAMAGE', 'volleys': 'RATE', 'fires every': 'RELOAD',
    'shots per drone': 'RATE', 'fire rate': 'RATE', 'salvo every': 'RELOAD', 'drones': 'DRONES', 'range': 'RANGE', 'patrol range': 'RANGE', 'guns': 'GUNS',
    'shield': 'SHIELD', 'repair per wave': 'REPAIR' };
  function shortLab(t) { return SLAB[String(t).toLowerCase()] || String(t).toUpperCase(); }

  /* ---------- the Upgrades panel: one section per defense ---------- */
  var tiles = {}, lockTile = null, order = '', seenNew = {}, padEl = el('div', 'ds-pad');
  var UPG = '<svg viewBox="0 0 20 20"><path d="M10 16V5M5 10l5-5 5 5"/></svg>';
  function makeTile(k) {
    var sec = el('section', 'ds', '<span class="dart"></span><div class="dn"><div class="l1"><b class="nm"></b><span class="lvl"></span></div>' +
      '<div class="st"></div><div class="lb"><i class="lbar"><i></i></i><span class="ng"></span></div></div><div class="tg"></div>' +
      '<button type="button" class="buy"><span class="bi"></span><b class="bl"></b><i class="mk"></i><em></em><i class="sv"><i></i></i></button>');
    sec.setAttribute('data-sec', k); sec.setAttribute('role', 'listitem');
    var b = sec.querySelector('.buy'); b.setAttribute('data-buy', k);
    var t = { k: k, sec: sec, btn: b, art: sec.querySelector('.dart'), nm: sec.querySelector('.nm'), lvl: sec.querySelector('.lvl'), lbar: sec.querySelector('.lbar'), lb: sec.querySelector('.lb'), ng: sec.querySelector('.ng'),
      lbarI: sec.querySelector('.lbar i'), st: sec.querySelector('.st'), tg: sec.querySelector('.tg'), bi: b.querySelector('.bi'), bl: b.querySelector('.bl'),
      mk: b.querySelector('.mk'), ct: b.querySelector('em'), sv: b.querySelector('.sv i') };
    t.art.innerHTML = k === 'mortar2' ? sprite('mortar', ICO * 0.86) : k === 'defense' ? '<svg viewBox="0 0 28 28">' + G.defense + '</svg>' : SPR[k] ? sprite(k, ICO * 0.86) : '<svg viewBox="0 0 28 28">' + G.star + '</svg>';
    t.dn = sec.querySelector('.dn'); sec._pt = t.art;   // the details bubble points at the picture
    bindHold(t);
    // a target chip sets the preference (Target Orders), never buys
    t.tg.addEventListener('click', function (ev) {
      var tb = ev.target.closest ? ev.target.closest('[data-tgt]') : null; if (!tb) return;
      var u = U(), meta = u && u.meta; if (!meta) return;
      var m = tb.getAttribute('data-tgt');
      if (Sim.setPref(meta, k, m)) { if (u.toast) u.toast(title(k) + ' target: ' + (TGT[m] ? TGT[m][0] : m)); if (u.save) u.save(); if (window.SDHud && window.SDHud.refresh) window.SDHud.refresh(); }
      t._tg = null; refresh();
    });
    // tap the picture or the name: this defense becomes the current one (the camera goes to it) and its details open
    // (exact stats, and the target choice once Target Orders is open)
    sec.addEventListener('click', function (ev) {
      if (ev.target.closest && (ev.target.closest('.buy') || ev.target.closest('.tg'))) return;
      var was = curK === k; showSec(k);
      if (ev.target.closest && (ev.target.closest('.dart') || ev.target.closest('.dn'))) { if (!was || !bub.on) toggleBubble({ kind: 'gun', k: k === 'mortar2' ? 'mortar' : k }, t.sec); else closeBubble(); }
    });
    tiles[k] = t;
    return t;
  }
  function makeLock() {
    var sec = el('section', 'ds lock', '<svg viewBox="0 0 22 22">' + G.lock + '</svg><b></b><span class="lw"></span>');
    sec.setAttribute('data-sec', 'lock'); sec.setAttribute('role', 'listitem');
    var t = { sec: sec, btn: sec, ct: sec.querySelector('b'), lw: sec.querySelector('.lw') };
    sec.addEventListener('click', function () { if (lockTile && lockTile.tz) toggleBubble({ kind: 'lock', tz: lockTile.tz }, sec); });
    return t;
  }

  /* ---------- buying: tap = one level, press and hold = keep buying (driven by the frame clock) ---------- */
  var HOLD_MS = 320, REPEAT_MS = 120, TAP_MOVE = 10, HOLD_MOVE = 36;
  var press = null, lastNow = 0;
  function bindHold(t) {
    var b = t.btn;
    b.addEventListener('pointerdown', function (ev) {
      if (ev.button > 0) return;
      if (ev.target && ev.target.closest && ev.target.closest('.inf')) return;
      press = { t: t, x: ev.clientX, y: ev.clientY, n: 0, next: lastNow + HOLD_MS };
      setCls(b, 'held', true);
    });
    b.addEventListener('pointermove', function (ev) { if (press && press.t === t && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > (press.n ? HOLD_MOVE : TAP_MOVE)) stopHold(); });
    // a thumb rolls while it holds: once a hold is buying, the list must not scroll away under it
    b.addEventListener('touchmove', function (ev) { if (press && press.t === t && press.n && ev.cancelable) ev.preventDefault(); }, { passive: false });
    b.addEventListener('pointerup', function (ev) {
      if (!press || press.t !== t) return;
      var p = press; stopHold();
      if (p.n === 0) buy(t.k, false);
    });
    ['pointercancel', 'pointerleave'].forEach(function (n) { b.addEventListener(n, function () { if (press && press.t === t) stopHold(); }); });
    // keyboard (Enter / Space) gives a click with no pointer: buy one
    b.addEventListener('click', function (ev) { if (ev.detail === 0 && !(ev.target.closest && ev.target.closest('.inf'))) buy(t.k, false); });
  }
  function stopHold() { if (!press) return; setCls(press.t.btn, 'held', false); press = null; }
  function holdStep(now) {
    lastNow = now;
    if (!press) return;
    if (!live()) { stopHold(); return; }
    // a hold speeds up the longer it is held (140 ms between buys down to 50), the way a held key in a shop game should
    if (now >= press.next) { buy(press.t.k, press.n > 0); press.n++; press.next = now + Math.max(50, REPEAT_MS + 20 - press.n * 9); }
  }
  function anim(b, c) { b.classList.remove(c); void b.offsetWidth; b.classList.add(c); }
  // buy amount: x1, x10 or as many as you can afford (MAX); one tap buys that many, or nothing if x10 is not affordable yet
  var MULT = [1, 10, 'max'], MUL_KEY = 'stardiver_pd_buymul', multI = 0;   // the buy amount is the player's setting: kept across runs and app restarts
  try { multI = Math.max(0, Math.min(MULT.length - 1, +localStorage.getItem(MUL_KEY) || 0)); } catch (e) { multI = 0; }
  function keepMul() { try { localStorage.setItem(MUL_KEY, String(multI)); } catch (e) { /* storage blocked */ } }
  function setLv(s, k, L) { if (k === 'defense') s.defense = L; else s.levels[k] = L; }
  // what one press buys now: n levels for cost (exact), and whether it can
  function plan(s, k) {
    var m = MULT[multI];
    if (m === 1 || !isBuilt(s, k) || maxed(s, k)) return { n: 1, cost: costOf(s, k), can: canBuy(s, k), m: 1 };
    var L0 = levelOf(s, k), cap = capOf(s, k), room = isFinite(cap) ? Math.max(0, cap - L0) : 1e9;
    var want = m === 'max' ? Math.min(room, 1000) : Math.min(m, room), sum = 0, n = 0, aff = 0, affSum = 0;
    try {
      for (var i = 0; i < want; i++) {
        setLv(s, k, L0 + i); var c = costOf(s, k); sum += c; n++;
        if (sum <= s.scrap) { aff = n; affSum = sum; } else if (m === 'max') break;
      }
    } finally { setLv(s, k, L0); }
    if (m === 'max') return aff ? { n: aff, cost: affSum, can: true, m: m } : { n: 1, cost: costOf(s, k), can: false, m: m };
    return { n: n, cost: sum, can: n > 0 && sum <= s.scrap, m: m };
  }
  function buy1(s, k) { return k === 'defense' ? !!(E2 && E2.buyDefense(s)) : items(s).indexOf(k) >= 0 ? !!Sim.buy(s, k) : false; }
  function buy(k, quiet) {
    var u = U(), s = u && u.state; if (!live()) return false;
    var pl = plan(s, k), got = 0;
    if (pl.can) for (var i = 0; i < pl.n; i++) { if (!buy1(s, k)) break; got++; }
    var ok = got > 0, t = tiles[k];
    if (t) { if (ok) { anim(t.btn, 'flash'); popLv(t, got); var lv = t.sec && t.sec.querySelector('.lvl'); if (lv) anim(lv, 'bump'); }
      else if (!quiet) { anim(t.btn, 'shake'); if (!maxed(s, k)) popLv(t, 0, Math.max(1, Math.ceil(pl.cost - s.scrap)));   // can't pay: say how much more, at the finger
        if (window.SDAudio) window.SDAudio.cue('deny'); if (window.SDHaptics) window.SDHaptics.play('deny'); } }
    if (ok) seenNew[k] = 1;
    refresh();
    return ok;
  }
  // "+1" / "+10" rises off the button
  function popLv(t, n, need) {
    if (document.body.classList.contains('sdh-calm') && !need) return;
    var p = el('i', 'pop' + (need ? ' need' : ''), need ? '\u25c6 ' + fmt(need) + ' more' : '+' + n); p.style.fontSize = '15px'; p.setAttribute('data-room', String(BUYW)); t.sec.appendChild(p);
    setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 750);
  }

  // a level "12 / 40" sized as one label
  function lvlHtml(e, L, cp, room) {
    var t = L + (cp ? ' / ' + cp : ''), p = fitPx(t, room, 22, 12, 0, 1), h = p ? esc(String(L)) + (cp ? '<u> / ' + cp + '</u>' : '') : '';
    setHtml(e, h); var fs = (p || 12) + 'px'; if (e._fs !== fs) { e._fs = fs; e.style.fontSize = fs; }
    e.setAttribute('data-room', String(room)); e.setAttribute('data-ls', '0');
  }
  function oneRow(lab, val, room, max) {   // a value with no change (a defense not built yet: what level 1 gives)
    var hi = max || 20, lp = max ? 10 : 11, la = shortLab(lab), r = room - measure(la, lp, 0.14) - 8, vp = fitPx(val, r, hi, Math.min(12, hi - 1), 0);
    if (!vp) { la = ''; r = room; vp = fitPx(val, r, hi, 10, 0); }
    if (!vp) return '';
    return '<div class="r2"><em style="font-size:' + lp + 'px" data-room="' + (room - measure(val, vp, 0) - 8) + '" data-ls="0.14">' + esc(la) + '</em><b style="font-size:' + vp + 'px" data-room="' + r + '">' + esc(val) + '</b></div>';
  }
  function chipsHtml(s, k, room) {
    var p = Sim.pref(s, k);
    return '<div class="tsel">' + Sim.PREFS.map(function (m) { var tt = TGT[m] || [m.toUpperCase(), ''], fp = fitPx(tt[0], room, 11, 9, 0.08);
      return '<button type="button" data-tgt="' + m + '" class="' + (m === p ? 'on' : '') + '" aria-label="Target ' + m + ' first"><svg viewBox="0 0 24 16">' + tt[1] + '</svg>' +
        (fp ? '<em style="font-size:' + fp + 'px" data-room="' + room + '" data-ls="0.08">' + tt[0] + '</em>' : '') + '</button>'; }).join('') + '</div>';
  }
  var lastRows = null;
  function renderSections(s) {
    var list = items(s), tz = teaser(s), key = list.join(',') + '|' + (tz ? tz.k + tz.lv : '') + '|' + LY.secIn;
    if (key !== order) {
      var had = lastRows, keepY = listBox.scrollTop || 0; lastRows = list.slice();
      order = key; listBox.innerHTML = '';
      for (var i = 0; i < list.length; i++) { var t0 = tiles[list[i]] || makeTile(list[i]); t0._k = null; listBox.appendChild(t0.sec);
        if (had && had.indexOf(list[i]) < 0 && t0.sec.animate) t0.sec.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' }); }   // unlocked while the panel is open: it comes in, not pops in
      if (tz) { lockTile = lockTile || makeLock(); lockTile.tz = tz; lockTile.sec.setAttribute('aria-label', 'Opens at wave ' + (tz.wave || 1)); listBox.appendChild(lockTile.sec); }
      else lockTile = null;
      listBox.appendChild(padEl);
      sizeSections();
      // keep the row under the thumb where it was: a row added (or gone) ABOVE the view shifts the list by its height
      if (had && had.length) { var sd = stride(), a0 = had[Math.min(had.length - 1, Math.floor((keepY + 2) / sd))], n0 = a0 ? list.indexOf(a0) : -1, o0 = a0 ? had.indexOf(a0) : -1;
        if (n0 >= 0 && o0 >= 0) keepY = Math.max(0, keepY + (n0 - o0) * sd); }
      if (listBox.scrollTop !== keepY) listBox.scrollTop = keepY;   // emptying the list reset its scroll: the rows jumped under the finger when something unlocked with the panel open
      if (bub.on && bub.on.kind === 'lock' && !tz) closeBubble();
      if (had && window.SDMotion && window.SDMotion.hold) window.SDMotion.hold(listBox, 500);   // rows moved: a tap aimed at the old row lands on nothing
    }
    var R = secRooms();
    for (var j = 0; j < list.length; j++) {
      var k = list[j], t = tiles[k], b = isBuilt(s, k), mx = maxed(s, k), pl = plan(s, k), c = pl.cost, can = pl.can, L = levelOf(s, k), cp = capOf(s, k), fin = isFinite(cp) && cp < 1e8;
      if (t._b === false && b && window.SDMotion && window.SDMotion.hold) window.SDMotion.hold(t.sec, 500);   // BUILD just became a buy (maybe ×10 or MAX): not for the double tap
      t._b = b;
      // level / cap on the right of the first line, the name in what is left (short name if the long one does not fit)
      var lvRoom = Math.min(70, Math.floor(R.mid * 0.42));
      if (b) lvlHtml(t.lvl, L >= 10000 ? fmt(L) : L, fin ? cp : 0, lvRoom); else { setHtml(t.lvl, k === 'mortar2' ? '' : '<svg viewBox="0 0 16 16">' + I16.plus + '</svg>'); t.lvl.removeAttribute('data-room'); }   // (the 2nd Mortar's row: the tutorial arrow points in from there)
      var lvW = b ? measure((L >= 10000 ? fmt(L) : String(L)) + (fin ? ' / ' + cp : ''), parseFloat(t.lvl.style.fontSize) || 14, 0) : 16;
      var nRoom = R.mid - lvW - 6, nm = title(k).toUpperCase(); if (!fitPx(nm, nRoom, 14, 11, 0.1, 1)) nm = SHORT[k] || nm;
      fitText(t.nm, nm, nRoom, 14, 11, 0.1, 1);
      // the bar fills toward the next gun of this defense when there is one (label: GUN 2 AT 10), else toward the level cap
      var gs = b ? gunStep(k, L, s) : null, showBar = b && (gs || fin);
      setCls(t.lb, 'hidden', !showBar);
      if (showBar) {
        var lf = (gs ? Math.max(0, Math.min(1, (L - gs.from) / Math.max(1, gs.at - gs.from))) : Math.max(0, Math.min(1, L / Math.max(1, cp)))).toFixed(3);
        if (t.lbarI._f !== lf) { t.lbarI._f = lf; t.lbarI.style.transform = 'scaleX(' + lf + ')'; }
        var ngTx = gs ? 'GUN ' + gs.n + ' AT ' + gs.at : '';
        if (ngTx && !fitPx(ngTx, Math.floor(R.mid * 0.55), 10, 9, 0.1)) ngTx = '+1 AT ' + gs.at;
        if (t.ng._t !== ngTx) { t.ng._t = ngTx; t.ng.textContent = ngTx; if (ngTx) { t.ng.style.fontSize = '10px'; t.ng.setAttribute('data-room', Math.floor(R.mid * 0.55)); t.ng.setAttribute('data-ls', '0.1'); } }
      }
      if (gs && t._gn !== undefined && gs.n > t._gn) { setCls(t.sec, 'gotgun', false); void t.sec.offsetWidth; setCls(t.sec, 'gotgun', true); }
      t._gn = gs ? gs.n : t._gn;
      // the one stat the next purchase changes, exact (the rest is in the details: tap the picture)
      var rows = '';
      if (k === 'mortar2') {
        var gm = mounts(s, 'mortar'); rows = mx ? oneRow('Guns', String(gm), R.row, 13) : rowHtml('Guns', String(gm), String(gm + 1), R.row, 13);
      } else if (mx) {
        var nl = k === 'defense' ? 0 : capLv(s, k);
        rows = nl ? rowHtml('CAP AT LEVEL ' + CMD.wave(nl), String(L), String(CMD.entry(nl).cap[k]), R.row, 13) : '';
      } else if (!b) {
        var ir = IR(), ns = ir && ir.nextStats ? ir.nextStats(s, k) : null;
        if (ns && ns.rows[0]) rows = oneRow(ns.rows[0][0], trimNum(ns.rows[0][1]), R.row, 13);
      } else {
        var ls = pl.n > 1 ? statLinesAt(s, k, pl.n) : statLines(s, k);
        var bl = k === 'defense' ? ls[0] : sticky(t, ls); if (bl) rows = rowHtml(bl[0], bl[1], bl[2], R.row, 13);
      }
      setHtml(t.st, rows);
      if (t._tg !== '') { t._tg = ''; setHtml(t.tg, ''); }
      // the buy button: arrow + cost; ×10 / ×N + cost; BUILD + cost; or MAX
      setHtml(t.bi, mx || !b || pl.m !== 1 ? '' : UPG);
      var free = !b && !mx && c === 0, tag = mx ? '' : !b ? 'BUILD' : pl.m !== 1 ? '×' + pl.n : '';
      if (tag) { fitText(t.bl, tag, free ? 90 : 46, free ? 14 : 12, 10, 0.1, 1); setCls(t.bl, 'hidden', false); } else { setText(t.bl, ''); setCls(t.bl, 'hidden', true); }
      var room = mx ? R.buy : R.buy - (tag ? measure(tag, parseFloat(t.bl.style.fontSize) || 12, 0.1) + 6 : 20) - 13;
      if (mx) fitText(t.ct, k === 'mortar2' ? 'BUILT' : 'MAX', room, 14, 11, 0.12, 1); else fitText(t.ct, free ? '' : fmt(c), room, 17, 10, 0, 1);
      if (t._free !== free) { t._free = free; t.mk.style.display = free ? 'none' : ''; }   // the first Mortar costs nothing: just BUILD
      setCls(t.btn, 'can', can); setCls(t.btn, 'poor', !can && !mx); setCls(t.btn, 'max', mx);
      setCls(t.sec, 'new', !b && !seenNew[k]);
      if (!can && !mx) { var f = Math.max(0, Math.min(1, s.scrap / Math.max(1, c))).toFixed(3); if (t.sv._f !== f) { t.sv._f = f; t.sv.style.transform = 'scaleX(' + f + ')'; } }
      var lbl = title(k) + (b ? ', level ' + L : ', not built') + (mx ? ', at its cap' : ', ' + (b ? 'upgrade' + (pl.n > 1 ? ' ' + pl.n + ' levels' : '') : 'build') + ' for ' + Math.ceil(c) + ' scrap');
      if (t._lbl !== lbl) { t._lbl = lbl; t.btn.setAttribute('aria-label', lbl); }
    }
    if (lockTile) { fitText(lockTile.ct, String(CMD.info(lockTile.tz.k).name || '').toUpperCase(), 170, 13, 10, 0.08); fitText(lockTile.lw, 'WAVE ' + (lockTile.tz.wave || 1), 80, 11, 10, 0.1); }
    pickCur();
  }

  /* ---------- the panel's layout (px by calculation, so the camera knows exactly what is visible above it) ---------- */
  function layout() {
    var H = window.innerHeight || 844, W = window.innerWidth || 390, dr = dock.getBoundingClientRect ? dock.getBoundingClientRect() : null;
    var bar = dr && dr.height > 0 && dr.top > 0 ? Math.round(H - dr.top + 6) : BAR_H;
    var most = Math.floor(H * SH_MAXF - bar), h = Math.min(Math.floor(H * SH_VH), most);
    if (h < 200) h = Math.max(120, Math.min(200, most));
    var shw = Math.min(W - 16, SH_MAXW), view = h - 2 - HEAD_H;
    LY = { H: H, W: W, bar: bar, h: h, top: H - bar - h, view: view, sec: RH, shw: shw, secIn: shw - 2 - 2 * LPAD - 2 - 14 };
    sheet.style.bottom = bar + 'px'; sheet.style.height = h + 'px'; sheet.style.maxHeight = Math.floor(H * SH_MAXF) + 'px';
    listBox.style.height = view + 'px'; resPane.style.height = view + 'px';
    sizeSections();
  }
  function sizeSections() {
    var n = 0, hs = RH + 'px';
    for (var k in tiles) if (tiles[k].sec.parentNode === listBox) { n++; if (tiles[k].sec.style.height !== hs) tiles[k].sec.style.height = hs; }
    padEl.style.height = '4px';
    return n;
  }
  window.addEventListener('resize', function () { layout(); if (tab === 'up') { camKey = ''; pickCur(true); } });

  /* ---------- the current section: the one at the top of the scroll view (worked out from the known section height) ---------- */
  var curK = '', camKey = '', tookAt = -1, camOwn = false, revealed = '', revealAt = 0, listTapAt = -1e9, LIST_BUSY = 2500;
  function inView(k) { var i = upKeys().indexOf(k), top = i * stride(), y = listBox.scrollTop || 0; return i < 0 || (top >= y - 2 && top + RH <= y + (listBox.clientHeight || LY.view) + 2); }
  function stride() { return RH + RGAP; }
  function upKeys() { var u = U(), s = u && u.state; return s && s.levels ? items(s) : []; }
  // the current row: the one you tapped; while you scroll, the list's scroll position walks it from the first row (top) to the last (bottom)
  var tapK = '';
  function setCur(k) {
    var ks = upKeys(); curK = k;
    for (var j = 0; j < ks.length; j++) if (tiles[ks[j]]) setCls(tiles[ks[j]].sec, 'cur', ks[j] === k);
    if (tab === 'up') aim(k);
  }
  function pickCur(force) {
    var ks = upKeys(); if (!ks.length) { curK = ''; return; }
    var k = tapK && ks.indexOf(tapK) >= 0 ? tapK : '';
    if (!k) {
      var max = Math.max(0, (listBox.scrollHeight || 0) - (listBox.clientHeight || LY.view)), y = listBox.scrollTop || 0;
      var i = max > 2 ? Math.round(Math.min(1, y / max) * (ks.length - 1)) : Math.max(0, Math.min(ks.length - 1, Math.round(y / stride())));
      k = ks[i];
    }
    if (k !== curK || force) setCur(k);
  }
  // make row k the current one, and scroll it into full view if it is not
  function showSec(k) {
    var ks = upKeys(), i = ks.indexOf(k); if (i < 0) return false;
    tapK = k; scrollFrom = listBox.scrollTop || 0; progUntil = nowMs() + 700;
    var top = i * stride(), vh = listBox.clientHeight || LY.view, y = listBox.scrollTop || 0, to = y;
    if (top < y) to = top; else if (top + RH > y + vh) to = top + RH - vh + 6;
    if (to !== y) { if (listBox.scrollTo) { try { listBox.scrollTo({ top: to, behavior: 'smooth' }); } catch (e) { listBox.scrollTop = to; } } else listBox.scrollTop = to; scrollFrom = to; }
    if (curK !== k) setCur(k);
    return true;
  }
  // a scroll the player made (not one we started) hands the current row back to the scroll position
  var scrollFrom = -1, progUntil = 0;
  listBox.addEventListener('scroll', function () {
    if (tab !== 'up') return;
    if (tapK && nowMs() > progUntil && Math.abs((listBox.scrollTop || 0) - scrollFrom) > RH * 0.6) tapK = '';
    pickCur();
  }, { passive: true });
  listBox.addEventListener('pointerdown', function () { revealAt = 0; listTapAt = nowMs(); }, { passive: true });
  // the list scrolls on a phone (the page blocks touchmove otherwise)
  listBox.addEventListener('touchmove', function (e) { if (!(e.touches && e.touches.length > 1)) e.stopPropagation(); }, { passive: true });

  /* ---------- the camera holds the planet centred in the visible part of the screen above the panel ---------- */
  function Cam() { var c = window.SDCamera; return c && c.pinTo && c.get ? c : null; }
  function visArea() {
    var tb = topEl && topEl.getBoundingClientRect ? topEl.getBoundingClientRect().bottom : 0, cl = cmdLine && cmdLine.getBoundingClientRect ? cmdLine.getBoundingClientRect().bottom : 0;
    var top = Math.max(tb || 0, cl || 0); if (!(top > 0)) top = 64;
    return { top: top, bottom: LY.top, x: LY.W / 2, y: Math.round((top + LY.top) / 2) };
  }
  function aimZoom(va) { var R = window.SDRender, v = R && R.getView ? R.getView() : null, base = v && v.K > 0 && v.zoom > 0 ? v.K / v.zoom : 0.88;
    return Math.max(0.5, Math.min(1, (va.bottom - va.top) / (2 * ROOM_R * base))); }
  var PAN_T = 0.5;
  // The panel keeps the whole planet, centred, with room around it for the fight (it used to centre the defense being bought:
  // the view swung round with the orbiting station, or sat on the Railgun with the attack out of sight)
  var ROOM_R = 118;   // world radius kept in view above the panel, as far as the screen allows
  function aim(k) {
    var c = Cam(), u = U(), s = u && u.state; if (!c || !s || !live() || !k) return;
    var va = visArea();
    c.pinTo(0, 0, va.x, va.y, aimZoom(va), PAN_T, 'planet');
    camKey = k; tookAt = c.get().took; camOwn = true;
  }
  // per tick: keep the planet centred if the visible part changes (rotation, the unlock line going); stop once the player moved the camera
  function keepAim() {
    var c = Cam(); if (!c || tab !== 'up' || !camOwn || !camKey) return;
    if (window.SDIntro && window.SDIntro.active && window.SDIntro.active()) return;   // an enemy intro holds the camera; it pins back here when done
    var g = c.get(); if (!g.pinned || g.took !== tookAt) return;
    var u = U(), s = u && u.state; if (!s || !live()) return;
    var va = visArea();
    c.pinTo(0, 0, va.x, va.y, g.pin ? g.pin.z : aimZoom(va), PAN_T, 'planet');
  }
  // closing: back to the normal view, unless the player moved the camera since the last pan
  function releaseCam() {
    var c = Cam(); if (!c || !camOwn) { camOwn = false; return; }
    camOwn = false; camKey = '';
    if (c.get().took === tookAt) c.recenter(); else if (c.unpin) c.unpin();
  }

  /* ---------- the details bubble ---------- */
  var bubEl = el('div', 'hidden'); bubEl.id = 'gbBub'; bubEl.setAttribute('role', 'dialog');
  document.body.appendChild(bubEl);
  var bub = { on: null, anchor: null };
  function closeBubble() {
    if (bub.anchor && bub.on && bub.on.kind === 'gun' && tiles[bub.on.k]) setCls(tiles[bub.on.k].btn, 'held', false);
    bub.on = null; bub.anchor = null; setCls(bubEl, 'hidden', true);
  }
  function sameItem(a, b) { return !!(a && b && a.kind === b.kind && a.k === b.k && a.id === b.id); }
  function toggleBubble(item, anchor) {
    if (sameItem(bub.on, item)) { closeBubble(); return; }
    closeBubble();
    bub.on = item; bub.anchor = anchor;
    renderBubble(); setCls(bubEl, 'hidden', false); placeBubble();
    // mid-lesson, the bubble must not sit on the thing the lesson points at (it hid the first Mortar's BUILD key, and the
    // lesson card waits while a bubble is open, so the player was left with nothing to tap): flip it below, and let it go by itself
    var T = window.SDTutorial, rg = T && T.step && T.ring;
    if (rg && !rg.classList.contains('hidden') && !rg.classList.contains('ghost')) {
      var mine = item; clearTimeout(bub.tutT); bub.tutT = setTimeout(function () { if (sameItem(bub.on, mine)) closeBubble(); }, 2600);
    }
  }
  function placeBubble() {
    var a = bub.anchor; if (!a || !bub.on) return;
    var r = (a._pt || a).getBoundingClientRect(), W = window.innerWidth || 390, H = window.innerHeight || 844;
    var inDock = dock.contains(a) || sheet.contains(a), cx = r.left + r.width / 2;
    var left = Math.max(8, Math.min(W - BUB_W - 8, cx - 48));
    bubEl.style.left = Math.round(left) + 'px';
    var below = !inDock && (r.top < 300 || a === cmdLine);
    setCls(bubEl, 'below', below);
    if (below) { bubEl.style.top = Math.round(r.bottom + 10) + 'px'; bubEl.style.bottom = ''; }
    else { var base = inDock && dock.contains(a) ? dock.getBoundingClientRect().top : r.top; bubEl.style.bottom = Math.round(H - base + 10) + 'px'; bubEl.style.top = ''; }
    var T = window.SDTutorial, rg = T && T.step && T.ring;   // never over the lesson's target: below the anchor instead
    if (!below && rg && !rg.classList.contains('hidden') && !rg.classList.contains('ghost')) {
      var q = rg.getBoundingClientRect(), o = bubEl.getBoundingClientRect();
      if (q.width && o.left < q.right && o.right > q.left && o.top < q.bottom && o.bottom > q.top && r.bottom + 10 + o.height < dock.getBoundingClientRect().top - 6) { below = true; setCls(bubEl, 'below', true); bubEl.style.top = Math.round(r.bottom + 10) + 'px'; bubEl.style.bottom = ''; }
    }
    var n = bubEl.querySelector('.notch'); if (n) n.style.left = Math.round(Math.max(14, Math.min(BUB_W - 26, cx - left - 6))) + 'px';
  }
  // a row "LABEL ... a → b", every part sized to fit the bubble
  function rowHtml(lab, a, b, inW, max) {
    inW = inW || BUB_IN;
    var hi = max || 20, lp = max ? 10 : 11, la = shortLab(lab), val = a + ' → ' + b, room = inW - measure(la, lp, 0.14) - 8, vp = fitPx(val, room, hi, Math.min(12, hi - 1), 0);
    if (!vp) { la = ''; room = inW; vp = fitPx(val, room, hi, 10, 0); }
    if (!vp) return '';
    return '<div class="r2"><em style="font-size:' + lp + 'px" data-room="' + (inW - measure(val, vp, 0) - 8) + '" data-ls="0.14">' + esc(la) + '</em>' +
      '<b style="font-size:' + vp + 'px" data-room="' + room + '">' + esc(a) + ' <s>→</s> <g>' + esc(b) + '</g></b></div>';
  }
  function headHtml(name, right, rightPx) {
    rightPx = rightPx || 15;
    var rw = measure(right.replace(/<[^>]+>/g, ''), rightPx, 0), room = BUB_IN - rw - 8, np = fitPx(name, room, 13, 11, 0.14), nm = np ? name : '';
    var rroom = BUB_IN - (nm ? measure(nm, np, 0.14) + 8 : 0);
    return '<div class="r1"><b style="font-size:' + (np || 11) + 'px" data-room="' + room + '" data-ls="0.14">' + esc(nm) + '</b><span style="font-size:' + rightPx + 'px" data-room="' + rroom + '">' + right + '</span></div>';
  }
  function whenHtml() { return '<div class="when">' + svg16('flag') + '<span style="font-size:11px" data-room="' + (BUB_IN - 18) + '" data-ls="0.14">BUY BETWEEN RUNS</span></div>'; }
  function renderBubble() {
    var it = bub.on; if (!it) return;
    var u = U(), s = u && u.state, meta = u && u.meta, h = '';
    if (it.kind === 'gun') {
      if (!s || !s.levels) { closeBubble(); return; }
      var k = it.k, b = isBuilt(s, k), mx = maxed(s, k), L = levelOf(s, k), cp = capOf(s, k), finite = isFinite(cp) && cp < 1e8;
      h += headHtml(SHORT[k] || k.toUpperCase(), b ? L + (finite ? '<u> / ' + cp + '</u>' : '') : fmt(costOf(s, k)));
      if (finite && b) h += '<i class="lvbar"><i style="width:' + Math.round(100 * Math.min(1, L / Math.max(1, cp))) + '%"></i></i>';
      if (mx) {
        var nl = k === 'defense' ? 0 : capLv(s, k);
        h += nl ? rowHtml('CAP AT LEVEL ' + CMD.wave(nl), String(L), String(CMD.entry(nl).cap[k])) : '<div class="r2"><em style="font-size:11px">MAX</em><b></b></div>';
      } else {
        var ls = statLines(s, k);
        for (var qi = 0; qi < ls.length && qi < 3; qi++) h += rowHtml(ls[qi][0], ls[qi][1], ls[qi][2]);
        if (!ls.length && !b && CMD) h += '<div class="tx" data-wrap="1">' + esc(CMD.info(k).what || '') + '</div>';
      }
      if (k !== 'defense' && b && Sim.unlocked(s, 'pref')) {
        var p = Sim.pref(s, k);
        h += '<div class="tsel">' + Sim.PREFS.map(function (m) { var t = TGT[m] || [m.toUpperCase(), ''];
          return '<button type="button" data-tgt="' + m + '" class="' + (m === p ? 'on' : '') + '" aria-label="Target ' + m + ' first"><svg viewBox="0 0 24 16">' + t[1] + '</svg><em style="font-size:11px" data-room="' + CHIP_IN + '" data-ls="0.08">' + t[0] + '</em></button>'; }).join('') + '</div>';
      }
    } else if (it.kind === 'lock') {
      var tz = it.tz;
      var goal = tz.sp && tz.wave <= (CMD.best(s && s.meta, s) || 0) ? commas(tz.sp) + ' SP' : '';
      h += headHtml('WAVE ' + (tz.wave || 1), esc(goal));
      h += '<div class="tx" data-wrap="1">' + esc(CMD.info(tz.k).name || '') + '</div>';
    } else if (it.kind === 'cmd') {
      var n = CMD.next(meta, s);
      var g = CMD.goal(meta, s);
      if (!n) { h += headHtml('WAVE ' + (g ? g.wave : CMD.commander(meta, s)), g ? '+' + g.sp + ' SP' : ''); if (g) h += '<div class="tx" data-wrap="1">Clear it to earn the award.</div>'; }
      else {
        h += headHtml('WAVE ' + Math.max(1, n.wave), n.sp && n.have >= n.wave ? commas(n.sp) + ' SP' : '');
        h += '<div class="tx" data-wrap="1">' + n.adds.concat(n.foes).map(function (k2) { return esc(CMD.info(k2).name); }).join(' · ') + '</div>';
      }
    } else h += researchBubble(it, meta);
    h += '<i class="notch"></i>';
    setHtml(bubEl, h);
    placeBubble();
  }
  bubEl.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  bubEl.addEventListener('click', function (ev) {
    var u = U(), meta = u && u.meta; if (!meta || !bub.on) return;
    // a tap on the bubble's words (not one of its buttons) puts it away: it can sit over a buy button, and taps on it used to do
    // nothing at all until the player found empty space (2026-12-25 review, first minute of play)
    if (ev.target.closest && !ev.target.closest('button,[data-tgt],[data-pick],[data-title],.rsbuy')) { closeBubble(); return; }
    var tb = ev.target.closest ? ev.target.closest('[data-tgt]') : null;
    if (tb && bub.on.kind === 'gun') {
      var wp = bub.on.k, m = tb.getAttribute('data-tgt');
      if (Sim.setPref(meta, wp, m)) { if (u.toast) u.toast(title(wp) + ' target: ' + (TGT[m] ? TGT[m][0] : m)); if (u.save) u.save(); if (window.SDHud && window.SDHud.refresh) window.SDHud.refresh(); }
      renderBubble(); return;
    }
    // BUY in a research node's details (SP is permanent, so the player reads what it does before paying)
    if (ev.target.closest && ev.target.closest('.rsbuy')) {
      var it0 = bub.on;
      if (!rsCan(meta, it0)) { if (u.toast) u.toast('Need ' + commas(it0.cost) + ' SP'); return; }
      if (!rsBuy(meta, it0)) return;
      renderView(treeView);
      var nb = treeView.btns[it0.id]; if (nb) anim(nb, 'flash');
      if (it0.kind === 'tier' || !nb) closeBubble(); else { bub.on = nb._it; bub.anchor = nb; renderBubble(); }   // levels: stay open for the next one
      return;
    }
    var pk = ev.target.closest ? ev.target.closest('[data-pick]') : null;
    if (pk && bub.on.kind === 'tier' && treeMode()) { Sim.setPick(meta, bub.on.wp, bub.on.t, +pk.getAttribute('data-pick')); if (u.save) u.save(); renderBubble(); refreshTree(); return; }
    var ti = ev.target.closest ? ev.target.closest('[data-title]') : null;
    if (ti && LT) { LT.setTitle(meta, ti.getAttribute('data-title')); if (u.save) u.save(); renderBubble(); }
  });
  // a press anywhere else closes the bubble
  document.addEventListener('pointerdown', function (ev) {
    if (!bub.on) return;
    var t = ev.target; if (t && t.closest && (t.closest('#gbBub') || (bub.anchor && bub.anchor.contains(t)))) return;
    closeBubble();
  }, true);

  /* ---------- Research: skill tree tiers, Mastery, Depot, Awards (SP, between runs) ---------- */
  var BR = [['mortar', 'mortar'], ['station', 'station'], ['railgun', 'railgun']];
  function treeOpen(meta) { return !!meta && has(meta, 'tree'); }
  function treeMode() { var u = U(); return !!(u && u.screen === 'tree'); }
  function sections(meta) {
    var out = BR.map(function (b) { return { id: b[0], kind: 'branch' }; });
    var depot = LT && has(meta, 'depot') && LT.permDefs().length, awards = LT && has(meta, 'awards');
    if (depot) out.push({ id: 'depot', kind: 'depot' });
    if (awards) out.push({ id: 'awards', kind: 'awards' });
    if (LT && (!has(meta, 'depot') || !has(meta, 'awards'))) { var lv = CMD ? Math.min(CMD.unlockLv('depot') || 99, CMD.unlockLv('awards') || 99) : 0; if (lv && lv < 99) out.push({ id: 'lock', kind: 'lock', lv: CMD.wave(lv) }); }
    return out;
  }
  function rsItems(meta, sec) {
    var out = [];
    if (sec === 'depot' && LT) { LT.ensure(meta); LT.permDefs().forEach(function (k) { var P = D.perm[k], lv = LT.permLv(meta, k);
      out.push({ kind: 'perm', id: 'perm:' + k, k: k, lv: lv, max: P.cost.length, cost: LT.permCost(meta, k) }); }); return out; }
    if (sec === 'awards' && LT) { LT.ensure(meta); LT.list().forEach(function (a) { out.push({ kind: 'award', id: 'award:' + a.id, a: a, got: LT.has(meta, a.id) }); }); return out; }
    var br = meta.tree[sec], tiers = D.tree.branches[sec]; if (!br || !tiers) return out;
    for (var t = 0; t < 8; t++) out.push({ kind: 'tier', id: 'tier:' + sec + ':' + t, wp: sec, t: t, cost: Sim.tierCost(t + 1), own: t < br.tiers, next: t === br.tiers, fork: tiers[t].length > 1, pick: br.pick[t] || 0 });
    if (br.tiers >= 8) out.push({ kind: 'mast', id: 'mast:' + sec, wp: sec, lv: br.mastery, cost: D.tree.masteryCost(br.mastery + 1) });
    return out;
  }
  // buyable now: between runs (the tree screen) only
  function rsCan(meta, it) {
    if (!treeMode() || !treeOpen(meta)) return false;
    if (it.kind === 'tier') return it.next && meta.sp >= it.cost;
    if (it.kind === 'mast') return meta.sp >= it.cost;
    if (it.kind === 'perm') return it.lv < it.max && meta.sp >= it.cost;
    return false;
  }
  function rsBuy(meta, it) {
    if (!rsCan(meta, it)) return false;
    var ok = false;
    if (it.kind === 'tier' || it.kind === 'mast') ok = Sim.buyTier(meta, it.wp);
    else if (it.kind === 'perm') ok = LT.buyPerm(meta, it.k);
    // award at once (Quartermaster), not on ui_long's next 250 ms poll
    if (ok && it.kind === 'perm' && LT.checkMeta) { var ev = LT.checkMeta(meta, null), LU = window.SDLongUI; if (ev.length && LU && LU.announce) LU.announce(ev, false); }
    if (ok) { var u = U(); if (u && u.save) u.save(); refreshTree(); }
    return ok;
  }
  function refreshTree() { var u = U(); if (u && u.screen === 'tree' && u.openTree) { var sc = treeBox ? treeBox.scrollTop : 0; try { u.openTree(); } catch (e) { /* ignore */ } if (treeBox) treeBox.scrollTop = sc; } }
  function permVal(k, lv) { var P = D.perm[k]; return lv > 0 ? P.levels[Math.min(lv, P.levels.length) - 1] : null; }
  // the one number a Depot item gives, before and after the next level
  function permPair(k, lv) {
    var a = permVal(k, lv), b = permVal(k, lv + 1);
    if (k === 'supply') return ['START SCRAP', a === null ? '0' : '+' + a, '+' + b];
    if (k === 'deploy') return ['WAVE BREAK', (a === null ? 6 : a) + ' s', b + ' s'];
    if (k === 'overdrive') return ['TOP SPEED', a === null ? '2×' : a + '×', b + '×'];
    if (k === 'briefing') { var c = (D.perks && D.perks.choices) || 3; return ['PERK CHOICES', String(c + (a || 0)), String(c + b)]; }
    return ['LEVEL', String(lv), String(lv + 1)];
  }
  // the one button that spends SP (tree screen only)
  function rsBuyHtml(it, meta) {
    return '<button type="button" class="rsbuy ' + (rsCan(meta, it) ? 'can' : 'poor') + '">BUY<i class="mk"></i>' + commas(it.cost) + '</button>';
  }
  function researchBubble(it, meta) {
    var h = '', tm = treeMode();
    if (it.kind === 'tier') {
      var br = meta.tree[it.wp], opts = D.tree.branches[it.wp][it.t], own = it.t < br.tiers, pick = opts.length > 1 ? (br.pick[it.t] || 0) : 0;
      var buyable = tm && !own && it.t === br.tiers;
      h += headHtml(opts.length > 1 ? 'TIER ' + (it.t + 1) : opts[0].name.toUpperCase(), own ? '<g style="color:var(--em)">✓</g>' : buyable ? '' : commas(it.cost) + ' SP');
      if (opts.length > 1) h += '<div class="tsel opt">' + opts.map(function (o, i) { return '<button type="button"' + (opts.length > 1 ? ' data-pick="' + i + '"' : '') + ' class="' + (i === pick ? 'on' : '') +
        (opts.length > 1 && !tm ? ' off' : '') + '"><em data-wrap="1">' + esc(o.name) + '</em></button>'; }).join('') + '</div>';
      h += '<div class="tx" data-wrap="1">' + esc(opts[pick].desc) + '</div>';
      if (buyable) h += rsBuyHtml(it, meta);
      else if (!own && it.t > br.tiers) h += '<div class="when">' + svg16('lock') + 'NEEDS TIER ' + it.t + '</div>';
      else if (!tm && !own) h += whenHtml();
    } else if (it.kind === 'mast') {
      var md = Math.round(D.tree.masteryDmg * 100), ml = meta.tree[it.wp].mastery;
      h += headHtml('MASTERY ' + ml, tm ? '' : commas(it.cost) + ' SP');
      h += rowHtml('DAMAGE', '+' + md * ml + '%', '+' + md * (ml + 1) + '%');
      h += tm ? rsBuyHtml(it, meta) : whenHtml();
    } else if (it.kind === 'perm') {
      var P = D.perm[it.k], lv = LT.permLv(meta, it.k), mx = lv >= P.cost.length;
      h += headHtml(P.name.toUpperCase(), mx ? 'MAX' : tm ? '' : commas(LT.permCost(meta, it.k)) + ' SP');
      if (!mx) { var pp = permPair(it.k, lv); h += rowHtml(pp[0], pp[1], pp[2]); } else h += '<div class="tx" data-wrap="1">' + esc(LT.permText(it.k, lv)) + '</div>';
      if (!mx) h += tm ? rsBuyHtml(it, meta) : whenHtml();
    } else if (it.kind === 'award') {
      var a = it.a, got = LT.has(meta, a.id);
      h += headHtml(a.name.toUpperCase(), (got ? '<g style="color:var(--em)">✓</g> ' : '') + (a.sp ? '+' + a.sp + ' SP' : ''));
      h += '<div class="tx" data-wrap="1">' + esc(a.desc) + '</div>';
      if (a.title && got) { var on = meta.ach && meta.ach.title === a.title;
        h += '<div class="tsel opt"><button type="button" data-title="' + (on ? '' : esc(a.title)) + '" class="' + (on ? 'on' : '') + '"><em data-wrap="1">' + esc(a.title) + '</em></button></div>'; }
    }
    return h;
  }

  // one research view: section chips, SP, and the buttons in a grid (the Research panel in a run, the tree screen between runs)
  function RView(root, inTree) {
    var grid = true, v = { root: root, grid: grid, tree: !!inTree, sec: 'mortar', key: '', btns: {}, lockKey: '' };
    root.innerHTML = (inTree ? '' : '<div class="rs-when hidden">' + svg16('flag') + '<span style="font-size:11px" data-room="300" data-ls="0.14">BUY BETWEEN RUNS</span></div>') +
      '<div class="rs-top"><div class="rs-secs" style="display:flex;gap:6px"></div><span class="rs-sp"><i class="mk"></i><em></em></span></div>' +
      '<div class="' + (grid ? 'rs-grid' : 'rs-rail') + '"></div><div class="rs-lock hidden"></div>';
    v.when = root.querySelector('.rs-when'); v.secs = root.querySelector('.rs-secs'); v.sp = root.querySelector('.rs-sp em'); v.spBox = root.querySelector('.rs-sp');
    v.box = root.querySelector(grid ? '.rs-grid' : '.rs-rail'); v.top = root.querySelector('.rs-top'); v.lock = root.querySelector('.rs-lock');
    v.secs.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-rs-sec]') : null; if (!b) return;
      var id = b.getAttribute('data-rs-sec');
      if (id === 'lock') { var lv = +b.getAttribute('data-lv'); toggleBubble({ kind: 'cmd' }, cmdLine); if (U() && U().toast && treeMode()) U().toast('Depot and Awards open at wave ' + lv); return; }
      v.sec = id; closeBubble(); renderView(v);
    });
    v.box.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-rs]') : null; if (!b) return;
      var u = U(), meta = u && u.meta; if (!meta) return;
      var it = b._it; if (!it) return;
      toggleBubble(it, b);
    });
    return v;
  }
  function rsBtnHtml(it) {
    var glyph = it.kind === 'tier' ? (it.fork ? (it.pick ? 'node2b' : 'node2a') : (it.own ? 'node1f' : 'node1')) : it.kind === 'mast' ? 'star' : it.kind === 'perm' ? it.k : 'trophy';
    return artHtml('_', glyph) + (it.kind === 'tier' ? '<span class="tn"></span>' : '') + '<b class="lv"></b><span class="ct spc"><i class="mk sp"></i><em></em></span>';
  }
  function renderView(v) {
    var u = U(), meta = u && u.meta; if (!meta) return;
    var tm = treeMode(), open = treeOpen(meta);
    // before the skill tree opens: one lock with its Command Core level
    setCls(v.top, 'hidden', !open); setCls(v.box, 'hidden', !open); setCls(v.lock, 'hidden', open);
    if (v.when) setCls(v.when, 'hidden', !open || tm);
    if (!open) {
      var lv = CMD ? CMD.wave(CMD.unlockLv('tree')) : 11;
      if (v.lockKey !== String(lv)) { v.lockKey = String(lv); v.lock.innerHTML = '<button type="button" class="gb lock" data-rs-lock="' + lv + '" aria-label="Research opens at wave ' + lv + '"><span class="lk"><svg viewBox="0 0 22 22">' + G.lock + '</svg></span><span class="ct"><em></em></span></button>';
        fitText(v.lock.querySelector('.ct em'), String(lv), BTN_W - 2 - 2 * PADX, 15, 11, 0); }
      return;
    }
    // sections
    var secs = sections(meta), sk = secs.map(function (x) { return x.id + (x.lv || ''); }).join(',');
    if (!secs.some(function (x) { return x.id === v.sec; })) v.sec = 'mortar';
    if (v._sk !== sk) {
      v._sk = sk;
      v.secs.innerHTML = secs.map(function (x) {
        var inner = x.kind === 'branch' ? '<span class="art">' + sprite(x.id, 32) + '</span>' : x.kind === 'lock' ? '<span class="art"><svg viewBox="0 0 16 16">' + I16.lock + '</svg></span><b class="n">' + x.lv + '</b>'
          : '<span class="art"><svg viewBox="0 0 16 16">' + I16[x.id] + '</svg></span>';
        return '<button type="button" class="rs-sec' + (x.kind === 'lock' ? ' lock' : '') + '" data-rs-sec="' + x.id + '"' + (x.lv ? ' data-lv="' + x.lv + '"' : '') +
          ' aria-label="' + (x.kind === 'lock' ? 'Opens at wave ' + x.lv : x.id === 'station' ? 'Drone Station' : x.id.charAt(0).toUpperCase() + x.id.slice(1)) + '">' + inner + '</button>';
      }).join('');
    }
    var sb = v.secs.querySelectorAll('[data-rs-sec]'); for (var i = 0; i < sb.length; i++) setCls(sb[i], 'on', sb[i].getAttribute('data-rs-sec') === v.sec);
    var secW = secs.length * ((v.tree ? 52 : 44) + 6), spRoom = Math.max(0, (v.tree ? 362 : LY.shw - 2 - 2 * LPAD) - secW - 6 - 15);
    fitText(v.sp, window.SDDev && window.SDDev.money ? '\u221e' : commas(meta.sp), spRoom, 15, 11, 0, 1);
    // buttons
    var list = rsItems(meta, v.sec), key = v.sec + '|' + list.map(function (x) { return x.id; }).join(',') + '|' + (tm ? 't' : 'r');
    if (v.key !== key) {
      v.key = key; v.box.innerHTML = ''; v.btns = {};
      list.forEach(function (it) { var b = el('button', 'gb', rsBtnHtml(it)); b.type = 'button'; b.setAttribute('data-rs', it.id); v.box.appendChild(b); v.btns[it.id] = b; });
    }
    list.forEach(function (it) {
      var b = v.btns[it.id]; if (!b) return; b._it = it;
      var lvE = b.querySelector('.lv'), ct = b.querySelector('.ct em'), mk = b.querySelector('.ct .mk'), art = b.querySelector('.art svg');
      var can = rsCan(meta, it), own = false, far = false, mx = false, top = '', bot = '', tick = false;
      if (it.kind === 'tier') { own = it.own; far = !it.own && !it.next; top = ''; bot = own ? '' : commas(it.cost); tick = own;
        // the node's name on the tile (round 3: every tester called the grid of numbered dots wordless)
        var ops = D.tree.branches[it.wp][it.t], tnE = b.querySelector('.tn'), tnm = it.fork && !(own && it.pick !== undefined) ? ops.map(function (o) { return o.name; }).join(' or ') : ops[it.pick || 0].name;
        if (tnE && tnE._t !== tnm) { tnE._t = tnm; tnE.textContent = tnm; }
        var g = it.fork ? (it.pick ? 'node2b' : 'node2a') : (own ? 'node1f' : 'node1'); if (art && art._g !== g) { art._g = g; art.innerHTML = G[g]; } }
      else if (it.kind === 'mast') { top = String(it.lv); bot = commas(it.cost); }
      else if (it.kind === 'perm') { mx = it.lv >= it.max; top = String(it.lv); bot = mx ? 'MAX' : commas(it.cost); }
      else if (it.kind === 'award') { own = it.got; top = it.a.sp ? '+' + it.a.sp : ''; tick = it.got; bot = it.got ? '' : '–'; }
      lvE._h = null;
      if (top) fitText(lvE, top, LV_BESIDE, LV_MAX, 12, 0, 1); else setText(lvE, '');
      if (tick) { setHtml(ct, '<svg viewBox="0 0 16 16">' + I16.tick + '</svg>'); ct._t = null; mk.style.display = 'none'; ct.setAttribute('data-room', String(CT_ROOM)); ct.style.fontSize = '15px'; }
      else { ct._h = null; mk.style.display = (mx || it.kind === 'award') ? 'none' : ''; fitText(ct, bot, mx || it.kind === 'award' ? CT_ROOM + MARK : CT_ROOM, CT_MAX, 11, mx ? 0.12 : 0, 1); }
      var spendable = !tm && !own && !mx && !far && it.kind !== 'award';
      setCls(b, 'can', can); setCls(b, 'own', own); setCls(b, 'far', far); setCls(b, 'max', mx);
      setCls(b, 'poor', tm && !can && !own && !far && !mx && it.kind !== 'award');
      setCls(b, 'later', spendable); setCls(b, 'go', spendable && meta.sp >= (it.cost || Infinity));
      var lbl = (it.kind === 'tier' ? 'Tier ' + (it.t + 1) + ': ' + D.tree.branches[it.wp][it.t][it.pick || 0].name : it.kind === 'mast' ? 'Mastery level ' + it.lv : it.kind === 'perm' ? D.perm[it.k].name + ' level ' + it.lv : it.a.name) +
        (own ? ', owned' : it.kind === 'award' ? '' : mx ? ', at its top level' : ', ' + commas(it.cost) + ' SP' + (tm ? '' : ', after this run'));
      if (b._lbl !== lbl) { b._lbl = lbl; b.setAttribute('aria-label', lbl); }
    });
  }
  var resView = RView(resPane, false);
  resPane.addEventListener('touchmove', function (e) { if (!(e.touches && e.touches.length > 1)) e.stopPropagation(); }, { passive: true });
  // the skill-tree screen: the same look, as a grid, in place of the old tier list
  var treeEl = $('tree'), treeHead = $('treeHead'), treeBox = null, treeView = null;
  if (treeEl && treeHead) {
    treeBox = el('div'); treeBox.id = 'rsTree';
    treeEl.insertBefore(treeBox, treeHead.nextSibling);
    treeView = RView(treeBox, true);
    treeBox.addEventListener('touchmove', function (e) { if (!(e.touches && e.touches.length > 1)) e.stopPropagation(); }, { passive: true });
  }

  /* ---------- tabs and the panel: a tab opens it, and it is easy to close ---------- */
  var tab = '', upScroll = 0;   // tab: '' (closed) | 'up' | 'res'
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function setTab(t) {
    if (t !== 'up' && t !== 'res') { closeSheet(); return; }
    if (t === tab) return;
    var u = U(), was = tab;
    if (was === 'up') { upScroll = listBox.scrollTop || 0; releaseCam(); }
    tab = t; closeBubble(); stopHold(); endDrag();
    if (window.SDStats && window.SDStats.isOpen) window.SDStats.close();   // one panel at a time
    if (u && u.dockCollapsed && u.setDock) u.setDock(false);
    layout(); applyTab();
    if (t === 'up') {
      var s = u && u.state;
      if (s && s.levels && u.screen === 'run') { order = ''; renderSections(s); }
      listBox.scrollTop = upScroll; curK = ''; pickCur();
    }
    refresh();
  }
  function closeSheet() {
    if (!tab) return;
    if (tab === 'up') { upScroll = listBox.scrollTop || 0; releaseCam(); }
    tab = ''; m2Shown = false; curK = ''; tapK = ''; revealed = ''; closeBubble(); stopHold(); endDrag(); applyTab();
  }
  function applyTab() {
    setCls(tabUp, 'on', tab === 'up'); setCls(tabRes, 'on', tab === 'res');
    tabUp.setAttribute('aria-selected', tab === 'up' ? 'true' : 'false'); tabRes.setAttribute('aria-selected', tab === 'res' ? 'true' : 'false');
    tabUp.setAttribute('aria-expanded', tab === 'up' ? 'true' : 'false'); tabRes.setAttribute('aria-expanded', tab === 'res' ? 'true' : 'false');
    // hidden at once for the game; ui_motion.js slides it down and away, or back up if it is opened again half way
    setCls(sheet, 'hidden', !tab);
    if (tab) { setCls(upPane, 'hidden', tab !== 'up'); setCls(resPane, 'hidden', tab !== 'res'); setCls(mulBtn, 'hidden', tab === 'res'); }   // the buy amount is for scrap upgrades only
    sheet.setAttribute('aria-label', tab === 'res' ? 'Research' : 'Upgrades');
    setCls(dock, 'tab-res', tab === 'res');
  }
  // the same tab again closes the panel
  var mulBtn = el('button'); mulBtn.type = 'button'; mulBtn.id = 'shMul'; shHead.appendChild(mulBtn);
  tabUp.addEventListener('click', function () { if (tab === 'up') closeSheet(); else setTab('up'); });
  tabRes.addEventListener('click', function () {
    var u = U(), meta = u && u.meta;
    if (tab !== 'res' && meta && !treeOpen(meta)) {   // locked: say when, and leave the Upgrades panel where it is (it used to swap for an empty padlock page)
      if (u.toast) u.toast('Research opens at wave ' + (CMD ? CMD.wave(CMD.unlockLv('tree')) : 11));
      if (window.SDAudio) window.SDAudio.cue('deny'); return; }
    if (tab === 'res') closeSheet(); else setTab('res'); });
  // the X
  shX.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  // buy amount, top left of the panel: tap to cycle ×1 → ×10 → MAX
  function paintMul() { var m = MULT[multI]; setHtml(mulBtn, '<small>BUY</small>' + (m === 'max' ? 'MAX' : '×' + m)); mulBtn.setAttribute('aria-label', 'Buy amount ' + (m === 'max' ? 'max' : m)); }
  paintMul();
  mulBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  mulBtn.addEventListener('click', function (ev) { ev.stopPropagation(); multI = (multI + 1) % MULT.length; keepMul(); paintMul(); refresh(); });
  shX.addEventListener('click', function (ev) { ev.stopPropagation(); closeSheet(); });
  // the grab handle: swipe down (or tap) closes; a short pull springs back
  var drag = null, SWIPE_PX = 60;
  function endDrag() { drag = null; setCls(sheet, 'drag', false); if (sheet.style.transform) sheet.style.transform = ''; }
  shHead.addEventListener('pointerdown', function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest('#shX')) return;
    drag = { id: ev.pointerId, y: ev.clientY, dy: 0 }; setCls(sheet, 'drag', true);
    if (shHead.setPointerCapture && ev.pointerId !== undefined) { try { shHead.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ } }
  });
  shHead.addEventListener('pointermove', function (ev) {
    if (!drag || drag.id !== ev.pointerId) return;
    var dy = ev.clientY - drag.y; drag.dy = isFinite(dy) ? Math.max(0, dy) : 0;
    sheet.style.transform = drag.dy ? 'translateY(' + Math.round(drag.dy) + 'px)' : '';
  });
  shHead.addEventListener('pointerup', function (ev) {
    var d = drag; if (!d || d.id !== ev.pointerId) return; endDrag();
    if (d.dy > SWIPE_PX || d.dy < 8) closeSheet();
  });
  shHead.addEventListener('pointercancel', endDrag);
  shHead.addEventListener('touchmove', function (ev) { if (ev.cancelable) ev.preventDefault(); }, { passive: false });
  // a tap on the battle closes it (a drag or pinch there moves the camera instead, and the panel stays)
  var outTap = null, TAP_PX = 12, TAP_MS = 450;
  document.addEventListener('pointerdown', function (ev) {
    if (!tab) { outTap = null; return; }
    if (ev.target !== canvasEl) return;
    if (outTap && outTap.id !== ev.pointerId) { outTap.multi = true; return; }
    outTap = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: nowMs(), multi: false, moved: false };
  }, true);
  document.addEventListener('pointermove', function (ev) {
    if (!outTap || outTap.id !== ev.pointerId) return;
    if (Math.hypot(ev.clientX - outTap.x, ev.clientY - outTap.y) > TAP_PX) outTap.moved = true;
  }, true);
  document.addEventListener('pointerup', function (ev) {
    var o = outTap; if (!o || o.id !== ev.pointerId) return; outTap = null;
    if (!tab || o.multi || o.moved || nowMs() - o.t > TAP_MS) return;
    var ir = IR(); if (ir && ir.gunAt && ir.gunAt(ev.clientX, ev.clientY)) return;   // a tap on a gun shows that gun in the panel instead
    closeSheet();
  }, true);
  document.addEventListener('pointercancel', function (ev) { if (outTap && outTap.id === ev.pointerId) outTap = null; }, true);
  // Escape (desktop): the bubble first, then the panel
  document.addEventListener('keydown', function (ev) { if (ev.key !== 'Escape' || !tab) return; if (bub.on) closeBubble(); else closeSheet(); });
  tabUp.innerHTML = '<svg viewBox="0 0 20 20">' + I16.up + '</svg><span class="tl"></span><i class="dot"></i>';
  tabRes.innerHTML = '<svg viewBox="0 0 20 20">' + I16.res + '</svg><span class="tl"></span><b class="lk7"></b>';
  var TAB_ROOM = 92 - 2 - 8;
  fitText(tabUp.querySelector('.tl'), 'UPGRADES', TAB_ROOM, 11, 11, 0.08, 1);
  fitText(tabRes.querySelector('.tl'), 'RESEARCH', TAB_ROOM, 11, 11, 0.08, 1);
  [tabUp, tabRes].forEach(function (b) { b.querySelector('.tl').style.letterSpacing = '.08em'; });
  var tabDot = tabUp.querySelector('.dot'), tabRes7 = tabRes.querySelector('.lk7'), tabResIc = tabRes.querySelector('svg');
  applyTab();

  /* ---------- Command Core line under the wave bar ---------- */
  var cmdLine = el('div', 'hidden'); cmdLine.id = 'cmdLine'; cmdLine.setAttribute('role', 'button');
  cmdLine.innerHTML = '<span class="hex"><svg viewBox="0 0 24 24"><path d="M12 1.5l9.1 5.25v10.5L12 22.5l-9.1-5.25V6.75z"/></svg><b></b></span><span class="cbar"><i></i></span><span class="cgoal"></span><span class="crew"></span>';
  if (topEl) topEl.appendChild(cmdLine);
  var cLv = cmdLine.querySelector('.hex b'), cFill = cmdLine.querySelector('.cbar i'), cGoal = cmdLine.querySelector('.cgoal'), cRew = cmdLine.querySelector('.crew');
  cmdLine.addEventListener('click', function () { toggleBubble({ kind: 'cmd' }, cmdLine); });
  function renderCmd(s) {
    var u = U(), on = cmdOn() && u && u.screen === 'run' && s && s.meta && !!CMD.goal(s.meta, s);   // unlocks first, then wave awards; gone when both are done
    setCls(cmdLine, 'hidden', !on);
    if (!on) return;
    var meta = s.meta, g = CMD.goal(meta, s), n = g.next, f = 1, goal = '';
    fitText(cLv, String(CMD.commander(meta, s)), 20, 12, 9, 0);
    if (n) {
      if (n.sp && n.have >= n.wave) { setCls(cmdLine, 'foe', false); goal = commas(n.sp) + ' SP'; f = Math.max(0, Math.min(1, n.haveSp / n.sp)); }
      else { var nk = n.adds[0] || n.foes[0], foe = !n.adds[0] && !!n.foes[0];   // a threat reads as one (round 3: testers hunted the shop for a Warden to buy)
        goal = (nk ? String(CMD.info(nk).name).toUpperCase() + (foe ? (/S$/.test(String(CMD.info(nk).name).toUpperCase()) ? ' ATTACK' : ' ATTACKS') : '') + ' \u00b7 ' : '') + 'WAVE ' + g.wave; setCls(cmdLine, 'foe', foe); f = Math.max(0, Math.min(1, (Math.min(g.have, g.wave) - g.base) / Math.max(1, g.wave - g.base))); }
      var k = n.adds[0] || n.foes[0] || '', rk = k + '|' + n.lv;
      if (cRew._k !== rk) { cRew._k = rk; if (window.SDMotion) window.SDMotion.swap(cRew); cRew.innerHTML = SPR[k] ? sprite(k, 22) : '<svg viewBox="0 0 16 16">' + (I16[k] || I16.pref) + '</svg>'; }
      cmdLine.setAttribute('aria-label', 'Level ' + CMD.commander(meta, s) + ', next unlock at ' + goal.toLowerCase() + ': ' + n.adds.map(function (x) { return CMD.info(x).name; }).join(', '));
    } else {
      setCls(cmdLine, 'foe', false); goal = '+' + g.sp + ' SP \u00b7 WAVE ' + g.wave; f = Math.max(0, Math.min(1, (g.have - g.base) / Math.max(1, g.wave - g.base)));
      if (cRew._k !== 'award') { cRew._k = 'award'; cRew.innerHTML = '<svg viewBox="0 0 20 20">' + I16.awards + '</svg>'; }
      cmdLine.setAttribute('aria-label', 'Level ' + CMD.commander(meta, s) + ', clear wave ' + g.wave + ' for ' + g.sp + ' SP');
    }
    fitText(cGoal, goal, 190, 11, 9, 0.1, 1);
    var fs = f.toFixed(3); if (cFill._f !== fs) { cFill._f = fs; cFill.style.transform = 'scaleX(' + fs + ')'; }
  }

  /* ---------- per frame ---------- */
  /* the fight goes on behind the open panel (round 6 live-play: a first-timer lost 228 health in 9 s while shopping, EMP ready
     the whole time). A Warden about to ram, or a big hit, shows as a red pill on the panel's header for ALERT_MS (never over the
     field); a tap on it closes the panel. The panel never pauses the fight (owner: no pausing). */
  var ALERT_MS = 1800, shAlert = el('button', 'hidden'); shAlert.id = 'shAlert'; shAlert.type = 'button';
  if (sheet && sheet.parentElement) sheet.parentElement.appendChild(shAlert);   // (outside the panel: it clips its edges)
  shAlert.addEventListener('click', function (e) { e.stopPropagation(); closeSheet(); });
  function renderAlert(s) {
    var R = window.SDRender, a = R && R.alert, now = nowMs(), on = !!(tab && a && s && !s.overrun && now - a.at < ALERT_MS);
    setCls(shAlert, 'hidden', !on); if (!on) return;
    // on the panel's own header, between BUY and the close button: never over the field
    var top = Math.round(sheet.offsetTop + 3) + 'px'; if (shAlert.style.top !== top) shAlert.style.top = top;
    var t = (a.k === 'ram' ? '\u26a0 ' : '') + a.text;
    if (shAlert._t !== t) { shAlert._t = t; shAlert.textContent = t; }
  }
  function refresh() {
    var u = U(), s = u && u.state, meta = u && u.meta;
    renderAlert(u && u.screen === 'run' ? s : null);
    if (u && s && s.levels && u.screen === 'run' && tab === 'up') renderSections(s);
    renderCmd(s);
    if (meta) {
      var open = treeOpen(meta);
      setCls(tabRes, 'locked', !open);
      setText(tabRes7, open ? '' : String(CMD ? CMD.wave(CMD.unlockLv('tree')) : 11));
      if (tabResIc._lk !== open) { tabResIc._lk = open; tabResIc.innerHTML = open ? I16.res : I16.lock; }
      tabRes.setAttribute('aria-label', open ? 'Research' : 'Research opens at wave ' + (CMD ? CMD.wave(CMD.unlockLv('tree')) : 11));
      if (tab === 'res' && u.screen === 'run') renderView(resView);
      if (treeView && u.screen === 'tree') renderView(treeView);
    }
    var n = ready(), showDot = n > 0 && tab !== 'up';
    setCls(tabDot, 'on', showDot); if (showDot) fitText(tabDot, String(n), 30, 11, 9, 0);
    var spd = $('speedBtn'); if (spd && spd.textContent) fitText(spd, spd.textContent, 50 - 2 - 8, 14, 10, 0, 1);
    // prestige value: sized to its button
    var pv = $('prestigeBtn'), pvt = pv && pv.querySelector('.pv'); if (pvt && pvt.textContent) { var p = fitPx(pvt.textContent, 72 - 2 - 8 - 14 - 4, 12, 9, 0, 1) || 9; if (pvt._p !== p) { pvt._p = p; pvt.style.fontSize = p + 'px'; pvt.setAttribute('data-room', String(72 - 2 - 8 - 14 - 4)); } }
    if (bub.on) renderBubble();
  }
  function ready() {
    var u = U(), s = u && u.state; if (!s || !s.levels) return 0;
    var n = 0, list = items(s); for (var i = 0; i < list.length; i++) if (canBuy(s, list[i])) n++;
    return n;
  }
  // a buy made somewhere else (the gun card on the planet): flash its button too
  function bought(wp) { var t = tiles[wp]; if (t) anim(t.btn, 'flash'); refresh(); }
  // Command level-up: the line glows; a newly opened defense gets its section (the list is not scrolled: the player's place stays)
  function handle(evs) {
    for (var i = 0; i < evs.length; i++) if (evs[i].k === 'cmdup') {
      anim(cmdLine, 'lvup');
      var a = evs[i].adds || []; for (var j = 0; j < a.length; j++) if (railKey(a[j])) { order = ''; refresh(); }
    }
  }
  var lastS = null, nextT = 0, lastScreen = null;
  function frame(now) {
    requestAnimationFrame(frame);
    holdStep(now);
    var u = U(), s = u && u.state;
    if (s !== lastS) { lastS = s; order = ''; stopHold(); closeBubble(); seenNew = {}; upScroll = 0; listBox.scrollTop = 0; closeSheet(); }
    if (u && u.screen !== lastScreen) { lastScreen = u.screen; closeBubble(); if (u.screen !== 'run') closeSheet(); }
    if (now < nextT) return;
    nextT = now + 100;
    refresh();
    keepAim();
  }
  requestAnimationFrame(frame);
  window.addEventListener('blur', stopHold);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopHold(); });

  var API = {
    ready: ready, bought: bought, refresh: refresh, handle: handle, buy: buy, items: function () { var u = U(); return items(u && u.state); },
    // tab: '' when the panel is closed, 'up' or 'res' while it is open
    setTab: setTab, get tab() { return tab; }, get isOpen() { return !!tab; }, closeSheet: closeSheet,
    // open the Upgrades panel on defense k (its section becomes the current one)
    open: function (k) { setTab('up'); refresh(); if (!tiles[k] || tiles[k].sec.parentNode !== listBox) return false; showSec(k); return true; },
    show: showSec,
    // the tutorial: bring section k to the top once per opening (later scrolling is the player's)
    // bring a row fully into view, once; after that the scrolling is the player's. (It used to skip the row already counted as
    // current even when it was half under the edge, and a scroll cut short by a redraw was never finished: the tutorial's light
    // then sat over the tab bar and a tap on it hit the wrong thing.)
    reveal: function (k) {
      if (tab !== 'up') return;
      var n = nowMs(); if (revealed === k && (!revealAt || n - revealAt < 600)) return;
      if (revealed === k && inView(k)) { revealAt = 0; return; }
      if (n - listTapAt < LIST_BUSY && !inView(k)) return;   // the player is buying down the list: it doesn't move under their thumb (frame film 2026-12-25: taps bought Mortar after a prompt scrolled to it); it comes once they pause
      revealed = k; revealAt = n; showSec(k);
    },
    // is row k (its buy button's middle) inside the visible part of the list, and bring it back if not
    inView: function (k) { var t = tiles[k]; if (!t || t.sec.parentNode !== listBox) return true; var r = t.btn.getBoundingClientRect(), v = listBox.getBoundingClientRect(), m = r.top + r.height / 2; return m > v.top + 4 && m < v.bottom - 4; },
    bringBack: function (k) { if (tab === 'up') showSec(k); },
    get current() { return curK; },
    close: function () { closeBubble(); closeSheet(); }, closeBubble: closeBubble, get bubble() { return bub.on; }, bubbleEl: bubEl,
    sheetEl: sheet, listEl: listBox, layout: function () { return LY; }, visArea: visArea,
    upSecEl: function (k) { var t = tiles[k]; return t && t.sec.parentNode === listBox ? t.sec : null; },
    btnEl: function (k) { var t = tiles[k]; return t && t.sec.parentNode === listBox ? t.btn : (lockTile && lockTile.tz && (lockTile.tz.k === k || k === 'lock') ? lockTile.sec : null); },
    infoEl: function (k) { var t = tiles[k]; return t && t.sec.parentNode === listBox ? t.sec : null; },
    chipsEl: function (k) { k = k || curK; return tab === 'up' && bub.on && bub.on.kind === 'gun' && bub.on.k === k ? bubEl.querySelector('.tsel') : null; },
    get mult() { return MULT[multI]; }, setMult: function (i) { multI = Math.max(0, Math.min(MULT.length - 1, i | 0)); keepMul(); paintMul(); refresh(); }, mulEl: function () { return mulBtn; }, plan: function (k) { var u = U(), s = u && u.state; return s && s.levels ? plan(s, k) : null; },
    lockEl: function () { return lockTile ? lockTile.sec : null; },
    // where the strike button and the perk card sit: above the panel while it is open
    lowTop: function () { return tab ? LY.top : 0; },
    secEl: function (id, inTree) { var v = inTree ? treeView : resView; return v ? v.secs.querySelector('[data-rs-sec="' + id + '"]') : null; },
    nextBuyEl: function () { return treeBox ? treeBox.querySelector('.gb.can') : null; },
    showSection: function (id, inTree) { var v = inTree ? treeView : resView; if (v) { v.sec = id; renderView(v); } },
    cmdEl: cmdLine, tabUpEl: tabUp, tabResEl: tabRes, treeEl: treeBox,
    capLv: capLv, statLines: statLines, measure: measure, fitPx: fitPx,
    metrics: { RH: RH, RGAP: RGAP, BUYW: BUYW, BTN_W: BTN_W, LV_BESIDE: LV_BESIDE, LV_WIDE: LV_WIDE, CT_ROOM: CT_ROOM, BUB_IN: BUB_IN, TAB_ROOM: TAB_ROOM, HOLD_MS: HOLD_MS, REPEAT_MS: REPEAT_MS,
      SH_VH: SH_VH, SH_MAXF: SH_MAXF, GAP: GAP, LOCK_H: LOCK_H, PAN_T: PAN_T, get stride() { return stride(); } }
  };
  window.SDRail = window.SDArmory = API;
  window.SDCommandUI = { capLv: capLv };
})();
