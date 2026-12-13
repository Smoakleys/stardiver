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
    '#sndBtn::after,#gearBtn::after{content:"";position:absolute;left:-7px;right:-7px;top:-7px;bottom:-7px}',
    '#recenter{position:relative}#recenter::after{content:"";position:absolute;left:-4px;right:-4px;top:-6px;bottom:-10px}',
    '#dockRow .up{min-height:64px}.side{position:relative}',
    '#speedBtn::after{content:"";position:absolute;left:-3px;right:-6px;top:-16px;bottom:-3px}',
    '#prestigeBtn::after{content:"";position:absolute;left:-3px;right:-6px;top:-3px;bottom:-16px}',
    // wave label over the zone dots + exact planet health
    '#sdhWave{display:flex;flex-direction:column;justify-content:center;gap:2px;line-height:1.05;min-width:0}',
    '#sdhZones{display:flex;align-items:center;gap:6px}#sdhZones #pips{margin-left:0}',
    '#sdhHp{font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums;letter-spacing:.02em;white-space:nowrap;transition:color .3s}',
    '#sdhHp b{color:var(--text);font-weight:600}#sdhHp.low b{color:var(--crimson)}#sdhHp.hit b{color:#ff8a9b}',
    // stats + pause buttons under the top strip, right edge
    '#sdhRail{position:absolute;right:calc(var(--sar) + 8px);top:100%;margin-top:10px;display:flex;flex-direction:column;gap:8px;pointer-events:none}',
    '#sdhRail button{pointer-events:auto;position:relative;width:36px;height:36px;min-height:36px;padding:0;border-radius:50%;border-color:var(--hair2);',
    'background:var(--glass);color:var(--dim);display:flex;align-items:center;justify-content:center;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
    '#sdhRail button::after{content:"";position:absolute;left:-4px;right:-4px;top:-4px;bottom:-4px}',
    '#sdhRail button.on{color:var(--accent);border-color:rgba(143,216,255,.5)}#sdhRail svg{width:16px;height:16px}',
    // paused card
    '#sdhPaused{position:absolute;inset:0;z-index:13;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}',
    '#sdhPaused .pb{font-size:13px;font-weight:600;letter-spacing:.42em;padding-left:.42em;color:var(--text);text-shadow:0 0 12px rgba(0,0,0,.9)}',
    '#sdhPaused button{pointer-events:auto;min-height:44px;padding:0 22px;font-size:13px;letter-spacing:.2em;background:var(--glass-hi)}',
    // upgrade buttons: target chip in place of the x2 hint, next-level gain on a third line
    '.up .hint{display:none}',
    '.up .sdh-chip{position:relative;flex:none;font-size:11px;font-weight:600;letter-spacing:.06em;line-height:1;padding:3px 5px;border-radius:6px;',
    'border:1px solid rgba(143,216,255,.32);color:var(--accent);background:rgba(143,216,255,.06);touch-action:none}',
    '.up .sdh-chip::after{content:"";position:absolute;left:-6px;right:-6px;top:-7px;bottom:-7px}',
    '.up.poor .sdh-chip{opacity:.75}',
    '.up .sdh-gain{font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;letter-spacing:.01em}',
    '.up .sdh-gain.x2{color:var(--gold);font-weight:600}',
    // settings rows
    '#settings .sdh-opt{min-height:36px;padding:0 10px;font-size:11px;font-weight:600;letter-spacing:.14em;border-color:var(--hair);background:transparent;color:var(--dim)}',
    '#settings .sdh-opt.on{color:var(--accent);border-color:rgba(143,216,255,.4)}',
    // reduce flashes / motion: no shaking or scaling UI animations either
    '.sdh-calm .up.shake,.sdh-calm .pip.hit,.sdh-calm .up.pulse,.sdh-calm .side.pulse,.sdh-calm .seg.cur i{animation:none !important}',
    '.sdh-calm .banner{animation-name:sdhFade !important}@keyframes sdhFade{0%{opacity:0}20%{opacity:1}75%{opacity:1}100%{opacity:0}}'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- top strip: wave label over the zone dots and the planet health total ---------- */
  var strip = $('strip'), waveLbl = $('waveLbl'), pips = $('pips'), hpEl = null;
  if (waveLbl && pips) {
    var box = el('div'); box.id = 'sdhWave';
    var zr = el('div'); zr.id = 'sdhZones';
    hpEl = el('span'); hpEl.id = 'sdhHp'; hpEl.setAttribute('aria-label', 'Planet health');
    strip.insertBefore(box, waveLbl);
    box.appendChild(waveLbl); zr.appendChild(pips); zr.appendChild(hpEl); box.appendChild(zr);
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
    var old = box.querySelector('.sdh-toast'); if (old) old.remove();
    var t = el('div', 'toast sdh-toast'); t.textContent = text; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 2700);
  }
  function cyclePref(wp, btn) {
    var u = U(), meta = u && u.meta; if (!meta) return;
    var P = Sim.PREFS, n = P[(P.indexOf(curPref(wp)) + 1) % P.length];
    if (!Sim.setPref(meta, wp, n)) return;
    if (u.save) u.save();
    toast(wpName(wp, btn) + ' targets: ' + n + ' first');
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
  H.settingsRows = function () {
    return '<div class="stat"><span class="dim">Reduce flashes and shake</span><span><button data-hud="calm" class="sdh-opt' + (calmOn() ? ' on' : '') +
      '" aria-label="Reduce flashes and shake: ' + calmLabel() + '">' + calmLabel() + '</button></span></div>' +
      (statsOpen() ? '<div class="stat"><span class="dim">Battle stats and run history</span><span><button data-hud="stats" class="sdh-opt">OPEN</button></span></div>' : '');
  };
  var modal = $('modal');
  if (modal) modal.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-hud]') : null; if (!t) return;
    var a = t.getAttribute('data-hud');
    if (a === 'calm') {
      cfg.calm = cfg.calm === 'auto' ? 'on' : cfg.calm === 'on' ? 'off' : 'auto';
      saveCfg(); applyCalm();
      t.textContent = calmLabel(); t.classList.toggle('on', calmOn()); t.setAttribute('aria-label', 'Reduce flashes and shake: ' + calmLabel());
    } else if (a === 'stats') {
      var c = modal.querySelector('[data-act="close"]'); if (c) c.click();
      if (window.SDStats) window.SDStats.open();
    }
  });

  /* ---------- per-frame HUD (10 updates a second) ---------- */
  var lastState = null, lastHp = -1, hitT = 0, nextT = 0, scanT = 0;
  var totHP = D.world.zones * D.world.zoneHP;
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
      setHtml(hpEl, '<b>' + commas(shown) + '</b> / ' + commas(totHP));
      setCls(hpEl, 'hit', now < hitT);
      setCls(hpEl, 'low', hp < totHP * 0.25);
    }
    if (run) refresh();
  }
  scan(); applyCalm(); refresh();
  requestAnimationFrame(frame);
  H.setPaused = setPaused;
  H.calm = calmOn;
})();
