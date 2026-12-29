/* Stardiver: Planet Defense — HUD additions: numbers on the HUD, phone ergonomics, pause and the reduce-flashes setting.
   - planet health as an exact total next to the zone dots ("712 / 800")
   - each upgrade button: a target-preference chip (closest / furthest / largest, kept in meta.pref) and what the next
     level gives (damage per hit before and after, x2 when the next level is a milestone). Works for any .up[data-wp].
   - stats and pause buttons, a Paused card, text of at least 11 px and hit areas of at least 44 px on the main buttons
   - settings rows: reduce flashes and shake (Auto follows the system's reduce-motion setting), open the stats panel
   Hooks in ui.js: the frame loop reads SDHud.paused; the settings card calls SDHud.settingsRows(). */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim;
  if (!D || !Sim || !document.getElementById('strip')) return;
  var KEY = 'stardiver_hud_v1';
  var PSHORT = { closest: 'NEAR', furthest: 'FAR', largest: 'BIG' };   // chip text; the full word is in the label, toast and stats panel

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function setText(e, t) { if (e._t !== t) { e._t = t; e.textContent = t; } }
  function setHtml(e, h) { if (e._h !== h) { e._h = h; e.innerHTML = h; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function U() { return window.SDUI || null; }
  function cap(t) { t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); }
  function fmtBig(n) { var u = U(); return u && u.fmt ? u.fmt(n) : String(Math.floor(n)); }
  // compact damage figure for the button: 3 significant digits
  function cpt(n) { if (!isFinite(n)) return '0'; return n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n < 1000 ? String(Math.round(n)) : fmtBig(n); }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ---------- settings store (this device only) ---------- */
  var cfg = { calm: 'auto' };
  try { var raw = window.localStorage.getItem(KEY); if (raw) { var o = JSON.parse(raw); if (o && ['auto', 'on', 'off'].indexOf(o.calm) >= 0) cfg.calm = o.calm; } } catch (e) { /* blocked */ }
  function saveCfg() { try { window.localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* blocked */ } }
  var mq = null; try { mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { mq = null; }
  function sysCalm() { return !!(mq && mq.matches); }
  function calmOn() { return cfg.calm === 'on' || (cfg.calm === 'auto' && sysCalm()); }
  function applyCalm() {
    var on = calmOn();
    if (window.SDRender) window.SDRender.calm = on;
    document.body.classList.toggle('sdh-calm', on);
  }
  if (mq) { var onMq = function () { applyCalm(); }; if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq); }

  /* ---------- styles ---------- */
  var css = [
    // text: nothing under 11 px (Apple's minimum)
    '#waveLbl,#spBox,#bossName,#bossTag,#recenter,#readyBadge,.up .lv,.up .hint,.up .pow,#prestigeBtn .pv,.banner .small,#tabs button,#tabs .tc,.tierHead,.opt .pk,.sectionTitle,#settings .sndOn{font-size:11px}',
    '.up .nm{font-size:11px;letter-spacing:.06em}',
    '#prog #shield b{font-size:11px;letter-spacing:.2em}',
    '#stack{margin-top:6px}',
    // tap targets: 44 pt hit areas without growing what is drawn (invisible ::after pads)
    '#sndBtn,#gearBtn{width:30px;height:30px;min-height:30px;position:relative}#sndBtn{margin-right:4px}',
    '#sndBtn::after,#gearBtn::after{content:"";position:absolute;left:-9px;right:-9px;top:-9px;bottom:-9px}',
    '#recenter{position:relative}#recenter::after{content:"";position:absolute;left:-4px;right:-4px;top:-6px;bottom:-10px}',
    '#dockRow .up{min-height:64px}.side{position:relative}',
    '#speedBtn::after{content:"";position:absolute;left:-3px;right:-6px;top:-16px;bottom:-3px}',
    '#prestigeBtn::after{content:"";position:absolute;left:-3px;right:-6px;top:-3px;bottom:-16px}',
    // top bar: planet health (left) | the wave number, big (centre) | scrap, SP and menu (right)
    '#top{padding-top:calc(var(--sat) + 8px);background:linear-gradient(180deg,rgba(4,7,15,.92) 0%,rgba(4,7,15,.64) 62%,rgba(4,7,15,0) 100%)}',
    '#strip{height:auto;display:grid;grid-template-columns:1fr auto 1fr;align-items:start;gap:10px}',
    '#hudL,#hudR{min-width:0;display:flex;padding-top:6px}#hudL{flex-direction:column;gap:5px}#hudR{justify-content:flex-end;align-items:flex-start;gap:8px}',
    '#hudC{display:flex;flex-direction:column;align-items:center;min-width:112px}',
    '#waveLbl{flex-direction:column;align-items:center;gap:0;font-size:10px;letter-spacing:.32em;padding-left:.32em;line-height:1;color:var(--dim)}',
    '#waveNum{display:block;font-size:38px;font-weight:700;letter-spacing:-.01em;line-height:1;margin-top:2px;color:#fff;',
    'text-shadow:0 0 14px rgba(255,240,200,.25),0 1px 2px rgba(0,0,0,.9);transition:color .3s,text-shadow .3s}',
    '#waveNum.bump{animation:sdhBump .55s var(--ease)}@keyframes sdhBump{0%{transform:scale(1)}18%{transform:scale(1.3);color:var(--accent)}100%{transform:scale(1)}}',
    '#hudC.dread #waveNum{color:#ff6b80;text-shadow:0 0 16px rgba(226,52,79,.6),0 1px 2px rgba(0,0,0,.9)}#hudC.dread #waveLbl{color:#ff8a9b}',
    '#waveLbl #sdModTag{font-size:10px;line-height:1;margin-top:4px;letter-spacing:.2em;padding-left:.2em}',
    '#hudC #prog{width:118px;height:4px;margin:8px 0 0;gap:3px}#hudC .seg{height:4px}#hudC #notch{display:none}',
    '#pips,#sndBtn,#spacer{display:none !important}',
    // planet health: number over the health bar, the shield bar under it
    '#sdhHpRow{display:flex;align-items:center;gap:6px;height:16px}',
    // named, like WAVE in the middle (round 3: four of five testers read the bare 800 as money, or could not tell the two bars apart)
    '#sdhLbl{font-size:10px;letter-spacing:.24em;line-height:1;color:var(--dim);margin-bottom:3px;white-space:nowrap}#sdhLbl i{font-style:normal;color:var(--em)}',
    '#sdhHpRow svg{width:13px;height:13px;flex:none;fill:none;stroke:var(--dim);stroke-width:1.5}',
    '#sdhHp{font-size:17px;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums;letter-spacing:.01em;white-space:nowrap;transition:color .3s}',
    '#sdhHp.low{color:var(--crimson)}#sdhHp.hit{color:#ff8a9b}',
    // one recessed gauge: health over shield (two loose hairlines read as dividers, not bars)
    '#sdhBars{display:flex;flex-direction:column;gap:2px;width:100%;max-width:118px;padding:3px;border-radius:6px;background:rgba(0,0,0,.4);box-shadow:inset 0 0 0 1px rgba(255,240,200,.09)}',
    '#sdhHpBar{height:5px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}',
    '#sdhHpBar i{display:block;height:100%;background:rgba(255,248,230,.85);transform-origin:left center;transition:transform .25s linear,background .3s}',
    '#sdhHpBar.low i{background:var(--crimson)}',
    '#hudL #shield{position:static;height:3px;display:block}#hudL #shield b{display:none}#hudL #shield .tr{height:3px;border-radius:2px;background:rgba(77,255,154,.14)}',
    '#hudL #shield .tr i{background:rgba(77,255,154,.9);box-shadow:0 0 6px rgba(77,255,154,.5)}',
    '#hudL #shield.down .tr{background:rgba(226,52,79,.16)}#hudL #shield.hit .tr i{background:#d2ffe4}',
    // scrap over SP, right-aligned
    // scrap and SP as pills, like money in a game, not loose text
    '#hudR{padding-top:2px}#hudR #res{flex-direction:column;align-items:flex-end;gap:5px;padding-top:0}',
    '#hudR #scrapVal,#hudR #spBox{display:inline-flex;align-items:center;white-space:nowrap;border-radius:13px;background:rgba(0,0,0,.42);box-shadow:inset 0 0 0 1px rgba(255,198,90,.2)}',
    '#hudR #scrapVal{height:26px;padding:0 11px 0 10px;font-size:16px;font-weight:700;line-height:26px}#hudR #scrapVal::before{width:6px;height:6px;margin-right:7px;transform:rotate(45deg)}',
    '#hudR #spBox{height:22px;padding:0 10px 0 9px;font-size:11px;letter-spacing:.1em;box-shadow:inset 0 0 0 1px rgba(143,216,255,.2)}#hudR #spVal{font-size:13px;margin-right:4px}',
    '#hudR #gearBtn{width:34px;height:34px;min-height:34px;margin:-4px -4px 0 0;flex:none;background:rgba(0,0,0,.42);border-color:rgba(255,240,200,.14);color:var(--wd)}#hudR #gearBtn svg{width:16px;height:16px}',
    '@media (max-width:360px){#strip{gap:6px}#hudC{min-width:100px}#hudC #prog{width:100px}#hudR{gap:4px}#hudR #scrapVal,#sdhHp{font-size:15px}#hudR #scrapVal{padding:0 8px}#waveNum{font-size:34px}}',
    // Command Core line: secondary, under the bar
    // Command Core line: the next unlock as a centred capsule, its progress along the bottom edge (a loose full-width bar read as a divider)
    '#top #cmdLine{width:min(272px,calc(100% - 8px));justify-content:center;height:28px;margin:7px auto 3px;padding:0 13px 0 5px;gap:7px;border-radius:14px;',
    'background:rgba(22,19,16,.8);box-shadow:inset 0 0 0 1px rgba(255,198,90,.22)}#top #cmdLine.foe{box-shadow:inset 0 0 0 1px rgba(226,52,79,.32)}',
    '#top #cmdLine .hex{width:18px;height:18px}#top #cmdLine .hex svg{width:18px;height:18px}#top #cmdLine .hex b{line-height:18px;font-size:10px !important}',
    '#top #cmdLine .cbar{position:absolute;left:14px;right:14px;bottom:-1px;height:2px;flex:none;background:rgba(255,198,90,.14)}#top #cmdLine.foe .cbar i{background:#ff6b80}',
    '#top #cmdLine .cgoal{color:var(--ww);font-size:11px !important;overflow:hidden;text-overflow:ellipsis}',
    '#top #cmdLine .crew{order:-1;width:20px;height:20px;border-style:solid;border-color:rgba(255,198,90,.4)}#top #cmdLine .crew svg{inset:2px}',
    // stats + pause buttons under the top strip, right edge
    '#sdhRail{position:absolute;right:calc(var(--sar) + 8px);top:100%;margin-top:10px;display:flex;flex-direction:column;gap:8px;pointer-events:none}',
    '#sdhRail button{pointer-events:auto;position:relative;width:36px;height:36px;min-height:36px;padding:0;border-radius:50%;border-color:var(--hair2);',
    'background:var(--glass);color:var(--dim);display:flex;align-items:center;justify-content:center}',
    '#sdhRail button::after{content:"";position:absolute;left:-6px;right:-6px;top:-6px;bottom:-6px}',
    '#sdhRail button.on{color:var(--accent);border-color:rgba(255,198,90,.5)}#sdhRail svg{width:16px;height:16px}',
    // paused card
    '#sdhPaused{position:absolute;inset:0;z-index:13;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}',
    '#sdhPaused .pb{font-size:13px;font-weight:600;letter-spacing:.42em;padding-left:.42em;color:var(--text);text-shadow:0 0 12px rgba(0,0,0,.9)}',
    '#sdhPaused button{pointer-events:auto;min-height:44px;padding:0 22px;font-size:13px;letter-spacing:.2em;background:var(--glass-hi)}',
    // upgrade buttons: target chip in place of the x2 hint, next-level gain on a third line
    '.up .hint{display:none}',
    '.up .sdh-chip{position:relative;flex:none;font-size:11px;font-weight:600;letter-spacing:.06em;line-height:1;padding:3px 5px;border-radius:6px;',
    'border:1px solid rgba(255,198,90,.32);color:var(--accent);background:rgba(255,198,90,.06);touch-action:none}',
    '.up .sdh-chip::after{content:"";position:absolute;left:-6px;right:-6px;top:-7px;bottom:-7px}',
    '.up.poor .sdh-chip{opacity:.75}',
    '.up .sdh-gain{font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;letter-spacing:.01em}',
    '.up .sdh-gain.x2{color:var(--gold);font-weight:600}',
    // settings rows
    '#settings .sdh-opt{min-height:36px;min-width:64px;padding:0 10px;position:relative;white-space:nowrap;font-size:11px;font-weight:600;letter-spacing:.14em;border-color:var(--hair);background:transparent;color:var(--dim)}',
    '#settings .sdh-opt::after{content:"";position:absolute;inset:-6px}#settings .sdh-opt.danger{color:#ff8a9b;border-color:rgba(226,52,79,.45)}',
    '#settings .sdh-opt.on{color:var(--accent);border-color:rgba(255,198,90,.4)}',
    // reduce flashes / motion: no shaking or scaling UI animations either
    '.sdh-calm .up.shake,.sdh-calm .pip.hit,.sdh-calm .up.pulse,.sdh-calm .side.pulse,.sdh-calm .seg.cur i{animation:none !important}',
    '.sdh-calm .banner{animation-name:sdhFade !important}@keyframes sdhFade{0%{opacity:0}20%{opacity:1}75%{opacity:1}100%{opacity:0}}'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- top bar: planet health | WAVE n (the hero) | scrap, SP, menu ---------- */
  var strip = $('strip'), waveLbl = $('waveLbl'), hpEl = null, hpBar = null, hudC = null, waveNumEl = $('waveNum');
  if (strip && waveLbl) {
    var L = el('div'); L.id = 'hudL';
    var C = el('div'); C.id = 'hudC'; hudC = C;
    var R = el('div'); R.id = 'hudR';
    var hr = el('div'); hr.id = 'sdhHpRow';
    hr.innerHTML = '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M2.2 9.6c3.6 1.2 8 1.2 11.6-1.4"/></svg>';
    hpEl = el('span'); hpEl.id = 'sdhHp'; hpEl.setAttribute('aria-label', 'Planet health'); hr.appendChild(hpEl);
    var bars = el('div'); bars.id = 'sdhBars';
    hpBar = el('div'); hpBar.id = 'sdhHpBar'; hpBar.appendChild(el('i')); bars.appendChild(hpBar);
    var shEl = $('shield'); if (shEl) bars.appendChild(shEl);
    var lb = el('div'); lb.id = 'sdhLbl'; lb.innerHTML = 'PLANET <i>\u00b7 SHIELD</i>'; L.appendChild(lb);
    L.appendChild(hr); L.appendChild(bars);
    C.appendChild(waveLbl); var pg = $('prog'); if (pg) C.appendChild(pg);
    var res = $('res'), gear = $('gearBtn'); if (res) R.appendChild(res); if (gear) R.appendChild(gear);
    strip.insertBefore(R, strip.firstChild); strip.insertBefore(C, R); strip.insertBefore(L, C);
  }

  /* ---------- stats button (owner: "no pause buttons ever", so there is no pause control) ---------- */
  var IC_STATS = '<svg class="ic" viewBox="0 0 16 16"><path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5"/></svg>';
  var rail = el('div'); rail.id = 'sdhRail';
  var statsBtn = el('button', '', IC_STATS); statsBtn.id = 'statsBtn'; statsBtn.setAttribute('aria-label', 'Battle stats');
  rail.appendChild(statsBtn);
  ($('top') || document.body).appendChild(rail);
  var H = window.SDHud = { paused: false };
  function setPaused() { H.paused = false; }
  statsBtn.addEventListener('click', function () { if (window.SDStats) window.SDStats.toggle(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.target && /INPUT|TEXTAREA/.test(ev.target.tagName)) return;
    var u = U(); if (!u || u.screen !== 'run') return;
    if (ev.key === 'Escape' && window.SDStats && window.SDStats.isOpen) window.SDStats.close();
  });

  /* ---------- upgrade buttons: target chip + next-level gain ---------- */
  var ups = [];   // { btn, wp, chip, gain }
  function wpName(wp, btn) {
    var W = D.weapons && D.weapons[wp]; if (W && W.name) return W.name;
    var nm = btn && btn.querySelector('.nm'); var t = nm ? nm.textContent.trim() : '';
    return t ? cap(t.toLowerCase()) : cap(wp);
  }
  function curPref(wp) { var u = U(), s = u && u.state, m = u && u.meta;
    return (s && s.meta ? Sim.pref(s, wp) : (m && m.pref && m.pref[wp])) || 'closest'; }
  function toast(text) {
    var box = $('toasts'); if (!box) return;
    var old = box.querySelector('.sdh-toast'); if (old) { if (window.SDMotion) window.SDMotion.leave(old); else old.remove(); }
    var t = el('div', 'toast sdh-toast'); t.textContent = text; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 2700);
  }
  function cyclePref(wp, btn) {
    var u = U(), meta = u && u.meta; if (!meta) return;
    var P = Sim.PREFS, n = P[(P.indexOf(curPref(wp)) + 1) % P.length];
    if (!Sim.setPref(meta, wp, n)) return;
    if (u.save) u.save();
    toast(wpName(wp, btn) + ' target: ' + (PSHORT[n] || n));
    refresh();
  }
  function scan() {
    var list = document.querySelectorAll('.up[data-wp]');
    for (var i = 0; i < list.length; i++) {
      var b = list[i]; if (b._sdh) continue;
      var wp = b.getAttribute('data-wp'), rows = b.querySelectorAll('.r');
      var chip = el('span', 'sdh-chip'); chip.setAttribute('role', 'button');
      var gain = el('span', 'sdh-gain');
      var row2 = rows[1] || b, row3 = el('span', 'r sdh-r3');
      row2.appendChild(chip); row3.appendChild(gain);
      var tick = b.querySelector('.tick'); if (tick) b.insertBefore(row3, tick); else b.appendChild(row3);
      (function (wp, b) {
        chip.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); ev.preventDefault(); cyclePref(wp, b); });
        chip.addEventListener('click', function (ev) { ev.stopPropagation(); ev.preventDefault(); });
      })(wp, b);
      b._sdh = true;
      ups.push({ btn: b, wp: wp, chip: chip, gain: gain });
    }
  }
  function statsOpen() { var u = U(), s = u && u.state, m = u && u.meta; return !Sim.cmdOn || !Sim.cmdOn() || (m ? Sim.cmdHas(m, 'stats') : !!(s && Sim.unlocked(s, 'stats'))); }
  H.statsOpen = statsOpen;
  function hitAt(s, wp, L) { return window.SDStats ? window.SDStats.hitAt(s, wp, L) : null; }
  function refresh() {
    var u = U(), s = u && u.state; if (!s || !s.levels) return;
    var de = (D.power && D.power.doubleEvery) || 25;
    for (var i = 0; i < ups.length; i++) {
      var o = ups[i], L = s.levels[o.wp];
      var p = curPref(o.wp);
      setText(o.chip, PSHORT[p] || p.toUpperCase());
      if (o.chip._p !== p) { o.chip._p = p; o.chip.setAttribute('aria-label', 'Target ' + p + ' first. Tap to change'); }
      if (L === undefined) { setText(o.gain, ''); continue; }
      var a = hitAt(s, o.wp, L), b = hitAt(s, o.wp, L + 1), x2 = (L + 1) % de === 0;
      if (a === null || b === null) { setText(o.gain, x2 ? '×2 next level' : '×2 at ' + (Math.floor(L / de) + 1) * de); setCls(o.gain, 'x2', x2); continue; }
      setText(o.gain, (x2 ? '×2 ' : '') + cpt(a) + '→' + cpt(b));
      setCls(o.gain, 'x2', x2);
      var lbl = 'Damage per hit ' + a.toFixed(2) + ' now, ' + b.toFixed(2) + ' at level ' + (L + 1) + (x2 ? ' (×2 milestone)' : '');
      if (o.gain._l !== lbl) { o.gain._l = lbl; o.gain.setAttribute('aria-label', lbl); o.gain.title = lbl; }
    }
  }
  H.refresh = refresh;

  /* ---------- settings rows (ui.js openSettings appends these) ---------- */
  function calmLabel() { return cfg.calm === 'auto' ? 'AUTO · ' + (sysCalm() ? 'ON' : 'OFF') : cfg.calm.toUpperCase(); }
  var HP = window.SDHaptics;
  H.settingsRows = function () {
    return '<div class="stat"><span class="dim">Reduce flashes and shake</span><span><button data-hud="calm" class="sdh-opt' + (calmOn() ? ' on' : '') +
      '" aria-label="Reduce flashes and shake: ' + calmLabel() + '">' + calmLabel() + '</button></span></div>' +
      (HP && HP.available() ? '<div class="stat"><span class="dim">Vibration</span><span><button data-hud="hap" class="sdh-opt' + (HP.on() ? ' on' : '') +
      '" aria-label="Vibration">' + (HP.on() ? 'ON' : 'OFF') + '</button></span></div>' : '') +
      (statsOpen() ? '<div class="stat"><span class="dim">Battle stats</span><span><button data-hud="stats" class="sdh-opt">OPEN</button></span></div>' : '');
  };
  var modal = $('modal');
  if (modal) modal.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-hud]') : null; if (!t) return;
    var a = t.getAttribute('data-hud');
    if (a === 'calm') {
      cfg.calm = cfg.calm === 'auto' ? 'on' : cfg.calm === 'on' ? 'off' : 'auto';
      saveCfg(); applyCalm();
      t.textContent = calmLabel(); t.classList.toggle('on', calmOn()); t.setAttribute('aria-label', 'Reduce flashes and shake: ' + calmLabel());
    } else if (a === 'hap') {
      var hn = HP.toggle(); t.textContent = hn ? 'ON' : 'OFF'; t.classList.toggle('on', hn);
    } else if (a === 'stats') {
      var c = modal.querySelector('[data-act="close"]'); if (c) c.click();
      if (window.SDStats) window.SDStats.open();
    }
  });

  /* ---------- per-frame HUD (10 updates a second) ---------- */
  var lastState = null, lastHp = -1, hitT = 0, nextT = 0, scanT = 0;
  var totHP = D.world.zones * D.world.zoneHP;
  var hpLog = [], critWave = -1, lastFrac = 1;
  // "PLANET CRITICAL" over the health number for 1.6 s: the line a player reads when the end is a few seconds away
  var critEl = (function () {
    var st = document.createElement('style');
    st.textContent = '#sdhCrit{position:fixed;left:50%;top:calc(var(--sat,0px) + 212px);transform:translateX(-50%);z-index:13;pointer-events:none;opacity:0;' +
      'padding:6px 14px;border-radius:16px;background:rgba(120,10,30,.86);border:1px solid rgba(255,110,130,.8);color:#fff;font-size:13px;font-weight:700;letter-spacing:.16em;white-space:nowrap}' +
      '#sdhCrit.on{animation:sdhCrit 1.8s ease-out forwards}@keyframes sdhCrit{0%{opacity:0;transform:translateX(-50%) scale(1.25)}12%{opacity:1;transform:translateX(-50%) scale(1)}80%{opacity:1}100%{opacity:0}}' +
      '.sdh-calm #sdhCrit.on{animation-duration:2.2s}';
    document.head.appendChild(st);
    var d = document.createElement('div'); d.id = 'sdhCrit'; d.setAttribute('role', 'alert'); document.body.appendChild(d); return d;
  })();
  function critPop(hp) { critEl.textContent = 'PLANET CRITICAL \u00b7 ' + commas(Math.ceil(hp)); critEl.classList.remove('on'); void critEl.offsetWidth; critEl.classList.add('on'); }
  // low-health warning: a red edge that breathes under 30% planet health, so a player buried in the Upgrades sheet still sees it
  var danger = (function () {
    var st = document.createElement('style');
    st.textContent = '#sdhDanger{position:fixed;inset:0;pointer-events:none;z-index:4;opacity:0;transition:opacity .6s;' +
      'background:radial-gradient(ellipse at center,rgba(0,0,0,0) 50%,rgba(225,30,60,.55) 100%)}' +
      '#sdhDanger.on{opacity:1;animation:sdhDng 1.6s ease-in-out infinite}#sdhDanger.crit{animation-duration:.9s}' +
      '@keyframes sdhDng{0%,100%{opacity:.55}50%{opacity:1}}.sdh-calm #sdhDanger.on{animation:none;opacity:.7}';
    document.head.appendChild(st);
    var d = document.createElement('div'); d.id = 'sdhDanger'; document.body.appendChild(d); return d;
  })();
  function frame(now) {
    requestAnimationFrame(frame);
    if (now < nextT) return;
    nextT = now + 100;
    var u = U(); if (!u) return;
    var s = u.state, run = u.screen === 'run';
    if (s !== lastState) { lastState = s; lastHp = -1; if (H.paused) setPaused(false); }
    setCls(rail, 'hidden', !run || !statsOpen());   // Command Core: the stats panel opens at its level
    if (!run && H.paused) setPaused(false);
    if (!run && window.SDStats && window.SDStats.isOpen && u.screen === 'tree') window.SDStats.close();
    if (now > scanT) { scanT = now + 1000; scan(); }
    if (!s) return;
    if (hpEl) {
      var hp = 0; for (var z = 0; z < s.zones.length; z++) hp += Math.max(0, s.zones[z]);
      var shown = Math.ceil(hp - 1e-9);
      if (lastHp >= 0 && shown < lastHp) hitT = now + 450;
      lastHp = shown;
      setText(hpEl, commas(shown));
      setCls(hpEl, 'hit', now < hitT);
      setCls(hpEl, 'low', hp < totHP * 0.25);
      // how fast the planet is falling: health lost in the last 2.5 s (a crowd at the rim can take a third of it in seconds)
      hpLog.push([now, hp]); while (hpLog.length && now - hpLog[0][0] > 2500) hpLog.shift();
      var lost = 0; for (var q = 0; q < hpLog.length; q++) lost = Math.max(lost, hpLog[q][1] - hp);
      H.falling = lost / totHP; H.hpFrac = hp / totHP;
      var inIntro = !!(window.SDIntro && SDIntro.active && SDIntro.active());
      setCls(danger, 'on', run && !inIntro && hp > 0 && (hp < totHP * 0.4 || H.falling >= 0.08)); setCls(danger, 'crit', hp < totHP * 0.15 || H.falling >= 0.15);
      // the first time a wave takes the planet under 30%: one slow beat and a "PLANET CRITICAL" call, so the end never
      // arrives unannounced. Once a wave (re-armed when the wave number changes).
      var wv = s.wave || 0;
      if (critWave !== wv && lastFrac >= 0.3 && hp < totHP * 0.3 && hp > 0 && run && !inIntro && !s.overrun) {
        critWave = wv; H.critAt = now;
        var R = window.SDRender; if (R) { if (R.slowBeat && !document.body.classList.contains('sdh-calm')) R.slowBeat(1.4, 0.3); R.alert = { k: 'crit', text: 'PLANET CRITICAL', at: now }; }
        if (window.SDHaptics) window.SDHaptics.play('heavy');
        critPop(hp);
      }
      lastFrac = hp / totHP;
      if (hpBar) { var hf = Math.max(0, Math.min(1, hp / totHP)).toFixed(3), hi = hpBar.firstChild;
        if (hi._f !== hf) { hi._f = hf; hi.style.transform = 'scaleX(' + hf + ')'; } setCls(hpBar, 'low', hp < totHP * 0.25); }
    }
    if (hudC && waveNumEl) {   // the wave number: a pop when it changes, red on the Dreadnought wave
      var wn = waveNumEl.textContent;
      if (hudC._w !== wn) { var first = hudC._w === undefined; hudC._w = wn;
        if (!first && !document.body.classList.contains('sdh-calm')) { waveNumEl.classList.remove('bump'); void waveNumEl.offsetWidth; waveNumEl.classList.add('bump'); } }
      var blk = (D.wave && D.wave.superEvery) || 10;
      setCls(hudC, 'dread', (parseInt(wn, 10) || 1) % blk === 0);
      if (hudC._al !== wn) { hudC._al = wn; hudC.setAttribute('aria-label', 'Wave ' + wn); }
    }
    if (run) refresh();
    dodgeToasts();
  }
  // toasts never land under an open card: slide the toast row just below (or above) whatever card sits on it
  var DODGE = ['sdTut', 'sdPerk', 'gbBub', 'sdInfo', 'sheet'], dodgeY = 0;
  function cards() { var out = [];
    for (var i = 0; i < DODGE.length; i++) { var e = document.getElementById(DODGE[i]); if (!e || e.classList.contains('hidden') || e.classList.contains('out')) continue;
      var cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.3) continue;
      var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out.push(r); }
    return out; }
  // the toast row's spot nearest its home that sits on no open card (home, or just below / above any card)
  function dodgeToasts() {
    var box = document.getElementById('toasts'); if (!box) return;
    var y = 0;
    if (box.firstChild) {
      var b = box.getBoundingClientRect(), top = b.top - dodgeY, h = Math.max(b.height, 30), H = innerHeight, cs = cards();
      var free = function (dy) { var t0 = top + dy, t1 = t0 + h; if (t0 < 4 || t1 > H - 4) return false;
        for (var i = 0; i < cs.length; i++) if (cs[i].bottom > t0 && cs[i].top < t1) return false; return true; };
      if (!free(0)) { var cand = []; for (var i = 0; i < cs.length; i++) cand.push(cs[i].bottom + 8 - top, cs[i].top - 8 - h - top);
        cand.sort(function (a, c) { return Math.abs(a) - Math.abs(c); });
        y = 0; for (var k = 0; k < cand.length; k++) if (free(cand[k])) { y = cand[k]; break; } }
    }
    if (y !== dodgeY) { dodgeY = y; box.style.transform = y ? 'translateY(' + Math.round(y) + 'px)' : ''; }
  }
  scan(); applyCalm(); refresh();
  requestAnimationFrame(frame);
  H.setPaused = setPaused;
  H.calm = calmOn;
})();
