/* Stardiver: Planet Defense — in-run decisions UI (#3): EMP button, tap cards and focus fire, the perk pick card.
   - EMP: the round button over the dock's left edge shows the recharge ring. One tap sends the pulse out from the planet
     (strike.js); there is nothing to aim. draw() paints the front and the crackle on every enemy it froze.
   - Tap an enemy: its card (name, HP now / max, armor, what it does) and focus fire on it (guns that reach it prefer it while
     it lives). Tap a gun emplacement or the drone station: its card (level, damage, rate, range, target preference) and its
     range drawn on the field. Tap empty space: cards close. A tap is a press and release that barely moves; drags, pinches
     and the camera's double-tap zoom are untouched (camera.js keeps its own listeners).
   - Perks: when the sim holds an offer (perks.js s.pk.offers) a card sits above the dock while the battle keeps running.
     It waits for the player (no auto-pick, no pause); Hide folds it into a pill. It shows once no dialog is open, so an
     offer that came due while the wave played out on its own (away resolve) appears when the player is back.
   Hooks: render.js frame() calls SDInRunFx.draw (EMP front, stun crackle, focus reticle, range rings); ui_stats.js calls SDInRunUI.statsHtml. */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim, K = window.SDStrike, PK = window.SDPerks, W2 = window.SDWeapons2;
  if (!D || !Sim || !document.getElementById('game')) return;
  var TAP_PX = 10, TAP_MS = 350;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function setText(e, t) { if (e._t !== t) { e._t = t; e.textContent = t; } }
  function setHtml(e, h) { if (e._h !== h) { e._h = h; e.innerHTML = h; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function U() { return window.SDUI || null; }
  function cur() { var u = U(); return u ? u.state : null; }
  function cap(t) { t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); }
  function commas(n) { var s = String(Math.floor(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (n < 0 ? '-' : '') + s; }
  function dec(n, d) { n = +n || 0; var F = window.SDStats && window.SDStats.fmt; if (F && F.dec) return F.dec(n, d);
    var t = n.toFixed(d), i = t.indexOf('.'); return i < 0 ? commas(+t) : commas(+t.slice(0, i)) + t.slice(i); }
  function num(n) { n = +n || 0; return Math.abs(n) < 100 ? dec(n, 2) : Math.abs(n) < 10000 ? dec(n, 1) : (Math.abs(n) < 1e12 ? commas(Math.round(n)) : (U() && U().fmt ? U().fmt(n) : String(n))); }
  // Command Core (command.js): each system shows only once its level is reached
  function opened(k) { var s = cur(); return !Sim.unlocked || !s || Sim.unlocked(s, k); }
  function strikeOn() { return !!(K && D.strike && D.strike.on) && opened('strike'); }
  function focusOn() { return !!(K && D.focus && D.focus.on) && opened('focus'); }
  function perksOn() { return !!(PK && D.perks && D.perks.on) && opened('perks'); }
  function prefOn() { return !!Sim.cyclePref && opened('pref'); }
  function live() { var u = U(), s = cur(); return !!(u && s && u.screen === 'run' && !s.overrun && !s.ended); }
  function modalOpen() { var m = $('modal'); return !!(m && !m.classList.contains('hidden')); }

  /* ---------- styles ---------- */
  var css = [
    '#sdStrike{position:absolute;z-index:11;right:calc(var(--sar) + 10px);width:58px;height:58px;min-height:58px;padding:0;border-radius:50%;',
    'background:var(--glass-hi);border-color:var(--hair2);color:var(--dim);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;',
    'touch-action:manipulation;transition:color .2s,border-color .2s,box-shadow .2s}',
    '#sdStrike::after{content:"";position:absolute;inset:-6px}',
    '#sdStrike svg.ring{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg);pointer-events:none}',
    '#sdStrike .tr{fill:none;stroke:rgba(255,255,255,.08);stroke-width:2.5}#sdStrike .pg{fill:none;stroke:rgba(120,220,255,.5);stroke-width:2.5;stroke-linecap:round;transition:stroke-dashoffset .12s linear}',
    '#sdStrike b{font-size:13px;font-weight:700;letter-spacing:.1em;line-height:1;position:relative}',
    '#sdStrike i{font-style:normal;font-size:11px;font-variant-numeric:tabular-nums;line-height:1;position:relative}',
    '#sdStrike .ch{display:flex;gap:3px;height:4px;position:relative}#sdStrike .ch span{width:4px;height:4px;border-radius:50%;background:rgba(255,255,255,.18)}#sdStrike .ch span.on{background:#8fe6ff}',
    '#sdStrike.ready{color:#e6f9ff;border-color:rgba(130,225,255,.75);background:rgba(10,40,58,.78);animation:sdEmpRdy 1.8s ease-in-out infinite}#sdStrike.ready .pg{stroke:#9fe8ff}',
    '@keyframes sdEmpRdy{50%{border-color:rgba(130,225,255,.35)}}',
    '#sdStrike.urge{color:#fff;border-color:#ffd27a;background:rgba(70,40,8,.85);box-shadow:0 0 0 0 rgba(255,200,110,.7);animation:sdEmpNow .7s ease-in-out infinite}#sdStrike.urge .pg{stroke:#ffd27a}',
    '@keyframes sdEmpNow{50%{transform:scale(1.1);box-shadow:0 0 0 9px rgba(255,200,110,0)}}',
    '#sdStrike.fired{animation:sdEmpGo .45s cubic-bezier(.2,.8,.3,1)}',
    '@keyframes sdEmpGo{0%{transform:scale(.86);background:rgba(170,240,255,.55);color:#fff}100%{transform:scale(1)}}',
    '#sdInfo{position:absolute;z-index:12;left:calc(var(--sal) + 8px);width:236px;max-width:calc(100vw - 70px);padding:9px 11px 10px;border-radius:12px;',
    'background:var(--panel);border:1px solid var(--edge);font-size:12px;line-height:1.35;box-shadow:0 10px 30px rgba(0,0,0,.45)}',
    '#sdInfo .hd{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 -4px 4px 0}#sdInfo .hd b{font-size:13px;font-weight:600;letter-spacing:.04em}',
    '#sdInfo .x{width:36px;height:30px;min-height:30px;padding:0;border:0;background:transparent;color:var(--dim);font-size:16px;line-height:1;position:relative}#sdInfo .x::after{content:"";position:absolute;inset:-7px -4px}',
    '#sdInfo .r{display:flex;justify-content:space-between;gap:10px;padding:1px 0;font-variant-numeric:tabular-nums}#sdInfo .r>span:first-child{color:var(--dim)}',
    '#sdInfo .hp{height:3px;border-radius:2px;background:rgba(255,255,255,.08);margin:3px 0 5px;overflow:hidden}#sdInfo .hp i{display:block;height:100%;background:#ff7a5a;transform-origin:left center}',
    '#sdInfo .job{color:var(--dim);margin-top:4px;font-size:11.5px}#sdInfo .nx>span:last-child{color:var(--ok)}#sdInfo .nx>span:first-child{color:var(--faint)}'+
    '#sdInfo .fo{margin-top:6px;color:#ffc98a;font-size:11.5px}',
    '#sdInfo .bt{display:flex;gap:6px;margin-top:7px}#sdInfo .bt button{flex:1;min-height:44px;font-size:12px;letter-spacing:.1em;border-radius:10px}',
    '#sdPerk{position:absolute;z-index:12;left:calc(var(--sal) + 8px);right:calc(var(--sar) + 8px);max-width:440px;margin:0 auto;padding:9px 10px 10px;border-radius:14px;',
    'background:var(--panel);border:1px solid var(--edge);box-shadow:0 12px 36px rgba(0,0,0,.5)}',
    '#sdPerk .hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 0 6px 4px}#sdPerk .hd b{font-size:12px;font-weight:700;letter-spacing:.14em;color:var(--gold)}',
    '#sdPerk .hd span{font-size:11px;color:var(--dim)}#sdPerk .hide{min-height:30px;height:30px;padding:0 10px;font-size:11px;letter-spacing:.12em;border-radius:8px;border-color:var(--hair);background:transparent;color:var(--dim);position:relative}#sdPerk .hide::after{content:"";position:absolute;inset:-9px -10px -5px}',
    '#sdPerk .op{display:block;width:100%;text-align:left;min-height:48px;padding:7px 10px;margin-top:6px;border-radius:10px;border-color:var(--hair2);background:var(--key)}',
    '#sdPerk .op b{display:flex;justify-content:space-between;font-size:13px;font-weight:600}#sdPerk .op b em{font-style:normal;font-size:11px;color:var(--dim);font-weight:500}',
    '#sdPerk .op span{display:block;font-size:11.5px;color:var(--dim);margin-top:2px}',
    '#sdPerkPill{position:absolute;white-space:nowrap;z-index:12;left:50%;transform:translateX(-50%);min-height:36px;padding:0 14px;border-radius:18px;font-size:11px;font-weight:600;letter-spacing:.16em;',
    'color:var(--gold);border-color:rgba(255,198,90,.55);background:var(--glass-hi);animation:sdPill 1.6s ease-in-out infinite}',
    '#sdPerkPill::after{content:"";position:absolute;inset:-5px}@media (max-width:350px){#sdPerkPill{left:12px;transform:none}}',
    '@keyframes sdPill{50%{border-color:rgba(255,198,90,.2)}}',
    '.sdi-toast{border-color:rgba(255,198,90,.45) !important}',
    '.sdh-calm #sdStrike,.sdh-calm #sdPerkPill{animation:none !important}'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- elements ---------- */
  var C = 2 * Math.PI * 25;
  var btn = el('button', 'hidden', '<svg class="ring" viewBox="0 0 58 58"><circle class="tr" cx="29" cy="29" r="25"/><circle class="pg" cx="29" cy="29" r="25" stroke-dasharray="' +
    C.toFixed(2) + '" stroke-dashoffset="' + C.toFixed(2) + '"/></svg><b>EMP</b><i></i><span class="ch"></span>');
  btn.id = 'sdStrike'; btn.type = 'button'; btn.setAttribute('aria-label', 'EMP pulse');
  var btnPg = btn.querySelector('.pg'), btnT = btn.querySelector('i'), btnCh = btn.querySelector('.ch');
  var info = el('div', 'hidden'); info.id = 'sdInfo'; info.setAttribute('role', 'dialog');
  var perk = el('div', 'hidden'); perk.id = 'sdPerk'; perk.setAttribute('role', 'dialog'); perk.setAttribute('aria-label', 'Choose a perk');
  var pill = el('button', 'hidden', 'PICK A PERK'); pill.id = 'sdPerkPill'; pill.type = 'button';
  [btn, info, perk, pill].forEach(function (e) { document.body.appendChild(e); });
  var canvas = $('game');

  function toast(text) {
    var box = $('toasts'); if (!box) return;
    var t = el('div', 'toast sdi-toast', esc(text)); box.appendChild(t);
    setTimeout(function () { t.remove(); }, 2700);
  }

  /* ---------- EMP ---------- */
  var armed = false;   // kept for the tutorial and old callers: the EMP has no aim step, so it is never armed
  function setArmed() { armed = false; }
  function cue(k) { if (window.SDAudio) window.SDAudio.cue(k); if (window.SDHaptics) window.SDHaptics.play(k); }
  function pulse() {
    var s = cur(); if (!live() || !strikeOn()) return false;
    if (!K.ready(s)) { toast('EMP in ' + dec(K.cdLeft(s), 0) + ' s'); cue('deny'); return false; }
    var ok = K.fire(s);
    if (ok) { closeCard(); btn.classList.remove('fired'); void btn.offsetWidth; btn.classList.add('fired'); }
    return ok;
  }
  btn.addEventListener('click', function (ev) { ev.preventDefault(); pulse(); });
  btn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  function fireAt() { return pulse(); }

  /* ---------- taps on the field ---------- */
  var ptrs = {}, nPtr = 0, multi = false, lastId = null;
  function local(ev) { var r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 }; return { x: ev.clientX - (r.left || 0), y: ev.clientY - (r.top || 0) }; }
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  canvas.addEventListener('pointerdown', function (ev) {
    var p = local(ev); if (!ptrs[ev.pointerId]) nPtr++; ptrs[ev.pointerId] = { x0: p.x, y0: p.y, x: p.x, y: p.y, t0: nowMs() }; lastId = ev.pointerId;
    if (nPtr > 1) multi = true;
  });
  canvas.addEventListener('pointermove', function (ev) { var q = ptrs[ev.pointerId]; if (!q) return; var p = local(ev); q.x = p.x; q.y = p.y; });
  function up(ev) {
    var q = ptrs[ev.pointerId]; if (!q) return;
    delete ptrs[ev.pointerId]; nPtr = Math.max(0, nPtr - 1);
    var wasMulti = multi; if (nPtr === 0) multi = false;
    if (ev.type !== 'pointerup' || wasMulti) return;
    var p = local(ev); if (isFinite(p.x)) { q.x = p.x; q.y = p.y; }
    if (Math.hypot(q.x - q.x0, q.y - q.y0) > TAP_PX || nowMs() - q.t0 > TAP_MS) return;
    tapAt(q.x0, q.y0);
  }
  ['pointerup', 'pointercancel'].forEach(function (n) { canvas.addEventListener(n, up); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { ptrs = {}; nPtr = 0; multi = false; } });   // as in camera.js
  // the fingers on the glass are the truth (as in camera.js): a lift another layer ate must not leave a finger "down", which
  // made every later tap count as part of a two-finger gesture and do nothing
  ['touchstart', 'touchend', 'touchcancel'].forEach(function (n) { window.addEventListener(n, function (e) {
    var t = e.touches; if (!t) return;
    if (t.length === 0) { ptrs = {}; nPtr = 0; multi = false; }
    else if (n === 'touchstart' && t.length === 1 && nPtr > 1 && lastId !== null && ptrs[lastId]) { var k = ptrs[lastId]; ptrs = {}; ptrs[lastId] = k; nPtr = 1; multi = false; }
  }, { capture: true, passive: true }); });
  function view() { var R = window.SDRender; return R && R.getView ? R.getView() : null; }
  function toWorld(sx, sy) { var R = window.SDRender; if (R && R.screenToWorld) return R.screenToWorld(sx, sy); var C2 = window.SDCamera; return C2 && C2.screenToWorld ? C2.screenToWorld(sx, sy) : { x: sx, y: sy }; }
  // what is under a world point: the nearest bot / gun / station inside its touch radius
  function pickAt(s, wx, wy) {
    var v = view(), k = v && v.K > 0 ? v.K : 1, best = null, bd = Infinity, i, P = D.world.planetR;
    for (i = 0; i < s.bots.length; i++) { var b = s.bots[i]; if (!(b.hp > 0)) continue;
      // bosses, and ships that ram hard or are big (Bulwark, Splitter, Gunship), win a tap near them over a Mite: at 2x a
      // Mite crosses the finger far more often than the ship the player meant (late-game review: 4 locks of 4 went to Mites)
      var bd0 = D.bots[b.type] || (D.enemies2 && D.enemies2.bots && D.enemies2.bots[b.type]) || {}, big = !!b.boss, heavy = !big && ((bd0.leak || 0) >= 40 || b.size >= 14),
        rr = big ? Math.max(b.size, 22 / k) : heavy ? Math.max(b.size * 1.1, 28 / k) : Math.max(b.size * 0.75, 22 / k),
        d = Math.hypot(b.x - wx, b.y - wy) / rr * (big ? 0.5 : heavy ? 0.7 : 1); if (d <= 1 && d < bd) { bd = d; best = { kind: 'bot', bot: b }; } }
    if (best) return best;   // an enemy under the finger always wins over a gun
    for (i = 0; i < s.bots.length; i++) if (s.bots[i].hp > 0 && Math.hypot(s.bots[i].x - wx, s.bots[i].y - wy) < 40 / k) return null;   // a near miss on a moving enemy: never pop the Upgrades panel instead
    var ms = s.mounts || [];
    for (i = 0; i < ms.length; i++) { var m = ms[i], mx = Math.cos(m.ang) * P, my = Math.sin(m.ang) * P, r2 = 18 / k + 4, d2 = Math.hypot(mx - wx, my - wy) / r2;
      if (d2 <= 1 && d2 * 1.15 < bd) { bd = d2 * 1.15; best = { kind: 'mount', id: m.id }; } }
    if (Sim.stationPos && (!Sim.built || Sim.built(s, 'station'))) for (var w = 0; w < 2; w++) { if (w && !(Sim.has && Sim.has(s.meta, 'station', 'twinst'))) break;
      var sp = Sim.stationPos(s, w), r3 = 18 / k + 5, d3 = Math.hypot(sp.x - wx, sp.y - wy) / r3; if (d3 <= 1 && d3 * 1.1 < bd) { bd = d3 * 1.1; best = { kind: 'station', which: w }; } }
    return best;
  }
  function spendTap() { if (window.SDCamera && window.SDCamera.tapSpent) window.SDCamera.tapSpent(); }
  function nearBot(s, wx, wy) { var v = view(), k = v && v.K > 0 ? v.K : 1; for (var i = 0; i < s.bots.length; i++) if (s.bots[i].hp > 0 && Math.hypot(s.bots[i].x - wx, s.bots[i].y - wy) < 40 / k) return true; return false; }
  function tapAt(sx, sy) {
    var s = cur(); if (!live()) return;
    var w = toWorld(sx, sy);
    var hit = pickAt(s, w.x, w.y);
    if (!hit && nearBot(s, w.x, w.y)) spendTap();   // a near miss on a moving enemy was still aimed at it
    if (!hit) { closeCard(); return; }
    spendTap();   // a tap on an enemy or a gun is never half of a double-tap zoom
    if (hit.kind === 'bot') { sel = { kind: 'bot', bot: hit.bot }; if (focusOn()) K.setFocus(s, hit.bot); }
    else sel = hit;
    selT = 0;
    if (hit.kind === 'bot') renderCard(true); else showGun();
  }
  // a gun on the planet opens its row in the Upgrades panel (one place to upgrade, in thumb reach); its reach is drawn on the field
  function selWp(s) { return sel.kind === 'station' ? 'station' : (mountOf(s, sel.id) || {}).wp; }
  function showGun() {
    var s = cur(), keep = sel, wp = s && sel && selWp(s), A = window.SDRail; if (!wp || !A || !A.open) { closeCard(); return; }
    setCls(info, 'hidden', true); A.open(wp); sel = keep;
  }
  function gunAt(sx, sy) { var s = cur(); if (!live()) return false; var w = toWorld(sx, sy), h = pickAt(s, w.x, w.y); return !!h && h.kind !== 'bot'; }
  // open a gun's card from elsewhere (the Armory panel, the tutorial): the first emplacement of that weapon
  function openGun(wp) {
    var s = cur(); if (!s) return false;
    if (wp === 'station') { if (Sim.built && !Sim.built(s, 'station')) return false; sel = { kind: 'station', which: 0 }; }
    else { var ms = s.mounts || [], m = null; for (var i = 0; i < ms.length; i++) if (ms[i].wp === wp) { m = ms[i]; break; } if (!m) return false; sel = { kind: 'mount', id: m.id }; }
    selT = 0; showGun(); return true;
  }
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { closeCard(); } });

  /* ---------- cards ---------- */
  var sel = null, selT = 0, goneT = 0;
  function closeCard() { sel = null; goneT = 0; setCls(info, 'hidden', true); }
  function mountOf(s, id) { var ms = s.mounts || []; for (var i = 0; i < ms.length; i++) if (ms[i].id === id) return ms[i]; return null; }
  function pkm(s) { return s.pk && s.pk.m ? s.pk.m : null; }
  function dmgMul(s, src) { var m = pkm(s); return 1 + (m && m.dmg[src] || 0); }
  function wpTitle(wp) { var W = D.weapons[wp] || (D.weapons2 && D.weapons2[wp]); return (W && (W.title || W.name)) || cap(wp); }
  // per-weapon numbers for the gun card: damage per hit, how often, reach
  function gunStats(s, wp) {
    var L = s.levels[wp] || 0, m = pkm(s), o = { L: L, rows: [] }, W;
    if (wp === 'mortar') { W = D.weapons.mortar;
      var sh = Sim.has(s.meta, 'mortar', 'triple') ? 3 : Sim.has(s.meta, 'mortar', 'twin') ? 2 : 1, rate = Sim.mortarRate(s) * (1 + (m && m.rate.mortar || 0));
      o.rows.push(['Damage per shell', num(W.dmg * Sim.wpMult(s, 'mortar') * dmgMul(s, 'mortar'))], ['Volleys', dec(rate, 2) + ' /s' + (sh > 1 ? ' · ' + sh + ' shells' : '')], ['Range', dec(Sim.mortarRange(s), 0)]);
      o.range = Sim.mortarRange(s); }
    else if (wp === 'railgun') { W = D.weapons.railgun;
      var ev = Sim.railEvery(s) / (1 + (m && m.rate.railgun || 0));
      o.rows.push(['Damage per shot', num(W.dmg * Sim.wpMult(s, 'railgun') * dmgMul(s, 'railgun'))], ['Fires every', dec(ev, 2) + ' s'], ['Range', dec(Sim.railRange(s), 0)]);
      o.range = Sim.railRange(s); }
    else if (wp === 'station') { W = D.weapons.station;
      o.rows.push(['Drones', String(Sim.droneCount ? Sim.droneCount(s) + (m && m.drones || 0) : s.drones.length)],   // (counted, not the live list: the preview read "5 → 4" after Wingmen)
         ['Damage per shot', num(W.dmg * Sim.wpMult(s, 'station') * dmgMul(s, 'station'))],
        ['Shots per drone', dec(W.rate * (1 + (m && m.droneRate || 0)), 2) + ' /s'], ['Patrol range', dec(W.patrol || 0, 0)]);
      o.range = W.patrol || 0; }
    else if (D.weapons2 && D.weapons2[wp] && W2) { W = D.weapons2[wp];
      var mult = W2.mult ? W2.mult(s, wp) : 1;
      if (wp === 'lance') o.rows.push(['Beam damage', num(W.dps * mult * dmgMul(s, wp)) + ' /s']);
      else o.rows.push(['Damage per hit', num(W.dmg * mult * dmgMul(s, wp))]);
      if (wp === 'missile' && W2.everyOf) o.rows.push(['Salvo every', dec(W2.everyOf(wp, L), 2) + ' s']);
      else if (wp !== 'lance' && W2.rateOf) o.rows.push(['Fire rate', dec(W2.rateOf(wp, L), 2) + ' /s']);
      o.rows.push(['Range', dec(W.range, 0)]); o.range = W.range; }
    return o;
  }
  // the same numbers one level up (exact: the sim's own formulas with the level raised by one, then put back)
  function nextStats(s, wp) {
    var L = s.levels[wp] || 0, o; s.levels[wp] = L + 1;
    var dr = s.drones; if (wp === 'station' && Sim.droneCount) s.drones = new Array(Sim.droneCount(s));
    try { o = gunStats(s, wp); } finally { s.levels[wp] = L; s.drones = dr; }
    return o;
  }
  function renderCard(force) {
    var s = cur(); if (!sel || !s || sel.kind !== 'bot') { setCls(info, 'hidden', true); return; }
    var h = '';
    var b = sel.bot, alive = b.hp > 0 && s.bots.indexOf(b) >= 0, B = D.bots[b.type] || {}, nm = (B.name || cap(b.type)) + (b.elite ? ' · elite' : '');
    var f = Math.max(0, Math.min(1, b.hp / (b.maxhp || 1)));
    h += '<div class="hd"><b>' + esc(nm) + '</b><button class="x" data-ir="close" aria-label="Close">&times;</button></div>';
    if (alive) {
      h += '<div class="r"><span>HP</span><span>' + num(b.hp) + ' / ' + num(b.maxhp) + '</span></div><div class="hp"><i style="transform:scaleX(' + f.toFixed(3) + ')"></i></div>';
      if (b.armor > 0) h += '<div class="r"><span>Armor</span><span>' + num(b.armor) + '</span></div>';
      if (D.botInfo && D.botInfo[b.type]) h += '<div class="job">' + esc(D.botInfo[b.type]) + '</div>';
      if (focusOn()) {
        var isF = s.focus === b.id;
        h += (isF ? '<div class="fo">Every gun shoots it first' + (pkm(s) && pkm(s).paint ? ' (+' + Math.round(pkm(s).paint * 100) + '% damage)' : '') + '</div>' : '') +
          '<div class="bt"><button data-ir="' + (isF ? 'unfocus' : 'focus') + '">' + (isF ? 'RELEASE' : 'FOCUS FIRE') + '</button></div>';
      }
    } else h += '<div class="job">Destroyed</div>';
    var who = sel.bot.id;   // another enemy: the old card fades over the new
    if (window.SDMotion && info._who !== undefined && info._who !== who) window.SDMotion.swap(info);
    info._who = who;
    setHtml(info, h);
    var top = $('top'); info.style.top = Math.round((top ? top.getBoundingClientRect().bottom : 40) + 8) + 'px';
    setCls(info, 'hidden', false);
  }
  info.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  info.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-ir]') : null; if (!t) return;
    var a = t.getAttribute('data-ir'), s = cur(), u = U();
    if (a === 'close') { closeCard(); return; }
    if (!s) return;
    if (a === 'focus' && sel && sel.bot) K.setFocus(s, sel.bot);
    else if (a === 'unfocus') K.setFocus(s, null);
    renderCard(true);
  });

  /* ---------- perk card ---------- */
  var shownOffer = null, lastOffer = null;
  function perkHtml(s, o) {
    var h = '<div class="hd"><div><b>PICK A PERK</b><br><span>Lasts this run.' +
      (s.pk.offers.length > 1 ? ' ' + (s.pk.offers.length - 1) + ' more after this.' : '') + '</span></div><button class="hide" data-pk="hide">HIDE</button></div>';
    o.ids.forEach(function (id, i) { var p = PK.byId(id); if (!p) return; var n = PK.stacks(s, id);
      h += '<button class="op" data-pk="' + i + '"><b>' + esc(p.name) + '<em>' + (p.max > 1 ? n + '/' + p.max : '') + '</em></b><span>' + esc(p.desc) + '</span></button>'; });
    return h;
  }
  function placeLow(e, overPerk) {
    var dock = $('dock'), b = dock ? dock.getBoundingClientRect().top : window.innerHeight - 90;
    if (!(b > 100)) b = window.innerHeight - 90;
    var A = window.SDRail, lt = A && A.lowTop ? A.lowTop() : 0; if (lt > 100) b = Math.min(b, lt);   // above the Upgrades / Research panel while it is open
    if (e === pill) { var tp = document.getElementById('tip'); if (tp) { var tr = tp.getBoundingClientRect(); if (tr.height > 0 && tr.top > 100) b = Math.min(b, tr.top - 4); } }   // above a dock hint ("Prestige ready") instead of under it
    if (overPerk && !perk.classList.contains('hidden')) { var pt = perk.getBoundingClientRect().top; if (pt > 100) b = Math.min(b, pt); }   // the EMP stays in reach while a perk is being chosen
    e.style.bottom = Math.round(window.innerHeight - b + 10) + 'px';
  }
  var openPerk = false;
  function updatePerk() {
    var s = cur(), o = perksOn() && live() ? PK.offer(s) : null;
    if (o) lastOffer = o;
    // one thing at a time: while the player has a details bubble open, the choice waits (it comes back the moment it closes)
    var A = window.SDRail, bubOpen = !!(A && A.bubble);
    var show = !!o && !modalOpen() && !bubOpen;
    if (!show) { setCls(perk, 'hidden', true); setCls(pill, 'hidden', true); shownOffer = null; return; }
    // a choice arrives as its pill and opens only when the player taps it (frame film 2026-12-25, both rounds: popping up at wave
    // end it took taps meant for EMP or the field, pushed the EMP button away every wave, and covered the planet until picked).
    // Over an open panel it stays the pill: card, panel and EMP don't fit a phone together.
    var folded = !openPerk || !!(A && A.isOpen);
    if (!folded && shownOffer !== o) { if (window.SDMotion) window.SDMotion.swap(perk); setHtml(perk, perkHtml(s, o)); shownOffer = o; }
    setCls(perk, 'hidden', folded); setCls(pill, 'hidden', !folded);
    var n = s.pk && s.pk.offers ? s.pk.offers.length : 1; setText(pill, 'PICK A PERK' + (n > 1 ? ' \u00b7 ' + n : ''));
    placeLow(folded ? pill : perk);
  }
  perk.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  perk.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-pk]') : null; if (!t) return;
    var a = t.getAttribute('data-pk'), s = cur(); if (!s || !live()) return;
    if (a === 'hide') { openPerk = false; updatePerk(); return; }
    var p = PK.pick(s, +a);
    if (p) { if (window.SDAudio) window.SDAudio.cue('perk'); if (window.SDHaptics) window.SDHaptics.play('good'); }
    if (p) { toast(p.name + ' added'); shownOffer = null; var u = U(); if (u && u.save) u.save(); openPerk = !!PK.offer(s); }   // the next waiting choice takes its place (the card settles a moment first: ui_motion.js)
    updatePerk();
  });
  pill.addEventListener('click', function () { var A = window.SDRail; if (A && A.isOpen) A.close(); openPerk = true; shownOffer = null; updatePerk(); });

  // how much is close enough for the pulse to matter: enemies inside half its reach, a boss counting as four
  function crowd(s) { var R = (D.strike.reach || 186) * 0.5, n = 0;
    for (var i = 0; i < s.bots.length; i++) { var b = s.bots[i]; if (b.hp > 0 && b.x * b.x + b.y * b.y < R * R) n += b.boss ? 4 : 1; } return n; }
  /* ---------- per frame ---------- */
  var nextT = 0, lastS = null;
  function frame(now) {
    requestAnimationFrame(frame);
    var s = cur(), on = live();
    if (s !== lastS) { lastS = s; closeCard(); openPerk = false; shownOffer = null; lastOffer = null; waves.length = 0; haul = null; }
    if (!on) { setCls(btn, 'hidden', true); if (sel) closeCard(); updatePerk(); return; }
    if (now < nextT) return;
    nextT = now + 100;
    updatePerk();
    // strike button
    var sOn = strikeOn();
    setCls(btn, 'hidden', !sOn);
    if (sOn) {
      placeLow(btn, true);
      var rd = K.ready(s), p = K.progress(s), mx = K.maxCharges(s), ch = K.charges(s);
      setCls(btn, 'ready', rd);
      // NOW: a charge is ready and holding it is costing the planet (falling fast, under 35%, or a crowd at the rim)
      var hud = window.SDHud || {}, cw = rd && s.phase !== 'break' ? crowd(s) : 0,
        urge = rd && s.phase !== 'break' && ((hud.falling || 0) >= 0.04 || cw >= 8 || ((hud.hpFrac || 1) < 0.35 && cw >= 3));
      setCls(btn, 'urge', urge);
      var off = (C * (1 - (rd && ch >= mx ? 1 : p))).toFixed(2); if (btnPg._o !== off) { btnPg._o = off; btnPg.setAttribute('stroke-dashoffset', off); }
      setText(btnT, urge ? 'NOW' : rd ? 'READY' : dec(K.cdLeft(s), 0) + ' s');   // a spare charge is ready too: the dots show how many
      var dots = ''; if (mx > 1) for (var i = 0; i < mx; i++) dots += '<span' + (i < ch ? ' class="on"' : '') + '></span>';
      setHtml(btnCh, dots);
    }
    // cards follow the live numbers
    if (sel) {
      if (sel.kind === 'bot' && !(sel.bot.hp > 0 && s.bots.indexOf(sel.bot) >= 0)) { if (!sel.bot.boss) closeCard(); else if (!goneT) goneT = now + 1200; else if (now > goneT) { closeCard(); } }   /* small fry: the card just goes */
      if (sel && sel.kind !== 'bot') { var A = window.SDRail; if (!A || A.tab !== 'up' || A.current !== selWp(s)) closeCard(); }   // its row is no longer the one shown
      if (sel) renderCard();
    }
  }
  requestAnimationFrame(frame);

  /* ---------- drawing on the field (called by render.js frame, screen space) ---------- */
  var haul = null;  // the last pulse's kill count, shown over the button
  var waves = [];   // EMP pulses being drawn: { n, r0, R, T, t0 } (sim time), kept a moment after the sim is done with them
  // a ring whose edge crackles: n points, each nudged in or out by up to j px (fresh every frame, so it buzzes)
  function jagRing(ctx, x, y, r, j, n) {
    ctx.beginPath();
    for (var i = 0; i <= n; i++) { var a = i / n * Math.PI * 2, rr = r + (i % n ? (Math.random() * 2 - 1) * j : 0);
      if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.stroke();
  }
  function draw(ctx, s, dt, v) {
    if (!s || !v || !v.w2s) return;
    var u = U(); if (u && u.screen !== 'run') return;
    var dpr = v.dpr || 1, Kp = v.K || 1, t = (window.performance && performance.now ? performance.now() : Date.now()) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.setLineDash && ctx.setLineDash([]);
    var calm = document.body.classList.contains('sdh-calm');
    // EMP: pick up a new pulse from the sim
    var p = s.stk && s.stk.p;
    if (p && (!waves.length || waves[waves.length - 1].n !== p.n)) waves.push({ n: p.n, r0: p.r0, R: p.R, T: p.T, t0: s.t - p.t });
    if (p && (!haul || haul.p !== p)) { var hb = btn.getBoundingClientRect(); haul = { p: p, x: hb.left + hb.width / 2, y: hb.top - 14, t0: 0, n: 0, pop: 0 }; }
    if (waves.length) {
      var c0 = v.w2s(0, 0);
      ctx.globalCompositeOperation = 'lighter';
      for (var i = waves.length - 1; i >= 0; i--) {
        var wv = waves[i], age = s.t - wv.t0, FADE = 0.35;
        if (age > wv.T + FADE || age < -0.5) { waves.splice(i, 1); continue; }
        var f = Math.max(0, Math.min(1, age / wv.T)), R = K.front(wv, age) * Kp, out = Math.max(0, (age - wv.T) / FADE), al = (1 - out) * (1 - 0.45 * f);
        // the shield rim flares as the pulse leaves it
        if (age < 0.3) { ctx.strokeStyle = 'rgba(200,245,255,' + (0.7 * (1 - age / 0.3)).toFixed(3) + ')'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(c0.x, c0.y, wv.r0 * Kp, 0, Math.PI * 2); ctx.stroke(); }
        // a soft band trailing the front
        var band = Math.min(R - wv.r0 * Kp, 34 * Kp);
        if (band > 2 && ctx.createRadialGradient) {
          var gr = ctx.createRadialGradient(c0.x, c0.y, Math.max(0, R - band), c0.x, c0.y, R);
          gr.addColorStop(0, 'rgba(60,170,255,0)'); gr.addColorStop(1, 'rgba(110,215,255,' + (0.26 * al).toFixed(3) + ')');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(c0.x, c0.y, R, 0, Math.PI * 2); ctx.arc(c0.x, c0.y, Math.max(0, R - band), 0, Math.PI * 2, true); ctx.fill();
        }
        // the front: a crisp line that crackles, with a fainter echo just behind it
        ctx.strokeStyle = 'rgba(150,230,255,' + (0.5 * al).toFixed(3) + ')'; ctx.lineWidth = 1;
        jagRing(ctx, c0.x, c0.y, R - 7 * Kp * (1 - f * 0.5), calm ? 0 : 2.5, 96);
        ctx.strokeStyle = 'rgba(225,250,255,' + (0.95 * al).toFixed(3) + ')'; ctx.lineWidth = 2 - f;
        jagRing(ctx, c0.x, c0.y, R, calm ? 0 : 1.6 + 2 * f, 140);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    // what the pulse caught, counting up over the button as the front sweeps through them, then drifting off
    if (haul) {
      if (haul.p.kills !== haul.n) { haul.n = haul.p.kills; haul.pop = t; }
      if (haul.p !== p && !haul.t0) haul.t0 = t;
      var ha = haul.t0 ? t - haul.t0 : 0, hs = 1 + (calm ? 0 : 0.35 * Math.max(0, 1 - (t - haul.pop) / 0.14));
      if (ha > 1.3) haul = null;
      else if (haul.n > 1) {
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.min(1, (1.3 - ha) / 0.4);
        ctx.font = '800 ' + (28 * hs).toFixed(1) + 'px SDD, "Barlow Condensed", -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(3,10,18,0.8)'; ctx.fillStyle = '#c9f3ff';
        var hy = haul.y - ha * 10; ctx.strokeText('\u00d7' + haul.n, haul.x, hy); ctx.fillText('\u00d7' + haul.n, haul.x, hy); ctx.globalAlpha = 1;
      }
    }
    // EMP stun: a few short arcs that flicker around each frozen enemy (thin, so the unit stays readable)
    ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 1;
    for (var bi = 0; bi < s.bots.length; bi++) { var bt = s.bots[bi]; if (!(bt.stun > 0) || bt.hp <= 0) continue;
      var pb = v.w2s(bt.x, bt.y), rb = Math.max(5, bt.size * 0.7 * Kp + 2), la = Math.min(1, bt.stun / 0.6);
      if (Math.random() < 0.25 && !calm) continue;   // flicker
      ctx.strokeStyle = 'rgba(170,235,255,' + (0.75 * la).toFixed(3) + ')';
      var nArc = bt.size >= 11 ? 3 : 2;
      for (var aj = 0; aj < nArc; aj++) { var a0 = Math.random() * Math.PI * 2, sp = 0.5 + Math.random() * 0.5; ctx.beginPath();
        for (var q = 0; q <= 4; q++) { var aa = a0 + sp * q / 4, rr2 = rb * (0.85 + Math.random() * 0.35);
          if (q) ctx.lineTo(pb.x + Math.cos(aa) * rr2, pb.y + Math.sin(aa) * rr2); else ctx.moveTo(pb.x + Math.cos(aa) * rr2, pb.y + Math.sin(aa) * rr2); }
        ctx.stroke(); } }
    ctx.globalCompositeOperation = 'source-over';
    // focus fire reticle
    var fb = K && K.focused ? K.focused(s) : null;
    if (fb) { var pf = v.w2s(fb.x, fb.y), rf = Math.max(9, fb.size * 0.75 * Kp + 5), sp = t * 1.6;
      ctx.strokeStyle = 'rgba(255,190,110,0.95)'; ctx.lineWidth = 1.5;
      for (var j = 0; j < 4; j++) { var a0 = sp + j * Math.PI / 2; ctx.beginPath(); ctx.arc(pf.x, pf.y, rf, a0 - 0.42, a0 + 0.42); ctx.stroke(); } }
    // the selected enemy (card open)
    if (sel && sel.kind === 'bot' && sel.bot.hp > 0 && sel.bot !== fb) { var ps = v.w2s(sel.bot.x, sel.bot.y);
      ctx.strokeStyle = 'rgba(220,235,255,0.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ps.x, ps.y, Math.max(8, sel.bot.size * 0.75 * Kp + 4), 0, Math.PI * 2); ctx.stroke(); }
    // the selected gun: its reach (a mount sees only above its horizon)
    if (sel && sel.kind !== 'bot') {
      var gs = gunStats(s, sel.kind === 'mount' ? (mountOf(s, sel.id) || {}).wp : 'station'), Rg = (gs.range || 0) * Kp;
      ctx.strokeStyle = 'rgba(255,198,90,0.75)'; ctx.fillStyle = 'rgba(255,198,90,0.06)'; ctx.lineWidth = 1.2; ctx.setLineDash && ctx.setLineDash([5, 5]);
      if (sel.kind === 'mount') { var mt = mountOf(s, sel.id); if (mt) { var P = D.world.planetR, o = v.w2s(Math.cos(mt.ang) * P, Math.sin(mt.ang) * P);
        ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.arc(o.x, o.y, Rg, mt.ang - Math.PI / 2, mt.ang + Math.PI / 2); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.setLineDash && ctx.setLineDash([]); ctx.beginPath(); ctx.arc(o.x, o.y, 6, 0, Math.PI * 2); ctx.stroke(); } }
      else if (Sim.stationPos) { var spn = Sim.stationPos(s, sel.which || 0), os = v.w2s(spn.x, spn.y);
        ctx.beginPath(); ctx.arc(os.x, os.y, Rg, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash && ctx.setLineDash([]); ctx.beginPath(); ctx.arc(os.x, os.y, 7, 0, Math.PI * 2); ctx.stroke(); }
      ctx.setLineDash && ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  window.SDInRunFx = { draw: draw };

  /* ---------- stats panel section (ui_stats.js) ---------- */
  function statsHtml(s) {
    if (!s) return '';
    var h = '', row = function (k, v2) { return '<div class="sds-row"><span class="dim">' + k + '</span><span class="num">' + v2 + '</span></div>'; };
    if (strikeOn()) {
      h += '<div class="sds-h">EMP</div>';
      h += row('Status', K.ready(s) ? 'ready' + (K.maxCharges(s) > 1 ? ' · ' + K.charges(s) + ' of ' + K.maxCharges(s) + ' charges' : '') : 'recharging · ' + dec(K.cdLeft(s), 1) + ' s');
      h += row('Damage', num(K.dmgNow(s)));
      h += row('Stun', dec(K.stunFor(s, {}), 1) + ' s · bosses ' + dec(K.stunFor(s, { boss: true }), 1) + ' s');
      h += row('Recharge', dec(K.cdFull(s), 1) + ' s');
    }
    if (perksOn()) {
      var pk = s.pk, ord = pk ? pk.order : [], cnt = {};
      h += '<div class="sds-h">PERKS · ' + ord.length + ' PICKED</div>';
      if (!ord.length && !(pk && pk.offers.length)) h += '<div class="sds-row dim">First pick after wave ' + (Math.floor((s.highestCleared || 0) / (D.perks.every || 5)) + 1) * (D.perks.every || 5) + '</div>';
      ord.forEach(function (id) { cnt[id] = (cnt[id] || 0) + 1; });
      Object.keys(cnt).forEach(function (id) { var p = PK.byId(id); if (p) h += row(esc(p.name) + (cnt[id] > 1 ? ' ×' + cnt[id] : ''), esc(p.desc)); });
      if (pk && pk.offers.length) h += '<div class="sds-row" style="color:var(--gold)">' + pk.offers.length + ' choice' + (pk.offers.length > 1 ? 's' : '') + ' waiting</div>';
    }
    return h;
  }
  window.SDInRunUI = { statsHtml: statsHtml, gunStats: gunStats, nextStats: nextStats, openGun: openGun, tapAt: tapAt, fireAt: fireAt, setArmed: setArmed, get armed() { return armed; }, get sel() { return sel; }, closeCard: closeCard, gunAt: gunAt, pickAt: pickAt };
})();
