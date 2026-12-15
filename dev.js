/* Stardiver: Planet Defense — developer options (playtesting only).
   Settings card shows a DEV row: "Infinite money" keeps scrap and skill points topped up, and the HUD shows ∞.
   Turning it off puts back the SP you had and caps scrap at what you had when it was switched on.
   To strip for release: set ENABLED = false (the row disappears and nothing runs), or drop dev.js from the loader in index.html. */
(function () {
  'use strict';
  var ENABLED = true;
  var KEY = 'stardiver_dev_v1', BIG_SCRAP = 1e30, BIG_SP = 1e15;
  var cfg = { money: false, keep: null };
  try { var raw = localStorage.getItem(KEY); if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') cfg = { money: !!p.money, keep: p.keep || null }; } } catch (e) { /* storage blocked */ }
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

  function loop() { requestAnimationFrame(loop); if (cfg.money) topUp(); }
  if (ENABLED) requestAnimationFrame(loop);

  function label() { return cfg.money ? 'ON' : 'OFF'; }
  window.SDDev = {
    get money() { return ENABLED && cfg.money; },
    setMoney: setMoney,
    settingsRow: function () {
      if (!ENABLED) return '';
      return '<div class="stat"><span class="dim">DEV · Infinite money</span><span><button data-dev="money" class="sdh-opt' + (cfg.money ? ' on' : '') +
        '" aria-label="Infinite money: ' + label() + '">' + label() + '</button></span></div>';
    }
  };

  var modal = document.getElementById('modal');
  if (modal && ENABLED) modal.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-dev]') : null; if (!t) return;
    if (t.getAttribute('data-dev') === 'money') {
      setMoney(!cfg.money);
      var u = U(); if (u && u.openSettings) u.openSettings();   // redraw the card so the SP row shows the new balance
    }
  });
})();
