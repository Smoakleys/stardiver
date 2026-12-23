/* Stardiver: Planet Defense — developer options (playtesting only).
   Settings card shows a DEV row: "Infinite money" keeps scrap and skill points topped up, and the HUD shows ∞.
   Turning it off puts back the SP you had and caps scrap at what you had when it was switched on.
   "Frame meter" shows the live frame rate on screen: average, the slowest 1% of frames, frames that hitched, and the
   resolution the battle paints at (render.js perf). For checking a real phone; run it for a few minutes on a late wave.
   To strip for release: set ENABLED = false (the row disappears and nothing runs), or drop dev.js from the loader in index.html. */
(function () {
  'use strict';
  var ENABLED = true;
  var KEY = 'stardiver_dev_v1', BIG_SCRAP = 1e30, BIG_SP = 1e15;
  var cfg = { money: false, keep: null };
  try { var raw = localStorage.getItem(KEY); if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') cfg = { money: !!p.money, keep: p.keep || null, meter: !!p.meter }; } } catch (e) { /* storage blocked */ }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* storage blocked */ } }
  function U() { return window.SDUI; }

  function topUp() {
    var u = U(); if (!u) return;
    var m = u.meta, s = u.state;
    if (m && m.sp < BIG_SP / 10) m.sp = BIG_SP;
    if (s && !s.ended && s.scrap < BIG_SCRAP / 10) s.scrap = BIG_SCRAP;
  }
  function setMoney(on) {
    var u = U(), m = u && u.meta, s = u && u.state;
    if (on === cfg.money) return;
    if (on) cfg.keep = { sp: m ? m.sp : 0, scrap: s ? s.scrap : 0 };
    else {
      var k = cfg.keep || { sp: 0, scrap: 0 };
      if (m) m.sp = Math.min(m.sp, k.sp);
      if (s) s.scrap = Math.min(s.scrap, k.scrap);
      cfg.keep = null;
    }
    cfg.money = on; store();
    if (on) topUp();
    if (u && u.save) u.save();
  }

  /* ---------- frame meter ---------- */
  var mEl = null, mD = new Float32Array(600), mN = 0, mLast = 0, mNext = 0, mHitch = 0, mMin = 0;
  function meterReset() { mN = 0; mLast = 0; mNext = 0; mHitch = 0; mMin = 0; if (mEl) mEl.textContent = '…'; }
  function meter(now) {
    if (!mEl) {
      mEl = document.createElement('div'); mEl.id = 'sdMeter';
      mEl.style.cssText = 'position:fixed;left:8px;top:calc(env(safe-area-inset-top,0px) + 128px);z-index:60;pointer-events:none;padding:4px 7px;border-radius:7px;' +
        'background:rgba(0,0,0,.72);color:#dfe8f5;font:600 11px/1.35 ui-monospace,Menlo,monospace;white-space:pre';
      document.body.appendChild(mEl);
    }
    var dt = mLast ? now - mLast : 0; mLast = now;
    if (dt > 0 && dt < 1000) { mD[mN++ % mD.length] = dt; mMin += dt / 60000; if (dt > 50) mHitch++; }   // a second or more: the app was in the background
    if (now < mNext || mN < 30) return;
    mNext = now + 1000;
    var a = Array.prototype.slice.call(mD, 0, Math.min(mN, mD.length)).sort(function (x, y) { return x - y; }), sum = 0;
    for (var i = 0; i < a.length; i++) sum += a[i];
    var R = window.SDRender, p = R && R.perf ? R.perf() : null;
    mEl.textContent = Math.round(1000 * a.length / sum) + ' fps  low ' + Math.round(1000 / a[Math.floor(a.length * 0.99)]) +
      '\nhitches ' + mHitch + ' in ' + Math.floor(mMin) + ' min' + (p ? '\nsharpness ' + p.dpr + 'x' + (p.steppedDown ? ' (stepped down)' : '') : '');
  }
  function setMeter(on) { cfg.meter = on; store(); meterReset(); if (!on && mEl) { mEl.remove(); mEl = null; } }

  function loop(now) { requestAnimationFrame(loop); if (cfg.money) topUp(); if (cfg.meter) meter(now); }
  if (ENABLED) requestAnimationFrame(loop);

  function label() { return cfg.money ? 'ON' : 'OFF'; }
  window.SDDev = {
    get money() { return ENABLED && cfg.money; },
    setMoney: setMoney,
    settingsRow: function () {
      if (!ENABLED) return '';
      return '<div class="stat"><span class="dim">DEV · Infinite money</span><span><button data-dev="money" class="sdh-opt' + (cfg.money ? ' on' : '') +
        '" aria-label="Infinite money: ' + label() + '">' + label() + '</button></span></div>' +
        '<div class="stat"><span class="dim">DEV · Frame meter</span><span><button data-dev="meter" class="sdh-opt' + (cfg.meter ? ' on' : '') +
        '" aria-label="Frame meter: ' + (cfg.meter ? 'ON' : 'OFF') + '">' + (cfg.meter ? 'ON' : 'OFF') + '</button></span></div>';
    }
  };

  var modal = document.getElementById('modal');
  if (modal && ENABLED) modal.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-dev]') : null; if (!t) return;
    var k = t.getAttribute('data-dev');
    if (k === 'money' || k === 'meter') {
      if (k === 'money') setMoney(!cfg.money); else setMeter(!cfg.meter);
      var u = U(); if (u && u.openSettings) u.openSettings();   // redraw the card so the SP row shows the new balance
    }
  });
})();
