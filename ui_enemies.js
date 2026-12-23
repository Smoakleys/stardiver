/* Stardiver: Planet Defense — UI for enemies2.js (helper E): the in-run Defense upgrade button (shield + repairs),
   a modifier tag next to the wave number, and short toasts for wave modifiers, first sightings of the new enemy
   types and boss phase changes. ui.js calls SDEnemiesUI.handle(evs, s, meta) each frame; ui_weapons.js asks
   SDDefenseUI.visible() so its second dock row shows for the Defense button too. */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim, E2 = window.SDEnemies2;
  if (!D || !Sim || !E2 || !D.enemies2) return;
  var C = D.enemies2;

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function setText(e, t) { if (e._t !== t) { e._t = t; e.textContent = t; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function U() { return window.SDUI || null; }
  function fmt(n) { var u = U(); return u && u.fmt ? u.fmt(n) : String(Math.floor(n)); }

  var css = document.createElement('style');
  css.textContent =
    '#up-defense .lv { color: #7ce0b8; }\n' +
    '#up-defense.maxed .cost { color: var(--dim); }\n' +
    '#sdModTag { color: #ff9a5a; letter-spacing: 0.18em; }\n' +
    '#sdModTag.hidden { display: none; }\n' +
    '.sde-toast { border-color: rgba(255,154,90,.45) !important; }\n';
  document.head.appendChild(css);

  /* ---------- Defense button (second dock row) ---------- */
  var row = window.SDArmory ? null : $('dockRow2');   // the Armory panel (ui_armory.js) holds Defense when it is loaded
  if (!row && !window.SDArmory) {
    var row1 = $('dockRow');
    if (row1) { row = document.createElement('div'); row.id = 'dockRow2'; row.style.cssText = 'display:flex;gap:6px;margin-top:6px'; row1.parentNode.insertBefore(row, row1.nextSibling); }
  }
  var btn = null, lv = null, cost = null, hint = null;
  if (row && C.defense) {
    btn = document.createElement('button');
    btn.className = 'up hidden'; btn.id = 'up-defense'; btn.style.display = 'none';
    btn.setAttribute('aria-label', 'Defense upgrade: more shield and repairs after each wave');
    btn.innerHTML = '<span class="r"><span class="nm"><svg class="ic" viewBox="0 0 16 16"><path d="M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"/><path d="M6 8h4M8 6v4"/></svg>DEFENSE</span>' +
      '<span class="lv">Lv 0</span></span><span class="r"><span class="cost">0</span><span class="hint"></span></span><span class="tick"><i></i></span>';
    row.insertBefore(btn, row.firstChild);
    lv = btn.querySelector('.lv'); cost = btn.querySelector('.cost'); hint = btn.querySelector('.hint');
  }
  function canBuyNow() { var u = U(), s = u && u.state; return !!(u && s && u.screen === 'run' && !s.overrun && !s.ended); }
  function shake() { if (!btn) return; btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); }
  function tryBuy(quiet) {
    if (!canBuyNow()) return false;
    var ok = E2.buyDefense(U().state);
    if (!ok && !quiet) { shake(); if (window.SDAudio) window.SDAudio.cue('deny'); if (window.SDHaptics) window.SDHaptics.play('deny'); }
    if (ok && btn) { btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash'); }
    refresh();
    return ok;
  }
  var hold = null;
  function stopHold() { if (!hold) return; clearTimeout(hold.t0); clearInterval(hold.iv); hold = null; }
  if (btn) {
    btn.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); stopHold();
      try { btn.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      tryBuy();
      hold = {};
      hold.t0 = setTimeout(function () { if (!hold) return; hold.iv = setInterval(function () { tryBuy(true); }, 160); }, 300);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { btn.addEventListener(n, stopHold); });
    btn.addEventListener('touchstart', function (ev) { ev.preventDefault(); }, { passive: false });
    btn.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    btn.addEventListener('click', function (ev) { ev.preventDefault(); });
    window.addEventListener('blur', stopHold);
  }
  var shown = false;
  function visible() { var u = U(), s = u && u.state; return !!(btn && u && u.screen === 'run' && s && E2.defOpen(s)); }
  function refresh() {
    var u = U(), s = u && u.state, open = visible();
    if (btn && open !== shown) { shown = open; btn.style.display = open ? '' : 'none'; setCls(btn, 'hidden', !open); }
    if (open) {
      var L = s.defense || 0, mx = E2.defMaxed(s), c = E2.defCost(s), can = !mx && s.scrap >= c, F = C.def;
      setText(lv, mx ? 'MAX' : 'Lv ' + L);
      setText(cost, mx ? '—' : fmt(c));
      setText(hint, '+' + Math.round(F.shield * 100 * L) + '% shield · +' + E2.repairOf(s) + ' repair');
      setCls(btn, 'maxed', mx); setCls(btn, 'poor', !can); setCls(btn, 'can', can);
      var tk = btn.querySelector('.tick i'), fr = F.max ? L / F.max : 0;
      if (tk && tk._s !== fr) { tk._s = fr; tk.style.transform = 'scaleX(' + fr + ')'; }
    }
    // modifier tag beside the wave number, for the wave it applies to
    if (tag) { var m = s && s.mod && s.phase !== 'break' ? s.mod : null; setText(tag, m ? m.name.toUpperCase() : ''); setCls(tag, 'hidden', !m); }
  }

  var tag = null, wl = $('waveLbl');
  if (wl) { tag = document.createElement('span'); tag.id = 'sdModTag'; tag.className = 'hidden'; wl.appendChild(tag); }

  /* ---------- toasts ---------- */
  var DESC = {
    gunship: 'holds at range and shells your guns: hunt it down',
    aegis: 'its field shields the bots flying under it',
    jammer: 'locks on and knocks a gun offline, even through the shield',
    splitter: 'bursts into Splinters when destroyed'
  };
  function toast(text) {
    var box = $('toasts'); if (!box) return;
    var t = document.createElement('div'); t.className = 'toast sde-toast'; t.innerHTML = esc(text); box.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }
  function handle(evs, s) {
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.k === 'wavemod') toast(e.name + ' wave: ' + e.desc);
      else if (e.k === 'newenemy') toast('New enemy: ' + e.name + (DESC[e.type] ? ' · ' + DESC[e.type] : ''));
      else if (e.k === 'phase') toast(((D.bots[e.type] && D.bots[e.type].name) || 'Boss') + ': ' + e.name);
    }
  }

  var nextT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (now < nextT) return;
    nextT = now + 100;
    refresh();
  }
  requestAnimationFrame(frame);

  window.SDEnemiesUI = { handle: handle, refresh: refresh, toast: toast };
  window.SDDefenseUI = { visible: visible, buy: tryBuy };
})();
