/* Stardiver: Planet Defense — how every popup, card and floating button enters, leaves and moves (owner, 2026-12-23: "really
   bad issues ... teleporting"). One place for the whole class of fault, so no panel has to remember it:
   - Showing or hiding is still just the class `hidden`. The game logic sees it at once; this file keeps the element drawn
     (class mo-out, taps pass through) while it eases away, and eases it in when it comes back. An element turned round half
     way carries on from where it is.
   - Anything here whose place on the page changes (the EMP button when the Upgrades panel opens, the toasts when one goes)
     glides to its new place on a spring instead of jumping there.
   - swap(el): call it just before replacing what an open card says; the old face fades off over the new one.
   - leave(el): fade an element out, then remove it.
   A new popup needs one line in POP (and one in GLIDE if its place can change). The tutorial's own card, light and arrow are
   driven in ui_tutorial.js. tools/motion/motion.js checks all of it frame by frame. Reduced motion: short fades, no movement. */
(function () {
  'use strict';
  var W = window, doc = document;
  if (!W.MutationObserver || !doc.body.animate) return;   // too old: everything still works, without the easing
  var EASE = 'cubic-bezier(.25,.75,.3,1)', EASE_OUT = 'cubic-bezier(.4,0,1,1)';
  // y, s: where it comes from and goes to (px, scale), relative to its place; in, out: ms. y null: fade only
  var POP = {
    modal: { y: null, in: 240, out: 190 },
    tree: { y: null, in: 280, out: 220 },
    sheet: { y: 56, in: 320, out: 200 },
    gbBub: { y: 4, s: 0.94, in: 220, out: 130 },
    sdInfo: { y: -8, in: 220, out: 150 },
    sdStats: { y: -8, in: 240, out: 160 },
    sdPerk: { y: 14, in: 280, out: 170 },
    sdPerkPill: { y: null, s: 0.9, in: 220, out: 140 },
    sdStrike: { y: null, s: 0.8, in: 260, out: 180 },
    sdhRail: { y: null, in: 240, out: 180 },
    boss: { y: -6, in: 400, out: 260 },
    recenter: { y: -6, in: 260, out: 180 },
    cmdLine: { y: -4, in: 240, out: 160 },
    shMul: { y: null, in: 180, out: 120 },
    sdModTag: { y: -4, in: 220, out: 140 },
    upPane: { y: 6, in: 220, out: 110 }, resPane: { y: 6, in: 220, out: 110 }
  };
  /* Settling (frame film 2026-12-25: five player agents, one finding above all): something that turns up on its own takes no
     tap until it has been on screen GUARD ms (the perk choice arriving at wave end took the tap meant for EMP, the away card was
     closed by the tap meant for the game), something moving to a new place takes no tap until it stops there (the EMP button
     fired as it slid over the buy buttons), and the tap that closes a full-screen card or the research screen can't land, as a
     double tap, on whatever comes up under it (Launch twice opened Upgrades). Opened by the player's own tap: no wait. */
  var GUARD = { modal: 600, tree: 300, sdPerk: 550, sdPerkPill: 300, sdStrike: 300, boss: 450, recenter: 300, sdInfo: 250, gbBub: 250 }, OWN_TAP = 180, AFTER_CLOSE = 300;
  var HOP = { sdStrike: 1 };
  var GLIDE = ['sdStrike', 'sdPerk', 'sdPerkPill', 'gbBub', 'recenter', 'cmdLine'], W_GLIDE = 17;   // spring speed (1/s): settled in about 0.35 s

  var st = doc.createElement('style');
  st.textContent = '.mo-out,.mo-out *{pointer-events:none !important}' +
    '#gbBub:not(.hidden),#sdPerk,#boss,#recenter,#sheet,.scrim,.card,#tree,#upPane:not(.hidden),#resPane:not(.hidden),#sdStats{animation:none}' +
    '#shBody{position:relative}#upPane.mo-out,#resPane.mo-out{position:absolute;left:0;right:0;top:0}' +
    '.mo-wait button{opacity:.62;transition:opacity .14s}' +
    '.mo-ghost{position:fixed !important;margin:0 !important;animation:none !important;pointer-events:none !important}.mo-ghost *{pointer-events:none !important}';
  doc.head.appendChild(st);
  function calm() { return doc.body.classList.contains('sdh-calm'); }
  function done(a, f) { a.finished.then(f, function () { /* cancelled: something newer took over */ }); }
  function has(e) { return e.classList.contains('hidden'); }
  // how it looks this instant: opacity, vertical shift, scale
  function pose(e) {
    var cs = getComputedStyle(e), m = /matrix\(([^)]+)\)/.exec(cs.transform || ''), v = m ? m[1].split(',').map(Number) : null;
    return { o: +cs.opacity, y: v ? v[5] : 0, s: v ? v[0] : 1 };
  }
  function frameOf(p, spec, q) {
    var k = { opacity: p.o };
    if (spec.y !== null) k.transform = 'translateY(' + q.y.toFixed(2) + 'px) scale(' + q.s.toFixed(4) + ')';
    else if (spec.s) k.scale = q.s.toFixed(4);
    return k;
  }
  var lastDown = -1e9, closedAt = -1e9, eatClick = false;
  // while it settles its buttons sit a little dim, so a tap that does nothing has a visible reason (round 2: "looks ready, isn't")
  function wait(e, ms) { e.classList.add('mo-wait'); clearTimeout(e._mwT); e._mwT = setTimeout(function () { e.classList.remove('mo-wait'); }, ms); }
  function tnow() { return W.performance ? W.performance.now() : Date.now(); }
  function play(e, spec, show) {
    if (show) { e._moAt = tnow() - lastDown < OWN_TAP ? -1e9 : tnow(); if (GUARD[e.id] && e._moAt > 0) wait(e, GUARD[e.id]); }   // the player's own tap opened it: ready at once
    else if (e.id === 'modal' || e.id === 'tree') closedAt = tnow();
    if (!show) e.classList.add('mo-out');   // before anything measures it: a hidden moment would restart its animations and lose its scroll
    var old = e._moA, was = old ? pose(e) : null, still = calm(), off = { o: 0, y: still ? 0 : spec.y || 0, s: still ? 1 : spec.s || 1 }, on = { o: 1, y: 0, s: 1 };
    if (was && spec.y === null) was.s = parseFloat(getComputedStyle(e).scale) || 1;
    if (old) { e._moA = null; old.cancel(); }
    if (show) e.classList.remove('mo-out');
    else if (!was) { was = pose(e); if (spec.y === null) was.s = 1; }
    if (!show) {
      off.y += was.y; if (!(e.getBoundingClientRect().width > 0)) { e.classList.remove('mo-out'); return; }   // inside something hidden: nothing to see
    }
    var a = show ? was || off : was, b = show ? on : off, ms = still ? 120 : show ? spec.in : spec.out;
    var an = e.animate([frameOf(a, spec, a), frameOf(b, spec, b)], { duration: ms, easing: show ? EASE : EASE_OUT, fill: show ? 'none' : 'forwards' });
    e._moA = an;
    done(an, function () { if (e._moA !== an) return; e._moA = null; if (has(e)) e.classList.remove('mo-out'); an.cancel(); });
    if (show && e.id === 'modal' && !still && e.firstElementChild) e.firstElementChild.animate([{ transform: 'translateY(10px) scale(.98)' }, { transform: 'none' }], { duration: spec.in, easing: EASE });
  }
  var seen = {};
  function changed(e) {
    var spec = POP[e.id], hid = has(e); if (!spec || seen[e.id] === hid) return;
    seen[e.id] = hid;
    if (e.id === 'upPane' || e.id === 'resPane') { var sheet = doc.getElementById('sheet'); if (!sheet || has(sheet) || sheet._moA) return; }   // the sheet itself is arriving or leaving: its page goes with it
    play(e, spec, !hid);
  }
  // runs before the next paint, whoever toggled the class
  var mo = new MutationObserver(function (list) { for (var i = 0; i < list.length; i++) changed(list[i].target); });
  function watch(e) { if (!e || !e.id || !POP[e.id] || e._moW) return false; e._moW = true; seen[e.id] = has(e); mo.observe(e, { attributes: true, attributeFilter: ['class'] }); return true; }
  Object.keys(POP).forEach(function (id) { watch(doc.getElementById(id)); });
  new MutationObserver(function (list) {   // panels made the first time they are opened
    list.forEach(function (r) { for (var i = 0; i < r.addedNodes.length; i++) { var e = r.addedNodes[i]; if (e.nodeType === 1 && watch(e) && !has(e)) play(e, POP[e.id], true); } });
  }).observe(doc.body, { childList: true });

  /* ---------- gliding to a new place ---------- */
  var lastT = 0, vw = 0, vh = 0, ids = {};
  function glide(e, dt, reset) {
    var g = e._moG || (e._moG = { x: 0, y: 0, dx: 0, dy: 0, vx: 0, vy: 0, on: false });
    if (!e.offsetWidth) { if (g.on && (g.dx || g.dy)) e.style.translate = ''; g.on = false; g.dx = g.dy = g.vx = g.vy = 0; return; }
    var x = e.offsetLeft + e.offsetWidth / 2, y = e.offsetTop + e.offsetHeight / 2;
    if (e.style.bottom) y = e.offsetTop + e.offsetHeight;   // held by its lower edge: growing upward is not moving
    if (g.on && !reset) { g.dx += Math.abs(g.x - x) > 2 ? g.x - x : 0; g.dy += Math.abs(g.y - y) > 2 ? g.y - y : 0; } else { g.dx = g.dy = g.vx = g.vy = 0; }
    g.x = x; g.y = y; g.on = true;
    // a long jump (the EMP button going above a panel that opens, and back) is not slid across the panel's rows and its X:
    // it fades out where it was and in where it goes (2026-12-25 review: four testers saw it drift over the sheet's X)
    if (HOP[e.id] && !reset && Math.abs(g.dx) + Math.abs(g.dy) > 80) { g.dx = g.dy = g.vx = g.vy = 0; e.style.translate = ''; g.set = false;
      g.hop = tnow() + 220; if (e.animate && !calm()) e.animate([{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
    if (g.hop) { g.off = tnow() < g.hop; if (!g.off) g.hop = 0; }
    var moved = g.dx || g.dy; if (!moved && !g.set) return;
    var k = Math.exp(-W_GLIDE * dt), cx = g.vx + W_GLIDE * g.dx, cy = g.vy + W_GLIDE * g.dy;   // critically damped: no overshoot
    g.vx = (g.vx - W_GLIDE * cx * dt) * k; g.dx = (g.dx + cx * dt) * k; g.vy = (g.vy - W_GLIDE * cy * dt) * k; g.dy = (g.dy + cy * dt) * k;
    if (Math.abs(g.dx) + Math.abs(g.dy) < 0.2) g.dx = g.dy = g.vx = g.vy = 0;
    g.set = !!(g.dx || g.dy); e.style.translate = g.set ? g.dx.toFixed(1) + 'px ' + g.dy.toFixed(1) + 'px' : '';
    g.off = Math.abs(g.dx) + Math.abs(g.dy) > 6 || (g.hop > 0 && tnow() < g.hop);   // on its way: a tap on it does nothing (round 1: it fired over the buy buttons; letting taps
    // fall through, round 2: the tap on the EMP drawn there bought a Railgun). See settling().
  }
  function frame(now) {
    W.requestAnimationFrame(frame);   // loaded last, so this runs after every other frame loop has placed its things
    var dt = lastT ? Math.max(0, Math.min(0.05, (now - lastT) / 1000)) : 0; lastT = now;
    var reset = calm() || vw !== W.innerWidth || vh !== W.innerHeight; vw = W.innerWidth; vh = W.innerHeight;
    for (var i = 0; i < GLIDE.length; i++) { var e = ids[GLIDE[i]] || (ids[GLIDE[i]] = doc.getElementById(GLIDE[i])); if (e) glide(e, dt, reset); }
    var box = ids.toasts || (ids.toasts = doc.getElementById('toasts')); if (box) for (var c = box.firstElementChild; c; c = c.nextElementSibling) glide(c, dt, reset);
  }
  W.requestAnimationFrame(frame);

  /* ---------- replacing what an open card says ---------- */
  function swap(e, inner) {
    if (e && GUARD[e.id] && !has(e)) { var own = tnow() - lastDown < OWN_TAP; e._moAt = own ? tnow() - GUARD[e.id] + 450 : tnow(); wait(e, own ? 450 : GUARD[e.id]); }   // new choices in the same place: not for the tap that took the last one, nor a quick second tap (time to see they changed)
    if (!e || has(e) || !(e.offsetWidth > 0) || calm()) return;
    var r = e.getBoundingClientRect(), g = e.cloneNode(true);
    g.classList.add('mo-ghost'); g.setAttribute('aria-hidden', 'true');
    g.style.cssText += ';left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;right:auto;bottom:auto;max-width:none;max-height:none;overflow:hidden;translate:none';
    [].forEach.call(g.querySelectorAll('[data-act],[data-pk],[data-ir],[data-tut]'), function (b) { ['data-act', 'data-pk', 'data-ir', 'data-tut'].forEach(function (a) { b.removeAttribute(a); }); });
    e.parentNode.insertBefore(g, e.nextSibling);   // after the real one, so looking an id up still finds the real one
    var a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
    done(a, function () { g.remove(); });
    W.requestAnimationFrame(function () {   // the new words are in (still before the paint): it opens out from the old card's outline to its own
      var n = e.getBoundingClientRect(), t = Math.max(0, r.top - n.top), b = Math.max(0, n.bottom - r.bottom), l = Math.max(0, r.left - n.left), h = Math.max(0, n.right - r.right);
      if (t + b + l + h < 4) return;
      e.animate([{ clipPath: 'inset(' + t + 'px ' + h + 'px ' + b + 'px ' + l + 'px round 14px)' }, { clipPath: 'inset(0px 0px 0px 0px round 14px)' }], { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)' });
    });
  }
  function leave(e) {
    if (!e || e._moL) return; e._moL = true;
    var a = e.animate([{ opacity: getComputedStyle(e).opacity }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' });
    done(a, function () { e.remove(); });
  }
  /* ---------- one lane for the words in the middle of the screen (both review rounds: the wave-clear "+1.0K PERFECT" printed
     through an award toast, a perk toast over the WAVE banner, five toasts stacked over the planet) ----------
     At most TOAST_MAX toasts readable at once (the oldest fades), and a banner sits below the toasts, never through them. */
  var TOAST_MAX = 3;
  function lane() {
    var box = doc.getElementById('toasts'), fx = doc.getElementById('fx'); if (!box) return;
    var live = [].filter.call(box.children, function (t) { return !t._moL; }), nw = live[live.length - 1];
    // the same words again (EMP tapped on cooldown, five times): the one already up says it; the stack doesn't grow down the screen
    if (nw) for (var i = 0; i < live.length - 1; i++) if (live[i].textContent === nw.textContent) { nw.remove(); return; }
    if (live.length > TOAST_MAX) { var old = live.shift(); old._moL = true; old.animate([{ opacity: getComputedStyle(old).opacity }, { opacity: 0 }], { duration: 160, fill: 'forwards' }); }   // faded, left in place (its own timer removes it): nothing shifts twice
    var bn = fx && fx.querySelector('.banner:last-of-type'); if (!bn || bn._lane || !live.length) return;
    bn._lane = 1;   // placed once, as it arrives (moving it later would be a jump)
    var tb = live[live.length - 1].getBoundingClientRect().bottom, br = bn.getBoundingClientRect(), fr = fx.getBoundingClientRect();
    if (br.height > 0 && br.top < tb + 10) bn.style.top = Math.round(tb + 10 - fr.top) + 'px';
  }
  W.addEventListener('load', function () {
    var box = doc.getElementById('toasts'), fx = doc.getElementById('fx');
    var ob = new MutationObserver(lane); if (box) ob.observe(box, { childList: true }); if (fx) ob.observe(fx, { childList: true });
  });
  if (doc.readyState === 'complete') { var b0 = doc.getElementById('toasts'), f0 = doc.getElementById('fx'), o0 = new MutationObserver(lane); if (b0) o0.observe(b0, { childList: true }); if (f0) o0.observe(f0, { childList: true }); }

  /* ---------- the settling guard (see GUARD) ---------- */
  function settling(t) {
    for (var e = t; e && e !== doc.body; e = e.parentElement) { if (e.classList && e.classList.contains('mo-ghost')) return true; if (e._moHold && tnow() < e._moHold) return true;   // hold(): its contents just moved under a finger that aimed at the old layout   // the fading copy of the last choices (its buttons kept pointer-events, so a quick second tap went past the guard and took two perks)
      var g = e.id && GUARD[e.id]; if (g && e._moAt && tnow() - e._moAt < g) return true; if (e._moG && e._moG.off) return true; }
    return false;
  }
  function stop(ev) { ev.stopPropagation(); ev.stopImmediatePropagation(); if (ev.cancelable) ev.preventDefault(); }
  W.addEventListener('pointerdown', function (ev) {
    var t = tnow(), quiet = t - closedAt < AFTER_CLOSE && !(ev.target.closest && ev.target.closest('#modal:not(.hidden),#tree:not(.hidden)'));
    eatClick = false;
    if (settling(ev.target) || quiet) { eatClick = true; stop(ev); return; }
    lastDown = t;
  }, true);
  ['click', 'pointerup', 'mousedown', 'mouseup'].forEach(function (n) { W.addEventListener(n, function (ev) { if (eatClick) { stop(ev); if (n === 'click') eatClick = false; } }, true); });

  // every script has now put its rows in the top bar and the dock: settle the view before the first frames are seen
  // (the planet used to hop 60 px a third of a second after loading)
  if (W.SDUI && W.SDUI.doResize) W.SDUI.doResize();
  // a row or button moved or changed what it does: for ms nothing in e takes a tap (2026-12-25 review: a Railgun row arriving
  // above Defense took a Defense tap and built a Railgun; BUILD turned into a MAX buy under the finger; the Prestige button
  // appearing slid 2x over and the next speed tap opened Prestige?)
  function hold(e, ms) { if (e) e._moHold = tnow() + (ms || 450); }
  W.SDMotion = { swap: swap, leave: leave, POP: POP, GUARD: GUARD, settling: settling, hold: hold };
})();
