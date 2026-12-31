/* Stardiver: Planet Defense — UI, main loop, save/load.
   Owns the DOM HUD and the frame loop. Talks to SDSim (state) and SDRender (world drawing). */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim;
  Sim.init(D);
  var R = window.SDRender || null;
  var A = window.SDAudio || null;     // optional: synthesized sound (audio.js)

  var SAVE_KEY = (window.SDReset && window.SDReset.NEW_SAVE) || 'stardiver_pd_v4';   // reset.js wiped the old keys
  var STEP = 1 / 60;
  var WPS = ['mortar', 'station', 'railgun'];
  var WNAME = { mortar: 'Mortar', station: 'Drone Station', railgun: 'Railgun' };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- number formatting ---------- */
  var UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  function fmt(n) {
    if (!isFinite(n)) return '0';
    n = Math.floor(n);
    if (n < 1000) return String(n);
    var k = 0, v = n;
    while (v >= 1000 && k < UNITS.length - 1) { v /= 1000; k++; }
    var s = v < 100 ? (Math.floor(v * 10) / 10).toFixed(1) : String(Math.floor(v));
    return s + UNITS[k];
  }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ---------- state ---------- */
  var meta = null, s = null;
  var screen = 'run';        // 'run' | 'overrun' | 'tree'
  var speed = 1, acc = 0, last = 0, hiddenPause = false, dialogPause = false, menuPause = false;
  var treeTab = 'mortar';
  var lastSaveT = 0;
  var renderErr = false;

  /* ---------- save / load ---------- */
  function storageGet() { try { return window.localStorage.getItem(SAVE_KEY); } catch (e) { return null; } }
  function storageSet(v) { try { window.localStorage.setItem(SAVE_KEY, v); return true; } catch (e) { return false; } }
  function storageDel() { try { window.localStorage.removeItem(SAVE_KEY); } catch (e) { /* blocked */ } }

  // save format version. Format 4 is the fresh start after the reset (Command Core, tutorial): an older format is never
  // migrated, it starts over (the owner: "Let's reset all"). A newer format than this build knows loads leniently.
  var SAVE_V = 4;
  function migrate(d) {
    if (!d || typeof d !== 'object' || !d.meta) return null;
    if (!(typeof d.v === 'number' && isFinite(d.v) && d.v >= SAVE_V)) return null;
    return d;
  }

  // the game open in two tabs (a link tapped again opens a second one): each save carries its tab's stamp, so a tab left in
  // the background never writes its old progress over the newer one, and reloads when it comes back
  var TAB = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), asleep = false;
  function foreign() {
    var raw = storageGet(), m = raw && /"by":"(\w+)"/.exec(raw.slice(0, 60));
    return !!(m && m[1] !== TAB);
  }

  function save() {
    if (!meta || (asleep && foreign())) return;
    try {
      meta.lastSeen = Date.now();
      var run = null;
      if (screen === 'run' && s && !s.overrun && !s.ended) {
        run = Sim.saveState(s);   // between waves: the live state; mid-wave: the start-of-wave save point
        run.savedAt = Date.now();
      }
      storageSet(JSON.stringify({ v: SAVE_V, by: TAB, meta: meta, run: run, hints: hints }));
    } catch (e) { /* never let saving break the game */ }
  }

  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function cleanMeta(m) {
    var out = Sim.newMeta();
    if (!m || typeof m !== 'object') return out;
    // keep keys this file does not know (other systems add their own meta fields); the known ones are sanitised below
    Object.keys(m).forEach(function (k) { if (!(k in out) && k !== 'reserve') out[k] = m[k]; });
    ['sp', 'lifetimeSp', 'bestWave', 'bestSpm', 'runs', 'lastSeen'].forEach(function (k) { out[k] = num(m[k], out[k]); });
    if (m.tree) WPS.forEach(function (wp) {
      var b = m.tree[wp], o = out.tree[wp];
      if (!b) return;
      o.tiers = Math.max(0, Math.min(8, num(b.tiers, 0) | 0));
      o.mastery = Math.max(0, num(b.mastery, 0) | 0);
      if (b.pick && b.pick.length) for (var i = 0; i < 8; i++) o.pick[i] = (b.pick[i] === 1) ? 1 : 0;
    });
    out.pref = {};
    if (m.pref && typeof m.pref === 'object') for (var pk in m.pref) if (Sim.PREFS.indexOf(m.pref[pk]) >= 0) out.pref[pk] = m.pref[pk];
    out.warpOn = m.warpOn !== false;
    out.w50 = m.w50 ? 1 : 0;   // the wave-50 payoff was paid
    // Command Core level (command.js) and the best wave it counts from
    if (m.cmd && typeof m.cmd === 'object') {
      var top = Sim.CMD && Sim.CMD.maxLv ? Sim.CMD.maxLv() : 99;
      out.cmd = { lv: Math.max(1, Math.min(top, num(m.cmd.lv, 1) | 0)), best: Math.max(0, num(m.cmd.best, 0) | 0), built: {} };
      if (Sim.CMD && Sim.CMD.fromBest) { out.cmd.best = Math.max(out.cmd.best, num(m.bestWave, 0) | 0); out.cmd.lv = Sim.CMD.fromBest({ cmd: out.cmd, lifetimeSp: num(m.lifetimeSp, 0) }); }   // one table of waves: re-derive
      if (m.cmd.built && typeof m.cmd.built === 'object') ['station', 'railgun', 'mortar2'].forEach(function (k) { if (m.cmd.built[k]) out.cmd.built[k] = 1; });
    }
    return out;
  }

  function load() {
    var raw = storageGet(), data = null;
    if (raw) { try { data = migrate(JSON.parse(raw)); } catch (e) { data = null; } }
    if (!data) {
      meta = Sim.newMeta();
      s = Sim.newRun(meta);
      screen = 'run';
      return { fresh: true };
    }
    meta = cleanMeta(data.meta);
    hints = {};
    if (data.hints && typeof data.hints === 'object') Object.keys(data.hints).forEach(function (k) { if (data.hints[k]) hints[k] = 1; });
    var run = data.run, idle = Math.max(0, (Date.now() - num(data.meta && data.meta.lastSeen, Date.now())) / 1000);
    bankAway(idle);
    if (!run || typeof run !== 'object') {
      // saved between runs (skill tree / overrun screen): go back to the tree, or into the next run while the tree is still locked
      if (!Sim.cmdHas(meta, 'tree')) { s = Sim.newRun(meta); screen = 'run'; return { fresh: false }; }
      s = null;
      screen = 'tree';
      return { fresh: false };
    }
    s = Sim.restoreRun(meta, run);
    screen = 'run';
    var gone = Math.max(0, (Date.now() - num(run.savedAt, Date.now())) / 1000);
    if (run.mid) {
      // the page was closed mid-wave: the wave restarts from its save point and plays out on its own for the time
      // it had run plus the time since (no buying). Won or lost there, play stops and waits (the owner's idle rule).
      awayResolve(num(run.into, 0) + gone);
    }
    return { fresh: false, away: gone };
  }

  /* ---------- HUD refs ---------- */
  var ui = {
    top: $('top'), dock: $('dock'), canvas: $('game'), handle: $('handle'), badge: $('readyBadge'),
    wave: $('waveNum'), scrap: $('scrapVal'), sp: $('spVal'), prog: $('prog'),
    speed: $('speedBtn'), gear: $('gearBtn'), snd: $('sndBtn'), prestige: $('prestigeBtn'),
    pips: $('pips'), stack: $('stack'), boss: $('boss'), bossName: $('bossName'), bossTag: $('bossTag'), bossFill: $('bossFill'),
    recenter: $('recenter'),
    fx: $('fx'), toasts: $('toasts'), tree: $('tree'), treeStats: $('treeStats'), treeBody: $('treeBody'),
    tabs: $('tabs'), launch: $('launchBtn'), modal: $('modal'), modalCard: $('modalCard'),
    up: {}
  };
  ui.prestigePv = ui.prestige.querySelector('.pv');
  WPS.forEach(function (wp) {
    var b = $('up-' + wp); if (!b) return;   // the old dock buttons are gone: the Armory panel (ui_armory.js) buys now
    ui.up[wp] = { btn: b, lv: b.querySelector('.lv'), cost: b.querySelector('.cost'), hint: b.querySelector('.hint'), tick: b.querySelector('.tick i') };
  });
  var pipEls = [];
  for (var i = 0; i < D.world.zones; i++) { var p = el('div', 'pip'); ui.pips.appendChild(p); pipEls.push(p); }
  // ten-wave progress: one segment per wave of the current block, the 10th is the Dreadnought
  var BLOCK = D.wave.superEvery || 10, segEls = [];
  for (var g = 0; g < BLOCK; g++) {
    var sg = el('div', 'seg' + (g === BLOCK - 1 ? ' dread' : ''));
    var fi = el('i'); sg.appendChild(fi); ui.prog.appendChild(sg); segEls.push({ seg: sg, fill: fi });
  }
  ui.prog.appendChild(el('div', '', '')).id = 'notch';
  // thin planetary-shield bar tucked under the wave strip (absolute, so the HUD layout and the canvas insets do not change)
  var shieldEl = null, shieldFill = null, shieldLbl = null;
  (function () {
    var st = document.createElement('style');
    st.textContent = '#shield{position:absolute;left:0;right:0;top:7px;height:6px;display:flex;align-items:center;gap:7px;opacity:0;transition:opacity .4s}' +
      '#shield.on{opacity:1}#shield b{font-size:7.5px;font-weight:600;letter-spacing:.26em;color:var(--dim);line-height:1;transition:color .3s}' +
      '#shield .tr{flex:1;height:2px;border-radius:1px;background:rgba(77,255,154,.12);overflow:hidden}' +
      '#shield .tr i{display:block;height:100%;background:rgba(77,255,154,.85);box-shadow:0 0 6px rgba(77,255,154,.6);transform-origin:left center;transform:scaleX(1);transition:transform .2s linear}' +
      '#shield.low .tr i{animation:shlow .35s steps(2) infinite}@keyframes shlow{50%{opacity:.45}}' +
      '#shield.down b{color:var(--crimson)}#shield.down .tr{background:rgba(226,52,79,.16);animation:shdown 1s ease-in-out infinite}@keyframes shdown{50%{background:rgba(226,52,79,.34)}}' +
      '#shield.hit .tr i{background:#d2ffe4}';
    document.head.appendChild(st);
    shieldEl = el('div'); shieldEl.id = 'shield';
    shieldLbl = el('b'); shieldLbl.textContent = 'SHIELD';
    var tr = el('div', 'tr'); shieldFill = el('i'); tr.appendChild(shieldFill);
    shieldEl.appendChild(shieldLbl); shieldEl.appendChild(tr); ui.prog.appendChild(shieldEl);
  })();

  // write-only-on-change helpers (keeps DOM churn low at 60 fps)
  function setText(e, t) { if (e._t !== t) { e._t = t; e.textContent = t; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function setScale(e, f) { var v = f.toFixed(3); if (e._f !== v) { e._f = v; e.style.transform = 'scaleX(' + v + ')'; } }

  /* ---------- camera (camera.js may be missing: guard every call) ---------- */
  function cam() { var C = window.SDCamera; return C && typeof C === 'object' ? C : null; }
  function camCall(name, arg) { var C = cam(); if (C && typeof C[name] === 'function') { try { return C[name](arg); } catch (e) { logRenderErr(e); } } return null; }
  function camZoom() { var g = camCall('get'); return g && isFinite(g.zoom) ? g.zoom : 1; }

  /* ---------- layout ---------- */
  var dockCollapsed = false;
  // the boss bar and toasts hang under the top strip, whose height changes (notch size known late, "ARMORED" line, goal line)
  function placeUnderTop(topH) { ui.stack.style.top = (topH + 4) + 'px'; ui.toasts.style.top = (topH + 44) + 'px'; }
  if (window.ResizeObserver) new ResizeObserver(function () { placeUnderTop(ui.top.getBoundingClientRect().bottom); }).observe(ui.top, { box: 'border-box' });   // border-box: the notch is padding
  function doResize() {
    var w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
    var topH = ui.top.getBoundingClientRect().bottom;
    var botH = Math.max(0, h - ui.dock.getBoundingClientRect().top);
    placeUnderTop(topH);
    if (R) {
      try { R.resize(w, h, dpr, { top: Math.round(topH), bottom: Math.round(botH) }); } catch (e) { logRenderErr(e); }
    }
    placeTip();
  }
  var resizeQueued = false;
  function queueResize() {
    if (resizeQueued) return; resizeQueued = true;
    setTimeout(function () { resizeQueued = false; doResize(); }, 60);
  }
  window.addEventListener('resize', queueResize);
  window.addEventListener('orientationchange', function () { setTimeout(doResize, 250); });

  function logRenderErr(e) { if (!renderErr) { renderErr = true; if (window.console) console.error('SDRender error', e); } }

  /* ---------- dock: collapse / expand ---------- */
  function setDock(collapsed) {
    collapsed = !!collapsed;
    if (collapsed === dockCollapsed) return;
    dockCollapsed = collapsed;
    stopHold();
    ui.dock.classList.toggle('collapsed', collapsed);
    hideTip();
    doResize();
  }
  var swipe = null, swipedAt = -1e9;
  ui.dock.addEventListener('pointerdown', function (ev) { swipe = { id: ev.pointerId, y: ev.clientY, done: false }; });
  ui.dock.addEventListener('pointermove', function (ev) {
    if (!swipe || swipe.id !== ev.pointerId || swipe.done) return;
    var dy = ev.clientY - swipe.y;
    if (!dockCollapsed && dy > 26) { swipe.done = true; swipedAt = Date.now(); setDock(true); }
    else if (dockCollapsed && dy < -18) { swipe.done = true; swipedAt = Date.now(); setDock(false); }
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { ui.dock.addEventListener(n, function () { swipe = null; }); });
  ui.handle.addEventListener('click', function () {
    if (Date.now() - swipedAt < 450) return;   // the click that ends a swipe
    setDock(!dockCollapsed);
  });
  ui.dock.addEventListener('touchmove', function (ev) { ev.preventDefault(); }, { passive: false });

  /* ---------- boss bar / recenter ---------- */
  ui.boss.addEventListener('click', function () { if (s && s.boss && s.boss.hp > 0) camCall('follow', s.boss); });
  ui.recenter.addEventListener('click', function () { camCall('recenter'); });

  /* ---------- effects ---------- */
  var bannerT = null;
  function banner(big, small, cls) {
    var old = ui.fx.querySelectorAll('.banner');
    for (var i = 0; i < old.length; i++) { if (window.SDMotion) window.SDMotion.leave(old[i]); else old[i].remove(); }
    var b = el('div', 'banner' + (cls ? ' ' + cls : ''));
    b.appendChild(el('div', 'big', esc(big)));
    if (small) b.appendChild(el('div', 'small', esc(small)));
    ui.fx.appendChild(b);
    // a tutorial card or toasts up where the banner flies (27% down): the banner passes just below them, or above if there's no room
    // (a 30 px banner stamped over "Warden: calling Mites" read as one garbled line)
    var obs = [], tc = document.getElementById('sdTut');
    if (tc && !tc.classList.contains('hidden')) obs.push(tc.getBoundingClientRect());
    var ts = document.querySelectorAll('#toasts .toast:not(.mo-out)'); for (var k = 0; k < ts.length; k++) obs.push(ts[k].getBoundingClientRect());
    obs = obs.filter(function (r) { return r.height > 0; }).sort(function (p, q) { return p.top - q.top; });
    if (obs.length) {
      var br = b.getBoundingClientRect(), fr = ui.fx.getBoundingClientRect(), H = window.innerHeight || 844, y = br.top, h = br.height, moved = false;
      for (var j = 0; j < obs.length; j++) if (y + h > obs[j].top - 8 && y < obs[j].bottom + 8) { y = obs[j].bottom + 12; moved = true; }
      if (moved && y + h > H * 0.7) { y = obs[0].top - 12 - h; }
      if (moved) b.style.top = Math.round(y - fr.top) + 'px';
    }
    setTimeout(function () { b.remove(); }, 1250);
  }
  // wave 50, the first time ever: the payoff of the 1-50 arc (owner, 2026-12-16: "get up to wave 50 ... finished up and perfect")
  function milestone50() {
    var pay = D.wave.first50; meta.w50 = 1; meta.sp += pay; meta.lifetimeSp += pay;
    setTimeout(function () {
      if (!s || s.ended || s.overrun) return;
      if (window.SDAudio && window.SDAudio.cue) window.SDAudio.cue('clear');
      dialog('Wave 50', '<p>Sector secured.</p><div class="bigsp">+' + pay + ' SP</div>', [{ label: 'Keep fighting', cls: 'primary', fn: closeModal }], { pause: true, id: 'w50Card' });
      save();
    }, 1400);
  }
  function toast(text) {
    var t = el('div', 'toast', esc(text));
    ui.toasts.appendChild(t);
    setTimeout(function () { t.remove(); }, 2700);
  }
  function flashUp(wp) {
    if (!ui.up[wp]) { if (window.SDWeaponsUI) window.SDWeaponsUI.flash(wp); return; }   // weapons 4-7 live in ui_weapons.js
    var b = ui.up[wp].btn;
    b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash');
    var pw = el('span', 'pow', '&times;2'); b.appendChild(pw); setTimeout(function () { pw.remove(); }, 1150);
  }
  function shakeUp(wp) {
    if (!ui.up[wp]) return;
    var b = ui.up[wp].btn;
    b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
  }
  function hitPip(z) {
    var p = pipEls[z]; if (!p) return;
    p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit');
  }

  // wave progress: bots of this wave still to come or alive (hive spawns don't count), plus the boss until it is out
  var waveTotal = 1, waveTotalFor = -1;
  function waveProgress() {
    if (!s || s.wave <= 0) return 0;
    if (s.phase === 'break') return 1;
    if (waveTotalFor !== s.wave) { waveTotalFor = s.wave; try { waveTotal = Sim.waveList(s.wave, s.meta).length + (Sim.bossType(s.wave) ? 1 : 0); } catch (e) { waveTotal = 1; } }
    var left = (s.queueBots !== undefined ? s.queueBots : s.queue ? s.queue.length : 0) + (s.bossOut || !Sim.bossType(s.wave) ? 0 : 1);
    if (s.bots) for (var i = 0; i < s.bots.length; i++) { var b = s.bots[i]; if (b.hp > 0 && !b.fromHive) left++; }
    return Math.max(0, Math.min(1, 1 - left / Math.max(1, waveTotal)));
  }

  function handleEvents(evs) {
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.k) {
        case 'wave':
          banner('WAVE ' + e.w, e.superBoss ? 'DREADNOUGHT WAVE' : e.mod ? String(e.mod).toUpperCase() + ' WAVE' : null, e.superBoss ? 'super' : null);
          break;
        case 'boss':
          if (e.type === 'super') banner((e.name || D.bots.super.name).toUpperCase(), 'INBOUND', 'super');
          else banner((e.name || D.bots.boss.name).toUpperCase(), null, 'boss');
          break;
        case 'clear':
          banner('+' + fmt(e.bonus), e.perfect ? 'PERFECT ×' + D.wave.perfectMult : 'WAVE ' + e.w + ' CLEAR', 'gain' + (e.perfect ? ' perfect' : ''));
          if (e.w >= 50 && !meta.w50) milestone50();   // >=: a wave 50 won while the app was closed pays on the next clear
          break;
        case 'upgrade':
          if (e.tier) flashUp(e.wp);
          break;
        case 'warp':
          toast('Warped to wave ' + e.w);
          break;
        case 'zone':
          hitPip(e.z);
          break;
      }
    }
  }

  /* ---------- onboarding hints (one at a time, tiny, remembered in the save) ---------- */
  var hints = {};
  var tip = null, tipFor = null, tipTarget = null, tipT = 0, bootT = 0, zoomAtTip = 1;
  function showTip(key, text, target, ttl) {
    hideTip();
    hints[key] = 1; save();
    tip = el('div', target ? 'down' : '', esc(text)); tip.id = 'tip';
    document.body.appendChild(tip);
    tipFor = key; tipTarget = target || null; tipT = ttl || 6;
    if (target) target.classList.add('pulse');
    placeTip();
  }
  function placeTip() {
    if (!tip) return;
    if (tipTarget) {
      var r = tipTarget.getBoundingClientRect(), cx = r.left + r.width / 2, half = (tip.offsetWidth || 120) / 2 + 6;
      var x = Math.max(half, Math.min(window.innerWidth - half, cx));
      tip.style.left = Math.round(x) + 'px';
      tip.style.top = Math.round(r.top - 10) + 'px';
      tip.style.setProperty('--ax', Math.round(cx - x) + 'px');
    } else {
      tip.style.left = '50%';
      tip.style.top = Math.round(window.innerHeight * 0.66) + 'px';
    }
  }
  function hideTip(key) {
    if (!tip || (key && key !== tipFor)) return;
    var t = tip; tip = null;
    if (tipTarget) tipTarget.classList.remove('pulse');
    tipFor = null; tipTarget = null;
    if (window.SDMotion) window.SDMotion.leave(t); else t.remove();
  }
  // the tutorial's coach marks and an enemy / defense intro come first: one thing at a time, so a hint is never burned unseen
  function panelUp() { return ['sheet', 'sdPerk', 'sdInfo', 'gbBub', 'sdStats'].some(function (id) { var e = $(id); return e && !e.classList.contains('hidden'); }); }   // a hint would sit on top of it
  function tutBusy() { var T = window.SDTutorial, I = window.SDIntro; return !!((T && T.busy && T.busy()) || (I && I.active && I.active())); }
  function updateHints(dt) {
    if (tip && (tutBusy() || panelUp())) hideTip();   // the tutorial's coach marks come first, one thing at a time
    if (tip) {
      tipT -= dt;
      if (tipFor === 'zoom' && Math.abs(camZoom() - zoomAtTip) > 0.08) tipT = Math.min(tipT, 0.6);
      if (tipT <= 0 || screen !== 'run' || !ui.modal.classList.contains('hidden')) hideTip();
      return;
    }
    if (!s || screen !== 'run' || !ui.modal.classList.contains('hidden') || tutBusy() || panelUp()) return;
    bootT += dt;
    if (!hints.zoom) {
      if (s.wave < 2 && !(meta.runs > 0)) return;   // the first wave is Vega's lesson, not a second one on top
      if (bootT > 1.6) {
        if (cam()) { zoomAtTip = camZoom(); showTip('zoom', 'Pinch to zoom', null, 4.5); } else hints.zoom = 1;
      }
      return;
    }
    if (dockCollapsed) return;
    if (!hints.upgrade && !window.SDArmory && ui.up.mortar) {   // the old dock buttons only (before ui_tabs.js loads there is nothing to point at)
      var best = null;
      WPS.forEach(function (wp) { var c = Sim.upgradeCost(s, wp); if (s.scrap >= c && (!best || c < best.c)) best = { wp: wp, c: c }; });
      if (best) showTip('upgrade', 'Tap to upgrade', ui.up[best.wp].btn, 7);
      return;
    }
    if (!hints.prestige && Sim.unlocked(s, 'tree') && Sim.prestigeValue(s, false) > 0) showTip('prestige', 'Prestige ready: +' + commas(Sim.prestigeValue(s, false)) + ' SP', ui.prestige, 7);
  }

  // weapons 4-7 that are unlocked and affordable now (their buttons live in ui_weapons.js)
  function readyW2() {
    var W2 = window.SDWeapons2, n = 0; if (!W2 || !D.weapons2 || !s) return 0;
    for (var i = 0; i < W2.LIST.length; i++) { var wp = W2.LIST[i]; if (D.weapons2[wp] && W2.unlocked(meta, wp) && s.scrap >= Sim.upgradeCost(s, wp)) n++; }
    return n;
  }
  /* ---------- the money counter rolls up to what you have (spending drops it at once: a buy must feel instant) ---------- */
  var roll = { v: null, t: 0, cls: 0 };
  function rollScrap(target) {
    var now = performance.now(), dt = roll.t ? Math.min(0.1, (now - roll.t) / 1000) : 0; roll.t = now;
    if (roll.v === null || !isFinite(roll.v) || screen !== 'run') { roll.v = target; return target; }
    var el = ui.scrap;
    if (target < roll.v - 0.5) { roll.v = target; kick(el, 'spend'); return target; }
    var gap = target - roll.v;
    if (gap > 0.5) {
      if (gap >= Math.max(25, target * 0.04) && now - roll.cls > 260) { roll.cls = now; kick(el, 'gain'); }
      roll.v += Math.max(gap * Math.min(1, dt * 9), Math.min(gap, 1));   // about a third of a second to catch up, whatever the size
    } else roll.v = target;
    return roll.v;
  }
  function kick(e, c) { if (!e || document.body.classList.contains('sdh-calm')) return; e.classList.remove('gain', 'spend'); void e.offsetWidth; e.classList.add(c); }
  /* ---------- HUD update ---------- */
  function minW() { return D.prestige.minWave; }
  function updateHUD() {
    if (!s) return;
    var showW = s.phase === 'break' ? s.wave + 1 : s.wave;  // during the break, show the wave that is coming
    setText(ui.wave, String(Math.max(1, showW)));
    var inf = window.SDDev && window.SDDev.money;
    setText(ui.scrap, inf ? '\u221e' : fmt(rollScrap(Math.max(0, s.scrap - (window.SDPayoff ? window.SDPayoff.pending() : 0)))));
    ui.sp.parentNode.classList.toggle('hidden', !inf && !(meta.sp > 0) && !(Sim.cmdOn() && Sim.cmdHas(meta, 'tree')));   // SP means nothing until Research opens
    setText(ui.sp, inf ? '\u221e' : commas(meta.sp));
    // zones
    for (var z = 0; z < pipEls.length; z++) {
      var hp = s.zones[z], f = hp / D.world.zoneHP, p = pipEls[z];
      var dead = hp <= 0;
      setCls(p, 'dead', dead);
      var op = dead ? '1' : (0.3 + 0.7 * f).toFixed(2);
      if (p._op !== op) { p._op = op; p.style.opacity = op; }
    }
    // ten-wave progress for the block of ten holding the wave on the label (in the break: the coming wave, still empty)
    var brk = s.phase === 'break', lw = brk ? s.wave + 1 : s.wave, cur = (Math.max(1, lw) - 1) % BLOCK;
    var pr = brk ? 0 : waveProgress();
    for (var g = 0; g < BLOCK; g++) {
      var sg = segEls[g], fill = g < cur ? 1 : g === cur ? pr : 0;
      setCls(sg.seg, 'done', g < cur);
      setCls(sg.seg, 'cur', g === cur);
      setScale(sg.fill, fill);
    }
    // planetary shield (only when the sim provides one)
    var sh = s.shield, shOn = !!(sh && sh.max > 0 && isFinite(sh.hp));
    setCls(shieldEl, 'on', shOn);
    if (shOn) {
      var sf = Math.max(0, Math.min(1, sh.hp / sh.max)), down = sh.hp <= 0;
      setScale(shieldFill, sf);
      setCls(shieldEl, 'down', down);
      setCls(shieldEl, 'low', !down && sf < 0.3);
      setCls(shieldEl, 'hit', (sh.hitT || 0) > 0.2);
      setText(shieldLbl, down ? 'SHIELD DOWN' : 'SHIELD');
    }
    // boss
    var b = s.boss && s.boss.hp > 0 ? s.boss : null;
    setCls(ui.boss, 'hidden', !b);
    if (b) {
      var sup = b.type === 'super';
      setCls(ui.boss, 'super', sup);
      setText(ui.bossName, ((D.bots[b.type] && D.bots[b.type].name) || (sup ? 'Dreadnought' : 'Warden')).toUpperCase());
      var bf = Math.max(0, Math.min(1, b.hp / b.maxhp));
      setText(ui.bossTag, Math.ceil(bf * 100) + '%');
      setScale(ui.bossFill, bf);
    }
    setCls(ui.recenter, 'hidden', !(cam() && camZoom() > 1.3) || !!(window.SDIntro && window.SDIntro.active && window.SDIntro.active()));   // not while an intro holds the camera: it flashed up and went with every one
    // upgrades
    var ready = 0;
    WPS.forEach(function (wp) {
      if (!ui.up[wp]) return;
      var u = ui.up[wp], L = s.levels[wp], c = Sim.upgradeCost(s, wp), de = D.power.doubleEvery;
      setText(u.lv, 'Lv ' + L);
      setText(u.cost, fmt(c));
      var next = (Math.floor(L / de) + 1) * de;
      setText(u.hint, '×2 at ' + next);
      setScale(u.tick, (L % de) / de);
      var can = s.scrap >= c;
      if (can) ready++;
      setCls(u.btn, 'poor', !can);
      setCls(u.btn, 'can', can);
    });
    if (window.SDArmory) ready = window.SDArmory.ready(); else ready += readyW2();   // the Armory counts what can be bought now
    setCls(ui.dock, 'ready', ready > 0);
    setText(ui.badge, ready + (ready === 1 ? ' UPGRADE READY' : ' UPGRADES READY'));
    // prestige (Command Core: shown once the skill tree is open)
    var preOn = Sim.unlocked(s, 'tree'); if (ui.prestige.classList.contains('hidden') === preOn && preOn && window.SDMotion && window.SDMotion.hold) window.SDMotion.hold(ui.prestige.parentElement, 600);   // the speed button slides aside for it
    setCls(ui.prestige, 'hidden', !preOn);
    var pv = Sim.prestigeValue(s, false);   // exactly what the button pays now
    if (pv > 0) {
      setText(ui.prestigePv, '+' + commas(pv));
      setCls(ui.prestige, 'off', false);
      setCls(ui.prestige, 'ready', true);
    } else {
      setText(ui.prestigePv, 'W' + Sim.nextPayWave(s));   // the first wave whose clear pays
      setCls(ui.prestige, 'off', true);
      setCls(ui.prestige, 'ready', false);
    }
  }

  /* ---------- buying (tap + press-and-hold) ---------- */
  function feel(k) { if (A && A.cue) A.cue(k); if (window.SDHaptics) window.SDHaptics.play(k); }
  function tryBuy(wp, quiet) {
    if (!s || screen !== 'run' || s.overrun || s.ended) return false;
    var ok = Sim.buy(s, wp);
    if (ok) hideTip('upgrade');
    if (!ok && !quiet) { shakeUp(wp); feel('deny'); }
    updateHUD();
    return ok;
  }
  var hold = null;
  function stopHold() {
    if (!hold) return;
    clearTimeout(hold.t0); clearInterval(hold.iv);
    hold = null;
  }
  WPS.forEach(function (wp) {
    if (!ui.up[wp]) return;
    var b = ui.up[wp].btn;
    b.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      stopHold();
      try { b.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      tryBuy(wp);
      hold = { wp: wp, id: ev.pointerId };
      hold.t0 = setTimeout(function () {
        if (!hold) return;
        hold.iv = setInterval(function () { tryBuy(wp, true); }, 120);  // keeps buying as scrap comes in
      }, 300);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) {
      b.addEventListener(n, function () { stopHold(); });
    });
    // iOS: block the long-press loupe / callout / synthesized click on the hold buttons
    b.addEventListener('touchstart', function (ev) { ev.preventDefault(); }, { passive: false });
    b.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    b.addEventListener('click', function (ev) { ev.preventDefault(); });
  });
  window.addEventListener('blur', stopHold);

  /* ---------- modal ---------- */
  var wipeT = 0;
  function openModal(html, id) {
    modalOut = null;
    clearTimeout(wipeT);
    if (window.SDMotion && !ui.modal.classList.contains('hidden')) window.SDMotion.swap(ui.modalCard);   // one question after another: the old one fades over the new
    ui.modalCard.id = id || 'modalCard'; ui.modalCard.scrollTop = 0;
    ui.modalCard.innerHTML = html;
    ui.modal.classList.remove('hidden');
  }
  function closeModal() {
    ui.modal.classList.add('hidden');
    modalActions = {};
    clearTimeout(wipeT); wipeT = setTimeout(function () { ui.modalCard.innerHTML = ''; ui.modalCard.id = 'modalCard'; }, 260);   // emptied once it has faded (ui_motion.js)
    dialogPause = false; menuPause = false;
  }
  var modalActions = {}, modalOut = null;   // modalOut: what a tap outside the card does (null: the card needs an answer)
  // a no-undo answer (Reset, Prestige) takes only a finger that came down ON it: the browser's touch adjustment snaps a tap in
  // the card's padding to the nearest button, which wiped a tester's save (2026-12-25 review)
  var modalTouch = null;
  ui.modal.addEventListener('touchstart', function (ev) { var p = ev.touches && ev.touches[0]; if (p) modalTouch = { x: p.clientX, y: p.clientY, t: Date.now() }; }, { passive: true, capture: true });
  ui.modal.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!t) { if (ev.target === ui.modal && modalOut) modalOut(); return; }
    if (t.hasAttribute('data-strict') && modalTouch && Date.now() - modalTouch.t < 1500) {
      var r = t.getBoundingClientRect();
      if (modalTouch.x < r.left - 2 || modalTouch.x > r.right + 2 || modalTouch.y < r.top - 2 || modalTouch.y > r.bottom + 2) return;
    }
    var fn = modalActions[t.getAttribute('data-act')];
    if (fn) fn();
  });
  function dialog(title, bodyHtml, buttons, opts) {
    modalActions = {};
    var bh = buttons.map(function (b, i) {
      var key = 'b' + i;
      modalActions[key] = b.fn;
      return '<button data-act="' + key + '"' + (b.strict ? ' data-strict' : '') + ' class="' + (b.cls || '') + '">' + esc(b.label) + '</button>';
    }).join('');
    openModal('<h2>' + esc(title) + '</h2>' + bodyHtml + '<div class="btns">' + bh + '</div>', opts && opts.id);
    if (opts && opts.out) modalOut = opts.out;
    // a question that covers the field holds the battle until it is answered (2026-12-25 review: a planet fell behind an open
    // Prestige? card, and the wave-50 card hid six waves of fighting)
    dialogPause = !!(opts && opts.pause);
  }

  /* ---------- prestige / overrun ---------- */
  ui.prestige.addEventListener('click', function () {
    hideTip('prestige');
    if (!s || screen !== 'run' || s.overrun || s.ended || !Sim.unlocked(s, 'tree')) return;
    if (Sim.prestigeValue(s, false) <= 0) { toast('Clear wave ' + Sim.nextPayWave(s) + ' to prestige'); return; }
    var gain = Sim.prestigeValue(s, false), pend = Math.max(0, Math.round(meta.ach && meta.ach.pend || 0));
    // the headline is everything this pays, awards included (round 3: "+11 SP" paid 17), and when the next SP comes, so
    // "now or keep going" is a choice (the offer read +5 from wave 11 to 22 with no word on when it grows)
    var cred = Sim.warpCredit ? Sim.warpCredit(s) : 0, nw = 0;
    for (var w2 = (s.highestCleared || 0) + 1; w2 < (s.highestCleared || 0) + 200; w2++) if (Sim.spFor(w2) - cred > gain) { nw = w2; break; }
    dialog('Prestige?',
      '<div class="bigsp">+' + commas(gain + pend) + ' SP</div>' +
      (pend > 0 ? '<p class="dim">' + commas(gain) + ' run + ' + commas(pend) + ' awards</p>' : '') +
      powerLine(meta.lifetimeSp, meta.lifetimeSp + gain + pend) +
      (nw ? '<p class="dim">Clear wave ' + nw + ' for +' + commas(Sim.spFor(nw) - cred - gain) + ' more.</p>' : '') +
      (s.warp > 1 ? '<p class="dim">SP counts from wave ' + s.warp + ', where you warped in.</p>' : '') +
      '<p class="dim">Ends this run. Guns and scrap reset, unlocks stay.</p>',
      [{ label: 'Keep playing', fn: closeModal },
       { label: 'Prestige', cls: 'primary', strict: true, fn: function () {
          closeModal();
          if (!s || s.ended || s.overrun) return;
          s.ended = true;
          Sim.doPrestige(s, false);
          stopHold();
          openTree();
          save();
        } }],
      { pause: true, out: closeModal });
    if (window.SDStats) { try { window.SDStats.decorate(ui.modalCard, s, meta, 'prestige'); } catch (e) { logRenderErr(e); } }   // run summary (ui_stats.js)
  });

  function dropIntro() { var I = window.SDIntro; if (I && I.abort) { try { I.abort(meta); } catch (e) { logRenderErr(e); } } }
  var FALL_MS = 1500;   // the planet's last moment plays out (render.js 'overrun') before the card comes up
  // what skill points are worth: every SP ever earned makes all guns hit harder, for good (sim.js prestigePower)
  function mult(v) { return '&times;' + (v >= 100 ? commas(Math.round(v)) : v.toFixed(1)); }
  function powerAt(life) { return Sim.prestigePower({ lifetimeSp: life }); }
  function powerLine(from, to) { return '<p class="dmgUp">All damage ' + mult(powerAt(from)) + ' &rarr; <b>' + mult(powerAt(to)) + '</b> for good</p>'; }

  function onOverrun(note) {
    if (s.ended) return;
    s.ended = true;
    dropIntro();
    stopHold();
    var full = Sim.prestigeValue(s, false), left = Math.floor(s.scrap || 0);
    var spWas = meta.sp || 0, lifeWas = meta.lifetimeSp || 0;
    var gain = Sim.doPrestige(s, true), extra = Math.max(0, Math.round((meta.sp || 0) - spWas - gain));   // award SP is paid with the run
    updateHUD();   // the HUD stops updating off the run screen: show the last zone falling first
    screen = 'overrun';
    var body = '<p>' + esc(note || 'You reached wave ' + s.wave + '.') + '</p>' +
      '<div class="bigsp">+' + commas(gain + extra) + ' SP' + (full > gain ? ' <span class="dim">' + Math.round(D.prestige.overrunShare * 100) + '%</span>' : '') + '</div>';
    if (meta.lifetimeSp > lifeWas) body += powerLine(lifeWas, meta.lifetimeSp);
    // one number: the headline is everything paid now (it read +4 beside "SP earned +5" when an award paid 1 with the run)
    if (extra > 0) body += '<p class="dim">' + commas(gain) + ' run + ' + commas(extra) + ' awards</p>';
    if (full > gain) body += '<p class="dim">Prestige before you fall for the full ' + commas(full) + '.</p>';
    if (gain <= 0) body += '<p class="dim">Clear wave ' + Sim.nextPayWave(s) + ' to earn skill points.</p>';
    // the first losses say what carries over (blind review 2026-12-23: run 2 began with every gun back at level 0 and no word why)
    // what went unused (round 3: an idle player lost at wave 7 with 256 scrap banked and EMP ready, and the card never said)
    if (left >= 20) body += '<p class="dim">' + commas(left) + ' scrap went unspent.</p>';
    if ((meta.runs || 0) <= 3) body += '<p>Guns and scrap reset. Unlocks stay.</p>';
    // the reason to go again: the next thing to unlock and its wave (same name and wave as the line under the wave bar)
    body += goalLine();
    var treeOn = Sim.cmdHas(meta, 'tree');   // Command Core: before the skill tree opens, the next run starts straight away
    // the run is already settled and saved below; only the card waits
    var run = s, show = function () {
    if (s !== run || screen !== 'overrun') return;
    dialog(note ? 'While you were away' : 'Planet lost', body, [treeOn ? { label: 'Spend skill points', cls: 'primary', fn: function () { closeModal(); openTree(); save(); } }
      : { label: 'Launch next run', cls: 'primary', fn: function () { closeModal(); launchRun(); } }], { id: 'overrunCard' });
    if (window.SDStats) { try { window.SDStats.decorate(ui.modalCard, s, meta, 'overrun'); } catch (e) { logRenderErr(e); } }   // run summary (ui_stats.js)
    };
    if (note) show(); else setTimeout(show, FALL_MS);
    save();
  }

  /* ---------- skill tree ---------- */
  function openTree() {
    screen = 'tree';
    ui.tree.classList.remove('hidden');
    renderTree();
    ui.treeBody.scrollTop = 0;
  }
  function closeTree() { ui.tree.classList.add('hidden'); }

  function renderTree() {
    ui.treeStats.innerHTML =
      '<span><b>' + (window.SDDev && window.SDDev.money ? '\u221e' : commas(meta.sp)) + '</b> SP</span>' +
      '<span class="dim">All damage ' + mult(powerAt(meta.lifetimeSp)) + '</span>' +
      '<span class="dim">Best wave ' + meta.bestWave + '</span>';
    var tabBtns = ui.tabs.querySelectorAll('button');
    for (var i = 0; i < tabBtns.length; i++) {
      var tb = tabBtns[i], wp = tb.getAttribute('data-tab'), br = meta.tree[wp];
      tb.classList.toggle('on', wp === treeTab);
      tb.querySelector('.tc').textContent = br.tiers < 8 ? (br.tiers + '/8') : ('M' + br.mastery);
    }
    var wpk = treeTab, brn = meta.tree[wpk], tiers = D.tree.branches[wpk], h = '';
    for (var t = 0; t < 8; t++) {
      var opts = tiers[t], owned = t < brn.tiers, next = t === brn.tiers, cost = Sim.tierCost(t + 1);
      var fork = opts.length > 1;
      var cls = 'tier' + (owned ? ' owned' : next ? ' next' : ' locked');
      var st = owned ? '<span class="st cyan">Owned</span>' : '<span class="st gold">' + commas(cost) + ' SP</span>';
      h += '<div class="' + cls + '"><div class="tierHead"><span class="tn">TIER ' + (t + 1) + (fork ? ' · CHOOSE ONE' : '') + '</span>' + st + '</div>';
      h += '<div class="opts' + (fork ? ' fork' : '') + '">';
      for (var o = 0; o < opts.length; o++) {
        var picked = !fork || brn.pick[t] === o;
        h += '<div class="opt' + (fork && picked ? ' picked' : '') + '"' + (fork ? ' data-pick="' + t + ':' + o + '"' : '') + '>' +
          '<div class="on">' + esc(opts[o].name) + '</div><div class="od">' + esc(opts[o].desc) + '</div>' +
          (fork ? '<div class="pk">' + (picked ? (owned ? 'ACTIVE' : 'SELECTED') : 'TAP TO SELECT') + '</div>' : '') + '</div>';
      }
      h += '</div>';
      if (next) {
        var can = meta.sp >= cost;
        h += '<button class="buyTier' + (can ? ' primary' : '') + '" data-buy="1"' + (can ? '' : ' disabled') + '>' +
          (can ? 'Unlock tier ' + (t + 1) + ' · ' + commas(cost) + ' SP' : 'Need ' + commas(cost) + ' SP (have ' + commas(meta.sp) + ')') + '</button>';
      }
      h += '</div>';
    }
    if (brn.tiers >= 8) {
      var mc = D.tree.masteryCost(brn.mastery + 1), mcan = meta.sp >= mc, md = Math.round(D.tree.masteryDmg * 100);
      h += '<div class="tier owned mastery"><div class="tierHead"><span class="tn">MASTERY</span><span class="st gold">Level ' + brn.mastery + '</span></div>' +
        '<div class="opt"><div class="on">' + WNAME[wpk] + ' Mastery</div><div class="od">+' + md + '% damage per level. Now +' + (md * brn.mastery) + '%.</div></div>' +
        '<button class="buyTier' + (mcan ? ' primary' : '') + '" data-buy="1"' + (mcan ? '' : ' disabled') + '>' +
        (mcan ? 'Mastery ' + (brn.mastery + 1) + ' · ' + commas(mc) + ' SP' : 'Mastery ' + (brn.mastery + 1) + ' needs ' + commas(mc) + ' SP') + '</button></div>';
    }
    h += '<p class="forkNote">Choices on forked tiers can be changed for free between runs.</p>';
    h += '<div class="sectionTitle">WEAPON SLOTS</div>';
    var gates = D.tree.weaponUnlocks;
    for (var g = 0; g < gates.length; g++) {
      var open = meta.lifetimeSp >= gates[g], w2 = null, wkey = null, cl = 0;
      if (D.weapons2) for (var wk in D.weapons2) if (D.weapons2[wk] && D.weapons2[wk].unlock === g) { w2 = D.weapons2[wk]; wkey = wk; }
      if (Sim.cmdOn() && wkey) { open = Sim.cmdHas(meta, wkey); cl = Sim.CMD.unlockLv(wkey); }   // Command Core gates the slots
      var ce = cl ? Sim.CMD.entry(cl) : null;
      var when = ce ? 'Opens at level ' + Math.max(1, ce.wave || 0) + (ce.sp ? ' with ' + commas(ce.sp) + ' lifetime SP' : '') + '. ' : 'Opens at ' + commas(gates[g]) + ' lifetime SP. ';
      h += '<div class="slot' + (open ? ' open' : '') + '"><b>Slot ' + (g + 4) + '</b> · ' +
        (w2 ? '<b>' + esc(w2.title || w2.name) + '</b> · ' + (open ? 'Unlocked: build it from Upgrades in a run. ' : when) + esc(w2.job || '')
          : (open ? 'Unlocked: coming soon' : 'New weapon at ' + commas(gates[g]) + ' lifetime SP')) + '</div>';
    }
    ui.treeBody.innerHTML = h;
    renderLaunch();
  }
  ui.tabs.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-tab]'); if (!b) return;
    treeTab = b.getAttribute('data-tab'); renderTree(); ui.treeBody.scrollTop = 0;
  });
  ui.treeBody.addEventListener('click', function (ev) {
    var pk = ev.target.closest('[data-pick]');
    if (pk) {
      var parts = pk.getAttribute('data-pick').split(':');
      Sim.setPick(meta, treeTab, parseInt(parts[0], 10), parseInt(parts[1], 10));
      renderTree(); save(); return;
    }
    var bb = ev.target.closest('[data-buy]');
    if (bb && !bb.disabled) {
      if (Sim.buyTier(meta, treeTab)) { renderTree(); save(); }
    }
  });
  ui.launch.addEventListener('click', function () { launchRun(); });

  /* ---------- warp start choice on the launch screen ---------- */
  function warpPick() { var w = Sim.warpWave(meta); return w > 1 && meta.warpOn !== false ? w : 0; }
  var warpRow = null;
  function renderLaunch() {
    var w = Sim.warpWave(meta);
    if (!warpRow) {
      var st = document.createElement('style');
      st.textContent = '#warpRow{display:flex;gap:8px;margin-bottom:8px}#warpRow button{flex:1;min-height:44px;font-size:11px;letter-spacing:.12em}' +
        '#warpRow button.on{color:var(--accent);border-color:var(--accent)}#warpNote{font-size:11px;color:var(--dim);margin:0 0 8px;line-height:1.35}';
      document.head.appendChild(st);
      warpRow = el('div'); warpRow.id = 'warpRow';
      warpRow.innerHTML = '<button data-warp="0" type="button"></button><button data-warp="1" type="button"></button>';
      var note = el('p'); note.id = 'warpNote';
      ui.launch.parentNode.insertBefore(warpRow, ui.launch); ui.launch.parentNode.insertBefore(note, ui.launch);
      warpRow.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-warp]') : null; if (!b) return;
        meta.warpOn = b.getAttribute('data-warp') === '1'; renderLaunch(); save();
      });
    }
    var note = $('warpNote'), on = w > 1 && meta.warpOn !== false;
    warpRow.style.display = note.style.display = w > 1 ? '' : 'none';
    if (w > 1) {
      warpRow.children[0].textContent = 'Start at wave 1'; warpRow.children[0].classList.toggle('on', !on);
      warpRow.children[1].textContent = 'Warp to wave ' + w; warpRow.children[1].classList.toggle('on', on);
      note.textContent = on ? 'Guns pre-built (' + fmt(Sim.warpScrap(w)) + ' scrap). SP counts from wave ' + w + '.' : 'SP counts from wave 1.';
    }
    ui.launch.textContent = on ? 'Launch at wave ' + w : 'Launch run';
  }

  function launchRun(warp) {
    if (warp === undefined) warp = warpPick();
    s = Sim.newRun(meta, warp);
    screen = 'run';
    acc = 0;
    var pay = takeAway(); if (pay) toast('+' + fmt(pay) + ' scrap while away');
    closeTree();
    closeModal();
    camCall('recenter');
    updateHUD();
    save();
    doResize();
  }

  /* ---------- speed / settings ---------- */
  ui.speed.addEventListener('click', function () {
    speed = window.SDLong && meta ? window.SDLong.nextSpeed(speed, meta) : (speed === 1 ? 2 : 1);   // 1x, 2x (3x with Overdrive, longterm.js)
    if (meta) { meta.speed = speed; save(); }   // kept between visits
    ui.speed.innerHTML = speed + '&times;';
    ui.speed.classList.toggle('fast', speed > 1);
    ui.speed.setAttribute('aria-pressed', speed > 1 ? 'true' : 'false');
  });
  ui.gear.addEventListener('click', function () { openSettings(); });

  /* ---------- sound: HUD toggle + level in settings ---------- */
  var SND_LV = [0.25, 0.5, 0.75, 1];
  function sndLevel() { var v = A ? A.getVolume() : 0.5, best = 0; for (var i = 1; i < SND_LV.length; i++) if (Math.abs(SND_LV[i] - v) < Math.abs(SND_LV[best] - v)) best = i; return best; }
  function sndIcon() {
    var off = !A || A.isMuted(), lv = sndLevel();
    var body = '<path d="M2.5 6h2.2l3-2.5v9l-3-2.5H2.5z"/>';
    var waves = off ? '<path d="M10.5 6.2l3.4 3.6M13.9 6.2l-3.4 3.6"/>'
      : '<path d="M10 6.2a2.6 2.6 0 0 1 0 3.6"/>' + (lv >= 1 ? '<path d="M11.8 4.6a5 5 0 0 1 0 6.8"/>' : '') + (lv >= 3 ? '<path d="M13.6 3a7.4 7.4 0 0 1 0 10"/>' : '');
    return '<svg class="ic" viewBox="0 0 16 16">' + body + waves + '</svg>';
  }
  function updateSnd() {
    if (ui.snd) {
      var off = !A || A.isMuted();
      ui.snd.innerHTML = sndIcon();
      ui.snd.classList.toggle('muted', off);
      ui.snd.setAttribute('aria-pressed', off ? 'false' : 'true');
      ui.snd.setAttribute('aria-label', off ? 'Sound off' : 'Sound on');
    }
    var box = ui.modalCard.querySelector('.sndCtl');
    if (box) {
      var on = A && !A.isMuted(), lv = sndLevel();
      var mb = box.querySelector('[data-act="sndT"]'); if (mb) { mb.textContent = on ? 'ON' : 'OFF'; mb.classList.toggle('on', !!on); }
      var bars = box.querySelectorAll('.lvb');
      for (var i = 0; i < bars.length; i++) bars[i].classList.toggle('on', !!on && i <= lv);
    }
  }
  if (ui.snd) {
    if (!A || !A.available()) ui.snd.classList.add('hidden');
    ui.snd.addEventListener('click', function () { if (A) { A.toggle(); if (!A.isMuted()) A.preview(); } updateSnd(); });
  }
  if (A) A.onChange(updateSnd);
  updateSnd();
  function sndRow() {
    if (!A || !A.available()) return '';
    var b = '<button data-act="sndT" class="sndOn"></button>';
    for (var i = 0; i < SND_LV.length; i++) b += '<button data-act="sndV' + i + '" class="lvb" aria-label="Volume ' + (i + 1) + ' of ' + SND_LV.length + '"><i style="height:' + (4 + i * 3) + 'px"></i></button>';
    return '<div class="stat"><span class="dim">Sound</span><span class="sndCtl">' + b + '</span></div>';
  }
  function openSettings() {
    modalActions = {
      sndT: function () { if (A) { A.toggle(); if (!A.isMuted()) A.preview(); } updateSnd(); },
      close: closeModal,
      reset: function () {
        dialog('Reset progress?', '<p>Wipes your runs, unlocks, skill points and Research. No undo.</p>',
          [{ label: 'Cancel', fn: openSettings }, { label: 'Reset', cls: 'danger', strict: true, fn: resetSave }], { pause: true, out: closeModal });
      }
    };
    SND_LV.forEach(function (v, i) { modalActions['sndV' + i] = function () { if (A) { if (A.isMuted()) A.setMuted(false); A.setVolume(v); A.preview(); } updateSnd(); }; });
    var row = function (k, v) { return '<div class="stat"><span class="dim">' + k + '</span><span>' + v + '</span></div>'; };
    openModal('<h2>Stardiver</h2>' +
      '<ul class="dim tips"><li>Hold a gold button to keep buying.</li><li>Fill a gold bar for another gun.</li><li>Every 25 levels: ×2 damage.</li><li>Pinch to zoom, drag to look around.</li></ul>' +
      row('Skill points', window.SDDev && window.SDDev.money ? '\u221e' : commas(meta.sp)) +
      row('Commander level', Sim.CMD.commander(meta, s && !s.ended ? s : null)) + row('Runs', meta.runs) + sndRow() + (window.SDHud ? window.SDHud.settingsRows() : '') +
      (window.SDTutorial ? window.SDTutorial.settingsRow() : '') + (window.SDNative ? window.SDNative.settingsRow() : '') + (window.SDDev ? window.SDDev.settingsRow() : '') +
      '<div class="stat"><span class="dim">Progress</span><span><button data-act="reset" class="sdh-opt danger" aria-label="Reset progress">RESET</button></span></div>' +
      '<div class="btns"><button data-act="close" class="primary">Close</button></div>', 'settings');
    modalOut = closeModal;
    updateSnd();
    dialogPause = false;
    // the menu covers the whole battle, so the battle waits for it (2026-12-25: player agents in both review rounds lost a boss
    // kill and a wave change behind it; decided in the project chat). Its Reset question keeps it paused; Close ends it.
    menuPause = true;
  }
  function resetSave() {
    storageDel();
    // every other stardiver key goes too (run history etc.); sound, HUD layout and the one-time wipe marker stay
    try {
      var ls = window.localStorage, keep = { stardiver_audio_v1: 1, stardiver_hud_v1: 1, stardiver_reset_v4: 1 }, gone = [], i, k;
      for (i = 0; i < ls.length; i++) { k = ls.key(i); if (k && k.indexOf('stardiver') === 0 && !keep[k]) gone.push(k); }
      gone.forEach(function (g) { ls.removeItem(g); });
    } catch (e) { /* blocked */ }
    if (window.SDRail && window.SDRail.close) { try { window.SDRail.close(); } catch (e) { /* ignore */ } }
    if (window.SDIntro && window.SDIntro.reset) window.SDIntro.reset();
    stopHold();
    meta = Sim.newMeta();
    s = Sim.newRun(meta);
    screen = 'run';
    acc = 0;
    closeTree();
    closeModal();
    hints = {}; bootT = 0; hideTip();
    if (window.SDTutorial && window.SDTutorial.replay) window.SDTutorial.replay();   // fresh tutorial from card one
    camCall('recenter');
    updateHUD();
    save();
  }

  /* ---------- visibility / lifecycle ---------- */
  /* the owner's idle rule: while the player is away the wave in progress plays out on its own (no buying), and once it
     is won or lost play stops and waits for them. No further waves, no auto-buy. Time away pays capped scrap (takeAway,
     D.idle), never waves or SP. A run paused by a dialog stays paused. */
  var hiddenAt = 0;
  // time away waits in meta.away (seconds, capped) until a run stands to be paid into: lost while away, or left between runs
  function bankAway(secs) { if (secs >= D.idle.welcomeAfter) meta.away = Math.min(D.idle.payCap, num(meta.away, 0) + secs); }
  function takeAway() {
    if (!(meta.away > 0) || !s || screen !== 'run' || s.overrun || s.ended || !(s.wave > 0 || meta.runs > 0)) return 0;
    var pay = Sim.awayScrap(s, meta.away);
    meta.away = 0; s.scrap += pay; s.earned += pay;
    return pay;
  }
  function hpSum(st) { var t = 0; (st.zones || []).forEach(function (z) { t += Math.max(0, +z || 0); }); return t; }
  function awayResolve(secs) {
    if (!s || screen !== 'run' || s.overrun || s.ended || s.phase === 'break' || dialogPause) return null;
    var I = D.idle || {}, run = Math.min(secs, I.maxSim || 900);
    if (!(run > 0)) return null;
    dropIntro();   // the enemy it holds takes no damage: left in place it would fight the whole wave unkillable
    var w = s.wave, kills = 0, hp0 = hpSum(s), sc0 = s.scrap;
    // leaving never loses the run (round 3: away at a quarter health came back to "Wave 10 broke through", the run and 767 scrap
    // gone): play stops while the planet still stands, and the player comes back to the fight with the time-away scrap to spend
    var tot = D.world.zones * D.world.zoneHP, floor = Math.min(tot * 0.15, hp0 * 0.5);
    var r = Sim.resolveWave(s, run, I.dt || 1 / 30, function (evs, st) {
      for (var i = 0; i < evs.length; i++) if (evs[i].k === 'kill') kills++;
      var H = window.SDAway; if (H && typeof H.events === 'function') { try { H.events(evs, st); } catch (e) { /* hooks never break the game */ } }
    }, function (st) { return hpSum(st) < floor; });
    acc = 0;
    var leaveAway = function () { closeModal(); if (w >= 50 && !meta.w50) milestone50(); };   // wave 50 won while away still pays
    if (r.overrun) onOverrun('Wave ' + w + ' broke through.');
    else if (r.held) {
      stopHold();
      var pay = takeAway();
      dialog('Wave ' + w + ' is still on',
        '<p>Planet at <b>' + commas(Math.ceil(hpSum(s))) + ' / ' + commas(tot) + '</b>. Play stopped before it fell.</p>' +
        (pay ? '<div class="bigsp">+' + commas(pay) + ' scrap</div>' : ''),
        [{ label: 'Defend', cls: 'primary', fn: closeModal }], { pause: true, out: closeModal, id: 'awayCard' });
    }
    else if (r.cleared) {
      stopHold();
      takeAway();
      var lost = Math.round(hp0 - hpSum(s));   // (frame film 2026-12-25: back to a planet at a fifth of its health, and the card never said)
      dialog('While you were away',
        '<p>Wave ' + w + ' cleared' + (kills ? ', ' + commas(kills) + (kills === 1 ? ' kill' : ' kills') : '') + '.</p>' +
        (lost > 0 ? '<p class="dim">Planet took ' + commas(lost) + ' damage.</p>' : '') +
        '<div class="bigsp">+' + commas(Math.max(0, Math.round(s.scrap - sc0))) + ' scrap' + (r.perfect && !lost ? ' <span class="dim">perfect</span>' : '') + '</div>' +
        goalLine(),
        [{ label: 'Continue', cls: 'primary', fn: leaveAway }], { pause: true, out: leaveAway, id: 'awayCard' });
    }
    return r;
  }

  // one line on what comes next, for the loss card and the cards a returning player sees
  function goalLine() {
    var g = Sim.CMD && Sim.CMD.goal ? Sim.CMD.goal(meta, s) : null; if (!g) return '';
    var k = g.next && (g.next.adds[0] || g.next.foes[0]);
    return '<p>Next: <b>' + (k ? esc(Sim.CMD.info(k).name) : '+' + g.sp + ' SP') + '</b> at wave ' + g.wave + '.</p>';
  }
  // back after a real break with the run still standing: hold the clock and say where things are, instead of dropping the
  // player into a wave already on its way. The scrap for the time away is paid here.
  function welcomeBack(secs) {
    var pay = takeAway(), wv = s && (s.phase === 'break' ? s.wave + 1 : s.wave);
    if (pay) save();
    if (!(secs >= D.idle.welcomeAfter) || !s || screen !== 'run' || s.overrun || s.ended || dialogPause || !(s.wave > 0)) {
      if (pay) toast('+' + fmt(pay) + ' scrap while away');
      return;
    }
    stopHold();
    dialog('Welcome back', (pay ? '<p>Wave ' + wv + '</p><div class="bigsp">+' + commas(pay) + ' scrap</div>' : '<div class="bigsp">Wave ' + wv + '</div>') + goalLine(),
      [{ label: 'Continue', cls: 'primary', fn: closeModal }], { pause: true, out: closeModal, id: 'awayCard' });
  }

  // keep the screen awake while a run is on screen (Screen Wake Lock API where it exists, silent where it does not)
  var wake = null, wakeRetryT = 0;
  function wantWake() { return !!(s && screen === 'run' && !s.overrun && !s.ended && !document.hidden); }
  function syncWake() {
    try {
      var want = wantWake(), WL = navigator.wakeLock;
      if (want && !wake && WL && typeof WL.request === 'function' && Date.now() >= wakeRetryT) {
        wake = 'pending';
        WL.request('screen').then(function (l) {
          wake = l;
          try { l.addEventListener('release', function () { if (wake === l) wake = null; }); } catch (e) { /* old API */ }
          if (!wantWake()) { try { l.release(); } catch (e) { /* gone */ } wake = null; }
        }, function () { wake = null; wakeRetryT = Date.now() + 10000; });
      } else if (!want && wake && wake !== 'pending') {
        var l = wake; wake = null; try { l.release(); } catch (e) { /* gone */ }
      }
    } catch (e) { wake = null; wakeRetryT = Date.now() + 10000; }
  }
  document.addEventListener('pointerdown', function () { wakeRetryT = 0; syncWake(); }, true);   // a tap is a user gesture

  function goHidden() {
    if (hiddenPause) return;
    hiddenPause = true; hiddenAt = Date.now(); stopHold(); save(); asleep = true; syncWake();
  }
  function comeBack() {
    if (!hiddenPause) return;
    if (foreign()) { window.location.reload(); return; }   // played on in another tab meanwhile: pick up from there
    hiddenPause = false; asleep = false; last = 0; acc = 0;
    if (hiddenAt) { var gone = Math.max(0, (Date.now() - hiddenAt) / 1000); bankAway(gone); awayResolve(gone * speed); welcomeBack(gone); }
    hiddenAt = 0;
    if (meta) meta.lastSeen = Date.now();
    save(); syncWake();
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) goHidden(); else comeBack(); });
  window.addEventListener('pagehide', save);

  // block pinch-zoom and page rubber-banding, except inside the scrollable tree list
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('touchmove', function (e) {
    if (e.touches && e.touches.length > 1) { e.preventDefault(); return; }
    if (!(e.target.closest && e.target.closest('#treeBody,.card'))) e.preventDefault();
  }, { passive: false });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- main loop ---------- */
  var noEvents = [], wakeT = -1e9;
  function timeScale() {
    if (!R) return 1;
    var h = R.timeScaleHint;
    try { if (typeof h === 'function') h = h.call(R); } catch (e) { h = 1; }
    return (typeof h === 'number' && isFinite(h) && h < 1) ? Math.max(0.05, h) : 1;
  }
  function tick(now) {
    requestAnimationFrame(tick);
    var dtReal = last ? (now - last) / 1000 : 0;
    last = now;
    if (dtReal < 0) dtReal = 0;
    if (dtReal > 0.25) dtReal = 0.25;   // cap catch-up
    if (hiddenPause && !document.hidden) comeBack();   // frames run, so we are on screen: some phones skip the event
    var running = s && screen === 'run' && !hiddenPause && !dialogPause && !menuPause && !(window.SDStats && window.SDStats.isOpen) && !sideways && !s.overrun && !s.ended && !(window.SDHud && window.SDHud.paused);
    if (window.SDUI) window.SDUI.pausedBy = running || !s || screen !== 'run' ? '' : hiddenPause ? 'hidden' : dialogPause ? 'dialog' : menuPause ? 'menu' : (window.SDStats && window.SDStats.isOpen) ? 'stats' : sideways ? 'sideways' : (window.SDHud && window.SDHud.paused) ? 'hud' : 'over';   // tests: why the clock is still
    if (running) {
      acc += dtReal * speed * timeScale();
      var guard = 0;
      while (acc >= STEP && guard < 40) { Sim.step(s, STEP); acc -= STEP; guard++; if (s.overrun) break; }
      if (guard >= 40) acc = 0;
      // the rest of the frame as one short step, so motion is smooth on 90/120 Hz screens and in an intro's 0.1x slow motion
      // (with only whole 1/60 s steps, 0.1x moved everything 6 frames out of 7 standing still: the jerky zoom-ins)
      else if (acc >= 0.0005 && !s.overrun) { Sim.step(s, acc); acc = 0; }
    }
    var evs = s ? s.events : noEvents;
    if (evs.length) handleEvents(evs);
    if (window.SDPayoff && s) { try { window.SDPayoff.handle(evs, s, running ? dtReal : 0, screen === 'run' && !hiddenPause && !s.overrun && !s.ended); } catch (e) { logRenderErr(e); } }   // scrap flies to the counter (ui_payoff.js)
    if (A && s) { try { A.handle(evs, s); } catch (e) { /* sound never breaks the loop */ } }
    if (window.SDHaptics && evs.length) window.SDHaptics.handle(evs);
    if (window.SDStats && s) { try { window.SDStats.handle(evs, s, meta); } catch (e) { logRenderErr(e); } }   // stats collector (ui_stats.js)
    if (window.SDLongUI && s) { try { window.SDLongUI.handle(evs, s, meta); } catch (e) { logRenderErr(e); } }   // achievements, readout (ui_long.js)
    if (window.SDArmory && s && evs.length) { try { window.SDArmory.handle(evs); } catch (e) { logRenderErr(e); } }   // Armory panel (ui_armory.js)
    if (window.SDTutorial) { try { window.SDTutorial.handle(evs, s, meta); } catch (e) { logRenderErr(e); } }   // tutorial + Command Core reveals (ui_tutorial.js)
    if (window.SDEnemiesUI && s) { try { window.SDEnemiesUI.handle(evs, s, meta); } catch (e) { logRenderErr(e); } }   // enemies2 toasts (ui_enemies.js)
    if (window.SDIntro && s && screen === 'run') { try { window.SDIntro.handle(evs, s, meta, hiddenPause || sideways ? 0 : dtReal); } catch (e) { logRenderErr(e); } }   // first-sighting enemy intros (intro.js)
    if (R && s) {
      try { R.frame(s, evs, hiddenPause ? 0 : dtReal); } catch (e) { logRenderErr(e); }
    }
    if (s) s.events.length = 0;
    if (s && s.overrun && !s.ended) onOverrun();
    if (screen === 'run') updateHUD();
    try { updateHints(dtReal); } catch (e) { logRenderErr(e); }   // a hint must never stop the autosave below
    if (now - lastSaveT > 10000) { lastSaveT = now; save(); }
    if (!(now - wakeT < 1000)) { wakeT = now; syncWake(); }
  }

  /* ---------- a phone held sideways: the game is portrait. The battle holds until it is turned back ---------- */
  var sideways = false, SIDE_MQ = window.matchMedia ? window.matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)') : null;
  function syncSide() {
    var on = !!(SIDE_MQ && SIDE_MQ.matches); if (on === sideways) return;
    sideways = on; stopHold(); $('turn').classList.toggle('hidden', !on);
  }
  if (SIDE_MQ) { if (SIDE_MQ.addEventListener) SIDE_MQ.addEventListener('change', syncSide); else if (SIDE_MQ.addListener) SIDE_MQ.addListener(syncSide); syncSide(); }

  /* ---------- boot ---------- */
  var info = load();
  if (R) { try { R.init(ui.canvas, D, Sim); } catch (e) { logRenderErr(e); R = null; } }
  if (screen === 'tree') openTree(); else updateHUD();
  doResize();
  setTimeout(doResize, 300);   // fonts/safe-area settle
  save();
  requestAnimationFrame(function (t) { last = t; lastSaveT = t; requestAnimationFrame(tick); });

  // small debug/testing handle
  window.SDUI = window.SD_DEBUG = {
    get state() { return s; }, get meta() { return meta; }, get screen() { return screen; },
    fmt: fmt, save: save, load: load, launchRun: launchRun, openTree: openTree, resetSave: resetSave,
    stopHold: function () { stopHold(); },
    setSpeed: function (v) { speed = v === 2 || (v === 3 && window.SDLong && meta && window.SDLong.speeds(meta).indexOf(3) >= 0) ? v : 1; ui.speed.innerHTML = speed + '&times;'; ui.speed.classList.toggle('fast', speed > 1); }, tick: tick,
    setDock: setDock, get dockCollapsed() { return dockCollapsed; }, get hints() { return hints; }, waveProgress: waveProgress,
    get sideways() { return sideways; }, openSettings: openSettings, closeModal: closeModal, doResize: doResize, toast: toast, get dialogPause() { return dialogPause; }, get speed() { return speed; }
  };
  if (meta.speed > 1) { window.SDUI.setSpeed(meta.speed); }
  welcomeBack(info.away);
})();
